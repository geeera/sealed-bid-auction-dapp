import { computed, Injectable, signal } from '@angular/core';
import { type Address, bytesToHex, type Hex, parseEther } from 'viem';
import { generatePrivateKey } from 'viem/accounts';
import { LocalChain } from '../../shared/chain/local-chain';
import { AuctionError, AuctionGateway } from './auction-gateway';
import type { AuctionState, BidSecret, Phase } from './model';

export const RESERVE = parseEther('1');
const PERIOD = 86_400;
const INITIAL_BALANCE = parseEther('20');
/** Pause between envelopes, so that a visitor can follow who opened what. */
const OPENING_PAUSE = 700;

interface Rival {
  readonly name: string;
  readonly deposit: string;
  /** Bids are drawn from this range, in hundredths of an ether. */
  readonly range: readonly [number, number];
  readonly opensBid: boolean;
}

const RIVALS: readonly Rival[] = [
  { name: 'Olena', deposit: '6', range: [260, 420], opensBid: true },
  { name: 'Taras', deposit: '5', range: [180, 390], opensBid: true },
  { name: 'Marko', deposit: '4', range: [150, 350], opensBid: false },
];

export interface Envelope {
  readonly name: string;
  readonly isYours: boolean;
  readonly commitment: Hex | null;
  readonly deposit: bigint | null;
  readonly amount: bigint | null;
  readonly isPenalised: boolean;
  readonly isWinner: boolean;
}

interface Session {
  readonly chain: LocalChain;
  readonly gateway: AuctionGateway;
  readonly seller: Address;
  readonly you: Address;
  readonly rivals: readonly (Rival & { readonly address: Address; readonly bid: BidSecret })[];
}

const wait = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));
const createSecret = (): Hex => bytesToHex(crypto.getRandomValues(new Uint8Array(32)));

function drawBid([from, to]: Rival['range']): BidSecret {
  const hundredths = from + Math.floor(Math.random() * (to - from + 1));
  return { amount: BigInt(hundredths) * 10n ** 16n, secret: createSecret() };
}

/** Runs one auction on the in-browser chain and plays the other bidders. */
@Injectable({ providedIn: 'root' })
export class AuctionStore {
  private session: Session | null = null;
  private yourBid: BidSecret | null = null;
  private readonly state = signal<AuctionState>({ bids: [], leader: null, result: null });
  private readonly you = signal<Address | null>(null);
  private readonly names = signal<ReadonlyMap<Address, string>>(new Map());

  readonly phase = signal<Phase>('bidding');
  readonly isBusy = signal(true);
  readonly error = signal<string | null>(null);
  readonly yourCredit = signal(0n);
  readonly yourBalance = signal(0n);
  readonly result = computed(() => this.state().result);
  readonly winnerName = computed(() => this.names().get(this.result()?.winner ?? '0x') ?? null);
  readonly envelopes = computed<Envelope[]>(() =>
    [...this.names()].map(([address, name]) => {
      const bid = this.state().bids.find(({ bidder }) => bidder === address);
      return {
        name,
        isYours: address === this.you(),
        commitment: bid?.commitment ?? null,
        deposit: bid?.deposit ?? null,
        amount: bid?.amount ?? null,
        isPenalised: bid?.isPenalised ?? false,
        isWinner: this.result()?.winner === address,
      };
    }),
  );
  readonly yours = computed(() => this.envelopes().find(({ isYours }) => isYours) ?? null);

  start(): Promise<void> {
    return this.run(async () => {
      const privateKeys = Array.from({ length: RIVALS.length + 2 }, generatePrivateKey);
      const chain = await LocalChain.create({ privateKeys, initialBalance: INITIAL_BALANCE, startsAt: Math.floor(Date.now() / 1000) });
      const [seller, you, ...others] = chain.accounts.map(({ address }) => address);
      if (!seller || !you) throw new AuctionError('The chain has no accounts.');
      const period = BigInt(PERIOD);
      const gateway = await AuctionGateway.deploy(chain, seller, { reserve: RESERVE, biddingPeriod: period, openingPeriod: period });
      const rivals = RIVALS.map((rival, index) => ({ ...rival, address: others[index] as Address, bid: drawBid(rival.range) }));
      for (const { address, bid, deposit } of rivals) await gateway.commit(address, bid, parseEther(deposit));
      this.session = { chain, gateway, seller, you, rivals };
      this.yourBid = null;
      this.you.set(you);
      this.names.set(new Map([[you, 'You'], ...rivals.map(({ address, name }) => [address, name] as const)]));
      this.phase.set('bidding');
    });
  }

  sealBid(amount: bigint, deposit: bigint): Promise<void> {
    return this.run(async ({ gateway, you }) => {
      const bid = { amount, secret: createSecret() };
      await gateway.commit(you, bid, deposit);
      this.yourBid = bid;
    });
  }

  closeBidding(): Promise<void> {
    return this.run(async ({ chain, gateway, rivals }) => {
      chain.advanceTime(PERIOD);
      this.phase.set('opening');
      for (const { address, bid, opensBid } of rivals) {
        if (!opensBid) continue;
        await wait(OPENING_PAUSE);
        await gateway.open(address, bid);
        await this.refresh();
      }
    });
  }

  openYours(): Promise<void> {
    return this.run(async ({ gateway, you }) => {
      if (!this.yourBid) throw new AuctionError('You have no sealed bid.');
      await gateway.open(you, this.yourBid);
    });
  }

  finish(): Promise<void> {
    return this.run(async ({ chain, gateway, seller, you, rivals }) => {
      chain.advanceTime(PERIOD);
      await gateway.call('settle', seller);
      for (const { address, opensBid } of rivals) if (!opensBid) await gateway.call('reclaimSealed', address);
      const yours = this.yours();
      if (yours?.commitment && yours.amount === null) await gateway.call('reclaimSealed', you);
      this.phase.set('settled');
    });
  }

  withdraw(): Promise<void> {
    return this.run(({ gateway, you }) => gateway.call('withdraw', you));
  }

  private async run(action: (session: Session) => Promise<void>): Promise<void> {
    this.isBusy.set(true);
    this.error.set(null);
    try {
      // `start` ignores the session, every other action needs one.
      await action(this.session as Session);
      await this.refresh();
    } catch (error) {
      if (!(error instanceof AuctionError)) console.error('The auction step failed', error);
      this.error.set(error instanceof AuctionError ? error.message : 'Something went wrong. Start a new auction.');
    } finally {
      this.isBusy.set(false);
    }
  }

  private async refresh(): Promise<void> {
    if (!this.session) return;
    const { gateway, you } = this.session;
    const [state, credit, balance] = await Promise.all([gateway.readState(), gateway.readCredit(you), gateway.readBalance(you)]);
    this.state.set(state);
    this.yourCredit.set(credit);
    this.yourBalance.set(balance);
  }
}
