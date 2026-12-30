// Isolated account creation, including simulated SMS and credential endpoints.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath:process.env.CHROME_EXECUTABLE });
const page = await browser.newPage({viewport:{width:1400,height:1100}});
page.setDefaultTimeout(10000);
let active = true, account, credential;
try {
  await page.route('**/api/**', async route => {
    const req=route.request(), path=new URL(req.url()).pathname.split('/api/v1').pop();
    let json=[];
    if(path==='/academic/catalog/classes') json={classes:[{name:'Basic 1'},{name:'Basic 2',active:false},{name:'Creche'}]};
    if(path==='/academic/catalog/subclasses') json={subclasses:[
      {className:'Basic 1',name:'Basic 1A',is_active:true},
      {className:'Basic 1',name:'Basic 1B',is_active:active},
      {className:'Basic 1',name:'Basic 1C',status:'Inactive'},
      {className:'Basic 2',name:'Basic 2A'}]};
    if(req.method()==='POST' && path==='/users') {
      account=req.postDataJSON();
      json={user:{...account,id:'test-user-id'}};
    }
    if(req.method()==='POST' && path==='/auth/class-teachers') {
      credential=req.postDataJSON();
      json={...credential,id:'test-credential'};
    }
    await route.fulfill({json});
  });
  await page.goto('http://127.0.0.1:5179/tests/store-harness.html?view=uac');
  await page.evaluate(()=>window.mountStore('head_admin',true,'admin-test'));
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await click('Create New User');
  await click('Subject Teacher');
  await click('Class Teacher');
  const main=page.getByLabel('Main Class',{exact:true}), section=page.getByLabel('Subclass',{exact:true});
  await main.selectOption('Basic 1');
  assert.deepEqual(await main.locator('option').allTextContents(),['Select main class','Basic 1','Creche']);
  assert.deepEqual(await section.locator('option').allTextContents(),['Select subclass','Basic 1A','Basic 1B']);
  await section.selectOption('Basic 1B');
  await main.selectOption('Creche');
  assert.equal(await section.count(),0);
  await main.selectOption('Basic 1');
  assert.equal(await section.inputValue(),'');
  await section.selectOption('Basic 1B');
  await page.getByPlaceholder(/Kwabena/).fill('Test Class Teacher');
  await page.locator('form input[type=email]').fill('teacher@example.invalid');
  await page.getByPlaceholder('024 123 4567').fill('0240000000');
  active=false;
  await click('Provision Account');
  await page.getByText(/The class or subclass changed/).waitFor();
  assert.equal(account,undefined);
  await main.selectOption('Basic 1');
  assert.equal(await section.locator('option').count(),2);
  await section.selectOption('Basic 1A');
  await click('Provision Account');
  await page.getByRole('button',{name:'Provision Account'}).waitFor({state:'detached'});
  for(const body of [account,credential]) {
    assert.equal(body.main_class,'Basic 1');
    assert.equal(body.class_assigned,'Basic 1');
    assert.equal(body.sub_class,'Basic 1A');
  }
  console.log('PASS active catalogue, stale selection rejection and separate class/section submission');
} finally {await browser.close();}
