import test from 'node:test';
import assert from 'node:assert/strict';
import { salaryEstimate, percentOf } from '../src/services/payrollDeductions.mjs';

const preview = options => salaryEstimate({ period: '2026-12', basic: 330000, ...options });

test('resident PAYE rounds after progressive tax and taxes cash allowances', () => {
  assert.deepEqual(preview(), {
    employee: 18150, employer: 42900, tierOne: 44550, tierTwo: 16500, nhis: 8250,
    taxable: 311850, marginal: 17.5, paye: 42534,
  });
  assert.equal(preview({ allowances: 20000 }).paye, 46034);
  assert.equal(percentOf(330000, 3), 9900);
});

test('Act 1178 thresholds in pesewas and marginal rates', () => {
  for (const [chargeable, paye, marginal] of [
    [58800, 0, 0], [66800, 400, 5], [76800, 1400, 10], [366800, 52150, 17.5],
    [1966800, 452150, 25], [5000000, 1362110, 30], [5000100, 1362145, 35],
  ]) {
    const result = preview({ basic: 60000, allowances: chargeable - 56700 });
    assert.deepEqual([result.paye, result.marginal], [paye, marginal]);
  }
});

test('unverified periods, conflicting schedules and exceptional salaries require review', () => {
  for (const input of [{ period: '2026-08' }, { period: '2027-01' }, { basic: 58779 },
    { basic: 6900001 }, { schedule: { paye_bands: [] } }]) {
    assert.ok(preview(input).warning);
    assert.equal(preview(input).paye, undefined);
  }
});

test('SSNIT remittance follows the published 2026 minimum and maximum', () => {
  assert.equal(preview({ basic: 58780 }).tierOne, 7940);
  assert.equal(preview({ basic: 6900000 }).tierOne, 931500);
});
