// Start a fresh node tests/payroll-preview.mjs first. Never target a live API.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const output=process.env.REPORT_OUTPUT || '/tmp';
const url='http://127.0.0.1:' + (process.env.PAYROLL_TEST_PORT || 5179) + '/';
async function session(role) {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>console.error(error.message));
  await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
  await page.goto(url);
  await page.getByRole('link',{name:role,exact:true}).click();
  return page;
}
const click=(page,name)=>page.getByRole('button',{name,exact:true}).click();
async function print(page,name,rows) {
  await page.locator('.pr-paper').waitFor();
  await page.emulateMedia({media:'print'});
  const paper=page.locator('.pr-print-only');
  assert.equal(await page.locator('#root').isVisible(),false);
  assert.equal(await paper.count(),1);
  assert.equal(await paper.locator('tbody tr').count(),rows);
  assert.doesNotMatch(await paper.innerText(),/destination|management history|password/i);
  const pdf=await page.pdf({path:output+'/'+name+'.pdf',preferCSSPageSize:true,printBackground:true});
  console.log(name,pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length,'pages');
  await page.emulateMedia({media:'screen'});
}
async function change(page,offset){
  const now=new Date();
  const [y,m]=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,1)).toISOString().slice(0,7).split('-');
  await page.getByLabel('Payroll year',{exact:true}).selectOption(y);
  await page.getByLabel('Payroll month',{exact:true}).selectOption(m);
}
try {
  const teacher=await session('teacher');
  await teacher.getByText('No paid payslip for this month.').waitFor();
  const paths=[];
  teacher.on('request',req=>{if(req.url().includes('/payroll/')) paths.push(req.url());});
  await change(teacher,-2);
  await teacher.locator('.pr-paper').getByText(/TEST-PAID-0/).waitFor();
  assert.doesNotMatch(await teacher.locator('body').innerText(),/Sample Employee 2|Payment history|Salary setup/);
  await print(teacher,'teacher',4);
  await change(teacher,0);
  await teacher.getByText('No paid payslip for this month.').waitFor();
  assert.equal(await teacher.locator('.pr-print-only').count(),0);
  assert.ok(paths.length && paths.every(path=>/\/api\/v1\/payroll\/me\/payslips\/\d{4}-\d\d$/.test(path)));
  const accountant=await session('accountant');
  const admin=await session('head_admin');
  for(const p of [accountant,admin]){
    await click(p,'Approval');
    await p.getByText('Eligible staff have changed since submission. A Head Admin must return this run for correction.').waitFor();
    assert.equal(await p.locator('.pr-scroll tbody tr').count(),105);
    assert.equal(await p.getByRole('button',{name:'Approve payroll'}).count(),0);
    assert.equal(await p.getByRole('button',{name:'Return for correction'}).count(),Number(p===admin));
  }
  await admin.getByLabel('Reason for return').fill('   ');
  await click(admin,'Return for correction');
  assert.equal(await admin.getByLabel('Reason for return').evaluate(el=>el.validity.valid),false);
  await admin.getByLabel('Reason for return').fill('Roster updated');
  await click(admin,'Return for correction');
  await admin.getByText(/Reason for return · Roster updated/).waitFor();
  await click(admin,'Rebuild draft');
  await admin.getByText(/· Draft/).waitFor();
  assert.equal(await admin.locator('.pr-scroll tbody tr').count(),104);
  await click(admin,'Submit for approval');
  await admin.getByLabel(/I reviewed 104 employees/).check();
  await click(admin,'Approve payroll');
  await admin.getByText(/· Approved/).waitFor();
  await change(admin,-1);
  await admin.getByText(/· Paid/).waitFor();
  await click(admin,'Monthly report');
  await print(admin,'monthly',105);
  await click(admin,'Annual report');
  await print(admin,'annual',new Date().getUTCMonth()===1 ? 1 : 2);
  console.log('PASS: separate sessions, partial payment, empty month, frozen return, rebuild, approval and previous month.');
} catch(error){
  for(const context of browser.contexts())for(const page of context.pages())
    console.error(page.url(),(await page.locator('body').innerText()).slice(-400));
  throw error;
}finally{await browser.close();}
