import test from 'node:test';
import assert from 'node:assert/strict';
import { enrolmentPeriod, ensureTermEnrolment } from '../src/lib/termEnrolment.js';

const input = { studentId:'student-one', classLevel:'Basic 1', classSection:'A', academicYear:'2026/2027', term:'Term 1' };
const active = {id:'registration-1', student_id:input.studentId, class_level:'Basic 1', class_section:'Basic 1A',
  academic_year:input.academicYear, term:input.term, status:'Active', report_scope_verified:true};
test('fresh school settings supply missing period, explicit application period takes priority', async () => {
  const api = { getAcademicSettings: async () => ({settings:{academic_year:'2028/2029',academic_term:'Term 3'}}) };
  assert.deepEqual(await enrolmentPeriod(api),{academicYear:'2028/2029',academicTerm:'Term 3'});
  assert.deepEqual(await enrolmentPeriod({}, input),{academicYear:'2026/2027',academicTerm:'Term 1'});
  await assert.rejects(enrolmentPeriod({getAcademicSettings:async()=>({})}),/Academic Settings/);
});
test('missing enrolment is created and read back exactly once, a repeat only reads',async()=>{
  const rows=[],calls=[];
  const api={getSemesterRegistrations:async scope=>{calls.push('get');assert.equal(scope.studentId,input.studentId);return rows;},
    createSemesterRegistration:async data=>{calls.push('post');assert.deepEqual(data,input);rows.push(active);}};
  await ensureTermEnrolment(api,input);
  await ensureTermEnrolment(api,input);
  assert.deepEqual(calls,['get','post','get','get']);
});
test('atomic backend confirmation requires verification and avoids additional API calls',async()=>{
  assert.equal(await ensureTermEnrolment({},input,active),active);
  await assert.rejects(ensureTermEnrolment({},input,{...active,report_scope_verified:undefined}),/unverified/);
});
test('conflicting, cancelled, ambiguous or unverified enrolments are never overwritten', async()=>{
  for(const rows of [[active,active],null,...[{student_id:'another'},{class_section:'B'},{academic_year:'2025/2026'},
    {term:'Term 2'},{status:'Cancelled'},{report_scope_verified:false},{period_id:null},{class_catalog_id:null},
    {subclass_catalog_id:null}].map(patch=>[{...active,...patch}])]){
    let writes=0;
    await assert.rejects(ensureTermEnrolment({getSemesterRegistrations:async()=>rows,createSemesterRegistration:async()=>writes++},input));
    assert.equal(writes,0);
  }
});
test('denials and missing readback never report success', async()=>{
  const api={getSemesterRegistrations:async()=>[],createSemesterRegistration:async()=>active};
  await assert.rejects(ensureTermEnrolment(api,input),/did not confirm/);
  api.createSemesterRegistration=async()=>{throw new Error('Access denied');};
  await assert.rejects(ensureTermEnrolment(api,input),/Access denied/);
});
