// Isolated synthetic API shared by independent administrator and teacher contexts.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const scope={academic_year:'2026/2027',term:'Term 1',class_level:'Kindergarten 2',sub_class:'Kindergarten 2A'};
const ids={school_id:1,period_id:randomUUID(),class_catalog_id:randomUUID(),subclass_catalog_id:randomUUID()};
const catalog=['year','term','class','subclass','subclass','subject'].map((kind,i)=>({
  id:i===2?ids.class_catalog_id:i===3?ids.subclass_catalog_id:randomUUID(),kind,is_active:true,
  parent_name:kind==='subclass'?scope.class_level:'',name:[...Object.values(scope),'Kindergarten 2B','Mathematics'][i]}));
const forms=[],setup={catalog,form_assignments:forms,periods:[{id:ids.period_id,year_id:catalog[0].id,term_id:catalog[1].id}]};
const students=['Ada','Ben','Cy','Di','Eva','Fox','Other'].map((full_name,i)=>({
  id:randomUUID(),student_id_code:'TEST-'+i,full_name,class_level:scope.class_level,sub_class:i===6?'Kindergarten 2B':scope.sub_class}));
const roster=students.slice(0,6).map((s,i)=>{
 const verification_status=['missing','unverified','verified','conflict','missing','unverified'][i];
 return {student_id:s.id,student_name:s.full_name,student_code:s.student_id_code,verification_status,bulk_eligible:![2,3].includes(i),exam_registered:false,
   registrations:verification_status==='missing'?[]:[{...scope,...ids,student_id:s.id,id:randomUUID(),class_section:scope.sub_class,status:'Active',report_scope_verified:i===2}]};
});
const teacher={user_id:randomUUID(),teacher_name:'Teacher One',staff_record_id:randomUUID(),staff_code:'T1'};
const assignments=[teacher],keys=new Map(),exams=[],errors=[];
let conflict=true,lose=true,attempts=0,commits=0;
const updated=s=>({...scope,...ids,id:s.registrations[0]?.id||randomUUID(),student_id:s.student_id,class_section:scope.sub_class,status:'Active',report_scope_verified:true});
function commit(s){
 const record=updated(s);
 Object.assign(s,{verification_status:'verified',bulk_eligible:false,registrations:[record]});
 return record;
}
async function session(view,role,nav,id=randomUUID()){
 const page=await browser.newPage();
 page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(45000);
 page.on('pageerror',err=>errors.push(err.message));
 const denied=role==='teacher' && id!==teacher.user_id;
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.split('/api/v1').pop(),method=req.method();
  const body=req.postDataJSON();
  let json=[];
  if(path==='/students')json=denied?[students.at(-1)]:students;
  if(path==='/sims/staff/list')json={staff:[{...teacher,id:teacher.staff_record_id}]};
  if(path==='/academic/settings')json={academicYear:scope.academic_year,academicTerm:scope.term};
  if(path==='/academic/catalog/years')json=[scope.academic_year];
  if(path==='/academic/catalog/terms')json=[scope.term];
  if(path==='/academic/catalog/classes')json=[scope.class_level];
  if(path==='/academic/catalog/subclasses')json=[scope.sub_class];
  if(path==='/academic/catalog/subjects')json=[catalog[5]];
  if(path==='/academic/teaching-assignments')json=denied?[{user_id:id,classes:['Kindergarten 2B']}]:assignments;
  if(path==='/class-teachers/dashboard')json={teacher:{class_assigned:denied?'Kindergarten 2B':scope.sub_class}};
  if(path==='/academic/report-setup')json=setup;
  if(path.includes('/report-setup/'))assert.ok(req.headers().authorization?.startsWith('Bearer '));
  if(path==='/academic/report-setup/enrollments'){
    assert.deepEqual(Object.fromEntries(url.searchParams),scope);
    json={...scope,...ids,students:roster,complete:true};
  }
  if(path.endsWith('/enrollments/bulk')){
    attempts++;
    const key=req.headers()['idempotency-key'];
    assert.equal(method,'PUT');assert.ok(key);
    assert.deepEqual(body.students,[{student_id:roster[0].student_id,expected_registration_id:null},
      {student_id:roster[1].student_id,expected_registration_id:roster[1].registrations[0].id}]);
    assert.equal(body.signed_register_confirmed,true);
    if(conflict){conflict=false;return route.fulfill({status:409,json:{detail:{message:'Register changed'}}});}
    if(!keys.has(key)){
      commits++;
      keys.set(key,{body,json:{verified_count:2,changed_count:2,registrations:roster.slice(0,2).map(commit)}});
    }
    if(lose){lose=false;return route.abort('connectionreset');}
    assert.deepEqual(keys.get(key).body,body);
    json=keys.get(key).json;
  }else if(path.includes('/enrollments/')){
    const s=roster.find(s=>path.endsWith(s.student_id));
    assert.equal(body.expected_registration_id,s.registrations[0]?.id||null);
    json=commit(s);
  }
  if(path.includes('/form-assignments/')){
    assert.deepEqual(body.assignments,[{class_level:scope.class_level,sub_class:scope.sub_class}]);
    forms.push({user_id:teacher.user_id,period_id:ids.period_id,class_id:ids.class_catalog_id,subclass_id:ids.subclass_catalog_id});
    json={user_id:teacher.user_id,period_id:ids.period_id,assignment_count:1};
  }
  if(path==='/sims/staff/'+teacher.staff_record_id){
    if(method==='PATCH'){
    Object.assign(teacher,body.teaching_assignments[0],{classes:[scope.sub_class],subjects:['Mathematics']});teacher.teaching_assignments=body.teaching_assignments;
    }
    json={id:teacher.staff_record_id,user_id:teacher.user_id,teaching_assignments:teacher.teaching_assignments||[]};
  }
  if(path==='/exams/register' && method==='POST'){
    assert.equal(body.student_id,students[0].id);
    assert.equal(body.class_section,scope.sub_class);
    assert.equal(body.academic_year,scope.academic_year);
    assert.equal(body.term,scope.term);
    roster[0].exam_registered=true;
    exams.push({...body,id:randomUUID()});json={registration:exams[0]};
  }
  if(path==='/exams/registrations')json=role!=='teacher' || (!denied && forms.length && teacher.subject && roster[0].verification_status==='verified')
    ? exams.map(row=>role==='teacher'?{...row,score_entry_status:'ready',score_entry_ready:true,score_entry_subjects:['Mathematics']}:row) : [];
  await route.fulfill({json});
 });
 await page.goto((process.env.TEST_BASE_URL||'http://127.0.0.1:5184')+'/tests/store-harness.html?view='+view);
 await page.evaluate(({role,nav,id,denied})=>{
   localStorage.setItem('says_'+(role==='teacher'?'teacher':'admin')+'_active_nav',nav);
   window.mountStore(role,true,id,role==='teacher'?{teacher_designation:'class_teacher',classAssigned:denied?'Kindergarten 2B':'Kindergarten 2A'}:{accountRole:role==='head_admin'?'admin':role});
 },{role,nav,id,denied});
 return page;
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function open(p){
 await button(p,'Term Enrolment Verification').click();
 const panel=p.locator('.term-review');
 await panel.getByLabel('Academic year').selectOption(scope.academic_year);
 await panel.getByLabel('Academic term').selectOption(scope.term);
 await panel.getByLabel('Class level').selectOption(scope.class_level);
 await panel.getByLabel('Subclass').selectOption(scope.sub_class);
 await panel.getByLabel('Select Ada').waitFor();
 return panel;
}
try{
 const page=await session('score-admin','head_admin','Academics');
 const panel=await open(page);
 assert.equal(await panel.getByText('Other',{exact:true}).count(),0);
 for(const name of ['Ada','Cy','Di'])assert.ok(await panel.getByLabel('Select '+name).isDisabled());
 const original=structuredClone(roster[2]);
 const dialog=page.getByRole('dialog');
 async function confirm(){
   const box=dialog.getByRole('checkbox');
   assert.ok(!await box.isChecked());
   assert.ok(await button(dialog,'Confirm Verification').isDisabled());
   await dialog.getByLabel('Reason for verification').fill('Signed register reviewed');
   await box.check();await button(dialog,'Confirm Verification').click();
 }
 for(const label of ['Register changed','Retry verification']){
  await panel.getByLabel(/I checked missing/).check();
  await panel.getByLabel('Search learners').fill('Ada');
  await panel.getByLabel('Select Ada').check();
  await panel.getByLabel('Search learners').clear();
  await panel.getByLabel('Select Ben').check();
  await button(panel,'Verify Selected Students').click();
  await confirm();
  await panel.getByText(label,{exact:false}).first().waitFor();
  if(!attempts||attempts===1)assert.equal(commits,0);
 }
 await button(dialog,'Retry verification').click();
 await panel.getByText(/Verified 2 learners/).waitFor();
 assert.equal(keys.size,1);assert.equal(commits,1);assert.equal(attempts,3);
 assert.deepEqual(roster[2],original);
 for(const name of ['Eva','Fox']){
   await button(panel.getByRole('row').filter({hasText:name}),'Verify').click();await confirm();
   await panel.getByText('Enrolment verified for '+name+'.').waitFor();
 }
 await button(panel,'Open Teacher Assignments').click();
 await panel.getByLabel('Teacher',{exact:true}).selectOption(teacher.user_id);
 await panel.getByLabel('Assignment reason').fill('Approved form assignment');
 await button(panel,'Assign to Kindergarten 2A for Term 1').click();
 await panel.getByText('Form teacher assignment saved.').waitFor();
 await panel.getByLabel('Teacher',{exact:true}).selectOption(teacher.user_id);
 await panel.getByLabel(/Subject allocation/).selectOption('Mathematics');
 await button(panel,'Add subject to Kindergarten 2').click();
 await panel.getByText('Teaching allocation saved.').waitFor();
 await button(panel,'Open Exam Registration').click();
 await page.getByLabel('Exam candidate').selectOption(students[0].id);
 await button(page,'Confirm Candidate Examination Registration').click();
 await page.getByText(/Candidate Ada .*registered for/).waitFor();
 await button(page,'Term Enrolment Verification').click();
 await panel.getByText(/1 learner with active subjects/).waitFor();
 const fresh=await session('score-admin','head_admin','Academics');
 assert.ok(await (await open(fresh)).getByLabel('Select Ada').isDisabled());
 const sub=await session('score-admin','sub_admin','Academics');
 await sub.getByText(/Academics Hub/).first().waitFor();
 assert.equal(await button(sub,'Term Enrolment Verification').count(),0);
 const allowed=await session('teacher-classes','teacher','Score Sheet [Entry]',teacher.user_id);
 await allowed.getByLabel('Subject title').locator('option',{hasText:'Mathematics'}).waitFor({state:'attached'});
 const other=await session('teacher-classes','teacher','Score Sheet [Entry]');
 await other.getByRole('button',{name:'Refresh registered subjects'}).waitFor();
 assert.equal(await other.getByLabel('Subject title').locator('option',{hasText:'Mathematics'}).count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS section review, conflict, same-key retry, individual, assignments, exam, new sessions and teacher scope');
}catch(err){
 for(const c of browser.contexts().slice(-1)) for(const p of c.pages())console.error((await p.locator('body').innerText()).slice(-1150));
 throw err;
}finally{await browser.close();}
