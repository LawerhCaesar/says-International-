import { requiresPayrollReturn } from './payrollRosterReview.mjs';
import { request, getAuthUser } from './api.js';

export const canReadOwnSlip = role => ['teacher', 'class_teacher', 'subject_teacher'].includes(role);
export const states = ['draft', 'submitted', 'returned', 'approved', 'partially_paid', 'paid'];
export const released = ['approved', 'partially_paid', 'paid'];
export const actions = {
  policy: ['open', 'draft', 'returned'],
  prepare: ['open', 'draft', 'returned'],
  submit: ['draft'],
  approve: ['submitted'],
  return: ['submitted'],
  payment: ['approved', 'partially_paid'],
};
export function permitted(role, action, status) {
  return (
    ['accountant', 'head_admin'].includes(role) &&
    (!['approve', 'return', 'policy'].includes(action) || role === 'head_admin') &&
    (actions[action]?.includes(status) ||
      (action === 'profile' && ['open', 'draft', 'returned'].includes(status)))
  );
}
export function pesewas(input) {
  const value = String(input).trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value))
    throw new Error('Enter a non-negative amount with up to two decimal places.');
  const [whole, part = ''] = value.split('.');
  return Number(whole) * 100 + Number(part.padEnd(2, '0'));
}
export const money = (value) =>
  new Intl.NumberFormat('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100);
const id = (value) => typeof value === 'string' && !!value.trim();
const amount = (n) => Number.isSafeInteger(n) && n >= 0;
function ensure(condition) {
  if (!condition) throw new Error('Incomplete or inconsistent payroll response. Refresh before continuing.');
}
function list(rows, field) {
  ensure(
    Array.isArray(rows) &&
      rows.every((r) => id(r?.[field])) &&
      new Set(rows.map((r) => r[field])).size === rows.length,
  );
}
function validateItems(rows) {
  list(rows, 'label');
  ensure(rows.every((r) => amount(r.amount)));
}
const validMethod = (value) => ['bank', 'cash', 'mobile_money'].includes(value);
const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0);
export function validateLine(row) {
  ensure(
    id(row?.staff_id) &&
      id(row.name) &&
      id(row.staff_code) &&
      validMethod(row.method) &&
      amount(row.basic) &&
      amount(row.gross) &&
      amount(row.net) &&
      amount(row.deductions_total),
  );
  validateItems(row.allowances);
  validateItems(row.deductions);
  ensure(
    row.basic + sum(row.allowances) === row.gross &&
      sum(row.deductions) === row.deductions_total &&
      row.gross - row.deductions_total === row.net,
  );
  ensure(
    row.payment === null ||
      (id(row.payment?.reference) &&
        row.payment.method === row.method &&
        /^\d{4}-\d{2}-\d{2}$/.test(row.payment.date)),
  );
}
export function totals(rows) {
  return rows.reduce(
    (t, r) => ({
      gross: t.gross + r.gross,
      deductions_total: t.deductions_total + r.deductions_total,
      net: t.net + r.net,
      paid: t.paid + (r.paid ?? (r.payment ? r.net : 0)),
    }),
    { gross: 0, deductions_total: 0, net: 0, paid: 0 },
  );
}
export function validateWorkspace(data, period) {
  ensure(
    data?.period === period &&
      data.complete === true &&
      id(data.version) &&
      Array.isArray(data.history) &&
      data.history.every((e) => id(e?.at) && id(e.actor) && id(e.action)),
  );
  list(data.staff, 'staff_id');
  for (const s of data.staff) {
    ensure(id(s.name) && id(s.staff_code) && typeof s.eligible === 'boolean');
    if (s.profile === null) continue;
    const p = s.profile;
    ensure(
      amount(p?.basic) &&
        p.basic > 0 &&
        validMethod(p.method) &&
        (p.method === 'cash' || id(p.destination_masked)),
    );
    validateItems(p.allowances);
    validateItems(p.deductions);
  }
  const run = data.run;
  if (run === null) return data;
  ensure(
    id(run?.id) &&
      states.includes(run.status) &&
      typeof run.stale === 'boolean' &&
      (!run.stale || run.status === 'draft'),
  );
  list(run.lines, 'staff_id');
  ensure(run.lines.length > 0);
  run.lines.forEach(validateLine);
  for (const line of run.lines) {
    ensure((line.method === 'cash' || id(line.destination_masked)) && line.paid === undefined);
  }
  const paid = run.lines.filter((r) => r.payment).length;
  ensure(
    run.status === 'paid'
      ? paid === run.lines.length
      : run.status === 'partially_paid'
        ? paid > 0 && paid < run.lines.length
        : paid === 0,
  );
  requiresPayrollReturn(data);
  return data;
}
const root = '/payroll';

export function payrollError(error) {
  if (error.status === 401) return 'Sign in again to access payroll.';
  const detail = error.payload?.detail ?? error.payload?.message;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (typeof detail?.message === 'string') return detail.message;
  if (Array.isArray(detail) && detail.length) {
    return detail.map(item => {
      const path = (item?.loc || []).filter(key => key !== 'body').join(' → ');
      return [path, item?.msg || 'Invalid value'].filter(Boolean).join(' — ');
    }).join(' • ');
  }
  return error.message || 'The payroll request could not be confirmed.';
}

export async function policyChoices(period) {
  const actor = getAuthUser();
  if (!actor?.id || actor.role !== 'head_admin') throw new Error('Head Admin access required.');
  const [accounts, settings, providers] = await Promise.all(
    ['/finance/accounting/accounts', '/finance/accounting/tax-settings', '/finance/service-providers']
      .map(path => request(path)),
  );
  const current = getAuthUser();
  ensure(current?.id === actor.id && current.role === actor.role);
  ensure(!accounts.next_cursor && !settings.next_cursor);
  list(accounts.items, 'id');
  list(settings.items, 'id');
  list(providers, 'id');
  const [year, month] = period.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return {
    accounts: accounts.items.filter(a => a.status === 'active'),
    rates: settings.items.filter(r => r.status === 'active' && r.effective_from <= period + '-01' &&
      (!r.effective_to || r.effective_to >= last)),
    providers: providers.filter(p => p.is_active === true).map(({ id, name }) => ({id, name})),
  };
}

export async function readPayroll(period, view) {
  const self = view === 'self',
    annual = view === 'annual';
  const account = getAuthUser();
  if (!account?.id || !(self ? canReadOwnSlip(account.role) : ['head_admin','accountant'].includes(account.role)))
    throw new Error('Payroll access is restricted.');
  ensure(/^\d{4}-(0[1-9]|1[0-2])$/.test(period));
  const path = self
    ? '/me/payslips/' + period
    : annual
      ? '/reports/' + period.slice(0, 4)
      : '/periods/' + period;
  const data = await request(root + path, { cache: 'no-store' });
  const current = getAuthUser();
  ensure(account.id === current?.id && account.role === current.role);
  if (self) {
    ensure(data.period === period && id(data.user_id) && data.user_id === current.id);
    if (data.payslip !== null) {
      validateLine(data.payslip);
      ensure(data.payslip.payment !== null &&
        (data.payslip.user_id == null || data.payslip.user_id === current.id) &&
        (data.payslip.period == null || data.payslip.period === period));
    }
  } else if (annual) {
    ensure(data.year === period.slice(0, 4) && data.complete === true);
    list(data.months, 'period');
    for (const r of data.months)
      ensure(
        r.period.startsWith(data.year + '-') &&
          /^\d{4}-(0[1-9]|1[0-2])$/.test(r.period) &&
          released.includes(r.status) &&
          [r.gross, r.deductions_total, r.net, r.paid].every(amount) &&
          r.gross - r.deductions_total === r.net &&
          r.paid <= r.net,
      );
  } else validateWorkspace(data, period);
  return data;
}
// Compare the saved terms by label because the server may reorder components.
export function confirmedSalary(workspace, receipt, fields) {
  const employee = workspace.staff.find(row => row.staff_id === fields.staff_id);
  const profile = employee?.profile;
  const matches = (saved, entered) => saved.length === entered.length &&
    saved.every(item => entered.some(row => row.label === item.label && row.amount === item.amount));
  if (workspace.version !== receipt.version || !profile || profile.basic !== fields.basic ||
      profile.method !== fields.method || !matches(profile.allowances, fields.allowances) ||
      !matches(profile.deductions, fields.deductions))
    throw new Error('The refreshed payroll does not match the submitted salary terms.');
  return employee;
}

export async function writePayroll(workspace, action, fields = {}) {
  const user = getAuthUser(),
    { period, version, run } = workspace;
  if (!user?.id || !permitted(user.role, action, run?.status || 'open') || (action === 'submit' && run.stale))
    throw new Error('This payroll action is unavailable.');
  if (action === 'approve' && requiresPayrollReturn(workspace))
    throw new Error('Eligible staff have changed since submission. A Head Admin must return this run for correction.');
  if (action === 'return' && (typeof fields.reason !== 'string' || !fields.reason.trim()))
    throw new Error('Enter a reason for return.');
  const body = JSON.stringify({ ...fields, version, run_id: run?.id ?? null });
  const policy = action === 'policy';
  const path = policy ? root + '/policies/' + period : root + '/periods/' + period + '/' + action;
  const bytes = new TextEncoder().encode(JSON.stringify([user.id, path, body]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  if (user.id !== getAuthUser()?.id || user.role !== getAuthUser()?.role)
    throw new Error('Account changed. Refresh payroll.');
  const response = await request(path, {
    method: policy ? 'PUT' : 'POST',
    headers: { 'Idempotency-Key': 'payroll-' + key },
    body,
  });
  ensure(
    response.action === action && (!policy || id(response.policy_id)) &&
      response.period === period &&
      id(response.version) &&
      response.version !== version,
  );
  return response;
}
