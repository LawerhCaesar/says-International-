// Local harness only. The print dialog is replaced by Chromium's PDF renderer.
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const page = await browser.newPage({viewport:{width:1500,height:1100}});
page.setDefaultTimeout(12000);
const report = {
  student_id:'11111111-1111-4111-8111-111111111111',student_name:'Sample Learner',student_code:'TEST-001',
  class_level:'Kindergarten 2',sub_class:'Kindergarten 2B',academic_year:'2026/2027',term:'Term 1',
  summary:{grade:'A',average_score:82,total_score:82},
  rows:[{subject:'Mathematics',class_score:40,exam_score:42,total:82,grade:'A',letter_grade:null,remark:'Excellent'}],
};
try {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.split('/api/v1').pop();
    let json = [];
    if(path==='/students') json=[{id:report.student_id,full_name:report.student_name,student_id_code:report.student_code,class_level:report.class_level,sub_class:report.sub_class}];
    if(path==='/academic/settings') json={academicYear:report.academic_year,academicTerm:report.term};
    if(path==='/academic/assessment-reports') json={reports:[report]};
    if(path==='/academic/terminal-reports/preview') json={...report,id:'test',status:'submitted',version:2};
    await route.fulfill({json});
  });
  await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5179') + '/tests/store-harness.html?view=score-admin');
  await page.evaluate(()=>{
    localStorage.setItem('says_admin_active_nav','Academics');
    window.mountStore('head_admin',true,'reviewer',{canonical_role:'admin'});
    window.print=()=>{window.printRequested=true;};
  });
  const classReport = page.getByText(/Print Class terminal report/i);
  await classReport.waitFor();
  for (const title of ['Print Individual terminal report by year Group', 'Print Subject Based Assessments', 'Print Consolidated Subject Based Assessments']) {
    assert.equal(await page.getByText(title, {exact:false}).count(), 0);
  }
  for (const title of ['Print Individual terminal report', 'Preview Subject Based Assessment Per Subject Per Term', 'Consolidated Subject Based Assessment']) {
    assert.equal(await page.getByText(title, {exact:false}).count(), 1);
  }
  await classReport.click();
  await page.getByLabel('Class level',{exact:true}).selectOption({label:report.class_level});
  await page.getByRole('button',{name:'Preview report',exact:true}).click();
  await page.getByRole('button',{name:'Preview full report'}).click();
  for(const selector of ['.assessment-report-dialog .terminal-sheet-marks','.report-decision']) {
    const row=page.locator(selector).getByRole('row').filter({hasText:'Mathematics'});
    await row.getByRole('cell',{name:'A',exact:true}).waitFor();
    assert.doesNotMatch(await row.innerText(),/1 *\/ *A/);
  }
  await page.getByRole('button',{name:'Print / Save PDF'}).click();
  assert.ok(await page.evaluate(()=>window.printRequested));
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#root').isVisible(),false);
  assert.equal(await page.locator('.assessment-report-sheet:visible').count(),1);
  await page.evaluate(()=>document.fonts.ready);
  const path=join(process.env.REPORT_OUTPUT || tmpdir(),'year-group-preview.pdf');
  const pdf=await page.pdf({path,format:'A4',printBackground:true});
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
  console.log('PASS: saved A in both previews and one report page',path);
} catch(error) {
  console.error((await page.locator('body').innerText()).slice(-900));
  throw error;
} finally {await browser.close();}
