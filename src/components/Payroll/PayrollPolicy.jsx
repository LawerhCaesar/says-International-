import React, { useEffect, useRef, useState } from 'react';
import { payrollError, policyChoices, pesewas } from '../../services/payroll';

const mappings = [
  ['expense_account_id', 'Salary expense', 'expense'],
  ['payable_account_id', 'Salary payable', 'liability'],
  ['paye_account_id', 'PAYE payable', 'liability'],
  ['bank', 'Bank funding', 'asset'],
  ['mobile_money', 'Mobile money funding', 'asset'],
  ['cash', 'Cash funding', 'asset'],
];

function Choice({ label, name, options }) {
  return <label>{label}
    <select required name={name} defaultValue="">
      <option value="">{options.length ? 'Select…' : 'No matching records'}</option>
      {options.map(row => <option key={row.id} value={row.id}>{row.title || row.name}</option>)}
    </select>
  </label>;
}

function policyFields(form, staff) {
  const value = key => String(form.get(key) ?? '').trim();
  const widths = form.getAll('width');
  const bands = form.getAll('rate').map((rate, index) => ({
    rate: Number(rate), width: index === widths.length ? null : pesewas(widths[index]),
  }));
  const deductions = form.getAll('deduction').map((label, index) => ({
    label: label.trim(), kind: form.getAll('kind')[index], account_id: form.getAll('account')[index],
  }));
  if (new Set(deductions.map(row => row.label.toLowerCase().replace(/\s+/g, ' '))).size !== deductions.length)
    throw new Error('Use a different name for each deduction.');
  const staff_verifications = staff.filter(row => form.has('include-' + row.staff_id)).map(row => {
    const id = row.staff_id;
    const start = value('start-' + id), end = value('end-' + id);
    if (end && end < start) throw new Error('Employment end precedes the start for ' + row.staff_code);
    return {
      staff_id: id, payee_provider_id: value('payee-' + id), employment_start: start, employment_end: end || null,
      evidence_reference: value('evidence-' + id), policy_applicability_confirmed: form.has('confirmed-' + id),
    };
  });
  return {
    enabled: true, require_separate_approver: value('approval') === 'separate',
    evidence_reference: value('reference'), reason: value('reason'), staff_verifications,
    rules: {
      timezone: 'Africa/Accra', eligibility: 'full_month_for_overlapping_verified_employment',
      ssnit_base: 'basic', paye_base: 'gross_less_employee_ssnit', zero_net: 'acknowledge_without_transfer',
      rounding: 'half_up_per_component_to_pesewa', settlement: 'verified_paid_voucher_reclassification',
      paye_reference: value('paye_reference'), paye_bands: bands,
      ssnit_employee_setting_id: value('employee'), ssnit_employer_setting_id: value('employer'),
      expense_account_id: value('expense_account_id'), payable_account_id: value('payable_account_id'),
      paye_account_id: value('paye_account_id'),
      funding_accounts: { bank: value('bank'), mobile_money: value('mobile_money'), cash: value('cash') },
      deductions,
    },
  };
}

function Deduction({ accounts, remove }) {
  const [kind, setKind] = useState('voluntary');
  return <div className="pr-grid">
    <label>Deduction name<input name="deduction" required pattern=".*\S.*" maxLength={100} /></label>
    <label>Type<select name="kind" value={kind} onChange={event => setKind(event.target.value)}>
      <option value="voluntary">Voluntary</option><option value="loan">Loan</option><option value="advance">Advance</option>
    </select></label>
    <Choice key={kind} label="Deduction account" name="account"
      options={accounts.filter(a => a.type === (kind === 'voluntary' ? 'liability' : 'asset'))} />
    <button type="button" onClick={remove}>Remove deduction</button>
  </div>;
}

export default function PayrollPolicy({ period, staff, save }) {
  const [choices, setChoices] = useState(null);
  const [error, setError] = useState('');
  const [bands, setBands] = useState([]);
  const [deductions, setDeductions] = useState([]);
  const [selected, setSelected] = useState([]);
  const next = useRef(0);
  const review = useRef(null);
  const invalidateReview = () => { if (review.current) review.current.checked = false; };
  useEffect(() => {
    let active = true;
    policyChoices(period).then(data => { if (active) setChoices(data); })
      .catch(e => { if (active) setError(payrollError(e)); });
    return () => { active = false; };
  }, [period]);
  if (error) return <p role="alert">{error} Refresh payroll to reload Finance records.</p>;
  if (!choices) return <p role="status">Loading Finance records…</p>;
  const accounts = choices.accounts.map(a => ({...a, title: a.code + ' · ' + a.name}));
  const rates = category => choices.rates.filter(r => r.category === category)
    .map(r => ({...r, title: r.name + ' · ' + r.rate + '% · ' + r.reference}));
  const forType = type => accounts.filter(a => a.type === type && (type !== 'asset' || a.is_payment_source !== false));
  const missing = mappings.filter(([, , type]) => !forType(type).length).map(([,label]) => label);
  for (const kind of ['EMPLOYEE','EMPLOYER']) if (!rates('SSNIT_' + kind).length) missing.push(kind.toLowerCase() + ' SSNIT');
  const eligible = staff.filter(s => s.eligible);
  const outstanding = eligible.filter(s => !selected.includes(s.staff_id)).length;
  return <form className="pr-policy" autoComplete="off"
    onChange={event => { if (event.target !== review.current) invalidateReview(); }}
    onClick={event => { if (event.target.type === 'button') invalidateReview(); }}
    onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save('policy', () => policyFields(form, staff));
  }}>
    <p>This creates a new policy effective from <strong>{period}</strong> in Africa/Accra. Enter the complete approved rules, including any existing deductions you want to keep.</p>
    {missing.length > 0 && <p role="alert">Finance must provide active records for {missing.join(', ')}. SSNIT settings must cover the full month.</p>}
    <div className="pr-grid">
      <label>Approval rule<select name="approval" required defaultValue="">
        <option value="">Choose the approved rule</option>
        <option value="same">Head Admin may approve own submission</option>
        <option value="separate">Require a different approver</option>
      </select></label>
      <label>Approval reference<input name="reference" required pattern=".*\S.*" maxLength={500} /></label>
      <label>Reason for policy<input name="reason" required pattern=".*\S.*" maxLength={1000} /></label>
    </div>
    <section>
      <h3>SSNIT and PAYE</h3>
      <p>SSNIT uses basic salary. PAYE uses gross pay less employee SSNIT. Each component rounds half up to a pesewa.</p>
      <div className="pr-grid">
        <Choice label="Employee SSNIT" name="employee" options={rates('SSNIT_EMPLOYEE')} />
        <Choice label="Employer SSNIT" name="employer" options={rates('SSNIT_EMPLOYER')} />
        <label>PAYE schedule reference<input name="paye_reference" required pattern=".*\S.*" maxLength={200} /></label>
      </div>
      <p>Enter bands from lowest to highest. Each width is the amount covered by that band in GHS.</p>
      {bands.map((id, i) => <div key={id} className="pr-grid">
        <label>Band {i+1} width (GHS)<input name="width" type="number" min="0.01" step="0.01" required /></label>
        <label>Band {i+1} rate (%)<input name="rate" type="number" min="0" max="100" step="0.0001" required /></label>
        <button type="button" onClick={() => setBands(bands.filter(b => b !== id))}>Remove band {i+1}</button>
      </div>)}
      <div className="pr-grid">
        <label>Rate on remaining income (%)<input name="rate" type="number" min="0" max="100" step="0.0001" required /></label>
        <button type="button" disabled={bands.length >= 29} onClick={() => setBands([...bands, next.current++])}>Add PAYE band</button>
      </div>
    </section>
    <section>
      <h3>Ledger and funding accounts</h3>
      <p>Choose an approved payment source for each funding method. The server verifies eligibility before saving.</p>
      <div className="pr-grid">
        {mappings.map(([name,label,type]) => <Choice key={name} {...{name,label}}
          options={forType(type)} />)}
      </div>
      {deductions.map(id => <Deduction key={id} accounts={accounts} remove={() => setDeductions(deductions.filter(d => d !== id))} />)}
      <button type="button" disabled={deductions.length >= 100} onClick={() => setDeductions([...deductions,next.current++])}>Add deduction mapping</button>
    </section>
    <section>
      <h3>Employee verification</h3>
      <p>Each eligible employee needs verification under the new policy before payroll can be prepared. Selected dates and payee links update staff records. Confirm each against Finance evidence.</p>
      {outstanding > 0 && <p role="alert">{outstanding} eligible employees remain unselected. You can save salaries, but preparing payroll will require another policy installation with all verifications.</p>}
      {!choices.providers.length && <p>No active payees available. Finance must set up payees before staff verification.</p>}
      {staff.map(({staff_id:id, name, staff_code, eligible:included}) => <div key={id} className="pr-verification">
        <label className="pr-check"><input type="checkbox" name={'include-'+id} checked={selected.includes(id)}
          disabled={!choices.providers.length} onChange={e => setSelected(e.target.checked ? [...selected,id] : selected.filter(v => v !== id))} />
          {name} · {staff_code}{included ? '' : ' · Outside period'}</label>
        {selected.includes(id) && <>
          <div className="pr-grid">
            <Choice label="Verified payee" name={'payee-'+id} options={choices.providers.map(p => ({...p,title:p.name + ' · ' + p.id.slice(-8)}))} />
            <label>Employment start<input name={'start-'+id} type="date" required /></label>
            <label>Employment end (optional)<input name={'end-'+id} type="date" /></label>
            <label>Evidence reference<input name={'evidence-'+id} required maxLength={500} pattern=".*\S.*" /></label>
          </div>
          <label className="pr-check"><input type="checkbox" name={'confirmed-'+id} required />Finance confirmed employee identifiers and policy applicability.</label>
        </>}
      </div>)}
    </section>
    <section>
      <h3>Enable payroll from {period}</h3>
      <p>Overlapping verified employment qualifies for the full month. Zero net pay requires acknowledgement without a transfer. Payments require a verified paid voucher. Rebuild any affected draft.</p>
      <label className="pr-check"><input type="checkbox" ref={review} required />I reviewed the rules, account mappings and {selected.length} staff verification records against Finance approval.</label>
      <button className="pr-primary" disabled={missing.length > 0}>Save and enable policy</button>
    </section>
  </form>;
}
