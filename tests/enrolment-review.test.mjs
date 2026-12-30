import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {bulkPayload,canReviewEnrolments,confirmVerification,eligible,reviewError,setupOptions,validateReview} from '../src/lib/enrolmentReview.js';
import {ensureTermEnrolment} from '../src/lib/termEnrolment.js';
import {api} from '../src/services/api.js';

const scope={academic_year:'2026/2027',term:'Term 1',class_level:'Kindergarten 2',sub_class:'Kindergarten 2A'};
const [year,term,level,section]=['year','term','class','subclass'].map((kind,i)=>({
 id:randomUUID(),kind,name:Object.values(scope)[i],parent_name:scope.class_level,is_active:true}));
const setup={form_assignments:[],catalog:[year,term,level,section,{...section,id:randomUUID(),name:'KG 2B',is_active:false}],
 periods:[{id:randomUUID(),year_id:year.id,term_id:term.id}]};
const options=setupOptions(setup,scope);
const review={...scope,school_id:1,period_id:options.period.id,class_catalog_id:level.id,subclass_catalog_id:section.id,complete:true};
const missing=()=>({student_id:randomUUID(),student_name:'Test learner',student_code:'CODE',verification_status:'missing',registrations:[],bulk_eligible:true,exam_registered:false});
const student=missing();
const saved={...review,student_id:student.student_id,id:randomUUID(),class_section:scope.sub_class,status:'Active',report_scope_verified:true};
const selected=[{student_id:student.student_id,expected_registration_id:saved.id}];

test('only supported administrators can open the register',()=>{
 for(const role of ['admin','sims_admin','super_admin'])assert.ok(canReviewEnrolments({role:'head_admin',accountRole:role}));
 for(const role of ['teacher','sub_admin','parent','student','accountant','headmaster_pre_auditor'])
  assert.equal(canReviewEnrolments({role:'head_admin',accountRole:role}),false);
});
test('complete and scoped enrolment review excludes inactive options and fails closed',()=>{
 assert.deepEqual(options.sections,[section]);
 const data={...review,students:[student]};
 assert.equal(validateReview(data,scope,options),data);
 for(const patch of [{complete:false},{sub_class:'Kindergarten 2B'},{period_id:randomUUID()},{students:[student,student]},{students:null}])
  assert.throws(()=>validateReview({...data,...patch},scope,options));
});
test('one atomic operation accepts at most 200 distinct eligible IDs and requires signed confirmation',()=>{
 const rows=Array.from({length:200},missing);
 const make=items=>bulkPayload(scope,items,'Signed',true);
 assert.equal(make(rows).students.length,200);
 assert.equal(make([student]).students[0].expected_registration_id,null);
 for(const items of [[],[...rows,student],[student,student],[{...student,bulk_eligible:false}],[{...student,student_id:'CODE'}]])
   assert.throws(()=>make(items));
 for(const verification_status of ['conflict','verified','unverified'])assert.ok(!eligible({...student,verification_status}));
 assert.throws(()=>bulkPayload(scope,rows,' ',true));
 assert.throws(()=>bulkPayload(scope,rows,'Signed',false));
});
test('wrong scope, ID, incomplete counts and false verification never confirm a save',()=>{
 const valid={verified_count:1,changed_count:1,registrations:[saved]};
 confirmVerification(valid,review,selected,true);
 confirmVerification({...valid,registrations:[{...saved,status:'Enrolled',class_section:'A'}]},review,selected,true);
 for(const change of [{student_id:randomUUID()},{id:randomUUID()},{class_section:'B'},{period_id:null},{report_scope_verified:false},{school_id:2}])
  assert.throws(()=>confirmVerification({...valid,registrations:[{...saved,...change}]},review,selected,true));
 assert.throws(()=>confirmVerification({...valid,verified_count:0},review,selected,true));
});
test('authenticated semester reads retain verification metadata and Active alone is insufficient',async()=>{
 globalThis.localStorage={getItem:k=>k==='auth_token'?'synthetic':null};
 globalThis.fetch=async(url,opts)=>{
  assert.ok(opts.headers.Authorization?.startsWith('Bearer '));
  return new Response(JSON.stringify([saved]),{headers:{'Content-Type':'application/json'}});
 };
 assert.deepEqual(await api.getSemesterRegistrations(),[saved]);
 await assert.rejects(ensureTermEnrolment({getSemesterRegistrations:async()=>[{...saved,report_scope_verified:undefined}]},
  {studentId:saved.student_id,academicYear:scope.academic_year,term:scope.term,classLevel:scope.class_level,classSection:scope.sub_class}),/unverified/);
});
test('permissions, validation, conflicts and service errors remain distinct',()=>{
 for(const [status,pattern] of [[401,/sign in/],[403,/permission/],[404,/not found/],[409,/Conflict/],[422,/Invalid term/],[500,/retry/],[503,/retry/]])
   assert.match(reviewError({status,message:'Invalid term'}),pattern);
});
