import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateCompoundInterest as project } from "@oliversinz/german-finance-calculators";

function close(actual, expected, relative = 1e-12, absolute = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= Math.max(absolute, relative * Math.abs(expected)),
    `expected ${expected}, got ${actual}`);
}

// Annuity due. log1p/expm1 avoid cancellation near zero.
function savingsValue(monthly, rate, years) {
  const log = Math.log1p(rate) / 12;
  const n = years * 12;
  return log === 0 ? monthly * n : monthly * Math.exp(log) * Math.expm1(n * log) / Math.expm1(log);
}

// This independent check sums each contribution's first partial
// year and its subsequent simple interest, without resetting a running balance.
function referenceValue(start, monthly, rate, years) {
  let total = start * (1 + rate * years);
  for (let month = 1; month <= years * 12; month++) {
    const year = Math.ceil(month / 12);
    const first = (1 + rate) ** ((12 * year - month + 1) / 12);
    total += monthly * (first + rate * (years - year));
  }
  return total;
}

test("year zero precedes all contributions and a zero return preserves them", () => {
  const plan = project({ start: 500, monthly: 100, ratePct: 0, years: 10 });
  assert.equal(plan.endValue, 12500);
  assert.equal(plan.earnings, 0);
  assert.equal(plan.compoundEffect, 0);
  for (let year = 0; year <= 10; year++) {
    const value = 500 + 1200 * year;
    assert.deepEqual(plan.rows[year], { year, value, contributions: value, earned: 0, simple: value });
  }
});

test("effective annual growth and twelve start-of-month payments", () => {
  close(project({ start: 10000, monthly: 0, ratePct: 3, years: 1 }).endValue, 10300);
  close(project({ start: 10000, monthly: 0, ratePct: 5, years: 10 }).endValue, 16288.946267774421);
  const one = project({ start: 0, monthly: 100, ratePct: 7.25, years: 1 });
  let expected = 0;
  for (let months = 1; months <= 12; months++) expected += 100 * 1.0725 ** (months / 12);
  close(one.endValue, expected);
  close(one.compoundEffect, 0);
});

test("every year matches closed forms for both paths and reconciles with the totals", () => {
  for (const [start, monthly] of [[10000, 0], [0, 250], [2000, 150], [1234.56, 78.9]]) {
    for (const ratePct of [-20, -8, -3.5, 0, 0.5, 5, 7.25, 20]) {
      const rate = ratePct / 100;
      const plan = project({ start, monthly, ratePct, years: 60 });
      assert.equal(plan.rows.length, 61);
      let sum = 0;
      for (const [year, row] of plan.rows.entries()) {
        assert.equal(row.year, year);
        close(row.contributions, start + monthly * 12 * year);
        close(row.value, start * (1 + rate) ** year + savingsValue(monthly, rate, year));
        close(row.simple, referenceValue(start, monthly, rate, year), 1e-11, 1e-6);
        sum += row.earned;
        if (year === 0) continue;
        const prev = plan.rows[year - 1];
        close(row.earned, row.value - prev.value - 12 * monthly, 1e-12, 1e-8);
        const gap = row.value - row.simple;
        close(gap, prev.value - prev.simple + rate * (prev.value - prev.contributions), 1e-11, 1e-6);
        assert.ok(gap >= -1e-9);
      }
      const last = plan.rows.at(-1);
      assert.equal(last.value, plan.endValue);
      assert.equal(last.simple, plan.simpleValue);
      assert.equal(last.contributions, plan.contributions);
      close(sum, plan.earnings, 1e-12, 1e-8);
      assert.equal(plan.earnings, plan.endValue - plan.contributions);
      assert.equal(plan.compoundEffect, plan.endValue - plan.simpleValue);
    }
  }
});

test("near-zero returns retain their sign and sub-cent precision", () => {
  for (const ratePct of [1e-9, 1e-4, -1e-4, -1e-9]) {
    const plan = project({ start: 1234.56, monthly: 78.9, ratePct, years: 7 });
    close(plan.endValue, 1234.56 * (1 + ratePct / 100) ** 7 + savingsValue(78.9, ratePct / 100, 7));
    assert.equal(Math.sign(plan.earnings), Math.sign(ratePct));
    assert.ok(Math.abs(plan.compoundEffect) < 1e-6);
  }
});

test("yearly reference rows and inclusive extremes", () => {
  const plan = project({ start: 10000, monthly: 100, ratePct: 3, years: 5 });
  const expected = [
    [0, 10000, 10000, 0, 10000],
    [1, 11200, 11519.411940692891, 319.4119406928912, 11519.411940692891],
    [2, 12400, 13084.40623960657, 364.994298913678, 13074.82388138578],
    [3, 13600, 14696.350367487654, 411.94412788108457, 14666.23582207867],
    [4, 14800, 16356.652819205177, 460.3024517175236, 16293.647762771565],
    [5, 16000, 18066.764344474228, 510.1115252690506, 17957.05970346446],
  ];
  assert.equal(plan.rows.length, expected.length);
  plan.rows.forEach(({ year, contributions, value, earned, simple }, i) => {
    [year, contributions, value, earned, simple].forEach((n, j) => close(n, expected[i][j]));
  });
  const high = project({ start: 10000000, monthly: 1000000, ratePct: 20, years: 60 });
  close(high.endValue, 4300322192123.1035);
  const low = project({ start: 10000, monthly: 100, ratePct: -20, years: 60 });
  close(low.endValue, 5327.866261211027);
  close(low.simpleValue, -470865.6907858894);
  assert.ok(low.earnings < 0 && low.compoundEffect > 0);
});

test("rejects empty funding, coercion, non-finite numbers and invalid ranges", () => {
  assert.throws(() => project(null), RangeError);
  for (const invalid of [
    { start: 0, monthly: 0 }, { start: -1 }, { start: 10000001 }, { start: NaN },
    { monthly: -0.01 }, { monthly: 1000000.01 }, { monthly: Infinity },
    { ratePct: -20.01 }, { ratePct: 20.5 }, { ratePct: "5" }, { ratePct: undefined },
    { years: 0 }, { years: 61 }, { years: 2.5 }, { years: null },
  ]) {
    assert.throws(() => project({ start: 1, monthly: 1, ratePct: 5, years: 10, ...invalid }), RangeError);
  }
});
