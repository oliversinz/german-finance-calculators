import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateFixedDeposit } from "@oliversinz/german-finance-calculators";

const modes = ["maturity", "payout", "compound"];
const run = overrides => calculateFixedDeposit({ amountCents: 1000000n, rate: "3", months: 24, mode: "maturity", ...overrides });

test("one interest year is twelve months and no payment precedes it", () => {
  for (const mode of modes) {
    for (const months of [1, 6, 11, 12]) {
      const plan = run({ mode, months });
      assert.equal(plan.rows.length, 1);
      assert.equal(plan.interestCents, 2500n * BigInt(months));
      assert.equal(plan.paidBeforeCents, 0n);
      assert.equal(plan.capitalizedCents, 0n);
      assert.equal(plan.maturityCents, 1000000n + plan.interestCents);
    }
  }
});

test("a partial last year earns simple interest on the balance after month twelve", () => {
  // At 3%, EUR 10,000 earns EUR 25 per month. EUR 10,300 earns EUR 25.75.
  for (const months of [13, 18, 24]) {
    const tail = BigInt(months - 12);
    const maturity = run({ months });
    const payout = run({ months, mode: "payout" });
    const compound = run({ months, mode: "compound" });
    assert.equal(maturity.interestCents, 30000n + tail * 2500n);
    assert.equal(maturity.maturityCents, maturity.totalCents);
    assert.equal(payout.paidBeforeCents, 30000n);
    assert.equal(payout.maturityCents, 1000000n + tail * 2500n);
    assert.equal(payout.totalCents, maturity.totalCents);
    assert.equal(compound.maturityInterestCents, tail * 2575n);
    assert.equal(compound.maturityCents, 1030000n + tail * 2575n);
    assert.deepEqual(compound.rows, [
      { fromMonth: 1, toMonth: 12, interestCents: 30000n, capitalizedCents: 30000n,
        paidCents: 0n, accruedCents: 0n, balanceCents: 1030000n },
      { fromMonth: 13, toMonth: months, interestCents: tail * 2575n, capitalizedCents: 0n,
        paidCents: 0n, accruedCents: 0n, balanceCents: 1030000n },
    ]);
  }
});

test("the maturity payment settles a full final year exactly once", () => {
  const payout = run({ mode: "payout", months: 36 });
  assert.deepEqual(payout.rows.map(r => r.paidCents), [30000n, 30000n, 0n]);
  assert.equal(payout.maturityCents, 1030000n);
  const compound = run({ mode: "compound", months: 36 });
  assert.deepEqual(compound.rows.map(r => r.capitalizedCents), [30000n, 30900n, 0n]);
  assert.equal(compound.maturityCents, 1092727n);
});

test("a half cent a year rounds once at maturity or at each annual booking", () => {
  const input = { amountCents: 100n, rate: "0.5" };
  const plan = run(input);
  assert.deepEqual(plan.rows.map(r => r.accruedCents), [1n, 1n]);
  assert.deepEqual(plan.rows.map(r => r.interestCents), [1n, 0n]);
  assert.equal(plan.interestCents, 1n);
  assert.equal(run({ ...input, mode: "payout" }).interestCents, 2n);
  assert.equal(run({ ...input, mode: "compound" }).interestCents, 2n);
});

test("all terms reconcile and follow the rational closed forms within booking rounding", () => {
  // Rate in thousandths of a percent. Keep the unrounded comparison in integers.
  const scale = 100000n;
  for (const [amountCents, rate, units] of [
    [0n, "3", 3000n], [777n, "0", 0n], [1234567n, "2.875", 2875n],
    [99999n, "3.333", 3333n], [10000000000n, "20", 20000n],
  ]) {
    for (let months = 1; months <= 120; months++) {
      const n = BigInt(Math.floor(months / 12));
      const q = BigInt(months % 12);
      const simpleNumerator = amountCents * units * BigInt(months);
      const growth = (scale + units) ** n;
      const numerator = amountCents * growth * (12n * scale + units * q);
      const denominator = scale ** n * 12n * scale;
      for (const mode of modes) {
        const plan = run({ amountCents, rate, months, mode });
        const { rows } = plan;
        const sum = key => rows.reduce((total, row) => total + row[key], 0n);
        assert.equal(sum("interestCents"), plan.interestCents);
        assert.equal(sum("paidCents"), plan.paidBeforeCents);
        assert.equal(sum("capitalizedCents"), plan.capitalizedCents);
        assert.equal(plan.totalCents, plan.maturityCents + plan.paidBeforeCents);
        assert.equal(plan.totalCents, amountCents + plan.interestCents);
        assert.equal(plan.maturityCents, rows.at(-1).balanceCents + plan.maturityInterestCents);
        assert.equal(rows.at(-1).paidCents + rows.at(-1).capitalizedCents, 0n);
        assert.equal(rows.length, Math.ceil(months / 12));
        rows.forEach((row, i) => {
          assert.equal(row.fromMonth, i * 12 + 1);
          assert.equal(row.toMonth, Math.min(months, (i + 1) * 12));
          if (mode !== "compound") assert.equal(row.balanceCents, amountCents);
        });
        if (mode === "compound") {
          // At most half a cent per booking, grown by subsequent interest.
          const error = plan.maturityCents * denominator - numerator;
          const bound = (n + 1n) * growth * 12n * scale;
          assert.ok(-bound <= 2n * error && 2n * error <= bound);
        } else {
          const error = plan.interestCents * 12n * scale - simpleNumerator;
          const bound = (mode === "maturity" ? 1n : BigInt(rows.length)) * 6n * scale;
          assert.ok(-bound < error && error <= bound);
        }
      }
    }
  }
  assert.equal(run({ mode: "compound", amountCents: 10000000000n, months: 120, rate: "20" }).maturityCents, 61917364224n);
});

test("rejects fractional months, unsupported modes, amounts and rates", () => {
  assert.throws(() => calculateFixedDeposit(undefined), RangeError);
  for (const invalid of [
    { amountCents: -1n }, { amountCents: 1000 }, { amountCents: 10000000001n },
    { rate: "-1" }, { rate: "20.5" }, { rate: "2.1234" }, { rate: NaN }, { rate: "1e1" }, { rate: "" },
    { months: 0 }, { months: 121 }, { months: 1.5 }, { months: "12" }, { months: NaN },
    { mode: "annual" }, { mode: "toString" }, { mode: undefined },
  ]) assert.throws(() => run(invalid), RangeError);
});
