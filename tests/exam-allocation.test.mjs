import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { bulkPayload, validatePairs, staffPairs, examCandidates, examError, confirmBatch } from '../src/lib/examAllocation.js';
import { registeredForSubject } from '../src/lib/scoreScope.js';

test('ordered assignments use database identity and only two writable fields',()=>{
  const pairs=staffPairs({id:randomUUID(),staff_id:'T01',department:'Math',teaching_assignments:[
    {class_level:'Basic 2',subject:'Math',id:'ignored'},{class_level:'Basic 1',subject:'Math'}]});
  assert.deepEqual(pairs,[{class_level:'Basic 2',subject:'Math'},{class_level:'Basic 1',subject:'Math'}]);
  const check=rows=>validatePairs(rows,['Basic 1','Basic 2'],['Math']);
  check(pairs);
  for(const rows of [[],[pairs[0],pairs[0]],Array(51).fill(pairs[0]),[{class_level:'Basic 1',subject:'Retired'}]])
    assert.throws(()=>check(rows));
  assert.throws(()=>staffPairs({id:'T01',teaching_assignments:[]}));
});

test('bulk registration refuses partial or duplicate requests and omits mixed section',()=>{
  const student={studentUuid:randomUUID(),classLevel:'Basic 1',subClass:'Basic 1A'};
  const input={academicYear:'2026/2027',term:'Term 1',classLevel:'Basic 1',examType:'Final',examCenter:'Hall',
    subjects:['Math'],students:[student]};
  assert.equal(bulkPayload(input).class_section,'Basic 1A');
  const mixed=[student,{...student,studentUuid:randomUUID(),subClass:'Basic 1B'}];
  assert.ok(!('class_section' in bulkPayload({...input,students:mixed})));
  for (const bad of [{students:[student,student]},{students:[{...student,blocked:'Prior exam'}]},
    {students:[{...student,studentUuid:'display-code'}]},{students:Array(1001).fill(student)},
    {subjects:['Math','math']},{subjects:Array.from({length:31},(_,i)=>String(i))},{term:''},{academicYear:''}])
    assert.throws(()=>bulkPayload({...input,...bad}));
});

test('a cancelled exam or a mismatched verification blocks selection',()=>{
  const scope={academic_year:'2026/2027',term:'Term 1',class_level:'Basic 1',sub_class:'Basic 1A'};
  const ids={school_id:1,period_id:randomUUID(),class_catalog_id:randomUUID(),subclass_catalog_id:randomUUID()};
  const student_id=randomUUID();
  const record={...scope,...ids,student_id,class_section:scope.sub_class,status:'Active',report_scope_verified:true};
  const review={...scope,...ids,complete:true,students:[{student_id,exam_registered:false,verification_status:'verified',registrations:[record]}]};
  assert.equal(examCandidates(review,[],scope)[0].blocked,'');
  assert.match(examCandidates(review,[{student_id,status:'Cancelled',exam_type:'Midterm'}],scope)[0].blocked,/Prior exam/);
  record.class_section='Basic 1B';
  assert.match(examCandidates(review,[],scope)[0].blocked,/unverified/);
  for(const status of [401,403,409,422])assert.ok(examError({status}));
});

test('eligibility for one learner does not authorize another learner in that class',()=>{
  const scope={year:'2026/2027',term:'Term 1',classLevel:'Basic 1',subject:'Math'};
  const rows=['one','two'].map(studentId=>({...scope,studentId,subjects:['Math'],scoreEntryReady:studentId==='one',
    scoreEntryStatus:'ready',scoreEntrySubjects:['Math']}));
  assert.equal(registeredForSubject(rows,scope,{id:'one'}),true);
  assert.equal(registeredForSubject(rows,scope,{id:'two'}),false);
});

test('a replay must match current sections and unique index numbers',()=>{
  const students=['Basic 1A','Basic 1B'].map(subClass=>({studentUuid:randomUUID(),subClass}));
  const scope={academicYear:'2026/2027',term:'Term 1',classLevel:'Basic 1',examType:'Final',examCenter:'Hall',subjects:['Math']};
  const input={...scope,students};
  const rows=students.map((s,i)=>({...scope,id:randomUUID(),studentId:s.studentUuid,subClass:s.subClass,indexNumber:'IX'+i}));
  assert.deepEqual(confirmBatch(input,rows,rows),rows);
  assert.throws(()=>confirmBatch(input,rows,[rows[0],{...rows[1],subClass:'Basic 1A'}]));
  const duplicate=[rows[0],{...rows[1],indexNumber:rows[0].indexNumber}];
  assert.throws(()=>confirmBatch(input,duplicate,duplicate));
});
