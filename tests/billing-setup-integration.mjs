// Fully synthetic sessions. No request to a school service.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const page=await browser.newPage();
const base=process.env.TEST_BASE_URL || 'http://127.0.0.1:5184';
const settings={academicYear:'2026/2027',academicTerm:'Term 1'};
const sub={id:randomUUID(),role:'sub_admin',full_name:'Accounts test',is_active:true};
const learner={id:randomUUID(),full_name:'Test learner',student_id_code:'TEST-1',class_level:'Basic 1',class_section:'Basic 1A',status:'Active'};
let snapshot={...settings,version:0,feeSchedule:{},stationerySchedule:[]};
const errors=[],calls=[],invoices=[];
let additional=[];
const fees=[],alerts=[];
let retainAllocation=false;
page.setDefaultTimeout(12000);
page.on('pageerror',e=>errors.push(e.stack));
page.on('dialog',d=>{alerts.push(d.message());return d.accept();});
await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname.split('/api/v1').pop();
  const write=req.method()==='PUT';
  let json=[];
  if(path==='/academic/settings')json=settings;
  if(path==='/students')json=[learner,...additional];
  if(path==='/academic/catalog/classes')json=['Basic 1'];
  if(path==='/academic/catalog/subclasses')json=['Basic 1A','Basic 1B'];
  if(path==='/users')json=[sub];
  if(path==='/users/me')json=sub;
  if(path==='/users/'+sub.id){
    if(write && retainAllocation){
      Object.assign(sub,req.postDataJSON());

    }
    json={user:sub};
  }
  if(path==='/finance/fee-templates'){
    calls.push(req.method());
    if(write){
      const {expectedVersion,...data}=req.postDataJSON();
      assert.equal(expectedVersion,snapshot.version);
      snapshot={...data,version:expectedVersion+1};
    }
    json=snapshot;
  }
  if(path==='/finance/fees')json=fees;
  if(path==='/finance/bills/student' && req.method()==='POST'){
    const bill=req.postDataJSON();
    const target=[learner,...additional].find(row=>row.id===bill.student_id);
    assert.equal(bill.class_level,target.class_level);
    assert.equal(bill.class_section,target.class_section);
    assert.ok(req.headers()['idempotency-key']);
    invoices.push(bill);
    json={bill_id:randomUUID(),total_billed:bill.total_payable};
    fees.push({...bill,id:json.bill_id,billed_amount:bill.total_payable,paid_amount:0,balance:bill.total_payable});
  }
  await route.fulfill({json});
});
const button=name=>page.getByRole('button',{name,exact:true});
async function open(role,id){
  await page.goto(base+'/tests/store-harness.html?view=score-admin');
  await page.evaluate(({role,id})=>{
    localStorage.setItem('says_admin_active_nav','Official Fee Schedule');
    window.mountStore(role,true,id);
  },{role,id});
  if(role==='head_admin') await button(/Basic School/).first().click();
  await page.waitForFunction(()=>window.testStore?.lastSyncedAt);
}
try{
  await open('head_admin',randomUUID());
  const bulk=button(/Bulk Post to Class/);
  assert.ok(await bulk.isDisabled());
  await button(/Single Student Bill/).click();
  await page.locator('select').filter({hasText:'Choose Student to Bill'}).selectOption({index:1});
  const single=button(/Post Single Bill to Ledger/);
  await single.waitFor();
  assert.ok(await single.isDisabled());
  assert.ok(await button('Advanced Post Dialog').isDisabled());
  await button('Open Rates & Schedule').click();
  const codes=page.getByLabel('Income account code');
  await codes.first().waitFor();
  for (const input of await codes.all())await input.fill('INCOME');
  await button('Save class rates to database').click();
  await page.getByText(/Saved and verified in the database/).waitFor();
  assert.deepEqual(calls.slice(-2),['PUT','GET']);
  assert.equal(snapshot.version,1);
  assert.ok(snapshot.feeSchedule['Basic 1A'].baseBill.every(row=>row.id && row.accountCode==='INCOME'));
  assert.ok(await bulk.isEnabled());
  await button(/Single Student Bill/).click();
  assert.ok(await single.isEnabled());
  await button('Sub Admin billing classes').click();
  await page.getByLabel('Sub Admin',{exact:true}).selectOption(sub.id);
  await page.getByLabel('Billing class',{exact:true}).selectOption('Basic 1B');
  await button('Save billing class').click();
  await page.getByText(/backend did not retain/).waitFor();
  retainAllocation=true;
  await button('Save billing class').click();
  await page.getByText(/Saved and verified billing class/).waitFor();
  await open('sub_admin',sub.id);
  await page.getByText(/Assigned billing class · Basic 1B/).waitFor();
  assert.ok(await bulk.isDisabled());
  assert.equal(await button('Sub Admin billing classes').count(),0);
  sub.main_class='Basic 1';
  await button('Refresh billing setup').click();
  await page.getByText(/Saved compulsory rates verified/).waitFor();
  assert.ok(await bulk.isEnabled());
  // The browser has stale default Creche rates. A verified catalogue should
  // supply both the displayed accounts and compulsory prices without a PUT.
  learner.class_level='Creche';
  learner.class_section='Creche';
  snapshot.feeSchedule.Creche={baseBill:[{id:'T',details:'Tuition',amount:321,account_code:'INC1'}],optionalBills:[]};
  const writes=calls.filter(m=>m==='PUT').length;
  await open('head_admin',randomUUID());
  await button(/Nursery \/ Creche/).first().click();
  await page.getByText(/Saved compulsory rates verified/).waitFor();
  assert.ok(await bulk.isEnabled());
  await button('Open Rates & Schedule').click();
  assert.equal(await codes.first().inputValue(),'INC1');
  await codes.first().fill('EDIT');
  assert.ok(await bulk.isDisabled());
  snapshot.feeSchedule.Creche.baseBill[0].account_code='INC2';
  snapshot.version++;
  await button('Refresh billing setup').click();
  await page.locator('#billing-rates').getByText(/Database version 2/).waitFor();
  assert.equal(await codes.first().inputValue(),'EDIT');
  assert.ok(await bulk.isDisabled());
  await button('Load saved rates').click();
  await page.getByText(/Saved compulsory rates verified/).waitFor();
  assert.equal(await codes.first().inputValue(),'INC2');
  assert.ok(await bulk.isEnabled());
  assert.equal(calls.filter(m=>m==='PUT').length,writes);
  assert.deepEqual(invoices,[]);
  sub.main_class='Kindergarten 1B';
  learner.class_level='Kindergarten 1';
  learner.class_section='Kindergarten 1B';
  additional=['B','A'].map(section=>({...learner,id:randomUUID(),full_name:'Learner '+section,
    student_id_code:'TEST-'+section,class_section:'Kindergarten 1'+section}));
  snapshot.feeSchedule[sub.main_class]=snapshot.feeSchedule.Creche;
  await open('sub_admin',sub.id);
  await page.getByText(/Saved compulsory rates verified/).waitFor();
  assert.ok(await button(/Nursery \/ Creche/).first().isDisabled());
  await bulk.click();
  await button('Done / Dismiss').click();
  const notice=page.waitForEvent('dialog');
  await bulk.click();
  assert.match((await notice).message(),/2 already billed/);
  assert.deepEqual(invoices.map(b=>b.student_id).sort(),[learner.id,additional[0].id].sort());
  assert.ok(invoices.every(b=>b.total_payable===321 && b.items_breakdown[0].catalog_item_id==='T'));
  sub.billing_all_classes=true;
  sub.main_class=null;
  learner.class_level='Basic 1';
  learner.class_section='Basic 1A';
  learner.id=randomUUID();
  learner.student_id_code='NEW-1';
  additional=[{...learner,id:randomUUID(),student_id_code:'NEW-2',full_name:'Second learner'}];
  await open('head_admin',randomUUID());
  await button('Sub Admin billing classes').click();
  await page.getByLabel('Sub Admin',{exact:true}).selectOption(sub.id);
  assert.ok(await page.getByLabel('Billing class',{exact:true}).isDisabled());
  await open('sub_admin',sub.id);
  await page.getByText(/Assigned billing class · All classes/).waitFor();
  await button(/Nursery \/ Creche/).first().click();
  await button('Nursery 2').click();
  await button(/Basic School/).first().click();
  await button('Basic 9B').click();
  await button('Basic 1A').click();
  await button(/Single Student Bill/).click();
  await page.locator('select').filter({hasText:'Choose Student to Bill'}).selectOption({index:1});
  await single.click();
  await button('Done / Dismiss').click();
  assert.equal(invoices.length,3);
  await button(/Entire Class Bill/).first().click();
  await bulk.click();
  await button('Done / Dismiss').click();
  const duplicate=page.waitForEvent('dialog');
  await bulk.click();
  assert.match((await duplicate).message(),/2 already billed/);
  assert.deepEqual(invoices.slice(2).map(b=>b.student_id).sort(),[learner.id,additional[0].id].sort());
  await button(/Kindergarten/).first().click();
  assert.equal(invoices.length,4);
  assert.deepEqual(errors,[]);
  console.log('PASS billing setup, PUT/readback, allocation, posting gates and refresh');
} catch(e){
  console.error(alerts,errors,(await page.locator('body').innerText()).slice(780,1640));throw e;
} finally {await browser.close();}
