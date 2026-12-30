import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE });
const output = process.env.REPORT_OUTPUT || '/tmp';
const person = {
  staff_id: 'staff-1',
  name: 'Sample Employee',
  staff_code: 'DEMO-001',
  eligible: true,
  profile: null,
};
const workspace = { staff: [person], version: 'v1', history: [], run: null, complete: true };
const requests = [];
let page;
try {
  page = await browser.newPage({ viewport: { width: 1350, height: 930 } });
  page.setDefaultTimeout(45000);
  page.on('pageerror', (e) => console.error(e.message));
  let fail = false, conflict = true;
  await page.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      p = url.pathname;
    if (!p.includes('/api/')) return url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    if (!p.includes('/payroll/')) return route.fulfill({ json: [] });
    requests.push(p);
    if (fail) return route.fulfill({ status: 403, json: { detail: 'Denied' } });
    if (p.includes('/me/'))
      return route.fulfill({
        json: { user_id: 'test-user', period: workspace.period, payslip: workspace.run.lines[0] },
      });
    if (p.includes('/reports/'))
      return route.fulfill({
        json: {
          complete: true,
          year: workspace.period.slice(0, 4),
          months: [
            {
              period: workspace.period,
              gross: 350000,
              net: 310000,
              deductions_total: 40000,
              paid: 310000,
              status: 'paid',
            },
          ],
        },
      });
    if (request.method() === 'GET') {
      workspace.period = p.split('/').pop();
      return route.fulfill({ json: workspace });
    }
    const action = p.split('/').pop(),
      body = request.postDataJSON();
    assert.match(request.headers()['idempotency-key'], /^payroll-[a-f0-9]{64}$/);
    assert.equal(body.version, workspace.version);
    if (action === 'approve' && conflict) {
      conflict = false;
      workspace.version += 'policy';
      return route.fulfill({status:409,json:{detail:'Policy changed'}});
    }
    workspace.history.push({action, actor:'Demo manager', at:new Date().toISOString()});
    workspace.version += 'x';
    if (action === 'profile') {
      assert.deepEqual(body.deductions, [{ label: 'Tier 3 pension', amount: 9900 }]);
      assert.equal(body.basic, 330000);
      assert.equal(body.allowances[0].amount, 20000);
      assert.equal(body.reason, person.profile ? 'Annual review' : 'Initial salary setup');
      person.profile = body;
    }
    if (action === 'prepare')
      workspace.run = {
        id: 'run1',
        status: 'draft',
        stale: false,
        lines: [
          {
            ...person,
            ...person.profile,
            deductions: [{ label: 'Test deduction', amount: 40000 }],
            gross: 350000,
            net: 310000,
            deductions_total: 40000,
            payment: null,
          },
        ],
      };
    if (action === 'submit') workspace.run.status = 'submitted';
    if (action === 'return') {
      assert.equal(body.reason, 'Correct allowance');
      assert.equal(body.run_id, workspace.run.id);
      workspace.run.status = 'returned';
      workspace.run.return_reason = body.reason;
    }
    if (action === 'approve') workspace.run.status = 'approved';
    if (action === 'payment') {
      assert.equal(body.amount, 310000);
      workspace.run.status = 'paid';
      workspace.run.lines[0].payment = body;
    }
    return route.fulfill({ json: { action, period: workspace.period, version: workspace.version } });
  });
  await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
  const open = async (view, role, restore = true) => {
    await page.goto('http://127.0.0.1:' + (process.env.PAYROLL_TEST_PORT || 5179) + '/tests/store-harness.html?view=' + view);
    await page.addStyleTag({ path: 'src/index.css' });
    await page.evaluate(({role,restore}) => {
      localStorage.setItem('says_admin_active_nav', 'Payroll Management');
      if (restore) localStorage.setItem('says_teacher_active_nav', 'My Payslips');
      else localStorage.removeItem('says_teacher_active_nav');
      window.mountStore(role, false);
    }, {role,restore});
  };
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const text = (value) => page.getByText(value, { exact: true }).first().waitFor();
  const label = (name) =>
    ['Employee', 'Payment method'].includes(name)
      ? page.getByRole('combobox', { name, exact: true })
      : page.getByLabel(name, { exact: true });
  await open('payroll-admin', 'sub_admin');
  await page.getByText(/module is restricted/).waitFor();
  assert.equal(requests.length, 0);
  await open('accounts', 'accountant');
  await click('Payroll Management');
  await page.locator('.pr-directory').waitFor();
  const month = label('Payroll month'),
    year = label('Payroll year');
  const originalMonth = await month.inputValue(),
    originalYear = await year.inputValue();
  const nextMonth = originalMonth === '01' ? '02' : '01';
  const previousYear = String(Number(originalYear) - 1);
  assert.equal(await month.locator('option').count(), 12);
  await month.selectOption(nextMonth);
  await page.locator('.pr-directory').waitFor();
  assert.ok(requests.at(-1).endsWith('/' + originalYear + '-' + nextMonth));
  await year.selectOption(previousYear);
  await page.locator('.pr-directory').waitFor();
  assert.ok(requests.at(-1).endsWith('/' + previousYear + '-' + nextMonth));
  await year.selectOption(originalYear);
  await month.selectOption(originalMonth);
  await text('Salary not set');
  await click('Set up salaries');
  await label('Employee').selectOption('staff-1');
  await label('Basic salary (GHS)').fill('3300');
  const preview = page.locator('.pr-deductions');
  for (const value of ['425.34', '181.50', '445.50', '165.00'])
    assert.ok((await preview.innerText()).includes(value), value);
  await preview.getByRole('checkbox').check();
  await preview.getByRole('spinbutton').fill('3');
  await text('GHS 99.00');
  await label('Payment method').selectOption('cash');
  await click('+ Add allowance');
  await label('Description').fill('Transport');
  await label('Amount (GHS)').fill('200');
  await text('GHS 460.34');
  await text('GHS 2,759.16');
  assert.equal(await label('Reason (optional)').inputValue(), '');
  await click('Save salary terms');
  const confirmation = page.getByRole('status').filter({hasText:'Salary terms saved for Sample Employee from'});
  await confirmation.waitFor();
  assert.ok(requests.at(-2).endsWith('/profile'));
  assert.ok(requests.at(-1).endsWith('/' + workspace.period));
  await label('Employee').selectOption('staff-1');
  assert.equal(await label('Basic salary (GHS)').inputValue(), '3300');
  assert.equal(await preview.getByRole('spinbutton').inputValue(), '3');
  const beforeEdit = requests.length;
  await click('Save salary terms');
  assert.equal(await label('Reason for change').evaluate(input => input.validity.valueMissing), true);
  assert.equal(requests.length, beforeEdit);
  await label('Reason for change').fill('Annual review');
  await click('Save salary terms');
  await label('Basic salary (GHS)').waitFor({state:'detached'});
  await confirmation.waitFor();
  assert.equal(requests.filter(path => path.endsWith('/profile')).length, 2);
  await click('Continue to prepare & review');
  await click('Prepare draft');
  await click('Submit for approval');
  await page.getByText(/· Awaiting approval/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Approve payroll' }).count(), 0);
  await click('Salary setup');
  await page.getByText(/A Head Admin must return/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Return for editing'}).count(),0);
  await open('payroll-admin', 'head_admin');
  await click('Salary setup');
  await label('Reason for return').fill('Correct allowance');
  await click('Return for editing');
  await label('Employee').selectOption('staff-1');
  await label('Description').fill('Travel');
  await label('Reason for change').fill('Annual review');
  await click('Save salary terms and rebuild draft');
  await page.getByText(/· Draft/).waitFor();
  assert.equal(workspace.run.lines[0].allowances[0].label, 'Travel');
  await click('Submit for approval');
  await page.getByText(/· Awaiting approval/).waitFor();
  await page.getByLabel(/I reviewed/).check();
  await page.locator('.pr-workspace').screenshot({ path: output + '/payroll-review.png' });
  await click('Approve payroll');
  await text('Policy changed');
  await text('Review the refreshed payroll records before retrying.');
  assert.equal(requests.at(-1).split('/').pop(),workspace.period);
  await page.getByLabel(/I reviewed/).check();
  await click('Approve payroll');
  await page.getByText(/· Approved/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Disbursements',exact:true}).getAttribute('aria-pressed'),'true');
  await label('Employee').selectOption('staff-1');
  await label('Transaction or receipt reference').fill('SAMPLE-PAYMENT');
  await page.getByLabel(/I verified/).check();
  await click('Record payment');
  await page.getByText(/SAMPLE-PAYMENT/).waitFor();
  await click('View employee payslips');
  await label('Employee').selectOption('staff-1');
  await page.locator('.pr-paper').getByText(/SAMPLE-PAYMENT/).waitFor();
  await click('Monthly report');
  await text(
    'Payroll register · ' +
      new Date(workspace.period + '-01T12:00:00Z').toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
      }) +
      ' · GHS',
  );
  await click('Annual report');
  await page
    .getByText(/Approved payroll ·/)
    .first()
    .waitFor();
  await click('History');
  await page.locator('.pr-workspace ol').getByText('payment',{exact:true}).waitFor();
  await click('Overview');
  await page.getByText(/· Paid/).waitFor();
  await page.locator('.pr-workspace').screenshot({ path: output + '/payroll-overview.png' });
  const filter = page.getByRole('searchbox', { name: 'Search employees' });
  await filter.fill('missing');
  await text('No matching employees.');
  await filter.fill('demo-001');
  await page.locator('.pr-person').filter({ hasText: 'Sample Employee' }).waitFor();
  await filter.clear();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Payroll section').waitFor();
  const workspacePanel = page.locator('.pr-workspace');
  assert.ok(await workspacePanel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.getByRole('heading', { name: 'Payroll Management' }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  assert.ok(await month.evaluate((el) => el.clientWidth >= 125));
  assert.ok(await year.evaluate((el) => el.clientWidth >= 85));
  await page.screenshot({ path: output + '/payroll-mobile.png', fullPage: true });
  await page.getByLabel('Payroll section').selectOption('report');
  await page.locator('.pr-paper').waitFor();
  await page.getByLabel('Payroll section').selectOption('overview');
  await page.locator('.pr-directory').waitFor();
  await page.setViewportSize({ width: 1350, height: 930 });
  fail = true;
  await click('Refresh payroll');
  await text('Denied');
  assert.equal(await page.locator('.pr-summary').count(), 0);
  fail = false;
  const before = requests.length;
  await open('teacher-classes', 'teacher');
  await page
    .locator('.pr-paper')
    .getByText(/SAMPLE-PAYMENT/)
    .waitFor();
  assert.ok(requests.slice(before).every((p) => p.includes('/me/payslips/')));
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('#root').isVisible(), false);
  assert.equal(await page.locator('.pr-print-only').isVisible(), true);
  await page.emulateMedia({media:'screen'});
  for (const role of ['teacher','subject_teacher','class_teacher']) {
    await open('payroll-teacher',role,false);
    await page.locator('.sidebar-item').filter({hasText:'My Payslips'}).click();
    await page.locator('.pr-paper').waitFor();
    const menu=await page.locator('.sidebar-item').allInnerTexts();
    assert.match(menu[menu.findIndex(s=>s.includes('Grades'))+1],/My Payslips/);
    assert.ok(!menu.some(s=>/Schedule|Academic Calendar/.test(s)));
    await page.locator('.sidebar-item').filter({hasText:'Dashboard'}).click();
    await page.getByPlaceholder(/Search Teacher Portal/).fill('payslip');
    await page.locator('.dashboard-search__item-title').filter({hasText:'My Payslips'}).click();
    await page.locator('.pr-paper').waitFor();
  }
  for (const status of [401,403]) {
    await page.route('**/payroll/me/**',route=>route.fulfill({status,json:{detail:'Denied'}}),{times:1});
    if (status === 401) await page.evaluate(() => {
      window.addEventListener('says_reauthenticate', () => { window.expiredSession = true; }, {once:true});
    });
    await click('Refresh payroll');
    if (status === 401) {
      await page.waitForFunction(() => window.expiredSession && !localStorage.getItem('auth_user'));
      await page.locator('.pr-workspace').waitFor({state:'detached'});
    } else await page.locator('.pr-error').waitFor();
    assert.equal(await page.locator('.pr-paper,.pr-print-only').count(),0);
    if (status === 401) await open('payroll-teacher','teacher');
    else await click('Try again');
    await page.locator('.pr-paper').waitFor();
  }
  await page.evaluate(()=>{
    localStorage.setItem('auth_user',JSON.stringify({id:'other-user',role:'teacher'}));
    window.dispatchEvent(new StorageEvent('storage',{key:'auth_user'}));
  });
  await page.locator('.pr-print-only').waitFor({state:'detached'});
  await open('payroll-teacher','teacher');
  await page.locator('.pr-paper').waitFor();
  await click('Sign Out');
  await page.locator('.pr-paper').waitFor({state:'detached'});
  assert.equal(await page.locator('.pr-print-only').count(),0);
  assert.ok(requests.slice(before).every(p=>p.includes('/me/payslips/')));
  for (const role of ['parent','student','sub_admin']) {
    const count = requests.length;
    await open('payroll-teacher',role);
    await page.locator('.sidebar-item').first().waitFor();
    assert.equal(await page.locator('.pr-workspace').count(),0);
    assert.equal(await page.locator('.sidebar-item').filter({hasText:'My Payslips'}).count(),0);
    assert.equal(requests.length,count);
  }
  console.log(
    'PASS admin, sub-admin, accountant, salary, preparation, approval, payment, reports, access failure and teacher print',
  );
} catch (e) {
  console.error(await page.locator('.pr-workspace').allInnerTexts(), requests);
  throw e;
} finally {
  await browser.close();
}

// The built, isolated API supplies the 105-to-104 exercise and PDF checks.
if (process.env.PAYROLL_PREVIEW === '1') await import('./payroll-sessions.mjs');
