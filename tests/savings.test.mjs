import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateSavings } from "@oliversinz/german-finance-calculators";

const days = n => ({ unit: "days", n });
const months = n => ({ unit: "months", n });
const run = overrides => calculateSavings({
  amountCents: 1000000n, rate: "3", startIso: "2027-01-01",
  duration: months(12), credit: "annually", ...overrides,
});

test("ACT/365 counts the leap day and compounds only booked interest", () => {
  assert.equal(run().interestCents, 30000n);
  const leap = run({ startIso: "2028-01-01" });
  assert.equal(leap.days, 366);
  assert.equal(leap.interestCents, 30082n); // 30,000 × 366 / 365 cents
  const quarterly = run({ credit: "quarterly" });
  assert.deepEqual(quarterly.rows.filter(r => r.creditCents).map(r => [r.toIso, r.creditCents]), [
    ["2027-03-31", 7397n], ["2027-06-30", 7535n], ["2027-09-30", 7675n], ["2027-12-31", 7733n],
  ]);
  assert.equal(quarterly.interestCents, 30340n);
  const monthly = run({ credit: "monthly" });
  assert.deepEqual(monthly.rows.slice(0, 3).map(r => r.creditCents), [2548n, 2307n, 2560n]);
  assert.equal(monthly.interestCents, 30416n);
  assert.equal(monthly.nextCreditIso, null);
});

test("observation includes the last day's credit and leaves later accrual unbooked", () => {
  // 17 January days earn 1,397 cents. 14 February days on 1,001,397 cents earn 1,152.
  const plan = run({ startIso: "2027-01-15", duration: months(1), credit: "monthly" });
  assert.deepEqual(plan.rows, [
    { fromIso: "2027-01-15", toIso: "2027-01-31", days: 17, rates: ["3"],
      interestCents: 1397n, creditCents: 1397n, balanceCents: 1001397n, accruedCents: 0n },
    { fromIso: "2027-02-01", toIso: "2027-02-14", days: 14, rates: ["3"],
      interestCents: 1152n, creditCents: 0n, balanceCents: 1001397n, accruedCents: 1152n },
  ]);
  assert.equal(plan.endIso, "2027-02-14");
  assert.equal(plan.nextCreditIso, "2027-02-28");
  assert.equal(plan.totalCents, 1002549n);
  assert.equal(plan.creditedInterestCents, 1397n);
  assert.equal(plan.accruedCents, 1152n);
  assert.equal(run({ duration: days(30), credit: "monthly" }).balanceCents, 1000000n);
  assert.equal(run({ duration: days(31), credit: "monthly" }).balanceCents, 1002548n);
});

test("promotion switches rates without booking or moving the credit date", () => {
  for (const duration of [days(90), months(3)]) {
    const plan = run({ rate: "2", promo: { rate: "4.000", duration } });
    // 1,000,000 × (0.04 × 90 + 0.02 × 275) / 365 cents
    assert.equal(plan.interestCents, 24932n);
    assert.equal(plan.followReached, true);
    assert.deepEqual(plan.phases, [
      { kind: "promo", rate: "4", fromIso: "2027-01-01", toIso: "2027-03-31", days: 90 },
      { kind: "follow", rate: "2", fromIso: "2027-04-01", toIso: "2027-12-31", days: 275 },
    ]);
  }
  const mid = run({ rate: "2", promo: { rate: "4", duration: days(45) } });
  assert.deepEqual(mid.rows[1].rates, ["4", "2"]);
  assert.deepEqual(mid.rows.filter(r => r.creditCents).map(r => r.toIso), ["2027-12-31"]);
  assert.equal(run({ rate: "0", promo: { rate: "4", duration: days(90) } }).interestCents, 9863n);
  for (const n of [12, 24]) {
    const plan = run({ rate: "0", promo: { rate: "3", duration: months(n) } });
    assert.deepEqual(plan.rows, run().rows);
    assert.equal(plan.followReached, false);
    assert.equal(plan.promoEndIso, n === 12 ? "2027-12-31" : "2028-12-31");
    assert.equal(plan.phases.length, 1);
  }
});

test("month arithmetic clamps the exclusive boundary once, including promotions", () => {
  for (const [startIso, n, end, count] of [
    ["2026-01-31", 1, "2026-02-27", 28], ["2026-11-15", 3, "2027-02-14", 92],
    ["2028-01-31", 1, "2028-02-28", 29], ["2027-01-31", 2, "2027-03-30", 59],
    ["2028-02-29", 12, "2029-02-27", 365],
  ]) {
    const plan = run({ startIso, duration: months(n) });
    assert.deepEqual([plan.endIso, plan.days], [end, count]);
  }
  const plan = run({ startIso: "2027-01-31", promo: { rate: "4", duration: months(2) } });
  assert.equal(plan.phases[1].fromIso, "2027-03-31");
});

test("half cents round up, sub-cent accrual survives until the credit", () => {
  const one = { amountCents: 18250n, duration: days(1), credit: "monthly", rate: "1" };
  assert.equal(run(one).accruedCents, 1n);
  assert.equal(run({ ...one, startIso: "2027-01-31" }).creditedInterestCents, 1n);
  assert.equal(run({ ...one, amountCents: 10000n, duration: months(1) }).creditedInterestCents, 8n);
  const tiny = run({ ...one, amountCents: 1n });
  assert.equal(tiny.accruedCents, 0n);
  assert.equal(tiny.nextCreditIso, "2027-01-31");
  for (const plan of [run({ amountCents: 0n }), run({ rate: "0" })]) {
    assert.equal(plan.interestCents, 0n);
    assert.equal(plan.nextCreditIso, null);
  }
});

test("calendar rows reconcile across the date, amount and duration limits", () => {
  for (const credit of ["monthly", "quarterly", "annually"]) {
    for (const startIso of ["1900-01-01", "2028-02-29", "2100-12-31"]) {
      for (const duration of [days(3650), months(120)]) {
        const input = { startIso, duration, credit, amountCents: 10000000000n, rate: "20" };
        const plan = run(input);
        assert.deepEqual(run({ ...input, promo: { rate: "20", duration: days(37) } }).rows, plan.rows);
        assert.equal(plan.rows.reduce((s, r) => s + r.days, 0), plan.days);
        assert.equal(plan.rows.reduce((s, r) => s + r.interestCents, 0n), plan.interestCents);
        assert.equal(plan.rows.reduce((s, r) => s + r.creditCents, 0n), plan.creditedInterestCents);
        assert.equal(plan.balanceCents, plan.principalCents + plan.creditedInterestCents);
        assert.equal(plan.totalCents, plan.balanceCents + plan.accruedCents);
        assert.equal(plan.totalCents, plan.principalCents + plan.interestCents);
        assert.equal(plan.rows.at(-1).toIso, plan.endIso);
      }
    }
  }
});

test("the complete result is independent of host time zone across DST transitions", () => {
  const scenario = () => run({ startIso: "2027-03-27", duration: months(8), credit: "monthly",
    promo: { rate: "4", duration: days(220) } });
  const saved = process.env.TZ;
  try {
    process.env.TZ = "UTC";
    const utc = scenario();
    for (const zone of ["Europe/Berlin", "America/Los_Angeles", "Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      process.env.TZ = zone;
      assert.deepEqual(scenario(), utc);
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});

test("rejects invalid dates, deposit units, rates, credit periods and promotions", () => {
  assert.throws(() => calculateSavings(null), RangeError);
  for (const invalid of [
    { amountCents: -1n }, { amountCents: 1000 }, { amountCents: 10000000001n },
    { startIso: "2027-02-29" }, { startIso: "1900-02-29" }, { startIso: "2027-04-31" },
    { startIso: "1899-12-31" }, { startIso: "2101-01-01" }, { startIso: "01.01.2027" }, { startIso: null },
    { duration: months(0) }, { duration: months(121) }, { duration: days(3651) }, { duration: days(1.5) },
    { duration: { n: 1, unit: "weeks" } }, { credit: "weekly" }, { credit: "toString" },
    { rate: "-1" }, { rate: "20.001" }, { rate: "2.1234" }, { rate: 3 }, { rate: "3,5" },
    { promo: false }, { promo: { rate: "3", duration: days(0) } }, { promo: { rate: "21", duration: days(10) } },
  ]) assert.throws(() => run(invalid), RangeError);
});
