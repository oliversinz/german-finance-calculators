export function checkAmount(cents: bigint): void {
  if (typeof cents !== "bigint" || cents < 0n || cents > 10_000_000_000n) {
    throw new RangeError("amountCents must be bigint cents from 0 to 10,000,000,000");
  }
}

// Each deposit model supplies its own time denominator.
export const RATE_SCALE = 1_000_000n;

/** Convert a decimal percentage to millionths of a percent. */
export function parseRate(rate: string): bigint {
  if (typeof rate !== "string" || !/^\d+(\.\d{1,3})?$/.test(rate) || Number(rate) > 20) {
    throw new RangeError("Expected a decimal percentage string from 0 to 20 with at most three decimal places");
  }
  const [whole, fraction = ""] = rate.split(".");
  return BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(6, "0"));
}

/** Half-up booking of a non-negative fraction of a cent. */
export function roundCents(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (2n * denominator);
}
