// Monthly resident employment, Act 1178. Widths are pesewas, rates are percentages.
const act1178 = [[58800, 0], [8000, 5], [10000, 10], [290000, 17.5],
  [1600000, 25], [3033200, 30], [null, 35]].map(([width, rate]) => ({ width, rate }));

export const tierLabel = 'Tier 3 pension';
export const isTierThree = ({ label }) => /^tier\s*(3|three)(\s+pension)?$/i.test(label.trim());

export function percentOf(amount, percent) {
  return Math.round(amount * Math.round(Number(percent) * 100) / 10000);
}

export function salaryEstimate({ period, basic, allowances = 0, schedule, policy }) {
  if (!basic) return { warning: 'Enter a basic salary to preview monthly deductions.' };
  const year = Number(period.slice(0, 4));
  const limits = year === 2026 ? { minimum: 58780, maximum: 6900000, year }
    : policy?.saved_rules?.pension_limits;
  if (limits?.year !== year || !(limits.minimum > 0 && limits.maximum >= limits.minimum))
    return { warning: 'Finance must confirm the pension limits for this year.' };
  if (basic < limits.minimum || basic > limits.maximum)
    return { warning: 'Basic salary falls outside the approved pension range. Ask Finance to review it.', limits };
  const current = period >= '2026-09' && year === 2026;
  const bands = schedule ? schedule.paye_bands : current ? act1178 : null;
  if (!Array.isArray(bands) || !bands.length || schedule && (
    schedule.effective_from > period + '-01' || Number(schedule.employee_ssnit_percent) !== 5.5 ||
    schedule.scope !== 'resident_monthly_regular_employment') ||
    bands.some(({width, rate}, i) => (i === bands.length - 1 ? width !== null : !Number.isSafeInteger(width) || width <= 0)
      || rate == null || !Number.isInteger(Number(rate) * 100) || rate < 0 || rate > 100) ||
    current && (bands.length !== act1178.length || bands.some((b, i) =>
      b.width !== act1178[i].width || Number(b.rate) !== act1178[i].rate)))
    return { warning: 'Finance must verify the monthly PAYE schedule for this period.' };

  const employee = percentOf(basic, 5.5);
  const taxable = basic + allowances - employee;
  let remaining = taxable, tax = 0, marginal = 0;
  for (const {width, rate} of bands) {
    if (!remaining) break;
    const portion = Math.min(remaining, width ?? remaining);
    marginal = Number(rate);
    tax += portion * Math.round(marginal * 100);
    remaining -= portion;
  }
  return { employee, taxable, marginal, paye: Math.round(tax / 10000),
    employer: percentOf(basic, 13), tierOne: Math.max(year === 2026 ? 7940 : 0, percentOf(basic, 13.5)),
    tierTwo: percentOf(basic, 5), nhis: percentOf(basic, 2.5) };
}
