// Run against the local Vite harness. Both sessions use the same synthetic API.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
const student = { id: '11111111-1111-4111-8111-000000000001', student_id_code: 'TEST-KG2',
  full_name: 'TEST LEARNER', class_level: 'Kindergarten 2', sub_class: 'Kindergarten 2B' };
const period = { academic_year: '2026/2027', term: 'Term 1' };
const writes = [];
let saved, available = false;
async function session(view) {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error(e.message));
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.split('/api/v1').pop();
    const second = url.searchParams.get('page') === '2';
    let json = [];
    if (path === '/students') json = [student];
    if (path === '/academic/settings') json = { academicYear: period.academic_year, academicTerm: period.term, classTestWeight: 50, examWeight: 50 };
    if (path === '/academic/catalog/subjects') json = [{name:'Mathematics'}, {name:'French'}];
    if (path === '/academic/teaching-assignments') json = [{user_id:'teacher-test',classes:['KG 2'],subjects:[{name:'Mathematics'}, {name:'French'}]}];
    if (path === '/class-teachers/dashboard') json = {teacher:{full_name:'Test Teacher',class_assigned:'Kindergarten 2'}};
    if (path === '/exams/registrations' && available) {
      const row = { ...period, student_id:student.id, class_level:'KG 2', sub_class:'B' };
      json = {data:{registrations:[second
        ? {...row,id:'active',registered_subjects:[{subject_name:'Mathematics'}]}
        : {...row,id:'old',subjects:['French'],status:'Cancelled'}],pagination:{total:2}}};
    }
    if (path === '/sims/score-sheets/entry' && req.method() === 'POST') {
      const body = req.postDataJSON();
      writes.push(body);
      saved = {...body,...body.scores[0],id:'score-1',status:'pending_approval',class_score_converted:40,
        exam_score_converted:42,total_score:82,raw_exam_score:84};
      delete saved.scores;
      json = {data:{entry:saved}};
    }
    if (path === '/results' && saved) json = [{...saved, status:'Class Score Recorded',has_exam_score:false}];
    if (path === '/sims/score-sheets' && saved) {
      const draft = {...saved,id:'draft',entry_key:'draft',student_id:'other',status:'Class Score Recorded',has_exam_score:false};
      json = {entries:second ? [{entry:saved}] : [draft],total_pages:2};
    }
    await route.fulfill({json});
  });
  await page.goto('http://127.0.0.1:5179/tests/store-harness.html?enabled=1&view=' + view);
  return page;
}
try {
  const teacher = await session('teacher-classes');
  await teacher.evaluate(() => {
    localStorage.setItem('says_teacher_active_nav','Score Sheet [Entry]');
    window.mountStore('teacher',true,'teacher-test',{fullName:'Test Teacher',classAssigned:'Kindergarten 2',teacher_designation:'class_teacher'});
  });
  await teacher.getByLabel('Sub class level').selectOption({label:'Kindergarten 2B'});
  await teacher.getByRole('button',{name:'Refresh registered subjects'}).waitFor();
  assert.ok(await teacher.getByRole('button',{name:'Submit exam for approval'}).isDisabled());
  available = true;
  await teacher.getByRole('button',{name:'Refresh registered subjects'}).click();
  await teacher.waitForFunction(() => document.querySelector('[aria-label="Subject title"]')?.value === 'Mathematics');
  assert.deepEqual(await teacher.getByLabel('Subject title').locator('option').allTextContents(), ['Mathematics']);
  for (const label of ['Arrival test','Class test 1','Class test 2','Class test 3']) await teacher.getByLabel(label,{exact:true}).fill('80');
  await teacher.getByLabel('Exam score',{exact:true}).fill('84');
  await teacher.getByRole('button',{name:'Submit exam for approval'}).click();
  await teacher.getByText(/Exam score saved to the database/).waitFor();
  assert.equal(writes.length,1);
  assert.equal(writes[0].submit_kind,'exam');
  assert.equal(writes[0].subject,'Mathematics');
  assert.equal(writes[0].scores[0].student_id,student.id);
  assert.equal(writes[0].scores[0].exam_score,84);
  const admin = await session('score-admin');
  await admin.evaluate(() => {
    localStorage.setItem('says_admin_active_nav','Transcripts & Results');
    window.mountStore('head_admin',true,'reviewer');
  });
  await admin.getByRole('button',{name:'Refresh scores'}).click();
  const row = admin.getByRole('row').filter({hasText:'Mathematics'}).filter({hasText:'82%'});
  await row.getByRole('button',{name:/Approve Result/}).waitFor();
  assert.equal(await admin.getByRole('button',{name:/Approve Result/}).count(),1);
  console.log('Registered KG 2B subject submitted and visible for admin approval');
} catch (error) {
  for (const ctx of browser.contexts()) for (const page of ctx.pages()) console.error((await page.locator('body').innerText()).slice(-1300));
  throw error;
} finally { await browser.close(); }
