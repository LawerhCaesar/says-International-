import { salaryEstimate, percentOf, tierLabel, isTierThree } from '../../services/payrollDeductions.mjs';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Settings,
  Printer,
  RefreshCw,
  Wallet,
  Check,
  ArrowRight,
  Search,
  CircleAlert,
  Users,
  FileCheck2,
  Banknote,
  ReceiptText,
  ChartColumn,
  History,
  LayoutGrid,
  FileText,
  MinusCircle,
  CircleCheck,
} from 'lucide-react';
import { requiresPayrollReturn } from '../../services/payrollRosterReview.mjs';
import { getAuthUser, getAuthToken } from '../../services/api';
import {
  payrollError as formatError,
  canReadOwnSlip,
  confirmedSalary,
  money,
  pesewas,
  permitted,
  readPayroll,
  released,
  totals,
  writePayroll,
} from '../../services/payroll';
import SchoolPrintHeader from '../School/SchoolPrintHeader';
import PayrollPolicy from './PayrollPolicy';
import './Payroll.css';

const tabs = {
  overview: 'Overview',
  policy: 'Policy setup',
  setup: 'Salary setup',
  run: 'Prepare & review',
  approval: 'Approval',
  payment: 'Disbursements',
  slips: 'Employee payslips',
  report: 'Monthly report',
  annual: 'Annual report',
  history: 'History',
};
const icons = {
  overview: LayoutGrid,
  policy: Settings,
  setup: Users,
  run: FileCheck2,
  approval: CircleCheck,
  payment: Banknote,
  slips: ReceiptText,
  report: FileText,
  annual: ChartColumn,
  history: History,
};
const methods = { bank: 'Bank transfer', mobile_money: 'Mobile money', cash: 'Cash' };
const labels = {
  open: 'Not prepared',
  draft: 'Draft',
  submitted: 'Awaiting approval',
  returned: 'Returned',
  approved: 'Approved',
  partially_paid: 'Partly paid',
  paid: 'Paid',
};
const today = () => new Date().toISOString().slice(0, 10);
const monthTitle = (period) =>
  new Date(period + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const showItems = (items) => items.map((i) => i.label + ' ' + money(i.amount)).join(' · ') || '—';
function Printable({ children }) {
  return (
    <>
      <button className="pr-print" onClick={() => window.print()}>
        <Printer size={15} /> Print / Save PDF
      </button>
      <div className="pr-paper">{children}</div>
      {createPortal(
        <div className="pr-print-only">
          <SchoolPrintHeader />
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}

function Summary({ rows }) {
  const t = totals(rows);
  return (
    <div className="pr-summary">
      {[
        ['Gross pay', t.gross, Banknote],
        ['Deductions', t.deductions_total, MinusCircle],
        ['Net pay', t.net, Wallet],
        ['Recorded payments', t.paid, CircleCheck],
      ].map(([label, value, Icon]) => (
        <div key={label}>
          <span>
            <Icon size={16} />
            {label} · GHS
          </span>
          <strong>{money(value)}</strong>
        </div>
      ))}
    </div>
  );
}

function Register({ rows, annual = false }) {
  return (
    <div className="pr-scroll">
      <table>
        <thead>
          <tr>
            <th>{annual ? 'Month' : 'Employee'}</th>
            {!annual && (
              <>
                <th>Basic</th>
                <th>Allowances</th>
              </>
            )}
            <th>Gross</th>
            <th>Deductions</th>
            <th>Net pay</th>
            <th>Paid</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={annual ? r.period : r.staff_id}>
              <th>
                {annual ? monthTitle(r.period) : r.name}
                <small>{annual ? labels[r.status] : r.staff_code}</small>
              </th>
              {!annual && (
                <>
                  <td>{money(r.basic)}</td>
                  <td>{showItems(r.allowances)}</td>
                </>
              )}
              <td>{money(r.gross)}</td>
              <td>
                {money(r.deductions_total)}
                {!annual && <small>{showItems(r.deductions)}</small>}
              </td>
              <td>
                <b>{money(r.net)}</b>
              </td>
              <td>{money(annual ? r.paid : r.payment ? r.net : 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Slip({ row, period }) {
  if (!row) return <p>No paid payslip for this month.</p>;
  return (
    <Printable>
      <h2>Payslip · {monthTitle(period)}</h2>
      <p>
        {row.name} · {row.staff_code} · GHS
      </p>
      <table>
        <tbody>
          {[
            ['Basic salary', row.basic],
            ...row.allowances.map((i) => [i.label, i.amount]),
            ['Gross pay', row.gross],
            ...row.deductions.map((i) => ['Deduction · ' + i.label, i.amount]),
            ['Total deductions', row.deductions_total],
            ['Net pay', row.net],
          ].map(([label, value], i) => (
            <tr key={i}>
              <th>{label}</th>
              <td>{money(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Paid {row.payment.date} · {methods[row.payment.method]} · {row.payment.reference}
      </p>
    </Printable>
  );
}

function ChooseStaff({ rows, value, onChange }) {
  return (
    <label>
      Employee
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Select employee</option>
        {rows.map((s) => (
          <option key={s.staff_id} value={s.staff_id}>
            {s.name} · {s.staff_code}
            {s.profile === null ? ' · Salary not set' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
function asRows(items = []) {
  return items.map((item, key) => ({ ...item, key }));
}

function Items({ name, rows, setRows }) {
  const key = useRef(rows.length);
  return (
    <section>
      <h3>{name === 'allowances' ? 'Allowances' : 'Other deductions'}</h3>
      {rows.map((r) => (
        <div key={r.key} className="pr-grid">
          <label>
            Description
            <input name={name + '_label'} defaultValue={r.label} maxLength={70} required pattern=".*\S.*" />
          </label>
          <label>
            Amount (GHS)
            <input
              name={name + '_amount'}
              type="number"
              min="0.01"
              step="0.01"
              required
              defaultValue={r.amount / 100 || ''}
              onChange={e => {
                const amount = Math.round(e.target.valueAsNumber * 100) || 0;
                setRows(rows.map(x => x.key === r.key ? { ...x, amount } : x));
              }}
            />
          </label>
          <button type="button" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" onClick={() => setRows([...rows, { key: key.current++ }])}>
        + Add {name === 'allowances' ? 'allowance' : 'deduction'}
      </button>
    </section>
  );
}
function Salary({ person, period, save, rebuild, schedule, policy }) {
  const profile = person.profile;
  const existing = profile?.deductions || [];
  const savedTier = existing.find(isTierThree);
  const [basic, setBasic] = useState(profile?.basic || 0);
  const [allowances, setAllowances] = useState(() => asRows(profile?.allowances));
  const [others, setOthers] = useState(() => asRows(existing.filter(item => item !== savedTier)));
  const [tierEnabled, setTierEnabled] = useState(!!savedTier);
  const [rate, setRate] = useState(() => savedTier && profile.basic
    ? String(Number((savedTier.amount * 100 / profile.basic).toFixed(2))) : '');
  const [rateEdited, setRateEdited] = useState(false);
  const tier = !tierEnabled ? 0 : savedTier && !rateEdited && basic === profile.basic
    ? savedTier.amount : percentOf(basic, rate);
  const sum = rows => rows.reduce((total, row) => total + (row.amount || 0), 0);
  const extra = sum(allowances);
  const estimate = salaryEstimate({ basic, period, schedule, policy, allowances: extra });
  const total = estimate.employee + estimate.paye + tier + sum(others);
  const net = basic + extra - total;
  const amount = value => Number.isFinite(value) ? 'GHS ' + money(value) : '—';
  function recurringDeductions(rows) {
    if (tierEnabled) {
      if (rows.some(isTierThree)) throw new Error('Remove the duplicate Tier 3 entry from Other deductions.');
      if (!tier) throw new Error('Tier 3 must be at least GHS 0.01.');
      rows.push({ label: savedTier?.label || tierLabel, amount: tier });
    }
    return rows;
  }
  const [method, setMethod] = useState(profile?.method || 'bank');
  const [change, setChange] = useState(false);
  const replace = method !== 'cash' && (change || profile?.method !== method || !profile?.destination_masked);
  function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const items = (name) =>
      f
        .getAll(name + '_label')
        .map((label, i) => ({ label: label.trim(), amount: pesewas(f.getAll(name + '_amount')[i]) }));
    save('profile', () => ({
      staff_id: person.staff_id,
      basic: pesewas(f.get('basic')),
      method,
      allowances: items('allowances'),
      deductions: recurringDeductions(items('deductions')),
      reason: f.get('reason').trim() || (profile === null ? 'Initial salary setup' : ''),
      ...(replace
        ? { destination: { provider: f.get('provider').trim(), account: f.get('account').trim() } }
        : {}),
    }), rebuild);
  }
  return (
    <form onSubmit={submit} autoComplete="off">
      <p>
        Recurring terms from {monthTitle(period)}. Enter fixed amounts only. The server calculates PAYE and
        SSNIT.
      </p>
      <div className="pr-grid">
        <label>
          Basic salary (GHS)
          <input
            name="basic"
            type="number"
            required
            min="0.01"
            step="0.01"
            defaultValue={profile ? profile.basic / 100 : ''}
            onChange={e => setBasic(Math.round(e.target.valueAsNumber * 100) || 0)}
          />
        </label>
        <label>
          Payment method
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(methods).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      {method !== 'cash' && profile?.method === method && profile.destination_masked && (
        <label className="pr-check">
          <input type="checkbox" checked={change} onChange={(e) => setChange(e.target.checked)} />
          Replace {profile.destination_masked}
        </label>
      )}
      {replace && (
        <div className="pr-grid" key={method}>
          <label>
            Bank or network
            <input name="provider" required maxLength={80} />
          </label>
          <label>
            {method === 'bank' ? 'Account number' : 'Mobile number'}
            <input name="account" required maxLength={40} />
          </label>
        </div>
      )}
      <Items name="allowances" rows={allowances} setRows={setAllowances} />
      <section className="pr-deductions" aria-label="Deductions">
        <h3>Deductions</h3>
        <p>Full-month estimate for resident employees. Payroll applies the approved policy and any proration.</p>
        {estimate.warning && <p role="status">{estimate.warning} {estimate.limits &&
          <span>{amount(estimate.limits.minimum)} – {amount(estimate.limits.maximum)}</span>}</p>}
        <dl>
          <div><dt>Employee pension · 5.5% of basic</dt><dd>{amount(estimate.employee)}</dd></div>
          <div><dt>PAYE {estimate.marginal != null && `· ${estimate.marginal}% marginal rate`}
            {estimate.taxable > 0 && <small>Progressive tax on {amount(estimate.taxable)} including allowances
              after employee pension · {(100 * estimate.paye / estimate.taxable).toFixed(2)}% effective</small>}
          </dt><dd>{amount(estimate.paye)}</dd></div>
        </dl>
        <label className="pr-check">
          <input type="checkbox" checked={tierEnabled} onChange={e => setTierEnabled(e.target.checked)} />
          Tier 3 pension (optional)
        </label>
        {tierEnabled && <>
          <div className="pr-tier">
            <label>Tier 3 (% of basic)
              <input type="number" required min="0.01" max="100" step="0.01" value={rate}
                onChange={e => { setRateEdited(true); setRate(e.target.value); }} />
            </label>
            <strong>{amount(tier)}</strong>
          </div>
          <p>Saved as a fixed monthly amount under “{savedTier?.label || tierLabel}”. Finance must map this
            deduction first. Payroll deducts it after PAYE. If the scheme qualifies for tax relief, ask Finance
            to review it before processing.</p>
        </>}
        <dl className="pr-totals" aria-live="polite">
          <div><dt>Total employee deductions including other deductions</dt><dd>{amount(total)}</dd></div>
          <div><dt>Estimated take-home pay</dt><dd>{amount(net)}</dd></div>
        </dl>
        {net < 0 && <p role="alert">Employee deductions exceed gross pay.</p>}
        <h4>Mandatory pension contributions</h4>
        <p>The employer adds 13% to the employee’s 5.5%. The two tiers below share this fund and do not reduce take-home pay again.</p>
        <dl>
          <div><dt>Employer contribution · 13%</dt><dd>{amount(estimate.employer)}</dd></div>
          <div><dt>Tier 1 · SSNIT · 13.5%<small>Includes NHIS · 2.5% of basic · {amount(estimate.nhis)}</small>
            {estimate.tierOne > percentOf(basic, 13.5) && <small>SSNIT minimum applies. Finance must reconcile the difference.</small>}</dt>
            <dd>{amount(estimate.tierOne)}</dd></div>
          <div><dt>Tier 2 · Occupational pension · 5%</dt><dd>{amount(estimate.tierTwo)}</dd></div>
        </dl>
      </section>
      <Items name="deductions" rows={others} setRows={setOthers} />
      <label>
        {profile === null ? 'Reason (optional)' : 'Reason for change'}
        <input name="reason" required={profile !== null} maxLength={250}
          placeholder={profile === null ? 'Initial salary setup' : undefined}
          pattern={profile === null ? undefined : '.*\\S.*'} />
      </label>
      <button className="pr-primary">{rebuild ? 'Save salary terms and rebuild draft' : 'Save salary terms'}</button>
    </form>
  );
}

function Payments({ rows, save }) {
  const [selected, setSelected] = useState('');
  const pending = rows.filter((r) => !r.payment);
  const row = pending.find((r) => r.staff_id === selected);
  return (
    <>
      <p>Record a completed payment. This action does not send money.</p>
      {!!pending.length && <ChooseStaff rows={pending} value={selected} onChange={setSelected} />}
      {row && (
        <form
          key={selected}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save('payment', () => ({
              staff_id: selected,
              reference: f.get('reference').trim(),
              date: f.get('date'),
              method: row.method,
              amount: row.net,
            }));
          }}
        >
          <h3>
            {row.name} · GHS {money(row.net)}
          </h3>
          <p>
            {methods[row.method]} {row.destination_masked}
          </p>
          <div className="pr-grid">
            <label>
              Payment date
              <input type="date" max={today()} defaultValue={today()} name="date" required />
            </label>
            <label>
              Transaction or receipt reference
              <input required name="reference" pattern=".*\S.*" maxLength={100} />
            </label>
          </div>
          <label className="pr-check">
            <input type="checkbox" required />I verified the payment and reference.
          </label>
          <button className="pr-primary">Record payment</button>
        </form>
      )}
      <h3>Recorded payments</h3>
      {rows
        .filter((r) => r.payment)
        .map((r) => (
          <p key={r.staff_id}>
            {r.name} · GHS {money(r.net)} · {r.payment.date} · {r.payment.reference}
          </p>
        ))}
    </>
  );
}

function Overview({ run, eligible, missing, period, navigate }) {
  const status = run?.status || 'open';
  const ready = run && !run.stale;
  const rows = ready ? run.lines : [];
  const t = totals(rows);
  const paid = rows.filter((r) => r.payment).length;
  const step =
    missing.length && !released.includes(status) && status !== 'submitted'
      ? 0
      : { open: 1, returned: 1, draft: 1, submitted: 2, approved: 3, partially_paid: 3, paid: 4 }[status];
  const target = ['setup', 'run', 'approval', 'payment', 'report'][step];
  const action = [
    'Set up salaries',
    run ? 'Review draft' : 'Prepare payroll',
    'View approval',
    'View disbursements',
    'View monthly report',
  ][step];
  const staff = ready ? rows : eligible;
  const [query, setQuery] = useState('');
  const filtered = staff.filter((r) =>
    (r.name + ' ' + r.staff_code).toLowerCase().includes(query.toLowerCase().trim()),
  );
  const [limit, setLimit] = useState(8);
  const message = run?.stale
    ? 'Salary terms changed. Rebuild the draft.'
    : !eligible.length && !ready
      ? 'No eligible staff this month.'
      : step === 0
        ? missing.length + ' missing salary ' + (missing.length === 1 ? 'profile' : 'profiles')
        : status === 'returned'
          ? run.return_reason
          : !ready
            ? 'Salary profiles are ready for a draft.'
            : released.includes(status)
              ? rows.length === 1
                ? paid
                  ? 'Payment recorded for 1 employee.'
                  : '1 employee awaiting payment.'
                : paid + ' of ' + rows.length + ' employees paid'
              : rows.length + ' ' + (rows.length === 1 ? 'employee' : 'employees') + ' in this run';
  return (
    <>
      <div className="pr-overview">
        <div className="pr-balance">
          <div className="pr-row">
            <h2>
              {monthTitle(period)} · {labels[status]}
            </h2>
            <Wallet aria-hidden size={22} />
          </div>
          <span>Total net pay</span>
          <strong>
            <small>GHS</small> {ready ? money(t.net) : '—'}
          </strong>
          <div className="pr-breakdown">
            {[
              ['Gross pay', t.gross],
              ['Deductions', t.deductions_total],
              ['Paid', t.paid],
            ].map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{ready ? money(n) : '—'}</b>
              </div>
            ))}
          </div>
        </div>
        <div className="pr-progress">
          <h2>Payroll progress</h2>
          <div className="pr-stages">
            {['Setup', 'Draft', 'Approval', 'Payment'].map((name, index) => (
              <div
                key={name}
                className={index < step ? 'done' : index === step ? 'current' : ''}
                aria-current={index === step ? 'step' : undefined}
              >
                <b>{index < step ? <Check size={15} /> : index + 1}</b>
                {name}
              </div>
            ))}
          </div>
          <p>{message}</p>
          {(eligible.length > 0 || ready) && (
            <button className="pr-primary" onClick={() => navigate(target)}>
              {action}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="pr-directory">
        <div className="pr-row">
          <h2>
            {ready ? 'Employee payroll' : 'Employee setup'} <small>{staff.length}</small>
          </h2>
          <div className="pr-search">
            <Search size={16} />
            <input
              type="search"
              aria-label="Search employees"
              placeholder="Search name or staff ID"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(8);
              }}
            />
          </div>
        </div>
        {filtered.length ? (
          <div className="pr-scroll">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Method</th>
                  {ready && <th>Net pay (GHS)</th>}
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, limit).map((r) => {
                  const method = ready ? r.method : r.profile?.method;
                  const state = ready
                    ? r.payment
                      ? 'Paid'
                      : released.includes(status)
                        ? 'Unpaid'
                        : labels[status]
                    : r.profile
                      ? 'Ready'
                      : 'Salary not set';
                  return (
                    <tr key={r.staff_id}>
                      <th>
                        <div className="pr-person">
                          <span aria-hidden>
                            {r.name
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((x) => x[0])
                              .join('')
                              .toUpperCase()}
                          </span>
                          <div>
                            {r.name}
                            <small>{r.staff_code}</small>
                          </div>
                        </div>
                      </th>
                      <td>{methods[method] || '—'}</td>
                      {ready && (
                        <td>
                          <b>{money(r.net)}</b>
                        </td>
                      )}
                      <td>
                        <span className={'pr-state ' + (['Paid', 'Ready'].includes(state) ? 'complete' : '')}>
                          {state}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{staff.length ? 'No matching employees.' : 'No employees to display.'}</p>
        )}
        {filtered.length > limit && <button onClick={() => setLimit(limit + 20)}>Show more employees</button>}
      </div>
    </>
  );
}

function Panel({ data, view, period, role, save, navigate, reviewRequired }) {
  const [employee, setEmployee] = useState('');
  if (view === 'self') return <Slip row={data.payslip} period={period} />;
  if (view === 'annual')
    return data.months.length ? (
      <Printable>
        <h2>Approved payroll · {data.year} · GHS</h2>
        <Summary rows={data.months} />
        <Register annual rows={data.months} />
      </Printable>
    ) : (
      <p>No approved payroll for {data.year}.</p>
    );
  const { run, staff, history } = data;
  const status = run?.status || 'open',
    rows = run?.lines || [],
    eligible = staff.filter((s) => s.eligible),
    missing = eligible.filter((s) => !s.profile);
  const can = (action) => permitted(role, action, status) && !(action === 'approve' && reviewRequired);
  const select = (people) => <ChooseStaff rows={people} value={employee} onChange={setEmployee} />;
  if (view === 'history')
    return history.length ? (
      <ol>
        {history.map((item, i) => (
          <li key={i}>
            <strong>{item.action}</strong> · {item.actor} · {new Date(item.at).toLocaleString('en-GB')}
            {item.reason && <p>{item.reason}</p>}
          </li>
        ))}
      </ol>
    ) : (
      <p>No changes recorded this month.</p>
    );
  if (status === 'submitted' && ['setup', 'policy'].includes(view)) {
    return <>
      <h2>Payroll submitted for {monthTitle(period)}</h2>
      <p>A Head Admin must return the run before changes. Review the recalculated draft and submit it again for approval.</p>
      {can('return') && <form onSubmit={event => {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason').trim();
        save('return', () => ({ reason }));
      }}>
        <label>Reason for return<input name="reason" required maxLength={250} /></label>
        <button className="pr-primary">Return for editing</button>
      </form>}
    </>;
  }
  if (view === 'policy') {
    if (!can('policy')) return <p>Policy setup requires a Head Admin and an open, draft or returned month.</p>;
    return <PayrollPolicy period={period} staff={staff} save={save} />;
  }
  if (view === 'setup') {
    const person = eligible.find((s) => s.staff_id === employee);
    if (!eligible.length) return <p>No eligible staff for this period. Check the staff directory.</p>;
    if (!can('profile')) return <p>This month is locked. Select an open month to change salary terms.</p>;
    return (
      <>
        {missing.length ? (
          <p>Salary not set means there is no salary profile for this month. Select an employee and save their salary and payment method. Remaining profiles: {missing.length}.</p>
        ) : (
          <button className="pr-primary" onClick={() => navigate('run')}>Continue to prepare &amp; review <ArrowRight size={16} /></button>
        )}
        {select(eligible)}
        {person && <Salary rebuild={!!run && missing.every(s => s.staff_id === employee)} key={period + employee} schedule={data.gra_paye} policy={data.school_policy} person={person} period={period} save={save} />}
      </>
    );
  }
  if (view === 'overview') return <Overview {...{ run, eligible, missing, period, navigate }} />;
  if (view === 'approval' && status !== 'submitted')
    return released.includes(status)
      ? <button onClick={() => navigate('payment')}>Payroll approved · View disbursements</button>
      : <><p>No payroll is awaiting approval for this month.</p>
          <button onClick={() => navigate('run')}>Go to prepare &amp; review</button></>;
  if (view === 'run' || view === 'approval')
    return (
      <>
        <h2>
          {monthTitle(period)} · {labels[status]}
        </h2>
        {run?.stale && <p>Salary terms changed. Rebuild the draft.</p>}
        {run && status !== 'returned' && !run.stale && (
          <>
            <Summary rows={rows} />
            <Register rows={rows} />
          </>
        )}
        {status === 'returned' && <p>Reason for return · {run.return_reason}. Rebuild to see updated figures. <button onClick={() => navigate('setup')}>Edit salary elements</button></p>}
        {can('prepare') &&
          (!eligible.length || missing.length > 0 ? (
            <p>Complete salary setup for all eligible employees before preparing payroll.</p>
          ) : (
            <button onClick={() => save('prepare')}>{run ? 'Rebuild draft' : 'Prepare draft'}</button>
          ))}
        {can('submit') && !run.stale && (
          <button className="pr-primary" onClick={() => save('submit')}>
            Submit for approval
          </button>
        )}
        {view === 'run' && status === 'submitted' && (
          <button className="pr-primary" onClick={() => navigate('approval')}>View approval</button>
        )}
        {view === 'approval' && !can('return') && <p>Waiting for a Head Admin to approve or return this payroll.</p>}
        {view === 'approval' && can('return') && (
          <div className="pr-decisions">
            {can('approve') && <form
              onSubmit={(e) => {
                e.preventDefault();
                save('approve');
              }}
            >
              <label className="pr-check">
                <input type="checkbox" required />I reviewed {rows.length}{' '}
                {rows.length === 1 ? 'employee' : 'employees'} and GHS {money(totals(rows).net)} net pay.
              </label>
              <button className="pr-primary">Approve payroll</button>
            </form>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const reason = new FormData(e.currentTarget).get('reason').trim();
                save('return', () => ({ reason }));
              }}
            >
              <label>
                Reason for return
                <input name="reason" required pattern=".*\S.*" maxLength={250} />
              </label>
              <button>Return for correction</button>
            </form>
          </div>
        )}
      </>
    );
  if (!released.includes(status)) return <p>Payroll must be approved for this month first.</p>;
  if (view === 'payment') return (
    <>
      <h2>{monthTitle(period)} · {labels[status]}</h2>
      <Payments rows={rows} save={save} />
      {rows.some(row => row.payment) && (
        <button onClick={() => navigate('slips')}>View employee payslips</button>
      )}
    </>
  );
  if (view === 'report')
    return (
      <Printable>
        <h2>Payroll register · {monthTitle(period)} · GHS</h2>
        <Summary rows={rows} />
        <Register rows={rows} />
      </Printable>
    );
  const paid = rows.filter((r) => r.payment);
  return paid.length ? (
    <>
      {select(paid)}
      {employee && <Slip row={paid.find((r) => r.staff_id === employee)} period={period} />}
    </>
  ) : (
    <p>Payslips are available after payment is recorded.</p>
  );
}
export default function Payroll({ self = false, initial = 'overview' }) {
  const user = getAuthUser();
  const [session] = useState(() => ({ id: user?.id, role: user?.role, token: getAuthToken() }));
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const check = () => {
      const next = getAuthUser();
      if (next?.id !== session.id || next?.role !== session.role || getAuthToken() !== session.token)
        setExpired(true);
    };
    window.addEventListener('storage', check);
    window.addEventListener('says_auth_changed', check);
    check();
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('says_auth_changed', check);
    };
  }, [session]);
  const allowed = self ? canReadOwnSlip(user?.role) : ['head_admin', 'accountant'].includes(user?.role);
  if (expired || !session.token || !user?.id || user.id !== session.id || user.role !== session.role || !allowed) return <p role="alert">Payroll access is restricted.</p>;
  return <Workspace key={user.id + user.role} role={user.role} self={self} initial={initial} />;
}
const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

function Workspace({ role, self, initial }) {
  const sections = Object.entries(tabs).filter(([key]) => key !== 'policy' || role === 'head_admin');
  const [view, setView] = useState(self ? 'self' : initial === 'policy' && role !== 'head_admin' ? 'overview' : initial),
    [period, setPeriod] = useState(today().slice(0, 7));
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const lock = useRef(false);
  const feedback = useRef(null);
  useEffect(() => {
    if (!busy && (error || notice))
      feedback.current?.scrollIntoView({ block: 'center' });
  }, [view, busy, notice, error, data]);
  const [year, month] = period.split('-');
  const currentYear = new Date().getUTCFullYear();
  const firstYear = Math.max(1000, Math.min(currentYear, Number(year)) - 10);
  const lastYear = Math.min(9999, Math.max(currentYear, Number(year)) + 5);
  function changePeriod(next) {
    reset();
    setPeriod(next);
  }
  function reset() {
    setData(null);
    setError('');
    setNotice('');
    setRefresh((n) => n + 1);
  }
  function navigate(next) {
    reset();
    setView(next);
  }
  useEffect(() => {
    let current = true;
    if (period && /^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      readPayroll(period, view)
        .then((value) => {
          if (current) setData(value);
        })
        .catch((e) => {
          if (current) {
            setData(null);
            setError(previous => previous ? previous + ' Refresh failed. ' + formatError(e) : formatError(e));
          }
        });
    } else setError('Select a valid month.');
    return () => {
      current = false;
    };
  }, [period, view, refresh]);
  async function save(action, fields = () => ({}), rebuild = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const actor = getAuthUser()?.id;
    let payload;
    try {
      payload = fields();
    } catch (e) {
      setError(e.message);
      lock.current = false;
      setBusy(false);
      return;
    }
    try {
      const receipt = await writePayroll(data, action, payload);
      setData(null);
      if (action === 'profile') {
        const updated = await readPayroll(period, 'setup');
        const employee = confirmedSalary(updated, receipt, payload);
        if (rebuild) {
          try {
            if (updated.run?.id !== data.run.id || updated.run.status !== data.run.status ||
                actor !== getAuthUser()?.id || role !== getAuthUser()?.role || !updated.staff.filter(s => s.eligible).every(s => s.profile))
              throw new Error('Payroll changed. Refresh before preparing.');
            await writePayroll(updated, 'prepare');
            setNotice(`Salary terms saved for ${employee.name}. Review the rebuilt draft before submitting.`);
          } catch (error) {
            setError('Salary terms saved. Draft rebuild unconfirmed. ' + formatError(error));
          }
          setView('run');
          setRefresh(n => n + 1);
          return;
        }
        setData(updated);
        setNotice(`Salary terms saved for ${employee.name} from ${monthTitle(period)}.`);
        return;
      }
      const next = { policy: 'setup', submit: 'approval', approve: 'payment', return: ['setup', 'policy'].includes(view) ? view : 'run' }[action];
      if (next) setView(next);
      setNotice(action === 'policy' ? `Payroll policy enabled from ${monthTitle(period)}. You can now set up salaries.` : 'Changes saved.');
      setRefresh((n) => n + 1);
    } catch (e) {
      if (e.status === 409) {
        setData(null);
        setError(formatError(e));
        setNotice('Review the refreshed payroll records before retrying.');
        setRefresh(n => n + 1);
      } else if ([400, 422].includes(e.status)) {
        setError(formatError(e));
      } else {
        setData(null);
        setError(formatError(e) + ' Change unconfirmed. Refresh and check history before retrying.');
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const reviewRequired = data && !self && view !== 'annual' && requiresPayrollReturn(data);
  return (
    <div className="pr-workspace" data-view={view}>
      <header>
        <div>
          <small>
            <Wallet size={15} /> {self ? 'Staff portal' : 'Finance'}
          </small>
          <h1>{self ? 'My Payslips' : 'Payroll Management'}</h1>
        </div>
        <div className="pr-period">
          {view !== 'annual' && (
            <label>
              Payroll month
              <select
                aria-label="Payroll month"
                disabled={busy}
                value={month}
                onChange={(e) => changePeriod(year + '-' + e.target.value)}
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {new Date(2020, Number(m) - 1, 1).toLocaleString('en-GB', { month: 'long' })}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Payroll year
            <select
              aria-label="Payroll year"
              disabled={busy}
              value={year}
              onChange={(e) => changePeriod(e.target.value + '-' + month)}
            >
              {Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <button aria-label="Refresh payroll" disabled={busy} onClick={reset}>
            <RefreshCw size={16} />
          </button>
        </div>
      </header>
      {!self && (
        <>
          <select
            className="pr-mobile"
            aria-label="Payroll section"
            value={view}
            disabled={busy}
            onChange={(e) => navigate(e.target.value)}
          >
            {sections.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <nav aria-label="Payroll">
            {sections.map(([v, label]) => {
              const Icon = icons[v];
              return (
                <button key={v} disabled={busy} aria-pressed={view === v} onClick={() => navigate(v)}>
                  <Icon size={16} aria-hidden />
                  {label}
                </button>
              );
            })}
          </nav>
        </>
      )}
      <fieldset disabled={busy}>
        {!self && view !== 'overview' && <h2>{tabs[view]}</h2>}
        {error && (
          <div ref={feedback} className="pr-error" role="alert">
            <CircleAlert size={23} />
            <div>
              <strong>{data ? 'Check your entry' : 'Payroll unavailable'}</strong>
              <p>{error}</p>
              {notice && data && <p>{notice}</p>}
              {role === 'head_admin' && view === 'setup' && /payroll is not enabled/i.test(error) &&
                <button type="button" onClick={() => navigate('policy')}>Open policy setup</button>}
            </div>
            {!data && <button onClick={reset}>Try again</button>}
          </div>
        )}
        {!error && (!data || busy || notice) && (
          <p ref={feedback} role="status">
            {busy ? 'Saving…' : data ? notice : 'Loading payroll…'}
          </p>
        )}
        {reviewRequired && (
          <p role="alert" className="pr-error">Eligible staff have changed since submission. A Head Admin must return this run for correction.</p>
        )}
        {data && <Panel key={view + period + refresh} {...{ data, view, period, role, save, navigate, reviewRequired }} />}
      </fieldset>
    </div>
  );
}
