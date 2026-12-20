import { checkAmount, parseRate, RATE_SCALE, roundCents } from "./deposit.js";

export interface FixedDepositInput {
  amountCents: bigint;
  /** Nominal annual percentage. */
  rate: string;
  months: number;
  mode: "maturity" | "payout" | "compound";
}

export interface FixedDepositRow {
  fromMonth: number;
  toMonth: number;
  interestCents: bigint;
  capitalizedCents: bigint;
  paidCents: bigint;
  accruedCents: bigint;
  balanceCents: bigint;
}

export interface FixedDepositResult {
  mode: FixedDepositInput["mode"];
  months: number;
  rate: string;
  principalCents: bigint;
  interestCents: bigint;
  paidBeforeCents: bigint;
  capitalizedCents: bigint;
  maturityInterestCents: bigint;
  maturityCents: bigint;
  totalCents: bigint;
  rows: FixedDepositRow[];
}

const DENOM = 12n * 100n * RATE_SCALE;

/** Calculate a Festgeld deposit in interest years with a pro rata final period. */
export function calculateFixedDeposit(input: FixedDepositInput): FixedDepositResult {
  if (!input) throw new RangeError("Expected fixed deposit inputs");
  const { amountCents: principal, months, mode } = input;
  checkAmount(principal);
  const e6 = parseRate(input.rate);
  if (!Number.isInteger(months) || months < 1 || months > 120) {
    throw new RangeError("months must be a whole number from 1 to 120");
  }
  if (mode !== "maturity" && mode !== "payout" && mode !== "compound") {
    throw new RangeError("Expected maturity, payout or compound");
  }
  const interest = (cents: bigint, m: number) => roundCents(cents * e6 * BigInt(m), DENOM);

  let balance = principal;
  let paidBefore = 0n;
  let capitalized = 0n;
  let atMaturity = 0n;
  const rows: FixedDepositRow[] = [];
  for (let from = 1; from <= months; from += 12) {
    const to = Math.min(from + 11, months);
    const last = to === months;
    const row = {
      fromMonth: from, toMonth: to, interestCents: 0n, capitalizedCents: 0n,
      paidCents: 0n, accruedCents: 0n, balanceCents: 0n,
    };
    if (mode === "maturity") {
      // Round the cumulative amount at each row end. Only maturity is a booking.
      row.accruedCents = interest(principal, to);
      row.interestCents = row.accruedCents - interest(principal, from - 1);
      if (last) atMaturity = row.accruedCents;
    } else {
      row.interestCents = interest(balance, to - from + 1);
      if (last) {
        atMaturity = row.interestCents;
      } else if (mode === "payout") {
        row.paidCents = row.interestCents;
        paidBefore += row.paidCents;
      } else {
        row.capitalizedCents = row.interestCents;
        capitalized += row.capitalizedCents;
        balance += row.capitalizedCents;
      }
    }
    row.balanceCents = balance;
    rows.push(row);
  }

  const maturityCents = principal + capitalized + atMaturity;
  return {
    mode, months, rate: String(Number(input.rate)), principalCents: principal,
    interestCents: paidBefore + capitalized + atMaturity, paidBeforeCents: paidBefore,
    capitalizedCents: capitalized, maturityInterestCents: atMaturity,
    maturityCents, totalCents: maturityCents + paidBefore, rows,
  };
}
