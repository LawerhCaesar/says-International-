import test from 'node:test';
import assert from 'node:assert/strict';
import { requiresPayrollReturn } from '../src/services/payrollRosterReview.mjs';

const staff = Array.from({length:105}, (_, i) => ({staff_id:String(i),eligible:true,profile:{}}));
const lines = staff.map(({staff_id}) => ({staff_id}));
const run = {status:'submitted',stale:false,lines};
const period = {complete:true,staff,run};
test('submitted snapshots require return on removal, addition, replacement or missing terms', () => {
  assert.equal(requiresPayrollReturn(period),false);
  for (const roster of [staff.slice(1), [...staff,{...staff[0],staff_id:'new'}],
    [...staff.slice(1),{...staff[0],staff_id:'new'}],
    [...staff.slice(1),{...staff[0],eligible:false}], [...staff.slice(1),{...staff[0],profile:null}]])
    assert.equal(requiresPayrollReturn({...period,staff:roster}),true);
  assert.equal(run.stale,false);
});
test('reject incomplete or duplicate exports and inconsistent current drafts', () => {
  for (const change of [{complete:false},{staff:[...staff,staff[0]]},
    {run:{...run,lines:[...lines,lines[0]]}}, {run:{...run,stale:true}},
    {staff:staff.slice(1),run:{...run,status:'draft'}}])
    assert.throws(()=>requiresPayrollReturn({...period,...change}),/inconsistent/);
});
test('stale drafts and released or returned snapshots do not need another return', () => {
  for (const status of ['approved','paid','partially_paid','returned','draft'])
    assert.equal(requiresPayrollReturn({...period,staff:[],run:{...run,status,stale:status==='draft'}}),false);
});
