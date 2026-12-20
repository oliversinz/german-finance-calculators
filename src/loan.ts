export interface LoanInput {
  principalCents: number;
  /** Fixed nominal annual percentage, e.g. 6.25 for 6.25%. */
  annualRatePercent: number;
  termMonths: number;
}

export interface LoanRow {
  month: number;
  openingBalanceCents: number;
  interestCents: number;
  paymentCents: number;
  principalPaidCents: number;
  closingBalanceCents: number;
}

export interface LoanSchedule extends LoanInput {
  regularPaymentCents: number;
  finalPaymentCents: number;
  totalInterestCents: number;
  totalPaidCents: number;
  rows: LoanRow[];
}

export type LoanResult =
  | { ok: true; schedule: LoanSchedule }
  | { ok: false; reason: "rounding" };

const MAX_AMOUNT_CENTS = 30_000_000_000;
// Thousandths of a percentage point per year to a monthly fraction.
const MONTHLY_DENOM = 1_000 * 100 * 12;

function rateUnits(rate: number): number {
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new RangeError("annualRatePercent must be 0 to 100");
  }
  const units = Math.round(rate * 1000);
  if (Math.abs(rate * 1000 - units) >= 1e-6) {
    throw new RangeError("annualRatePercent must have at most three decimal places");
  }
  return units;
}

// At the bounds, even twice the monthly interest numerator fits below 2^53.
function divideRounded(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

function annuityPaymentCents(principal: number, units: number, months: number): number {
  if (units === 0) return divideRounded(principal, months);

  // Exact annuity fraction with i = units / MONTHLY_DENOM, rounded half up.
  const rate = BigInt(units);
  const one = BigInt(MONTHLY_DENOM);
  const growth = (one + rate) ** BigInt(months);
  const numerator = BigInt(principal) * growth * rate;
  const denominator = one * (growth - one ** BigInt(months));
  return Number((2n * numerator + denominator) / (2n * denominator));
}

/** Book a fixed-term instalment loan, or report that cent rounding invalidates its term. */
export function calculateLoan(input: LoanInput): LoanResult {
  if (!input || typeof input !== "object") throw new RangeError("Expected loan inputs");
  if ("balloonCents" in input || "extraPayments" in input) {
    throw new RangeError("Only standard instalment loans are supported");
  }
  const { principalCents, annualRatePercent, termMonths } = input;
  if (!Number.isSafeInteger(principalCents) || principalCents <= 0 || principalCents > MAX_AMOUNT_CENTS) {
    throw new RangeError("principalCents must be a whole number from 1 to 30,000,000,000");
  }
  if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 1200) {
    throw new RangeError("termMonths must be a whole number from 1 to 1200");
  }
  const units = rateUnits(annualRatePercent);
  const regularPaymentCents = annuityPaymentCents(principalCents, units, termMonths);
  if (regularPaymentCents > MAX_AMOUNT_CENTS) {
    throw new RangeError("Regular payment exceeds 30,000,000,000 cents");
  }

  const rows: LoanRow[] = [];
  let balance = principalCents;
  for (let month = 1; month <= termMonths; month++) {
    const interestCents = divideRounded(balance * units, MONTHLY_DENOM);
    const dueCents = balance + interestCents;
    const last = month === termMonths;
    const paymentCents = last ? dueCents : Math.min(regularPaymentCents, dueCents);
    const principalPaidCents = paymentCents - interestCents;
    if (principalPaidCents <= 0 || (!last && principalPaidCents === balance) ||
        (last && paymentCents > 2 * regularPaymentCents)) {
      return { ok: false, reason: "rounding" };
    }
    rows.push({
      month, openingBalanceCents: balance, interestCents, paymentCents,
      principalPaidCents, closingBalanceCents: balance - principalPaidCents,
    });
    balance -= principalPaidCents;
  }
  return {
    ok: true,
    schedule: {
      principalCents, annualRatePercent, termMonths, regularPaymentCents,
      finalPaymentCents: rows[rows.length - 1].paymentCents,
      totalInterestCents: rows.reduce((sum, row) => sum + row.interestCents, 0),
      totalPaidCents: rows.reduce((sum, row) => sum + row.paymentCents, 0),
      rows,
    },
  };
}
