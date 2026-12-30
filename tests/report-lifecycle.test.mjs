import test from 'node:test';
import assert from 'node:assert/strict';
import { reportIdentity, reportActions, reportDecision } from '../src/lib/reportLifecycle.js';
import { periodPlacement } from '../src/lib/scoreScope.js';
import { configureGradingBands, displayGrade, validateGradingBands, SCHOOL_GRADING_BANDS } from '../src/lib/schoolGrading.js';

const identity = reportIdentity({ student_id:'s1',sub_class:'B' },
  {class_level:'KG 2', academic_year:'2026/2027', term:'Term 1'});
const data = { ...identity, id:'r1', version:2, status:'submitted', rows:[{ subject:'Math', class_score:0, exam_score:0, total:0 }] };

test('approval is role and version specific and issuance requires a receipt', async () => {
  assert.equal(identity.sub_class,'Kindergarten 2B');
  assert.deepEqual(reportActions('submitted',false),[]);
  assert.deepEqual(reportActions('returned',true),[]);
  assert.deepEqual(reportActions('issued',true),[]);
  const approved={...data,status:'approved',version:3};
  for (const bad of [{version:2},{student_id:'other'},{term:'Term 2'},{rows:[]},{rows:[{...data.rows[0],total:99}]},{status:'issued'}]) {
    await assert.rejects(reportDecision(async()=>({...approved,...bad}),identity,data,'approve',true),/confirm/);
  }
  await assert.rejects(reportDecision(async()=>({...approved,status:'issued',version:4}),identity,approved,'issue',true),/confirm/);
  await assert.rejects(reportDecision(null,identity,data,'return',true,''),/reason/);
  await reportDecision(async(path, options)=>{
    assert.equal(path,'/academic/terminal-reports/r1/return');
    assert.equal(JSON.parse(options.body).reason,'Review marks');
    return {...data,version:3,status:'returned'};
  },identity,data,'return',true,'Review marks');
});

test('period placement uses registered class and section and rejects conflicts',()=>{
  const row={studentId:'s',classLevel:'KG 2',subClass:'B',term:'Term 1',academicYear:'2026/2027'};
  const student={id:'s',level:'Basic 1'};
  const scope={term:'Term 1',year:row.academicYear};
  assert.deepEqual(periodPlacement(student,[row,{...row,term:'Term 2',subClass:'A'}],scope),
    {level:'Kindergarten 2',section:'Kindergarten 2B'});
  assert.throws(()=>periodPlacement(student,[row,{...row,subClass:'A'}],scope),/Conflicting/);
});

test('only a complete approved scale or saved letter supplies alphabetical grades',()=>{
  const bands=SCHOOL_GRADING_BANDS.map(b=>({...b,letter:'A'}));
  assert.throws(()=>validateGradingBands([...bands.slice(0,8),SCHOOL_GRADING_BANDS[8]]),/letter/);
  configureGradingBands(bands);
  assert.equal(displayGrade('1',85),'1 / A');
  assert.equal(displayGrade('1',85,'B'),'1 / B');
  configureGradingBands(SCHOOL_GRADING_BANDS);
  assert.equal(displayGrade('1',85),'1');
});
