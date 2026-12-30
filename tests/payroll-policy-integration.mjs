import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
const id = n => '119b7b81-60de-48b2-b610-' + String(n).padStart(12,'0');
const staff = {staff_id:id(1),staff_code:'TEST-1',name:'Test Employee',eligible:true,profile:null};
const accounts = ['expense','liability','asset'].map((type,i) =>
  ({type,id:id(i+2),name:type,code:String(i),status:'active'}));
const rates = ['EMPLOYEE','EMPLOYER'].map((type,i) => ({id:id(i+6), status:'active', category:'SSNIT_'+type,
  name:type, reference:'Demo',rate:1, effective_from:'2000-01-01', effective_to:null}));
const history = [];
let version = 'v1', writes = [], reads = 0;
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith('/api/')) return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    const send = (json,status=200) => route.fulfill({json,status});
    if (path.endsWith('/finance/accounting/accounts')) {reads++;return send({items:accounts});}
    if (path.endsWith('/finance/accounting/tax-settings')) return send({items:rates});
    if (path.endsWith('/finance/service-providers')) return send([{id:id(9),name:'Synthetic provider',is_active:true}]);
    if (!path.includes('/payroll/')) return send([]);
    const period = path.split('/').at(-1);
    if (req.method()==='GET') return send({period,version,history,staff:[staff],run:null,complete:true});
    if (path.endsWith('/profile')) return send({detail:'Payroll is not enabled. Confirm the approval policy and approved Finance settings first'},409);
    const body = req.postDataJSON();
    writes.push({body,path,method:req.method(),key:req.headers()['idempotency-key'],auth:!!req.headers().authorization});
    if (writes.length===1) return send({detail:'A verified active payroll accounting mapping is missing'},422);
    version = 'v2';
    history.push({action:'policy',actor:'Demo',at:new Date().toISOString()});
    return send({period,version,action:'policy',policy_id:id(10)});
  });
  async function open(role) {
    await page.goto('http://127.0.0.1:'+(process.env.PAYROLL_TEST_PORT || 5179)+'/tests/store-harness.html?view='+(role==='accountant'?'accounts':'payroll-admin'));
    await page.evaluate(role=>{
      localStorage.setItem('says_admin_active_nav','Payroll Management');
      window.mountStore(role,false);
    },role);
    if (role==='accountant') await click('Payroll Management');
    await page.locator('.pr-directory').waitFor();
  }
  const click = name => page.getByRole('button',{name,exact:true}).click();
  const field = name => page.getByRole('combobox',{name,exact:true}).or(page.getByLabel(name,{exact:true}));
  await open('accountant');
  assert.equal(await page.locator('[value="policy"], .pr-workspace nav button').filter({hasText:'Policy setup'}).count(),0);
  assert.equal(reads,0);
  await open('head_admin');
  await click('Salary setup');
  await field('Employee').selectOption(id(1));
  await field('Payment method').selectOption('cash');
  await field('Basic salary (GHS)').fill('1000');
  await click('Save salary terms');
  await page.getByText(/Payroll is not enabled/).waitFor();
  await click('Open policy setup');
  await field('Approval rule').selectOption('same');
  await field('Approval reference').fill('Synthetic approval');
  await field('Reason for policy').fill('Test setup');
  await field('Employee SSNIT').selectOption(id(6));
  await field('Employer SSNIT').selectOption(id(7));
  await field('PAYE schedule reference').fill('Synthetic bands');
  await click('Add PAYE band');
  await field('Band 1 width (GHS)').fill('123.45');
  await field('Band 1 rate (%)').fill('0');
  await field('Rate on remaining income (%)').fill('1.25');
  for (const [name,n] of [['Salary expense',2],['Salary payable',3],['PAYE payable',3],['Bank funding',4],
    ['Mobile money funding',4],['Cash funding',4]]) await field(name).selectOption(id(n));
  await click('Add deduction mapping');
  await field('Deduction name').fill('Example');
  await field('Deduction account').selectOption(id(3));
  await page.getByLabel(/Test Employee · TEST-1/).check();
  await field('Verified payee').selectOption(id(9));
  await field('Employment start').fill('2020-01-01');
  await field('Evidence reference').fill('Test verified');
  await page.getByLabel(/Finance confirmed/).check();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator('.pr-workspace').evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.getByLabel(/I reviewed the rules/).check();
  await click('Save and enable policy');
  await page.getByText('A verified active payroll accounting mapping is missing').waitFor();
  assert.equal(await field('Approval reference').inputValue(),'Synthetic approval');
  await field('Reason for policy').fill('Revised test setup');
  assert.equal(await page.getByLabel(/I reviewed the rules/).isChecked(), false);
  await field('Reason for policy').fill('Test setup');
  await page.getByLabel(/I reviewed the rules/).check();
  await click('Save and enable policy');
  await page.getByText(/Payroll policy enabled from/).waitFor();
  await field('Employee').waitFor();
  assert.equal(writes.length,2);
  const {body,method,path,key,auth} = writes[1];
  assert.equal(method,'PUT');
  assert.match(path,/^\/api\/v1\/payroll\/policies\/\d{4}-\d{2}$/);
  assert.ok(auth);
  assert.equal(key,writes[0].key);
  assert.match(key,/^payroll-[a-f0-9]{64}$/);
  assert.equal(body.version,'v1');
  assert.equal(body.run_id,null);
  assert.equal(body.enabled,true);
  assert.equal(body.require_separate_approver,false);
  assert.equal(body.staff_verifications[0].staff_id,staff.staff_id);
  assert.equal(body.staff_verifications[0].policy_applicability_confirmed,true);
  assert.deepEqual(body.rules.paye_bands,[{width:12345,rate:0},{width:null,rate:1.25}]);
  assert.equal(body.rules.deductions[0].account_id,id(3));
  console.log('PASS policy access, disabled payroll error, policy validation, retry, activation, salary navigation and mobile layout');
} finally { await browser.close(); }
