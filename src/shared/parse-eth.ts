import { parseEther } from 'viem';

/** Reads an amount typed by a person. Never goes through a floating-point number. */
export function parseEth(text: string): bigint | null {
  const normalized = text.trim().replace(',', '.');
  return /^\d{1,9}(?:\.\d{1,18})?$/.test(normalized) ? parseEther(normalized) : null;
}
