import { formatEth } from '../../shared/format';

/** Returns what is wrong with a bid, or null. The contract repeats the checks that matter for money. */
export function checkBid(amount: bigint | null, deposit: bigint | null, reserve: bigint, balance: bigint): string | null {
  if (amount === null || deposit === null) return 'Enter amounts like 2.5';
  if (amount < reserve) return `The lowest bid is ${formatEth(reserve)} ETH`;
  if (deposit < amount) return 'The deposit must cover your bid';
  // Something has to be left for gas.
  if (deposit >= balance) return 'You do not have that much';
  return null;
}
