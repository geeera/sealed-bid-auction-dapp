import { expect, it } from 'vitest';
import { checkBid } from './check-bid';

it.each([
  [2n, 3n, null],
  [3n, 3n, null],
  [null, 3n, 'Enter amounts like 2.5'],
  [0n, 3n, 'The lowest bid is 0 ETH'],
  [4n, 3n, 'The deposit must cover your bid'],
  [4n, 10n, 'You do not have that much'],
])('checks a bid of %s with a deposit of %s', (amount, deposit, problem) => {
  expect(checkBid(amount, deposit, 1n, 10n)).toBe(problem);
});
