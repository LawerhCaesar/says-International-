// Synthetic records only. No network request reaches the backend.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
const appId='11111111-1111-4111-8111-111111111111',studentId='22222222-2222-4222-8222-222222222222';
let apps=[],students=[],fees=[],calls=[],failBill=false;
const enrolments = new Map();
await page.route('**/api/**',async route=>{
 const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1',''),method=req.method(),body=path==='/admissions/applications' && method==='POST' ? JSON.parse(req.postData().match(/\r\n\r\n(\{[^]*?\})\r\n--/)[1]) : req.postDataJSON();
 calls.push({path,method,body,key:req.headers()['idempotency-key']});let value=[],status=200;
 if(path==='/academic/settings')value={academicYear:'2026/2027',academicTerm:'Term 1'};
 if(path==='/students')value=students;
 if(path==='/sims/semester-registration'){
   if(req.method()==='POST'){
     const input=req.postDataJSON();
     value={...input,id:'reg-'+input.student_id,status:'Active',report_scope_verified:true};
     enrolments.set(input.student_id,value);
   }else{
     const id=new URL(req.url()).searchParams.get('student_id');
     value=[...enrolments.values()].filter(row=>!id||row.student_id===id);
   }
 }
 if(path==='/finance/bills/readiness')value={ready:true,schedule_version:2,schedule_key:'Basic 7',compulsory_count:2};
 if(path==='/finance/fees')value=fees;
 if(path==='/finance/fee-templates')value={academicYear:'2026/2027',academicTerm:new URL(req.url()).searchParams.get('academicTerm'),version:2,stationerySchedule:[],feeSchedule:{
  'Basic 7':{baseBill:[{details:'Tuition',id:'T',amount:100,account_code:'INC'},{details:'Stationery',id:'S',amount:23.45,account_code:'INC'}],optionalBills:[]}
 }};
 if(path==='/admissions/applications'){
  if(method==='POST'){await new Promise(r=>setTimeout(r,100));apps=[{id:appId,...body,status:'Submitted'}];value=apps[0];}else value=apps;
 }
 if(path===`/admissions/applications/${appId}/enroll`){
  students=[{id:studentId,student_id_code:'REMALJ-2026-02FC2FFF',full_name:'Bortey Borketey',student_email:'bortey.borketey@remaljcarewell.edu.gh',application_id:appId,class_level:'Basic 7',status:'ACTIVE'}];
  apps=apps.map(a=>({...a,status:'Enrolled'}));value={student:students[0],application:apps[0]};
 }
 if(path==='/finance/bills/student'){
  if(failBill){status=500;value={detail:'Bill rejected'};}
  else{status=201;fees=[{id:'invoice-1',academic_year:'2026/2027',term:'Term 1',student_id:studentId,student_name:'Bortey Borketey',billed_amount:123.45,paid_amount:0,balance:123.45}];value={fee_id:'invoice-1',total_billed:123.45};}
 }
 if(path==='/students/onboard'){value={id:'33333333-3333-4333-8333-333333333333',student_id_code:'REMALJ-2026-NEW',full_name:'New learner',status:'ACTIVE'};students.push(value);}
 await route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
});
try{
 await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5179')+'/tests/store-harness.html?enabled=1');
 await page.waitForFunction(()=>window.testStore&&!window.testStore.isRefreshingBackend);
 const application={firstName:'Bortey',surname:'Borketey',dob:'2014-01-01',applyingClass:'Basic 7',classSection:'Basic 7B',academicYear:'2026/2027',academicTerm:'Term 1'};
 await page.evaluate(a=>Promise.all([window.testStore.submitApplication(a),window.testStore.submitApplication(a)]),application);
 await page.evaluate(a=>window.testStore.submitApplication(a),application);
 assert.equal(calls.filter(c=>c.path==='/admissions/applications'&&c.method==='POST').length,1);
 assert.equal(calls.filter(c=>c.path.endsWith('/enroll')).length,1);
 assert.equal(calls.find(c=>c.path.endsWith('/enroll')).body.initial_billed_amount,0);
 assert.equal(calls.filter(c=>c.path==='/students/onboard').length,0);
 await page.waitForFunction(()=>window.testStore.onboardedStudents.length===1);
 assert.equal(await page.evaluate(()=>window.testStore.onboardedStudents[0].studentEmail),'bortey.borketey@remaljcarewell.edu.gh');
 const bill={studentId,dueDate:"2027-01-15",verifyCatalogue:true,academicYear:'2026/2027',classLevel:'Basic 7',items:[{details:'Tuition',amount:100},{details:'Stationery',amount:23.45}],totalAmount:123.45,term:'Term 1'};
 let result=await page.evaluate(b=>window.testStore.postAcademicBill(b),bill);assert.equal(result.posted,1);
 await page.waitForFunction(()=>window.testStore.studentFees[0]?.billedAmount===123.45);
 assert.equal(await page.evaluate(()=>window.testStore.feeAccounts[0].billed),123.45);
 result=await page.evaluate(b=>window.testStore.postAcademicBill(b),bill);assert.equal(result.skipped,1);
 assert.equal(await page.evaluate(()=>window.testStore.studentFees[0].billedAmount),123.45,'a replay does not add the bill a second time');
 const posts=calls.filter(c=>c.path==='/finance/bills/student');assert.deepEqual(posts[0].body.items_breakdown.map(item=>item.catalog_item_id),['T','S']);
 assert.equal(posts.length,1);assert.equal(posts[0].body.student_id,studentId);
 failBill=true;result=await page.evaluate(b=>window.testStore.postAcademicBill(b),{...bill,term:"Term 2"});assert.equal(result.failed,1);
 assert.equal(await page.evaluate(()=>window.testStore.studentFees[0].billedAmount),123.45);
 await page.reload();await page.waitForFunction(()=>window.testStore?.studentFees[0]?.billedAmount===123.45&&!window.testStore.isRefreshingBackend);
 assert.equal(await page.evaluate(()=>window.testStore.onboardedStudents.length),1);
 await page.evaluate(()=>window.testStore.onboardStudent({fullName:'New learner',dob:'2015-01-01',level:'Basic 7',classSection:'Basic 7A'}));
 const onboard=calls.find(c=>c.path==='/students/onboard');assert.equal(onboard.body.initialBilledAmount,0);assert.equal(onboard.body.initial_billed_amount,0);
 assert.equal(enrolments.size,2);
 assert.equal(enrolments.get(studentId).class_section,'Basic 7B');
 assert.equal(onboard.body.academicYear,'2026/2027');
 assert.equal(onboard.body.term,'Term 1');
 assert.equal(enrolments.get('33333333-3333-4333-8333-333333333333').class_section,'Basic 7A');
 assert.deepEqual(errors,[]);
 console.log('PASS: one application, one enrollment/student with email, zero preset charges, exact UUID billing, unchanged posted amount after replay/reload, failed bill preserves balances.');
}finally{await browser.close();}
