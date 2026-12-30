import test from 'node:test';
import assert from 'node:assert/strict';
import { reportAccess, reportIdentity, reportActions, reportDecision } from '../src/lib/reportLifecycle.js';
import { periodPlacement } from '../src/lib/scoreScope.js';
import { configureGradingBands, displayGrade, validateGradingBands, SCHOOL_GRADING_BANDS } from '../src/lib/schoolGrading.js';

const admin = reportAccess({role:'admin'});
const teacher = reportAccess({role:'teacher'});
const identity = reportIdentity({ student_id:'s1',sub_class:'B' },
  {class_level:'KG 2', academic_year:'2026/2027', term:'Term 1'});
const data = { ...identity, id:'r1', version:2, status:'submitted', rows:[{ subject:'Math', class_score:0, exam_score:0, total:0 }] };

test('approval is role and version specific and issuance requires a receipt', async () => {
  const head = reportAccess({role:'Headmaster / Pre-Auditor'});
  assert.deepEqual(reportActions('submitted',head),['approve','return']);
  assert.deepEqual(reportActions('approved',head),[]);
  assert.deepEqual(reportActions('approved',reportAccess({role:'SIMS Admin'})),['issue']);
  for (const role of ['director','super_admin','sub_admin','head_admin']) {
    for (const status of ['draft','submitted','approved'])
      assert.deepEqual(reportActions(status,reportAccess({role})),[]);
  }
  await assert.rejects(reportDecision(null,{...identity,class_level:'Creche'},null,null,admin),/qualitative/);
  assert.equal(identity.sub_class,'Kindergarten 2B');
  assert.deepEqual(reportActions('submitted',teacher),[]);
  assert.deepEqual(reportActions('returned',admin),[]);
  assert.deepEqual(reportActions('issued',admin),[]);
  const approved={...data,status:'approved',version:3};
  for (const bad of [{version:2},{student_id:'other'},{term:'Term 2'},{rows:[]},{rows:[{...data.rows[0],total:99}]},{status:'issued'}]) {
    await assert.rejects(reportDecision(async()=>({...approved,...bad}),identity,data,'approve',admin),/confirm/);
  }
  await assert.rejects(reportDecision(async()=>({...approved,status:'issued',version:4}),identity,approved,'issue',admin),/confirm/);
  await assert.rejects(reportDecision(null,identity,data,'return',admin,''),/reason/);
  await reportDecision(async(path, options)=>{
    assert.equal(path,'/academic/terminal-reports/r1/return');
    assert.equal(JSON.parse(options.body).reason,'Review marks');
    return {...data,version:3,status:'returned'};
  },identity,data,'return',admin,'Review marks');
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
  assert.equal(displayGrade('1',85,null,true),'1 / A');
  assert.equal(displayGrade('1',85),'1');
  assert.equal(displayGrade('1',85,'B'),'1 / B');
  configureGradingBands(SCHOOL_GRADING_BANDS);
  assert.equal(displayGrade('1',85),'1');
});

test('historical grading never depends on the active nine-band scale', () => {
  const letters = ['A','B+','B','C+','C','D+','D','E','F'];
  try {
    for (const configured of [false,true]) {
      configureGradingBands(SCHOOL_GRADING_BANDS.map((band,i) => ({...band,letter: configured ? letters[i] : ''})));
      assert.equal(displayGrade('A',82,null),'A');
      assert.equal(displayGrade(null,82,null),'N/A');
      for (const [i,band] of SCHOOL_GRADING_BANDS.entries()) {
        assert.equal(displayGrade(Number(band.grade),82,null),band.grade);
        assert.equal(displayGrade(band.grade,82,letters[i]),band.grade+' / '+letters[i]);
      }
    }
  } finally { configureGradingBands(SCHOOL_GRADING_BANDS); }
});
