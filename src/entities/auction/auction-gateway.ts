import {
  type Address, BaseError, type Chain, ContractFunctionRevertedError, createPublicClient, createWalletClient, custom,
  type CustomTransport, type EIP1193Provider, encodeAbiParameters, type Hex, keccak256, type PublicClient, type WalletClient, zeroAddress,
} from 'viem';
import { mainnet } from 'viem/chains';
import { abi, bytecode } from '../../shared/contract/sealed-bid-auction';
import type { AuctionState, AuctionTerms, BidSecret } from './model';

export class AuctionError extends Error {
  override readonly name = 'AuctionError';
}

const REVERT_MESSAGES: Readonly<Record<string, string>> = {
  InvalidTerms: 'The auction needs a reserve price and two time periods.',
  WrongPhase: 'This step is not possible at this stage of the auction.',
  SellerCannotBid: 'The seller cannot bid.',
  AlreadyBid: 'This account already has a sealed bid.',
  DepositTooSmall: 'The deposit must cover at least the reserve price.',
  WrongSecret: 'The amount or the secret does not match the sealed bid.',
  NothingToClaim: 'This account has no sealed bid.',
  NothingToWithdraw: 'There is nothing to withdraw.',
  TransferFailed: 'The recipient rejected the payment.',
};

function toAuctionError(error: unknown): AuctionError {
  const revert = error instanceof BaseError && error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  const name = revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
  return new AuctionError((name && REVERT_MESSAGES[name]) ?? 'The transaction failed.', { cause: error });
}

/** Calls without arguments. */
type PlainCall = 'settle' | 'reclaimSealed' | 'withdraw';

/** Works with any EIP-1193 provider: the in-browser chain of the demo or an injected wallet. */
export class AuctionGateway {
  private constructor(
    private readonly reader: PublicClient<CustomTransport, Chain>,
    private readonly writer: WalletClient<CustomTransport, Chain>,
    readonly address: Address,
  ) {}

  static async deploy(provider: Pick<EIP1193Provider, 'request'>, seller: Address, terms: AuctionTerms): Promise<AuctionGateway> {
    const transport = custom(provider, { retryCount: 0 });
    const reader = createPublicClient({ chain: mainnet, transport, pollingInterval: 20, cacheTime: 0 });
    const writer = createWalletClient({ chain: mainnet, transport });
    try {
      const args = [terms.reserve, terms.biddingPeriod, terms.openingPeriod] as const;
      const hash = await writer.deployContract({ abi, bytecode, account: seller, args });
      const { contractAddress } = await reader.waitForTransactionReceipt({ hash });
      if (!contractAddress) throw new AuctionError('The contract was not deployed.');
      return new AuctionGateway(reader, writer, contractAddress);
    } catch (error) {
      throw error instanceof AuctionError ? error : toAuctionError(error);
    }
  }

  /** Computed here on purpose: sending the amount to a node, even in a read, would reveal it. */
  seal(bidder: Address, { amount, secret }: BidSecret): Hex {
    return keccak256(
      encodeAbiParameters(
        [{ type: 'uint256' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes32' }],
        [BigInt(mainnet.id), this.address, bidder, amount, secret],
      ),
    );
  }

  commit(bidder: Address, bid: BidSecret, deposit: bigint): Promise<void> {
    return this.send(async () => {
      const { request } = await this.reader.simulateContract({
        abi, address: this.address, account: bidder, functionName: 'commit', args: [this.seal(bidder, bid)], value: deposit,
      });
      return this.writer.writeContract(request);
    });
  }

  open(bidder: Address, { amount, secret }: BidSecret): Promise<void> {
    return this.send(async () => {
      const { request } = await this.reader.simulateContract({
        abi, address: this.address, account: bidder, functionName: 'open', args: [amount, secret],
      });
      return this.writer.writeContract(request);
    });
  }

  call(functionName: PlainCall, account: Address): Promise<void> {
    return this.send(async () => {
      const { request } = await this.reader.simulateContract({ abi, address: this.address, account, functionName });
      return this.writer.writeContract(request);
    });
  }

  /** Rebuilds the auction from its events, so the page needs no server. */
  async readState(): Promise<AuctionState> {
    const source = { abi, address: this.address } as const;
    const [sealed, opened, penalised, settled, leader] = await Promise.all([
      this.reader.getContractEvents({ ...source, eventName: 'BidSealed', strict: true }),
      this.reader.getContractEvents({ ...source, eventName: 'BidOpened', strict: true }),
      this.reader.getContractEvents({ ...source, eventName: 'SealedBidPenalised', strict: true }),
      this.reader.getContractEvents({ ...source, eventName: 'AuctionSettled', strict: true }),
      this.reader.readContract({ ...source, functionName: 'leader' }),
    ]);
    const orNull = (address: Address) => (address === zeroAddress ? null : address);
    const result = settled[0]?.args;
    return {
      bids: sealed.map(({ args: { bidder, commitment, deposit } }) => ({
        bidder, commitment, deposit,
        amount: opened.find(({ args }) => args.bidder === bidder)?.args.amount ?? null,
        isPenalised: penalised.some(({ args }) => args.bidder === bidder),
      })),
      leader: orNull(leader),
      result: result ? { winner: orNull(result.winner), price: result.price } : null,
    };
  }

  readCredit(account: Address): Promise<bigint> {
    return this.reader.readContract({ abi, address: this.address, functionName: 'credits', args: [account] });
  }

  readBalance(account: Address): Promise<bigint> {
    return this.reader.getBalance({ address: account });
  }

  private async send(write: () => Promise<Hex>): Promise<void> {
    try {
      const receipt = await this.reader.waitForTransactionReceipt({ hash: await write() });
      if (receipt.status !== 'success') throw new AuctionError('The transaction was reverted.');
    } catch (error) {
      throw error instanceof AuctionError ? error : toAuctionError(error);
    }
  }
}
