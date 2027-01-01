import { createBlock } from '@ethereumjs/block';
import { Common, Hardfork, Mainnet } from '@ethereumjs/common';
import { createFeeMarket1559Tx } from '@ethereumjs/tx';
import { bytesToHex, createAccount, createAddressFromString, hexToBytes } from '@ethereumjs/util';
import { createVM, runTx, type VM } from '@ethereumjs/vm';
import { type Address, type EIP1193RequestFn, type Hex, numberToHex, toEventSelector } from 'viem';
import { type PrivateKeyAccount, privateKeyToAccount } from 'viem/accounts';

const BLOCK_GAS_LIMIT = 30_000_000n;
const CALL_GAS_LIMIT = 10_000_000n;
const BASE_FEE = 1_000_000_000n;
const ERROR_SELECTOR_CODE = 3;

/** Shape of an EIP-1193 error. Viem reads `data` to decode custom Solidity errors. */
export class RpcError extends Error {
  override readonly name = 'RpcError';
  constructor(
    message: string,
    readonly code: number,
    readonly data?: Hex,
  ) {
    super(message);
  }
}

interface TransactionRequest {
  readonly from?: Address;
  readonly to?: Address | null;
  readonly data?: Hex;
  readonly value?: Hex;
  readonly gas?: Hex;
}

interface MinedTransaction {
  readonly receipt: Record<string, unknown>;
  readonly logs: readonly Record<string, unknown>[];
}

export interface LocalChainOptions {
  /** Throwaway keys that exist only inside this simulated chain. */
  readonly privateKeys: readonly Hex[];
  readonly initialBalance: bigint;
  readonly startsAt: number;
}

/**
 * A single-node Ethereum chain that lives in memory and speaks EIP-1193, the same
 * interface as a browser wallet. The dApp above it cannot tell the two apart.
 */
export class LocalChain {
  static readonly chainId = 1;

  static async create(options: LocalChainOptions): Promise<LocalChain> {
    const common = new Common({ chain: Mainnet, hardfork: Hardfork.Cancun });
    const vm = await createVM({ common });
    const accounts = options.privateKeys.map((key) => privateKeyToAccount(key));
    for (const { address } of accounts) {
      await vm.stateManager.putAccount(
        createAddressFromString(address),
        createAccount({ nonce: 0n, balance: options.initialBalance }),
      );
    }
    const keys = new Map(accounts.map(({ address }, index) => [address.toLowerCase(), options.privateKeys[index]!]));
    return new LocalChain(vm, common, accounts, keys, options.startsAt);
  }

  private blockNumber = 0n;
  private readonly mined = new Map<Hex, MinedTransaction>();
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly vm: VM,
    private readonly common: Common,
    readonly accounts: readonly PrivateKeyAccount[],
    private readonly keys: ReadonlyMap<string, Hex>,
    private timestamp: number,
  ) {}

  get now(): number {
    return this.timestamp;
  }

  advanceTime(seconds: number): void {
    if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new RangeError('Time can only move forward');
    this.timestamp += seconds;
  }

  readonly request: EIP1193RequestFn = (async ({ method, params }: { method: string; params?: unknown }) => {
    const args = (Array.isArray(params) ? params : []) as unknown[];
    // Requests run one at a time, because the VM state is shared and mutable.
    const run = this.queue.then(() => this.handle(method, args));
    this.queue = run.catch(() => undefined);
    return run;
  }) as EIP1193RequestFn;

  private async handle(method: string, args: readonly unknown[]): Promise<unknown> {
    switch (method) {
      case 'eth_chainId':
        return numberToHex(LocalChain.chainId);
      case 'eth_accounts':
      case 'eth_requestAccounts':
        return this.accounts.map(({ address }) => address);
      case 'eth_blockNumber':
        return numberToHex(this.blockNumber);
      case 'eth_getBalance': {
        const account = await this.vm.stateManager.getAccount(createAddressFromString(args[0] as Address));
        return numberToHex(account?.balance ?? 0n);
      }
      case 'eth_call':
        return this.call(args[0] as TransactionRequest);
      case 'eth_estimateGas':
        return numberToHex(await this.estimateGas(args[0] as TransactionRequest));
      case 'eth_sendTransaction':
        return this.mine(args[0] as TransactionRequest);
      case 'eth_getTransactionReceipt':
        return this.mined.get(args[0] as Hex)?.receipt ?? null;
      case 'eth_getLogs': {
        const { address } = args[0] as { address?: Address };
        return [...this.mined.values()]
          .flatMap(({ logs }) => logs)
          .filter((log) => !address || log['address'] === address.toLowerCase());
      }
      default:
        throw new RpcError(`Method ${method} is not supported by the local chain`, 4200);
    }
  }

  private currentBlock() {
    return createBlock(
      {
        header: {
          number: this.blockNumber + 1n,
          timestamp: BigInt(this.timestamp),
          gasLimit: BLOCK_GAS_LIMIT,
          baseFeePerGas: BASE_FEE,
        },
      },
      { common: this.common, skipConsensusFormatValidation: true },
    );
  }

  private async call(request: TransactionRequest): Promise<Hex> {
    // A copy keeps simulated writes out of the real state.
    const vm = await this.vm.shallowCopy();
    const { execResult } = await vm.evm.runCall({
      ...(request.from ? { caller: createAddressFromString(request.from) } : {}),
      ...(request.to ? { to: createAddressFromString(request.to) } : {}),
      data: hexToBytes(request.data ?? '0x'),
      value: BigInt(request.value ?? 0),
      gasLimit: CALL_GAS_LIMIT,
      block: this.currentBlock(),
    });
    const data = bytesToHex(execResult.returnValue);
    if (execResult.exceptionError) throw new RpcError('execution reverted', ERROR_SELECTOR_CODE, data);
    return data;
  }

  private async execute(vm: VM, request: TransactionRequest, gasLimit: bigint) {
    const from = request.from;
    const key = from && this.keys.get(from.toLowerCase());
    if (!from || !key) throw new RpcError('Unknown sender account', 4100);
    const sender = await vm.stateManager.getAccount(createAddressFromString(from));
    const transaction = createFeeMarket1559Tx(
      {
        chainId: BigInt(LocalChain.chainId),
        nonce: sender?.nonce ?? 0n,
        gasLimit,
        maxFeePerGas: BASE_FEE,
        maxPriorityFeePerGas: 0n,
        ...(request.to ? { to: request.to } : {}),
        value: BigInt(request.value ?? 0),
        data: request.data ?? '0x',
      },
      { common: this.common },
    ).sign(hexToBytes(key));
    const result = await runTx(vm, { tx: transaction, block: this.currentBlock() });
    return { hash: bytesToHex(transaction.hash()), result };
  }

  private async estimateGas(request: TransactionRequest): Promise<bigint> {
    const { result } = await this.execute(await this.vm.shallowCopy(), request, CALL_GAS_LIMIT);
    if (result.execResult.exceptionError) {
      throw new RpcError('execution reverted', ERROR_SELECTOR_CODE, bytesToHex(result.execResult.returnValue));
    }
    // Refunds are paid after execution, so the limit has to cover the gas used before them.
    return ((result.totalGasSpent + (result.gasRefund ?? 0n)) * 12n) / 10n;
  }

  private async mine(request: TransactionRequest): Promise<Hex> {
    const gasLimit = request.gas ? BigInt(request.gas) : await this.estimateGas(request);
    const { hash, result } = await this.execute(this.vm, request, gasLimit);
    this.blockNumber += 1n;
    this.timestamp += 12;

    const position = {
      blockNumber: numberToHex(this.blockNumber),
      blockHash: toEventSelector(`Block${this.blockNumber}()`),
      transactionHash: hash,
      transactionIndex: '0x0',
    };
    const logs = (result.execResult.logs ?? []).map(([address, topics, data], index) => ({
      ...position,
      address: bytesToHex(address),
      topics: topics.map((topic) => bytesToHex(topic)),
      data: bytesToHex(data),
      logIndex: numberToHex(index),
      removed: false,
    }));
    this.mined.set(hash, {
      logs,
      receipt: {
        ...position,
        type: '0x2',
        from: request.from,
        to: request.to ?? null,
        contractAddress: result.createdAddress?.toString() ?? null,
        status: result.execResult.exceptionError ? '0x0' : '0x1',
        gasUsed: numberToHex(result.totalGasSpent),
        cumulativeGasUsed: numberToHex(result.totalGasSpent),
        effectiveGasPrice: numberToHex(BASE_FEE),
        logs,
        logsBloom: `0x${'0'.repeat(512)}`,
      },
    });
    return hash;
  }
}
