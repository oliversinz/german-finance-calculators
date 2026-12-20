/** Unrounded EUR amounts and an effective annual percentage. */
export interface CompoundInterestInput {
  start: number;
  monthly: number;
  ratePct: number;
  years: number;
}

export interface CompoundInterestRow {
  year: number;
  contributions: number;
  value: number;
  /** Earnings in this year alone. */
  earned: number;
  /** Value if each year's earnings were set aside at year end. */
  simple: number;
}

export interface CompoundInterestResult {
  contributions: number;
  endValue: number;
  earnings: number;
  simpleValue: number;
  compoundEffect: number;
  rows: CompoundInterestRow[];
}

/** Project start-of-month contributions. Year zero precedes the first contribution. */
export function calculateCompoundInterest(input: CompoundInterestInput): CompoundInterestResult {
  if (!input) throw new RangeError("Expected compound interest inputs");
  const { start, monthly, ratePct, years } = input;
  if (!Number.isFinite(start) || start < 0 || start > 10_000_000) {
    throw new RangeError("start must be 0 to 10,000,000 EUR");
  }
  if (!Number.isFinite(monthly) || monthly < 0 || monthly > 1_000_000) {
    throw new RangeError("monthly must be 0 to 1,000,000 EUR");
  }
  if (start === 0 && monthly === 0) throw new RangeError("Provide a positive start or monthly amount");
  if (!Number.isFinite(ratePct) || ratePct < -20 || ratePct > 20) {
    throw new RangeError("ratePct must be -20 to 20");
  }
  if (!Number.isInteger(years) || years < 1 || years > 60) {
    throw new RangeError("years must be a whole number from 1 to 60");
  }

  const growth = Math.pow(1 + ratePct / 100, 1 / 12);
  let value = start;
  let contributions = start;
  let base = start;
  let setAside = 0;
  const rows = [{ year: 0, contributions, value, earned: 0, simple: start }];
  for (let month = 1; month <= years * 12; month++) {
    value = (value + monthly) * growth;
    base = (base + monthly) * growth;
    contributions += monthly;
    if (month % 12 === 0) {
      // The reference resets to paid-in capital each year, even after a loss.
      setAside += base - contributions;
      base = contributions;
      const prev = rows[rows.length - 1];
      rows.push({
        year: month / 12, contributions, value,
        earned: value - prev.value - (contributions - prev.contributions),
        simple: contributions + setAside,
      });
    }
  }
  const simpleValue = rows[rows.length - 1].simple;
  return {
    contributions, endValue: value, earnings: value - contributions,
    simpleValue, compoundEffect: value - simpleValue, rows,
  };
}
