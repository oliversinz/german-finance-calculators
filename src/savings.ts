import { checkAmount, parseRate, RATE_SCALE, roundCents } from "./deposit.js";

export interface SavingsDuration {
  unit: "months" | "days";
  n: number;
}

export interface SavingsInput {
  amountCents: bigint;
  startIso: string;
  duration: SavingsDuration;
  credit: "monthly" | "quarterly" | "annually";
  /** Nominal annual percentage for the whole term or after the promotion. */
  rate: string;
  promo?: { rate: string; duration: SavingsDuration } | null;
}

export interface SavingsPhase {
  kind: "constant" | "promo" | "follow";
  rate: string;
  fromIso: string;
  toIso: string;
  days: number;
}

export interface SavingsRow {
  fromIso: string;
  toIso: string;
  days: number;
  rates: string[];
  interestCents: bigint;
  creditCents: bigint;
  balanceCents: bigint;
  accruedCents: bigint;
}

export interface SavingsResult {
  startIso: string;
  /** Last day earning interest, one day before observation. */
  endIso: string;
  days: number;
  principalCents: bigint;
  creditedInterestCents: bigint;
  accruedCents: bigint;
  interestCents: bigint;
  balanceCents: bigint;
  totalCents: bigint;
  nextCreditIso: string | null;
  promoEndIso: string | null;
  followReached: boolean | null;
  phases: SavingsPhase[];
  rows: SavingsRow[];
}

const DAY_MS = 86_400_000;
const DENOM = 365n * 100n * RATE_SCALE;

function isoOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function dayOf(iso: string): number {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    throw new RangeError("startIso must use YYYY-MM-DD");
  }
  const [year, month, day] = iso.split("-").map(Number);
  const start = Date.UTC(year, month - 1, day) / DAY_MS;
  if (year < 1900 || year > 2100 || isoOf(start) !== iso) {
    throw new RangeError("startIso must be a calendar date in 1900 to 2100");
  }
  return start;
}

function endOf(start: number, duration: SavingsDuration): number {
  if (!duration || !Number.isInteger(duration.n) || duration.n < 1) {
    throw new RangeError("Expected a positive whole duration");
  }
  const { unit, n } = duration;
  if (unit === "days" && n <= 3650) return start + n;
  if (unit !== "months" || n > 120) throw new RangeError("Expected 1 to 120 months or 1 to 3650 days");

  // Clamp once, always relative to the original opening date.
  const date = new Date(start * DAY_MS);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + n;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(date.getUTCDate(), last)) / DAY_MS;
}

function isCreditDay(day: number, credit: SavingsInput["credit"]): boolean {
  const today = new Date(day * DAY_MS);
  const next = new Date((day + 1) * DAY_MS);
  if (today.getUTCMonth() === next.getUTCMonth()) return false;
  const month = today.getUTCMonth() + 1;
  if (credit === "monthly") return true;
  if (credit === "quarterly") return month % 3 === 0;
  return month === 12;
}

function phase(kind: SavingsPhase["kind"], rate: string, from: number, to: number): SavingsPhase {
  return { kind, rate, fromIso: isoOf(from), toIso: isoOf(to - 1), days: to - from };
}

/** Observe a Tagesgeld deposit after the given duration, without an early payout. */
export function calculateSavings(input: SavingsInput): SavingsResult {
  if (!input) throw new RangeError("Expected savings inputs");
  const { amountCents: principal, startIso, credit } = input;
  checkAmount(principal);
  const start = dayOf(startIso);
  const end = endOf(start, input.duration);
  if (credit !== "monthly" && credit !== "quarterly" && credit !== "annually") {
    throw new RangeError("Expected monthly, quarterly or annually");
  }
  const base = { e6: parseRate(input.rate), pct: String(Number(input.rate)) };
  const promo = input.promo == null ? null : {
    e6: parseRate(input.promo.rate), pct: String(Number(input.promo.rate)),
    end: endOf(start, input.promo.duration),
  };

  let balance = principal;
  let accrued = 0n;
  let credited = 0n;
  let row: { from: number; value: bigint; credit: bigint; rates: string[] } | null = null;
  const rows: SavingsRow[] = [];
  for (let day = start; day < end; day++) {
    if (!row) row = { from: day, value: balance + roundCents(accrued, DENOM), credit: 0n, rates: [] };
    const rate = promo && day < promo.end ? promo : base;
    if (row.rates.at(-1) !== rate.pct) row.rates.push(rate.pct);
    accrued += balance * rate.e6;
    if (isCreditDay(day, credit)) {
      // Today's credit earns interest from tomorrow.
      row.credit = roundCents(accrued, DENOM);
      balance += row.credit;
      credited += row.credit;
      accrued = 0n;
    }
    if (day === end - 1 || isoOf(day + 1).endsWith("-01")) {
      const open = roundCents(accrued, DENOM);
      rows.push({
        fromIso: isoOf(row.from), toIso: isoOf(day), days: day - row.from + 1, rates: row.rates,
        interestCents: balance + open - row.value, creditCents: row.credit,
        balanceCents: balance, accruedCents: open,
      });
      row = null;
    }
  }

  const accruedCents = roundCents(accrued, DENOM);
  let nextCreditIso = null;
  if (accrued > 0n) {
    let next = end;
    while (!isCreditDay(next, credit)) next++;
    nextCreditIso = isoOf(next);
  }
  const phases = promo
    ? [phase("promo", promo.pct, start, Math.min(promo.end, end))]
    : [phase("constant", base.pct, start, end)];
  if (promo && promo.end < end) phases.push(phase("follow", base.pct, promo.end, end));

  return {
    startIso, endIso: isoOf(end - 1), days: end - start, principalCents: principal,
    creditedInterestCents: credited, accruedCents, interestCents: credited + accruedCents,
    balanceCents: balance, totalCents: balance + accruedCents, nextCreditIso,
    promoEndIso: promo ? isoOf(promo.end - 1) : null,
    followReached: promo ? promo.end < end : null, phases, rows,
  };
}
