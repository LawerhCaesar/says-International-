// Local harness only. The print dialog is replaced by Chromium's PDF renderer.
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE});
const page = await browser.newPage({viewport:{width:1500,height:1100}});
page.setDefaultTimeout(12000);
const individual = process.env.TEST_INDIVIDUAL === '1';
const report = {
  resumption_date:'2027-01-12',attendance_present_days:17,attendance_total_days:20,
  student_id:'11111111-1111-4111-8111-111111111111',student_name:'Sample Learner',student_code:'TEST-001',
  class_level:'Kindergarten 2',sub_class:'Kindergarten 2B',academic_year:'2026/2027',term:'Term 1',
  summary:{grade:'A',average_score:82,total_score:82},
  rows:[{subject_code:'MTH',subject:'Mathematics',class_score:40,exam_score:42,total:82,grade:'A',letter_grade:null,remark:'Excellent'}],
};
try {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname.split('/api/v1').pop();
    let json = [];
    if(path==='/students') json=[{id:report.student_id,full_name:report.student_name,student_id_code:report.student_code,class_level:report.class_level,sub_class:report.sub_class}];
    if(path==='/academic/settings') json={academicYear:report.academic_year,academicTerm:report.term};
    if(path==='/academic/assessment-reports') {
      const params = new URL(route.request().url()).searchParams;
      const cohort = individual && params.get('report_type')==='class';
      if (cohort) {
        assert.equal(params.get('sub_class'), report.sub_class);
        assert.ok(!params.has('student_id'));
      }
      json={reports:cohort ? [report,{...report,student_id:'peer',rows:[{subject:'Mathematics',total:60}]}] : [report]};
    }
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
  if (individual) await page.getByText(/Print Individual terminal report/i).click();
  else await classReport.click();
  await page.getByLabel('Class level',{exact:true}).selectOption({label:report.class_level});
  if (individual) await page.getByLabel('Student',{exact:true}).selectOption({label:report.student_name});
  await page.getByRole('button',{name:'Preview report',exact:true}).click();
  const paper=page.locator('.assessment-report-dialog .assessment-report-sheet');
  await paper.waitFor();
  const preview=await paper.textContent();
  for(const value of ['17 / 20 days','2027-01-12','Subject average','Kindergarten 2B']) assert.ok(preview.includes(value),value);
  assert.doesNotMatch(preview,/Subject code|MTH/);
  assert.equal(await paper.locator('tbody tr td:nth-child(5)').innerText(), individual?'71':'82');
  assert.equal(await paper.locator('.class-report-bar b').innerText(),'82');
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
  assert.equal(await page.locator('.assessment-report-sheet:visible').textContent(),preview);
  await page.evaluate(()=>document.fonts.ready);
  const path=join(process.env.REPORT_OUTPUT || tmpdir(),individual?'individual-preview.pdf':'year-group-preview.pdf');
  const pdf=await page.pdf({path,format:'A4',printBackground:true});
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1);
  console.log('PASS: saved A in both previews and one report page',path);
} catch(error) {
  console.error((await page.locator('body').innerText()).slice(-900));
  throw error;
} finally {await browser.close();}
