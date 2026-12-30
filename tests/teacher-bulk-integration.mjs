// Fully synthetic sessions. No request to a school service.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const page=await browser.newPage();
const base=process.env.TEST_BASE_URL || 'http://127.0.0.1:5184';
const subjects=['Math','Science',...Array.from({length:10},(_,i)=>'Synthetic school subject '+i)];
const teacher={main_class:'Basic 1A',id:randomUUID(),staff_id:'T01',full_name:'Teacher A',role:'teacher',user_id:randomUUID(),
  teaching_assignments:[{class_level:'Basic 1',subject:'Math',extra:'ignored'}]};
const settings={academicYear:'2026/2027',academicTerm:'Term 1'};
const sections=['Basic 1A','Basic 1B'];
const students=['Ada','Bea','Cy','Di'].map((name,i)=>({id:randomUUID(),full_name:name,student_id_code:'TEST-'+i,
  class_level:'Basic 1',class_section:sections[i%2]}));
const scope={academic_year:settings.academicYear,term:settings.academicTerm,class_level:'Basic 1'};
const exams=[{...scope,id:randomUUID(),student_id:students[2].id,subjects:['Math'],status:'Cancelled',class_section:sections[0]}];
let conflictKey;
const posts=[],patches=[],errors=[];
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(45000);
page.on('pageerror',e=>errors.push(e.message));
page.on('dialog',d=>d.accept());
await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.split('/api/v1').pop();
  assert.equal(url.origin,new URL(base).origin);
  let json=[];
  if(path==='/academic/settings')json=settings;
  if(path==='/students')json=students;
  if(path==='/academic/catalog/years')json=[settings.academicYear];
  if(path==='/academic/catalog/terms')json=[settings.academicTerm];
  if(path==='/academic/catalog/classes')json=['Basic 1','Basic 2'];
  if(path==='/academic/catalog/subclasses')json=sections;
  if(path==='/academic/catalog/subjects')json=[...subjects,{name:'Archived',is_active:false}];
  if(path==='/sims/staff/list')json={staff:[teacher]};
  if(path==='/sims/staff/'+teacher.id){
    if(req.method()==='PATCH'){
      patches.push(req.postDataJSON());
      teacher.teaching_assignments=patches.at(-1).teaching_assignments;
    }
    json=teacher;
  }
  if(path==='/academic/report-setup/enrollments'){
    const sub_class=url.searchParams.get('sub_class');
    const ids={...scope,sub_class,school_id:1,period_id:randomUUID(),class_catalog_id:randomUUID(),subclass_catalog_id:randomUUID()};
    json={...ids,complete:true,students:students.filter(s=>s.class_section===sub_class).map(s=>({
      student_id:s.id,student_name:s.full_name,student_code:s.student_id_code,verification_status:s.full_name==='Di'?'unverified':'verified',
      exam_registered:false,registrations:[{...ids,id:randomUUID(),class_section:sub_class,student_id:s.id,report_scope_verified:true,status:'Active'}]
    }))};
  }
  if(path==='/exams/registrations')json=exams;
  if(path==='/exams/register/bulk'){
    const body=req.postDataJSON();
    if (!conflictKey) {
      conflictKey=req.headers()['idempotency-key'];
      return route.fulfill({status:409,json:{detail:{message:'Conflicting examination'}}});
    }
    posts.push({body,key:req.headers()['idempotency-key']});
    if(posts.length===1){
      for (const student_id of body.student_ids) exams.push({...scope,student_id,id:randomUUID(),subjects:body.subjects,exam_type:body.exam_type,exam_center:body.exam_center,index_number:'EXAM-'+exams.length,
        class_section:students.find(s=>s.id===student_id).class_section,status:'Active'});
      return route.abort('failed');
    }
    return route.fulfill({json:exams.slice(1),status:201});
  }
  await route.fulfill({json});
});
async function open(nav){
  await page.goto(base+'/tests/store-harness.html?view=score-admin');
  await page.evaluate(({nav,id})=>{
    localStorage.setItem('says_admin_active_nav',nav);
    window.mountStore('head_admin',true,id,{accountRole:'admin'});
  },{nav,id:randomUUID()});
}
const button=name=>page.getByRole('button',{name,exact:true});
try {
  await open('Classes & Staff');
  await button('Assign teacher subjects').click();
  await page.locator('#tsa-teacher').selectOption(teacher.id);
  await button('Select All Subjects').click();
  await button('Save Allocations').click();
  await page.getByText(/Saved and verified 12/).waitFor();
  assert.deepEqual(patches[0],{teaching_assignments:subjects.map(subject=>({class_level:'Basic 1',subject}))});
  await open('Classes & Staff');
  await button('Assign teacher subjects').click();
  await page.locator('#tsa-teacher').selectOption(teacher.id);
  await page.getByText(/Main class Basic 1A/).waitFor();
  assert.equal(await page.locator('.tsa-checklist input:checked').count(),12);
  await button('Add Another Class').click();
  await page.locator('#allocation-level').selectOption('Basic 2');
  await page.getByLabel('Science',{exact:true}).check();
  await button('Save Allocations').click();
  await page.getByText(/Saved and verified 13/).waitFor();
  await button('Remove Basic 1 Math').click();
  await button('Save Allocations').click();
  await page.getByText(/Saved and verified 12/).waitFor();
  assert.deepEqual(patches[2].teaching_assignments.at(-1),{class_level:'Basic 2',subject:'Science'});
  assert.equal(teacher.main_class,'Basic 1A');
  await open('Register for Exams');
  await button('Bulk Class Exam Registration').click();
  await page.getByLabel('Target class level').selectOption('Basic 1');
  await page.getByText(/2 eligible/).waitFor();
  assert.ok(await page.getByLabel(/Cy · TEST/).isDisabled());
  assert.ok(await page.getByLabel(/Di · TEST/).isDisabled());
  await page.getByLabel('Select all eligible learners').check();
  await page.getByText('Math',{exact:true}).first().click();
  await page.getByRole('button',{name:/Review Registration/}).click();
  assert.ok(await button('Confirm Registration').isDisabled());
  await page.getByLabel(/I confirm that/).check();
  await button('Confirm Registration').click();
  await page.getByText(/Conflicting examination/).waitFor();
  assert.equal(exams.length,1);
  await page.getByText(/2 eligible/).waitFor();
  await page.getByLabel('Select all eligible learners').check();
  await page.getByText('Math',{exact:true}).first().click();
  await page.getByRole('button',{name:/Review Registration/}).click();
  assert.ok(await button('Confirm Registration').isDisabled());
  await page.getByLabel(/I confirm that/).check();
  await button('Confirm Registration').click();
  await button('Retry identical request').click();
  await page.getByText(/Confirmed 2 registrations/).waitFor();
  assert.equal(posts.length,2);
  assert.notEqual(posts[0].key, conflictKey);
  assert.match(posts[0].key,/^[\da-f-]{36}$/);
  assert.deepEqual(posts[0],posts[1]);
  assert.deepEqual(posts[0].body.student_ids,students.slice(0,2).map(s=>s.id));
  assert.deepEqual(Object.keys(posts[0].body).sort(),['academic_year','class_level','exam_center','exam_type','student_ids','subjects','term']);
  assert.equal(new Set(exams.slice(1).map(row=>row.index_number)).size,2);
  await open('Register for Exams');
  await page.getByRole('button',{name:/Exam Roster/}).click();
  await button('Print Hall Passes (2)').click();
  assert.equal(await page.locator('.exam-passes article').count(),2);
  assert.deepEqual(errors,[]);
  console.log('PASS ordered staff pairs, verified mixed sections, prior exam blocking, lost reply and exact replay');
} catch(error) {
  console.error(errors,(await page.locator('body').innerText()).slice(-780)); throw error;
} finally {await browser.close();}
