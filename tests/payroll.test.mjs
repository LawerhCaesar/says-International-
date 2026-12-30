import test from 'node:test';
import assert from 'node:assert/strict';
import {
  permitted,
  confirmedSalary,
  validateWorkspace,
  validateLine,
  totals,
  pesewas,
  writePayroll,
  readPayroll,
} from '../src/services/payroll.js';
const period = '2026-12';
const line = {
  staff_id: 's1',
  staff_code: 'T01',
  name: 'Sample',
  basic: 10000,
  allowances: [{ label: 'Travel', amount: 3000 }],
  deductions: [{ label: 'Example', amount: 500 }],
  gross: 13000,
  deductions_total: 500,
  net: 12500,
  payment: null,
  method: 'cash',
};
const run = { id: 'run-1', status: 'draft', lines: [line], stale: false };
const data = {
  version: 'v1',
  period,
  complete: true,
  history: [],
  staff: [
    {
      staff_id: 's1',
      name: 'Sample',
      staff_code: 'T01',
      eligible: true,
      profile: { basic: 10000, method: 'cash', allowances: [], deductions: [] },
    },
  ],
  run,
};
test('exact pesewas and safe profile input', () => {
  assert.equal(pesewas('10.01'), 1001);
  assert.equal(pesewas('0.3'), 30);
  for (const x of ['', '-1', '1e4', '1.345', 'Infinity']) assert.throws(() => pesewas(x));
});
test('only head admin can approve or return, no payment before approval', () => {
  for (const role of ['accountant', 'sub_admin', 'teacher'])
    assert.equal(permitted(role, 'approve', 'submitted'), false);
  assert.ok(permitted('head_admin', 'return', 'submitted'));
  assert.ok(permitted('accountant', 'payment', 'partially_paid'));
  assert.equal(permitted('head_admin', 'payment', 'submitted'), false);
  assert.equal(permitted('accountant', 'profile', 'paid'), false);
  assert.equal(permitted('sub_admin', 'prepare', 'open'), false);
});
test('period, completeness, duplicate staff, monetary reconciliation and payment guards', () => {
  assert.equal(validateWorkspace(data, period), data);
  assert.throws(() => validateWorkspace(data, '2027-01'));
  for (const change of [
    { complete: false },
    { staff: [...data.staff, ...data.staff] },
    { run: { ...run, status: 'paid' } },
    { run: { ...run, lines: [line, line] } },
  ])
    assert.throws(() => validateWorkspace({ ...data, ...change }, period));
  for (const change of [
    { gross: null },
    { net: 0 },
    { deductions_total: -1 },
    { basic: 2.1 },
    { allowances: [...line.allowances, ...line.allowances] },
  ])
    assert.throws(() => validateLine({ ...line, ...change }));
  assert.deepEqual(
    totals([line, { ...line, payment: { date: '2026-12-01', reference: 'test', method: 'cash' } }]),
    { gross: 26000, deductions_total: 1000, net: 25000, paid: 12500 },
  );
});
test('retry uses same key, ignores generic success, rejects stale draft and mismatched personal slip', async (t) => {
  const user = { role: 'accountant', id: 'u1' };
  globalThis.localStorage = { getItem: (key) => key === 'auth_token' ? 'test' : (key === 'auth_user' ? JSON.stringify(user) : null) };
  const keys = [];
  globalThis.fetch = async (url, options) => {
    keys.push(options.headers['Idempotency-Key']);
    return new Response(
      JSON.stringify(
        url.includes('/me/')
          ? {
              period,
              user_id: 'u2',
              payslip: { ...line, payment: { method: 'cash', date: '2026-12-01', reference: 'test' } },
            }
          : { success: true },
      ),
    );
  };
  t.after(() => {
    delete globalThis.localStorage;
    delete globalThis.fetch;
  });
  for (let i = 0; i < 2; i++) await assert.rejects(writePayroll(data, 'submit'), /inconsistent/);
  assert.match(keys[0], /^payroll-/);
  assert.equal(keys[0], keys[1]);
  await assert.rejects(writePayroll({ ...data, run: { ...run, stale: true } }, 'submit'), /unavailable/);
  assert.equal(keys.length, 2);
  user.role = 'teacher';
  await assert.rejects(readPayroll(period, 'self'), /inconsistent/);
});

test('105 submitted lines survive a 104-person roster; no approval or empty return is sent', async t => {
  const lines = Array.from({length:105},(_,i)=>({...line,staff_id:'s'+i}));
  const changed = {...data,staff:lines.slice(1).map(r=>({...data.staff[0],staff_id:r.staff_id})),
    run:{...run,status:'submitted',lines}};
  assert.equal(validateWorkspace(changed,period).run.lines.length,105);
  assert.throws(()=>validateWorkspace({...changed,run:{...changed.run,lines:[{...line,net:1}]}},period));
  globalThis.localStorage={getItem:key=>key==='auth_token'?'test':key==='auth_user'?JSON.stringify({role:'head_admin',id:'reviewer'}):null};
  let calls=0;
  globalThis.fetch=async(url,options)=>{
    calls++;
    assert.deepEqual(JSON.parse(options.body),{version:'v1',run_id:'run-1',reason:'Staff change'});
    return Response.json({action:'return',version:'v2',period});
  };
  t.after(()=>{delete globalThis.localStorage;delete globalThis.fetch;});
  await assert.rejects(writePayroll(changed,'approve'),/Eligible staff/);
  await assert.rejects(writePayroll(changed,'return',{reason:'   '}),/reason/);
  assert.equal(calls,0);
  await writePayroll(changed,'return',{reason:'Staff change'});
  assert.equal(calls,1);
});

test('self reads use the active identity even for empty periods and never request management data',async t=>{
  const user={id:'owner',role:'teacher'};
  globalThis.localStorage={getItem:key=>key==='auth_user'?JSON.stringify(user):'synthetic'};
  let response={user_id:'owner',period,payslip:null};
  globalThis.fetch=async(url,options)=>{
    assert.ok(url.endsWith('/payroll/me/payslips/'+period));
    assert.equal(options.headers.Authorization,'Bearer synthetic');
    return Response.json(response);
  };
  t.after(()=>{delete globalThis.localStorage;delete globalThis.fetch;});
  await readPayroll(period,'self');
  for(const change of [{user_id:'another'},{period:'2026-11'},{payslip:line}]) {
    response={user_id:'owner',period,payslip:null,...change};
    await assert.rejects(readPayroll(period,'self'),/inconsistent/);
  }
  await assert.rejects(readPayroll(period,'overview'),/restricted/);
  for(const role of ['student','parent','sub_admin']){
    user.role=role;
    for(const view of ['self','annual','run']) await assert.rejects(readPayroll(period,view),/restricted/);
  }
});

test('salary confirmation requires the saved version and matching employee terms', () => {
  const fields = { ...data.staff[0].profile, staff_id: 's1' };
  const receipt = {version: data.version};
  assert.equal(confirmedSalary(data, receipt, fields), data.staff[0]);
  assert.throws(() => confirmedSalary(data, {version:'other'}, fields), /does not match/);
  for (const change of [{staff_id:'s2'}, {basic:111}, {method:'bank'}, {allowances:line.allowances},
      {deductions:line.deductions}]) {
    assert.throws(() => confirmedSalary(data, receipt, {...fields, ...change}), /does not match/);
  }
  assert.throws(() => confirmedSalary({...data,staff:[{...data.staff[0],profile:null}]}, receipt, fields), /does not match/);
});

test('only Head Admin installs policy in an editable period', async () => {
  for (const role of ['accountant','teacher','class_teacher','subject_teacher','sub_admin','student','parent'])
    assert.equal(permitted(role,'policy','open'),false);
  for (const state of ['open','draft','returned']) assert.equal(permitted('head_admin','policy',state),true);
  for (const state of ['submitted','approved','partially_paid','paid']) assert.equal(permitted('head_admin','policy',state),false);
});

test('show API detail and field errors without echoing submitted input', async () => {
  const {payrollError} = await import('../src/services/payroll.js');
  assert.equal(payrollError({status:409,payload:{detail:'Payroll disabled'}}),'Payroll disabled');
  assert.equal(payrollError({status:404,payload:{detail:{message:'Missing provider'}}}),'Missing provider');
  assert.equal(payrollError({status:422,payload:{detail:[{loc:['body','rules','paye_reference'],msg:'Required',input:'private'}]}}),
    'rules → paye_reference — Required');
});
