# German Finance Calculators

Version 0.1.0 provides four pure TypeScript functions for compound growth,
savings interest, fixed-deposit interest and standard fixed-term loans.
Each returns totals and a detailed schedule in EUR or cents. The package
makes no network requests and has no runtime dependencies.

The models use different interest and booking conventions. They exclude
fees, taxes, inflation and provider-specific terms. Results are hypothetical.

| Root export | Money | Annual rate | Result interval |
| --- | --- | --- | --- |
| `calculateCompoundInterest` | `number` EUR | Effective, `number` | Year |
| `calculateSavings` | `bigint` cents | Nominal, decimal string | Calendar month |
| `calculateFixedDeposit` | `bigint` cents | Nominal, decimal string | Investment year |
| `calculateLoan` | Safe integer `number` cents | Nominal, `number` | Loan month |

## Installation

This package is ESM only. Use Node.js 22+ or a modern browser bundler
targeting ES2022 with BigInt support. Once v0.1.0 is published, install it
from npm with the following command.

```sh
npm install @oliversinz/german-finance-calculators@0.1.0
```

Save any example below as `example.mjs` and run `node example.mjs`.
You can also run the examples in a source checkout after building.

Rates are percentages, so 3 means 3% per year. Limits are inclusive.
Invalid inputs throw `RangeError`. The loan model also reports a rounding
failure for some valid inputs. All functions take one object. Input, result
and row types are available from the package root.

The German calculators linked below use related models and share a
maintainer with this library. A private pilot tested the package without
deploying it on those sites.

## Compound interest · Zinseszins

```js
import { calculateCompoundInterest } from "@oliversinz/german-finance-calculators";

const projection = calculateCompoundInterest({
  start: 10_000, monthly: 100, ratePct: 3, years: 5,
});
console.log(projection.endValue.toFixed(2)); // 18066.76
```

`start` is 0–10,000,000 EUR and `monthly` is 0–1,000,000 EUR. At least one
must be positive. `ratePct` is −20 to 20 and `years` is a whole number from
1 to 60. Amounts and rates accept finite numbers with no fixed decimal limit.
Projections retain JavaScript floating-point precision throughout. Round for
display only. Very small returns can disappear at that precision.

At time zero the starting balance is invested. Each month begins with a
contribution, including month one. The entire balance then grows by
`(1 + ratePct / 100) ** (1 / 12)`. Each entry in `rows` gives the elapsed
`year`, cumulative `contributions` including the start, closing `value`,
that year's `earned` amount and the comparison `simple`. Year zero precedes
the first contribution.

The comparison uses the same monthly growth within each year. At year end,
it sets that year's gain or loss aside at zero return and resets the invested
balance to cumulative contributions. The signed amounts set aside count
towards `simpleValue`, which can be negative after sustained losses.
`endValue` retains all earnings. `earnings` equals `endValue - contributions`
and `compoundEffect` equals `endValue - simpleValue`.

Try the [Zinseszinsrechner](https://zinsstand.de/rechner/zinseszins/) for a
year-by-year chart. The [Renditerechner](https://geldentscheid.de/rechner/rendite/)
uses the same forward calculation to solve for a rate. This package exports
only the forward projection.

## Savings · Tagesgeld

```js
import { calculateSavings } from "@oliversinz/german-finance-calculators";

const savings = calculateSavings({
  amountCents: 1_000_000n, startIso: "2027-01-01",
  duration: { n: 12, unit: "months" }, credit: "annually", rate: "2",
  promo: { rate: "4", duration: { n: 90, unit: "days" } },
});
console.log(savings.interestCents); // 24932n
```

**Both deposit models** take `amountCents` from `0n` to `10_000_000_000n`.
Every field ending in `Cents` is an integer `bigint` in EUR cents.
`principalCents` is the original deposit. Each `rate` is an unsigned decimal
string from `"0"` to `"20"` with up to three digits after an optional decimal
point. Calculations use integer millionths of a percentage point. Outputs
normalize rate strings, e.g. `"2.500"` becomes `"2.5"`. Bookings round half
up to cents. Native JSON cannot encode BigInt. To preserve exact cents,
use `JSON.stringify(savings, (_, v) => typeof v === "bigint" ? v.toString() : v)`
and restore known cent fields with `BigInt(text)`.

`startIso` is a real UTC calendar date in `YYYY-MM-DD` format from 1900
through 2100. Each `duration` pairs a whole `n` with a `unit`. Use 1–120
for `"months"` or 1–3650 for `"days"`. Count months from the original start
and clamp to the target month end. Interest includes the opening day and
excludes the observation date. One month from 2028-01-31 earns through
2028-02-28. `endIso` is the last included day. All date ranges in the
result are inclusive and `days` counts actual days.

With `promo` omitted or null, `rate` applies throughout. Otherwise
`promo.rate` applies until the promotion duration expires, then `rate`
applies. The switch leaves the credit schedule unchanged. `promoEndIso`
gives the last promotional day even beyond observation. `followReached`
indicates whether a follow-up day occurred. Both are null without a promotion.
`phases` lists the observed spans with `kind` (`constant`, `promo` or `follow`),
`rate`, `fromIso`, `toIso` and `days`.

Daily interest is credited balance × nominal rate / 100 / 365, including on
leap day. After the day's accrual, `credit` books interest at calendar month
ends (`monthly`), March, June, September and December ends (`quarterly`) or
December 31 (`annually`). Credits earn interest starting the next day.

- `balanceCents` includes `creditedInterestCents`. `accruedCents` reports the
  rounded uncredited remainder. Observation triggers no early payment.
  `interestCents` sums both kinds of interest. `totalCents` adds principal.
- `nextCreditIso` gives the next scheduled date if any unrounded interest
  remains, even if it rounds to zero. Otherwise it is null.
- Monthly `rows` give `fromIso`, `toIso`, `days`, successive `rates`, booked
  `creditCents`, closing `balanceCents` and `accruedCents`. Row `interestCents`
  is the change in `balanceCents + accruedCents` since the previous row end
  (initially the principal), so rows sum to total interest.

The [Tagesgeld-Zinsrechner](https://zinsstand.de/rechner/tagesgeld/) shows
how the credit interval affects interest during and after a promotion.

## Fixed deposit · Festgeld

```js
import { calculateFixedDeposit } from "@oliversinz/german-finance-calculators";

const fixed = calculateFixedDeposit({
  amountCents: 1_000_000n, rate: "3", months: 18, mode: "compound",
});
console.log(fixed.maturityCents); // 1045450n
```

The deposit units and rate limits above apply. `months` is 1–120 whole
months. A period of `k` months earns balance × nominal rate / 100 × k / 12.
Years start on investment anniversaries. There is no day count.

| `mode` | How interest is booked |
| --- | --- |
| `maturity` | Once at maturity on the original principal over the entire term |
| `payout` | Paid out after each full year before maturity and held at zero return |
| `compound` | Added to the balance after each full year before maturity |

The result includes `mode`, `months` and normalized `rate`. Each entry in
`rows` spans `fromMonth` through `toMonth` starting at 1. In maturity mode,
`accruedCents` is rounded cumulative interest and `interestCents` its change.
In the other modes, `accruedCents` is zero and each period's `interestCents`
rounds separately. Row `paidCents` and `capitalizedCents` count only bookings
before maturity. `balanceCents` is the interest-bearing balance after those
bookings, before any maturity payment.

The final full or partial year settles once. `maturityCents` returns the
principal, prior `capitalizedCents` and `maturityInterestCents` together.
`totalCents` adds earlier payouts (`paidBeforeCents`). Total `interestCents`
equals `totalCents - principalCents`.

Compare the three booking modes in the
[Festgeld-Zinsrechner](https://zinsstand.de/rechner/festgeld/).

## Instalment loan · Ratenkredit

```js
import { calculateLoan } from "@oliversinz/german-finance-calculators";

const loan = calculateLoan({
  principalCents: 1_000_000, annualRatePercent: 6, termMonths: 60,
});
if (loan.ok) {
  console.log(loan.schedule.regularPaymentCents, loan.schedule.finalPaymentCents);
  // 19333 19321
}
```

All `Cents` fields are safe integer numbers in EUR cents. `principalCents`
is 1–30,000,000,000, `termMonths` is 1–1200 whole months and
`annualRatePercent` is 0–100 with up to three decimal places. To allow for
floating-point representation, the distance from rate × 1000 to its nearest
integer must be less than 0.000001. That integer divided by 1,200,000 is
the monthly rate `i`. Each month has equal length.

The regular payment is principal × i / (1 − (1 + i)⁻ⁿ) for n months,
or principal / n at zero interest. The model rounds the exact fraction
half up using integer arithmetic, with BigInt for the interest-bearing
annuity. A calculated regular payment over 30,000,000,000 cents throws
`RangeError`.

On success, `ok` is true and `schedule` includes the three inputs,
`regularPaymentCents`, `finalPaymentCents`, `totalInterestCents`,
`totalPaidCents` and monthly `rows`. Row `month` 1 ends one month after
disbursement, when the first payment falls due. `interestCents` rounds
`openingBalanceCents × i` half up. The month-end `paymentCents` covers
interest first. The remaining `principalPaidCents` reduces the balance to
`closingBalanceCents`. The final payment clears it exactly.

The result is `{ ok: false, reason: "rounding" }` if rounding would prevent
principal reduction, repay the loan early or make the final payment exceed
twice the regular payment. This model excludes extra repayments, balloons
and statutory effective APR calculations.

The [Kreditrechner](https://finanzenkonkret.de/rechner/kreditrechner/) also
supports solving for the loan amount or term. Here you supply both and
calculate the payments.

## Verification

Run these checks in a source checkout with Node.js 22 or 24.

```sh
npm ci
npm run typecheck
npm test
npm pack --dry-run --json
```

`npm test` runs `npm run build` first, generating ESM and TypeScript
declarations in `dist/`. The standalone tests check yearly projections
against closed forms and per-payment sums, calendar boundaries and
promotions against hand calculations, fixed deposits against exact
fractions, and loan rows against an independent BigInt schedule. No
site checkout, provider data or credentials are needed.

## License

[MIT](LICENSE) · Copyright (c) 2026 Oliver Sinz
