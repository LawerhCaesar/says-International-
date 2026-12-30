// Fully synthetic sessions. No request to a school service.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const page=await browser.newPage();
const base=process.env.TEST_BASE_URL || 'http://127.0.0.1:5184';
page.setDefaultTimeout(10000);
const roster=['A','B'].map(letter=>({id:randomUUID(),full_name:'Learner '+letter,student_id_code:'TEST-'+letter,class_level:'Basic 1',class_section:'Basic 1'+letter,sub_class:'Basic 1'+letter,rfid_card_code:'TEST-CARD-'+letter,status:'Active'}));
const logs=roster.map(s=>({id:randomUUID(),student_id:s.id,student_name:s.full_name,date:'2026-12-20',status:'Absent'}));
const errors=[],writes=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname.replace('/api/v1','');
  let json=[];
  if(path==='/students') json=roster;
  if(path==='/attendance/logs') json={logs};
  if(path==='/academic/settings') json={academicYear:'2026/2027',academicTerm:'Term 1'};
  if(req.method()==='POST' && path.startsWith('/attendance/')){
    writes.push(path);
    if(path==='/attendance/scan'){
      logs.push({id:randomUUID(),student_id:roster[0].id,date:new Date().toISOString().slice(0,10),scan_type:req.postDataJSON().scan_type});
      json={success:true};
    }
  }
  await route.fulfill({json});
});
const name='Attendance & SMS Control';
const link=page.getByRole('button',{name,exact:true});
async function open(role,designation){
  const admin=role==='head_admin';
  await page.goto(base+'/tests/store-harness.html?view='+(admin?'score-admin':'teacher-classes'));
  await page.evaluate(({role,designation,id})=>{
    localStorage.setItem('says_teacher_active_nav','Dashboard');
    window.mountStore(role,true,id,{teacher_designation:designation,classAssigned:'Basic 1A',main_class:'Basic 1A'});
  },{role,designation,id:randomUUID()});
  await page.waitForFunction(()=>window.testStore?.lastSyncedAt);
}
try{
  await open('teacher','class_teacher');
  await link.click();
  await page.getByText('Learner A',{exact:true}).first().waitFor();
  assert.equal(await page.getByText('Learner B',{exact:true}).count(),0);
  assert.ok(await page.getByRole('button',{name:/Notify Absent Guardians/}).isDisabled());
  await page.getByRole('checkbox',{name:/Send Arrival/}).uncheck();
  await page.locator('select').filter({has:page.locator('option[value="morning"]')}).selectOption('morning');
  const reader=page.getByPlaceholder(/Tap \/ Scan Card/);
  await reader.fill('TEST-CARD-B');await reader.press('Enter');
  await page.getByText(/Card not found in your assigned class/).waitFor();
  assert.deepEqual(writes,[]);
  await reader.fill('TEST-CARD-A');await reader.press('Enter');
  await page.getByText(/Attendance saved:/).waitFor();
  await page.getByRole('button',{name:/History Register \(2\)/}).click();
  assert.equal(await page.getByText('Learner B',{exact:true}).count(),0);
  await open('teacher','subject_teacher');
  assert.equal(await link.count(),0);
  await open('head_admin');
  await link.click();
  await page.getByText('Learner B',{exact:true}).first().waitFor();
  assert.deepEqual(writes,['/attendance/scan']);
  assert.deepEqual(errors,[]);
  console.log('PASS class-only navigation, scoped roster, scans, history and unchanged admin access');
} catch(e){console.error(errors,(await page.locator('body').innerText()).slice(0,840));throw e;}
finally{await browser.close();}
