import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
try {
  const page = await browser.newPage({ viewport: { width: 880, height: 1200 } });
  const subjects = ['Mathematics', 'English Language', 'Religious & Moral Education', 'Creative Arts', 'Integrated Science'];
  const reports = ['Sample Learner One', 'Sample Learner Two'].map((student_name, i) => ({
    student_name, student_id: '11111111-1111-4111-8111-11111111111' + i, student_code: 'DEMO-2026-00' + (i+1), class_level: 'Kindergarten 2',
    attendance_percentage: 92, resumption_date: '2027-01-12', sub_class:'Kindergarten 2A',
    rows: subjects.slice(0, i ? 1 : 5).map((subject, j) => ({
      subject, subject_code:'SUB-'+j, class_score: 40, exam_score: j ? 42 : 0, total: j ? 82 : 40, grade: j ? 1 : 7, remark: j ? 'Excellent' : 'Pass'
    })),
    summary: { total_score: i ? 40 : 368, average_score: i ? 40 : 73.6 },
    teacher_comment: 'Shows steady progress in reading and class activities.',
    head_comment: 'Keep practising number work daily.'
  }));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const json = path.endsWith('/academic/settings') ? { academicYear:'2026/2027', academicTerm:'Term 1' }
      : path.endsWith('/catalog/classes') ? ['Kindergarten 2']
      : path.endsWith('/students') ? [{id:reports[0].student_id,student_id_code:reports[0].student_code,full_name:reports[0].student_name,class_level:'Kindergarten 2',sub_class:'Kindergarten 2A'}]
      : path.endsWith('/assessment-reports') ? { reports:url.searchParams.get('report_type')==='individual' ? reports.slice(0,1) : reports } : [];
    return route.fulfill({ json });
  });
  await page.goto((process.env.TEST_BASE_URL || process.env.TEST_ORIGIN || 'http://127.0.0.1:5179') + '/tests/store-harness.html?enabled=1&view=class-terminal');
  await page.getByLabel('Academic year', { exact:true }).selectOption('2026/2027');
  await page.getByLabel('Class level', { exact:true }).selectOption('Kindergarten 2');
  await page.getByRole('button', { name:'Preview report' }).click();
  const sheets = page.locator('.assessment-report-dialog .assessment-report-sheet');
  const first = sheets.first();
  await first.waitFor();
  assert.equal(await sheets.count(), 2);
  async function checkSheet(sheet) {
    await sheet.evaluate(report => {
      const center = el => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2;
      for (const selector of ['.school-print-header__logo', '.school-print-header h2', '.school-contact-details', '.terminal-sheet-title h2']) {
        const el = report.querySelector(selector);
        if (Math.abs(center(el) - center(report)) > 1 || (el.tagName !== 'IMG' && getComputedStyle(el).textAlign !== 'center'))
          throw new Error(selector + ' is not centred on the report');
      }
    });
    const text = await sheet.textContent();
    for (const value of ['OFFICIAL STUDENT END OF TERM REPORT','Kindergarten 2A','92%', '2027-01-12',reports[0].teacher_comment,reports[0].head_comment]) assert.ok(text.includes(value), value);
    assert.deepEqual(await sheet.locator('.terminal-sheet-stats dt').allTextContents(), ['No. of subjects','Total score']);
    assert.deepEqual(await sheet.locator('.terminal-sheet-stats dd').allTextContents(), ['5','368']);
    assert.doesNotMatch(text,/Subject code|SUB-0/);
    assert.equal(await sheet.locator('tbody tr').first().locator('td').nth(1).innerText(), '0');
    assert.equal(await sheet.locator('tbody tr').first().locator('td').nth(3).innerText(), '40');
    assert.deepEqual(await sheet.locator('.class-report-bar b').allTextContents(), ['40','82','82','82','82']);
  }
  await checkSheet(first);
  assert.ok(await first.locator('table').evaluate(table => table.clientWidth >= table.parentElement.clientWidth - 2));
  await page.evaluate(() => document.fonts.ready);
  await first.screenshot({ path:join(tmpdir(),'terminal-preview.png') });
  await page.setViewportSize({ width:390, height:900 });
  assert.ok(await first.evaluate(sheet => sheet.scrollWidth <= sheet.clientWidth + 1));
  await page.setViewportSize({ width:880, height:1200 });
  await page.evaluate(() => { window.print = () => { window.printActive = document.body.classList.contains('accounting-printing'); }; });
  await page.getByRole('button', { name:'Print / Save PDF' }).click();
  assert.ok(await page.evaluate(() => window.printActive));
  await page.emulateMedia({ media:'print' });
  await page.evaluate(() => document.body.classList.add('accounting-printing'));
  assert.equal(await page.locator('.accounting-print .assessment-report-sheet:visible').count(), 2);
  await checkSheet(page.locator('.accounting-print .assessment-report-sheet').first());
  const pdf = await page.pdf({ path:join(tmpdir(),'terminal-sample.pdf'), format:'A4', printBackground:false, margin:{top:'12mm',bottom:'12mm',left:'12mm',right:'12mm'} });
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,2);
  await page.emulateMedia({media:'screen'});
  await page.goto(page.url().replace('view=class-terminal','view=individual-terminal'));
  await page.evaluate(()=>window.mountStore('head_admin',true,'head-test'));
  await page.getByLabel('Academic year', {exact:true}).selectOption('2026/2027');
  await page.getByLabel('Class level', {exact:true}).selectOption('Kindergarten 2');
  await page.getByLabel('Student', {exact:true}).selectOption(reports[0].student_id);
  await page.getByRole('button', {name:'Preview report'}).click();
  for (const media of ['screen','print']) {
    await page.emulateMedia({media});
    const sheet = page.locator(media==='screen' ? '.assessment-report-dialog .assessment-report-sheet' : '.accounting-print .assessment-report-sheet');
    await sheet.waitFor();
    const bars = sheet.locator('.class-report-bar svg rect:last-child');
    assert.deepEqual(await bars.evaluateAll(rects => rects.map(rect => {
      const track = rect.previousElementSibling.getBoundingClientRect();
      return Math.round(100 * rect.getBoundingClientRect().width / track.width);
    })), [40, 82, 82, 82, 82]);
    assert.deepEqual(await sheet.locator('.terminal-sheet-stats dt').allTextContents(), ['No. of subjects','Total score']);
    assert.deepEqual(await sheet.locator('.terminal-sheet-stats dd').allTextContents(), ['5','368']);
    assert.ok((await sheet.locator('thead th').allTextContents()).includes('Grade'));
  }
  console.log('PASS: individual and class summaries, zero marks, narrow screens and print layout');
} finally { await browser.close(); }
