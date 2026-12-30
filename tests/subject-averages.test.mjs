import test from 'node:test';
import assert from 'node:assert/strict';
import { withSubjectAverages, individualSubjectAverages } from '../src/lib/terminalReportRecords.js';

const scope = {academic_year:'2026/2027',term:'Term 1',class_level:'Basic 1'};
const learner = {student_id:'a',sub_class:'Basic 1A',rows:[{subject:'Maths',total:82},{subject:'Science',total:0}]};
test('average approved totals per subject, period and section once per learner',()=>{
  const peer = {...learner,student_id:'b',sub_class:'A',rows:[{subject:'maths',total:60},{subject:'Science',total:75.25}]};
  const cohort = [learner,peer,peer,...[{sub_class:'Basic 1B'},{term:'Term 2'},{academic_year:'2025/2026'},
    {rows:[{subject:'Maths',total:null},{subject:'Science',total:92,status:'Declined'}]}].map(patch=>({...peer,student_id:'c',...patch}))];
  const [result]=withSubjectAverages([learner],scope,cohort);
  assert.deepEqual(result.rows.map(r=>r.subject_average),[71,37.63]);
  assert.equal(result.rows[0].total,82);
});
test('use saved averages including zero and avoid using an individual total for a missing class report',async()=>{
  const [saved]=await individualSubjectAverages({},[{...learner,rows:[{subject:'Maths',class_average:0}]}],scope);
  assert.equal(saved.rows[0].subject_average,0);
  const [empty]=await individualSubjectAverages({getAssessmentReport:async()=>({reports:[]})},[learner],scope);
  assert.equal(empty.rows[0].subject_average,null);
});
