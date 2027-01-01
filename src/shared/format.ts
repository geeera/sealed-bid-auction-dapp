import { formatEther } from 'viem';

/** Trims to four decimals for display only; amounts stay bigint everywhere else. */
export function formatEth(wei: bigint): string {
  const [whole = '0', fraction = ''] = formatEther(wei).split('.');
  const shortFraction = fraction.slice(0, 4).replace(/0+$/, '');
  return shortFraction ? `${whole}.${shortFraction}` : whole;
}

export function formatDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(unixSeconds * 1000);
}
