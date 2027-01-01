import { type Address, keccak256, parseEther, stringToHex } from 'viem';
import { beforeEach, describe, expect, it } from 'vitest';
import { LocalChain } from '../../shared/chain/local-chain';
import { AuctionGateway } from './auction-gateway';
import type { BidSecret } from './model';

const HOUR = 3_600;
const ether = (amount: string) => parseEther(amount);
const names = ['seller', 'ann', 'bo', 'cy'] as const;
const keys = names.map((name) => keccak256(stringToHex(`test ${name}`)));
const bid = (amount: string, secret = amount): BidSecret => ({ amount: ether(amount), secret: keccak256(stringToHex(secret)) });
const terms = { reserve: ether('1'), biddingPeriod: BigInt(HOUR), openingPeriod: BigInt(HOUR) };

let chain: LocalChain;
let auction: AuctionGateway;
let seller: Address;
let ann: Address;
let bo: Address;
let cy: Address;

const nextPhase = () => chain.advanceTime(HOUR);
const credits = () => Promise.all([seller, ann, bo, cy].map((account) => auction.readCredit(account)));

/** Runs a whole auction where everyone opens their bid, in the order given. */
async function play(bids: readonly (readonly [Address, string])[], deposit = '10'): Promise<void> {
  for (const [bidder, amount] of bids) await auction.commit(bidder, bid(amount), ether(deposit));
  nextPhase();
  for (const [bidder, amount] of bids) await auction.open(bidder, bid(amount));
  nextPhase();
  await auction.call('settle', cy);
}

beforeEach(async () => {
  chain = await LocalChain.create({ privateKeys: keys, initialBalance: ether('100'), startsAt: 1_800_000_000 });
  [seller, ann, bo, cy] = chain.accounts.map(({ address }) => address) as [Address, Address, Address, Address];
  auction = await AuctionGateway.deploy(chain, seller, terms);
});

describe('SealedBidAuction', () => {
  it.each([
    [['5', '3', '2'], 0, '3'],
    [['2', '3', '5'], 2, '3'],
    [['3', '5', '2'], 1, '3'],
    [['2', '5', '3'], 1, '3'],
    [['4', '4', '2'], 0, '4'],
  ])('with bids %j bidder %i wins and pays %s', async (amounts, winner, price) => {
    const bidders = [ann, bo, cy];
    await play(bidders.map((bidder, index) => [bidder, amounts[index]!]));
    expect((await auction.readState()).result).toEqual({ winner: bidders[winner], price: ether(price) });
    const [toSeller, ...toBidders] = await credits();
    expect(toSeller).toBe(ether(price));
    expect(toBidders).toEqual(bidders.map((_, index) => (index === winner ? ether('10') - ether(price) : ether('10'))));
    expect(await auction.readBalance(auction.address)).toBe(ether('30'));
  });

  it('sells at the reserve price to a single bidder', async () => {
    await play([[ann, '7']]);
    expect((await auction.readState()).result).toEqual({ winner: ann, price: ether('1') });
  });

  it('ends without a winner when nobody bids', async () => {
    await play([]);
    expect((await auction.readState()).result).toEqual({ winner: null, price: 0n });
  });

  it('pays everyone and leaves nothing behind', async () => {
    await play([[ann, '5'], [bo, '3']]);
    for (const account of [seller, ann, bo]) await auction.call('withdraw', account);
    expect(await auction.readBalance(auction.address)).toBe(0n);
    await expect(auction.call('withdraw', ann)).rejects.toThrow('nothing to withdraw');
  });

  it.each(['0.5', '11'])('refunds a bid of %s that breaks the rules and keeps it out of the price', async (amount) => {
    await play([[ann, amount], [bo, '3']]);
    expect((await auction.readState()).result).toEqual({ winner: bo, price: ether('1') });
    expect(await auction.readCredit(ann)).toBe(ether('10'));
  });
});

describe('secrecy', () => {
  it('computes the same seal as the contract', async () => {
    await auction.commit(ann, bid('2'), ether('3'));
    nextPhase();
    await auction.open(ann, bid('2'));
    expect((await auction.readState()).bids[0]).toMatchObject({ bidder: ann, amount: ether('2') });
  });

  it('shows no amount before the bid is opened', async () => {
    await auction.commit(ann, bid('2'), ether('3'));
    expect((await auction.readState()).bids[0]?.amount).toBeNull();
  });

  it('refuses a changed amount or a wrong secret', async () => {
    await auction.commit(ann, bid('2'), ether('3'));
    nextPhase();
    await expect(auction.open(ann, { ...bid('2'), amount: ether('3') })).rejects.toThrow('does not match');
    await expect(auction.open(ann, bid('2', 'guess'))).rejects.toThrow('does not match');
  });

  it('gives a copied envelope no value, because the seal names its owner', () => {
    expect(auction.seal(ann, bid('2'))).not.toBe(auction.seal(bo, bid('2')));
  });
});

describe('phases', () => {
  it('accepts bids only while bidding is open', async () => {
    await expect(auction.open(ann, bid('2'))).rejects.toThrow('not possible');
    nextPhase();
    await expect(auction.commit(ann, bid('2'), ether('3'))).rejects.toThrow('not possible');
    await expect(auction.call('settle', ann)).rejects.toThrow('not possible');
  });

  it('settles once', async () => {
    await play([[ann, '5'], [bo, '3']]);
    await expect(auction.call('settle', ann)).rejects.toThrow('not possible');
    expect(await auction.readCredit(seller)).toBe(ether('3'));
  });

  it('allows one bid per account, none from the seller and no small deposits', async () => {
    await auction.commit(ann, bid('2'), ether('3'));
    await expect(auction.commit(ann, bid('4'), ether('5'))).rejects.toThrow('already has');
    await expect(auction.commit(seller, bid('4'), ether('5'))).rejects.toThrow('seller cannot bid');
    await expect(auction.commit(bo, bid('1'), ether('0.9'))).rejects.toThrow('at least the reserve');
  });

  it('opens a bid once', async () => {
    await auction.commit(ann, bid('2'), ether('3'));
    nextPhase();
    await auction.open(ann, bid('2'));
    await expect(auction.open(ann, bid('2'))).rejects.toThrow('no sealed bid');
    nextPhase();
    await expect(auction.call('reclaimSealed', ann)).rejects.toThrow('no sealed bid');
  });

  it('takes a tenth of the deposit from a bidder who never opens the bid', async () => {
    await auction.commit(ann, bid('2'), ether('5'));
    await expect(auction.call('reclaimSealed', ann)).rejects.toThrow('not possible');
    nextPhase();
    nextPhase();
    await auction.call('reclaimSealed', ann);
    expect(await auction.readCredit(ann)).toBe(ether('4.5'));
    expect(await auction.readCredit(seller)).toBe(ether('0.5'));
    await expect(auction.call('reclaimSealed', ann)).rejects.toThrow('no sealed bid');
  });
});
