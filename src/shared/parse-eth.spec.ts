import { expect, it } from 'vitest';
import { formatEth } from './format';
import { parseEth } from './parse-eth';

it.each([['1.5', 1_500_000_000_000_000_000n], [' 2,25 ', 2_250_000_000_000_000_000n], ['0.000000000000000001', 1n]])(
  'reads %s exactly', (text, wei) => expect(parseEth(text)).toBe(wei),
);
it.each(['', '-1', '1e3', '1.2.3', '0x10', 'abc', '.5'])('refuses "%s"', (text) => expect(parseEth(text)).toBeNull());
it('formats whole and fractional amounts', () => {
  expect(formatEth(3_000_000_000_000_000_000n)).toBe('3');
  expect(formatEth(1_250_000_000_000_000_000n)).toBe('1.25');
});
