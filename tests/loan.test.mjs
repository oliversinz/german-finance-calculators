import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateLoan } from "@oliversinz/german-finance-calculators";

const loan = (principalCents, annualRatePercent, termMonths) =>
  calculateLoan({ principalCents, annualRatePercent, termMonths });

// Use the remainder to decide a half-cent tie independently of the implementation.
const unit = 1200000n;
function halfUp(n, d) {
  return Number(n / d + (2n * (n % d) >= d ? 1n : 0n));
}

function exactPayment(principal, units, months) {
  const n = BigInt(months);
  if (units === 0n) return halfUp(BigInt(principal), n);
  const growth = (unit + units) ** n;
  return halfUp(BigInt(principal) * units * growth, unit * (growth - unit ** n));
}

// An independent check carries debt forward in half cents with no annuity formula.
function remainingDebt(principal, units, months, twicePayment) {
  let debt = 2n * BigInt(principal);
  let scale = 1n;
  for (let month = 1; month <= months; month++) {
    scale *= unit;
    debt = debt * (unit + units) - BigInt(twicePayment) * scale;
  }
  return debt;
}

test("exact fractions locate ties and payments less than a millionth of a cent either side", () => {
  // Principal, annual percent, term, payment calculated with Python Fraction.
  for (const [principal, rate, months, payment] of [
    [10050, 12, 2, 5101], [30150, 12, 2, 15302], [40100, 6, 2, 20201], [62625, 4.8, 2, 31501],
    [17196, 18, 5, 3595], [28660, 18, 5, 5992], [36090, 6, 3, 12150],
    [24460, 9.9, 60, 519], [51917, 4.99, 60, 980], [27842, 7.5, 12, 2416],
    [30149, 12, 2, 15301], [30151, 12, 2, 15302], [101, 0, 2, 51],
  ]) {
    const units = BigInt(Math.round(rate * 1000));
    assert.equal(exactPayment(principal, units, months), payment);
    assert.ok(remainingDebt(principal, units, months, 2 * payment - 1) >= 0n);
    assert.ok(remainingDebt(principal, units, months, 2 * payment + 1) < 0n);
    assert.equal(loan(principal, rate, months).schedule.regularPaymentCents, payment);
  }
});

test("the annuity and both monthly interest amounts hit exact half-cent ties", () => {
  // 15,301.5 cents per payment. Interest on 30,150 and 15,150 at 1% monthly.
  assert.deepEqual(loan(30150, 12, 2).schedule.rows, [
    { month: 1, openingBalanceCents: 30150, interestCents: 302, paymentCents: 15302,
      principalPaidCents: 15000, closingBalanceCents: 15150 },
    { month: 2, openingBalanceCents: 15150, interestCents: 152, paymentCents: 15302,
      principalPaidCents: 15150, closingBalanceCents: 0 },
  ]);
  assert.equal(loan(99, 6, 1).schedule.totalInterestCents, 0);
  assert.equal(loan(100, 6, 1).schedule.totalInterestCents, 1);
});

test("the last payment settles the exact balance in either rounding direction", () => {
  assert.deepEqual(loan(100000, 0, 3).schedule.rows.map(r => r.paymentCents), [33333, 33333, 33334]);
  // Reference loans calculated with Python Fraction.
  for (const [principal, rate, months, regular, final, interest] of [
    [1000000, 6, 60, 19333, 19321, 159968], [2000000, 6.25, 84, 29457, 29498, 474429],
    [500000, 0, 36, 13889, 13885, 0], [500000, 0.001, 36, 13889, 13885, 0],
    [10000000, 5, 120, 106066, 105993, 2727847], [1500000, 19.64, 12, 138693, 138697, 164320],
    [20000000, 6, 360, 119910, 120014, 23167704], [2500050, 4.99, 96, 31639, 31581, 537236],
    [10000, 12, 3, 3400, 3401, 201], [100000, 7.5, 1, 100625, 100625, 625],
  ]) {
    const s = loan(principal, rate, months).schedule;
    assert.equal(s.regularPaymentCents, regular);
    assert.equal(s.finalPaymentCents, final);
    assert.equal(s.totalInterestCents, interest);
    assert.equal(s.totalPaidCents, principal + interest);
  }
});

test("every row and both totals reconcile with an independent BigInt schedule", () => {
  for (const principal of [10000, 54321, 100000, 250050, 1000000, 3333333, 10000000, 100000000]) {
    for (const rate of [0, 0.001, 0.75, 2.5, 4.99, 6, 7.125, 9.9, 14.5, 19.64, 25]) {
      for (const months of [1, 2, 3, 6, 12, 13, 24, 36, 60, 84, 120, 180, 240]) {
        const units = BigInt(Math.round(rate * 1000));
        const payment = exactPayment(principal, units, months);
        const result = loan(principal, rate, months);
        let balance = principal;
        let interestTotal = 0;
        const rows = [];
        for (let month = 1; month <= months; month++) {
          const interest = halfUp(BigInt(balance) * units, unit);
          const paid = month === months ? balance + interest : payment;
          if (paid <= interest || paid > 2 * payment || (month < months && paid >= balance + interest)) break;
          const repaid = paid - interest;
          rows.push({ month, openingBalanceCents: balance, interestCents: interest, paymentCents: paid,
            principalPaidCents: repaid, closingBalanceCents: balance - repaid });
          balance -= repaid;
          interestTotal += interest;
        }
        if (rows.length !== months) {
          assert.deepEqual(result, { ok: false, reason: "rounding" });
          continue;
        }
        assert.equal(result.ok, true);
        const s = result.schedule;
        assert.deepEqual(s.rows, rows);
        assert.equal(s.rows.at(-1).closingBalanceCents, 0);
        assert.equal(s.rows.reduce((sum, r) => sum + r.principalPaidCents, 0), principal);
        assert.equal(s.rows.reduce((sum, r) => sum + r.paymentCents, 0), s.totalPaidCents);
        assert.equal(s.totalInterestCents, interestTotal);
        assert.equal(s.totalPaidCents, principal + interestTotal);
        assert.equal(s.regularPaymentCents, payment);
        assert.equal(s.finalPaymentCents, rows.at(-1).paymentCents);
      }
    }
  }
});

test("rounding failures report no schedule and valid bounds stay exact", () => {
  for (const args of [[10000, 25, 240], [100, 0, 240], [10000, 0, 240], [30000000000, 100, 1200]]) {
    assert.deepEqual(loan(...args), { ok: false, reason: "rounding" });
  }
  assert.equal(loan(30000000000, 100, 120).schedule.rows[0].interestCents, 2500000000);
  assert.equal(loan(30000000000, 0, 1200).schedule.rows.length, 1200);
  assert.equal(loan(1, 0, 1).schedule.finalPaymentCents, 1);
});

test("rejects amounts, rates, terms and options outside the standard loan domain", () => {
  assert.throws(() => calculateLoan(null), RangeError);
  for (const principal of [0, -1, 0.5, 100n, NaN, Infinity, 30000000001]) {
    assert.throws(() => loan(principal, 6, 60), RangeError);
  }
  for (const rate of [-0.001, 100.001, NaN, Infinity, 6.1234, "6", 6n]) {
    assert.throws(() => loan(100000, rate, 60), RangeError);
  }
  for (const months of [0, -1, 1.5, "12", NaN, Infinity, 1201]) {
    assert.throws(() => loan(100000, 6, months), RangeError);
  }
  assert.throws(() => loan(30000000000, 100, 1), RangeError);
  for (const extra of [{ balloonCents: 1 }, { extraPayments: [] }]) {
    assert.throws(() => calculateLoan({ principalCents: 10000, annualRatePercent: 6, termMonths: 12, ...extra }), RangeError);
  }
});
