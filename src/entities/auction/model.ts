import type { Address, Hex } from 'viem';

export type Phase = 'bidding' | 'opening' | 'settled';

export interface AuctionTerms {
  readonly reserve: bigint;
  readonly biddingPeriod: bigint;
  readonly openingPeriod: bigint;
}

/** Only the bidder knows this until the envelope is opened. Losing the secret means losing the bid. */
export interface BidSecret {
  readonly amount: bigint;
  readonly secret: Hex;
}

/** What anyone can read from the chain about a bid. */
export interface PublicBid {
  readonly bidder: Address;
  readonly commitment: Hex;
  readonly deposit: bigint;
  /** Known only after the envelope was opened. */
  readonly amount: bigint | null;
  readonly isPenalised: boolean;
}

export interface AuctionState {
  readonly bids: readonly PublicBid[];
  readonly leader: Address | null;
  /** Null until the auction is settled. */
  readonly result: { readonly winner: Address | null; readonly price: bigint } | null;
}
