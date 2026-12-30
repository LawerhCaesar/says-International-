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
    if(path==='/academic/catalog/classes') json={classes:[{name:'Basic 1'},{name:'Basic 2',active:false},{name:'Creche'},{name:'KG 1'},{name:'KG 2',status:'inactive'}]};
    if(path==='/academic/catalog/subclasses') json={subclasses:[
      {className:'Basic 1',name:'Basic 1A',is_active:true},
      {className:'Basic 1',name:'Basic 1B',is_active:active},
      {className:'Basic 1',name:'Basic 1C',status:'Inactive'},
      {className:'KG 1',name:'KG 1A'},
      {className:'KG 1',name:'KG 1B',active},
      {className:'KG 1',name:'KG 1C',active:false},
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
  const base = process.env.UAC_TEST_URL || 'http://127.0.0.1:5179';
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  for (const role of ['Subject Teacher','Class Teacher','Pre-school Teacher']) {
    active = true;
    account = credential = undefined;
    const preschool = role === 'Pre-school Teacher';
    const level = preschool ? 'KG 1' : 'Basic 1';
    await page.goto(base + '/tests/store-harness.html?view=uac');
    await page.evaluate(()=>window.mountStore('head_admin',true,'admin-test'));
    await click('Create New User');
    if (role !== 'Subject Teacher') {
      await click('Subject Teacher');
      await click(role);
    }
    const main=page.getByLabel('Main Class',{exact:true}), section=page.getByLabel('Subclass',{exact:true});
    await main.selectOption(level);
    assert.deepEqual(await main.locator('option').allTextContents(),['Select main class',...(preschool ? [] : ['Basic 1']),'Creche','KG 1']);
    assert.deepEqual(await section.locator('option').allTextContents(),['Select subclass',level+'A',level+'B']);
    await section.selectOption(level+'B');
    await main.selectOption('Creche');
    assert.equal(await section.count(),0);
    await main.selectOption(level);
    assert.equal(await section.inputValue(),'');
    await section.selectOption(level+'B');
    await page.getByPlaceholder(/Kwabena/).fill('Test '+role);
    await page.locator('form input[type=email]').fill('teacher@example.invalid');
    await page.getByPlaceholder('024 123 4567').fill('0240000000');
    active=false;
    await click('Provision Account');
    await page.getByText(/The class or subclass changed/).waitFor();
    assert.equal(account,undefined);
    await main.selectOption(level);
    assert.equal(await section.locator('option').count(),2);
    await section.selectOption(level+'A');
    await click('Provision Account');
    await page.getByRole('button',{name:'Provision Account'}).waitFor({state:'detached'});
    assert.equal(account.role,preschool ? 'preschool_teacher' : 'teacher');
    assert.equal(account.is_class_teacher,role === 'Class Teacher' ? true : undefined);
    assert.equal(Boolean(credential),role === 'Class Teacher');
    for(const body of [account,credential].filter(Boolean)) {
      assert.equal(body.main_class,level);
      assert.equal(body.class_assigned,level);
      assert.equal(body.sub_class,level+'A');
    }
    console.log('PASS',role,'active catalogue, stale selection rejection and separate class/section submission');
  }
} finally {await browser.close();}
