// Run against the local Vite harness. Both sessions use the same synthetic API.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
const subjectTeacher = process.env.TEST_SUBJECT_TEACHER === '1';
const section = subjectTeacher ? 'A' : 'B';
const student = { id: '11111111-1111-4111-8111-000000000001', student_id_code: 'TEST-KG2',
  full_name: 'TEST LEARNER', class_level: 'Kindergarten 2', sub_class: 'Kindergarten 2' + section };
const secondStudent = {...student, id:'11111111-1111-4111-8111-000000000002',student_id_code:'DEMO-2',full_name:'ZED EXAMPLE'};
const otherSection = {...student, id:'11111111-1111-4111-8111-000000000003',student_id_code:'DEMO-3',full_name:'ZOE EXAMPLE',
  sub_class:section === 'A' ? 'Kindergarten 2B' : 'Kindergarten 2A'};
const period = { academic_year: '2026/2027', term: 'Term 1' };
const writes = [];
let granted=true;
let saved, available = false, visible = !subjectTeacher;
async function session(view) {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error(e.message));
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname.split('/api/v1').pop();
    const second = url.searchParams.get('page') === '2';
    let json = [];
    if (path === '/students') json = [student, secondStudent, otherSection];
    if (path === '/academic/settings') json = { academicYear: period.academic_year, academicTerm: period.term, classTestWeight: 50, examWeight: 50 };
    if (path === '/academic/catalog/years') json=[period.academic_year];
    if (path === '/academic/catalog/terms') json=[period.term];
    if (path === '/academic/catalog/classes') json=['Kindergarten 2'];
    if (path === '/academic/catalog/subclasses') json=['Kindergarten 2A','Kindergarten 2B'];
    if (path === '/academic/catalog/subjects') json = [{name:'Mathematics'}, {name:'French'}];
    if (path === '/academic/teaching-assignments') json = [{user_id:'teacher-test',classes:['KG 2'],subjects:[{name:'Mathematics'}, {name:'French'}]}];
    if (path === '/class-teachers/dashboard') json = {teacher:{full_name:'Test Teacher',class_assigned:'Kindergarten 2'}};
    if (path === '/exams/register' && req.method() === 'POST') {
      const body = req.postDataJSON();
      available = body.class_section === student.sub_class && body.student_id === student.id && body.subjects.includes('Mathematics')
        && body.academic_year === period.academic_year && body.term === period.term;
      json = {registration:{...body,id:'active'}};
    }
    if (path === '/exams/registrations' && visible && available && url.searchParams.get('academic_year') === period.academic_year
      && url.searchParams.get('term') === period.term) {
      const row = { ...period, student_id:student.id, class_level:'KG 2', sub_class:section };
      json = {data:{registrations:[second
        ? {...row,id:'active',score_entry_ready:granted,score_entry_status:granted?'ready':'teaching_assignment_required',score_entry_subjects:granted?['Mathematics']:[],registered_subjects:[{subject_name:'Mathematics'},{subject_name:'French'}]}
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
    if (path === '/sims/score-sheets/score-1') json = {entry:saved};
    if (path === '/sims/test-results/score-1/publish' && req.method()==='POST') {
      saved={...saved,status:'Published',is_published:true};
      json={status:'Published',score_sheet_id:saved.id};
    }
    if (path === '/results' && saved && !saved.is_published) json = [{...saved, status:'Class Score Recorded',has_exam_score:false}];
    if (path === '/sims/score-sheets' && saved) {
      const draft = {...saved,id:'draft',entry_key:'draft',student_id:'other',status:'Class Score Recorded',has_exam_score:false};
      const declined = {...saved,id:'declined',entry_key:'declined',student_id:secondStudent.id,student_name:secondStudent.full_name,
        class_level:'Basic 6',sub_class:'Basic 6A',status:'Declined',is_published:false,decline_note:'Correct marks',subject:'French'};
      json = {entries:second ? [{entry:saved}] : [draft,declined],total_pages:2};
    }
    await route.fulfill({json});
  });
  await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5179') + '/tests/store-harness.html?enabled=1&view=' + view);
  return page;
}
try {
  const admin = await session('admin-alerts');
  await admin.evaluate(() => {
    localStorage.setItem('says_admin_active_nav','Dashboard');
    window.mountStore('head_admin',true,'reviewer');
  });
  await admin.getByRole('button',{name:'Approval notifications, 0 unread'}).waitFor();
  const teacher = await session('teacher-classes');
  await teacher.evaluate(subjectTeacher => {
    localStorage.setItem('says_teacher_active_nav','Score Sheet [Entry]');
    window.mountStore('teacher',true,'teacher-test',{fullName:'Test Teacher',classAssigned:'Kindergarten 2',teacher_designation:subjectTeacher ? 'subject_teacher' : 'class_teacher'});
  }, subjectTeacher);
  await teacher.getByLabel('Sub class level').selectOption({label:'Kindergarten 2' + section});
  await teacher.getByRole('button',{name:'Refresh registered subjects'}).waitFor();
  assert.ok(await teacher.getByRole('button',{name:'Submit exam for approval'}).isDisabled());
  const picker = teacher.getByLabel("Student's Name", {exact:true});
  const search = teacher.getByLabel('Search student by name or ID');
  await picker.selectOption(secondStudent.id);
  assert.equal(await picker.inputValue(), secondStudent.id);
  assert.equal(await search.inputValue(), secondStudent.full_name);
  await picker.selectOption(otherSection.id);
  assert.equal(await search.inputValue(), otherSection.full_name);
  await teacher.waitForFunction(label => document.querySelector('[aria-label="Sub class level"]').value === label, otherSection.sub_class);
  await picker.selectOption(student.id);
  await search.fill('EXAMPLE');
  await picker.selectOption(otherSection.id);
  assert.equal(await search.inputValue(), otherSection.full_name);
  assert.equal(await picker.locator('option').count(), 3);
  await search.fill('DEMO-2');
  await teacher.waitForFunction(id => document.querySelector('[aria-label="Student\'s Name"]').value === id, secondStudent.id);
  await search.press('Enter');
  assert.equal(await search.inputValue(), secondStudent.full_name);
  assert.equal(await picker.locator('option').count(), 3);
  await search.fill('TEST LEARNER');
  await teacher.getByRole('button', {name:'Clear search', exact:true}).click();
  assert.equal(await search.inputValue(), student.full_name);
  assert.equal(await picker.locator('option').count(), 3);
  await search.clear();
  await picker.selectOption(student.id);
  await teacher.getByRole('button',{name:'Exam Registration',exact:true}).click();
  await teacher.getByLabel('Exam candidate').selectOption(student.id);
  await teacher.getByRole('button',{name:'Confirm Candidate Examination Registration'}).click();
  if (subjectTeacher) await teacher.getByRole('alert').filter({hasText:'Do not register again'}).waitFor();
  else await teacher.getByText(/Candidate TEST LEARNER .*registered for/).waitFor();
  assert.ok(available);
  await teacher.getByRole('button',{name:'Score Sheet [Entry]',exact:false}).click();
  if (subjectTeacher) {
    await teacher.getByText(/review term enrolment, exam registration/).waitFor();
    assert.ok(await teacher.getByRole('button',{name:'Submit exam for approval'}).isDisabled());
    visible = true;
    await teacher.evaluate(() => window.dispatchEvent(new Event('focus')));
  }
  await teacher.waitForFunction(() => document.querySelector('[aria-label="Subject title"]')?.value === 'Mathematics');
  assert.deepEqual(await teacher.getByLabel('Subject title').locator('option').allTextContents(), ['Mathematics']);
  granted=false;
  await teacher.getByRole('button',{name:'Refresh registered subjects'}).click();
  await teacher.getByText(/assign your teaching subjects/).waitFor();
  assert.equal(await teacher.getByLabel('Subject title').locator('option',{hasText:'Mathematics'}).count(),0);
  granted=true;
  await teacher.getByRole('button',{name:'Refresh registered subjects'}).click();
  await teacher.waitForFunction(() => document.querySelector('[aria-label="Subject title"]')?.value === 'Mathematics');
  for (const label of ['Arrival test','Class test 1','Class test 2','Class test 3']) await teacher.getByLabel(label,{exact:true}).fill('80');
  await teacher.getByLabel('Exam score',{exact:true}).fill('84');
  await teacher.getByRole('button',{name:'Submit exam for approval'}).click();
  await teacher.getByText(/Exam score saved to the database/).waitFor();
  assert.equal(writes.length,1);
  assert.equal(writes[0].submit_kind,'exam');
  assert.equal(writes[0].subject,'Mathematics');
  assert.equal(writes[0].scores[0].student_id,student.id);
  assert.equal(writes[0].scores[0].exam_score,84);
  await admin.evaluate(() => window.dispatchEvent(new Event('focus')));
  await admin.getByRole('button',{name:'Approval notifications, 1 unread'}).click();
  await admin.getByRole('button',{name:/Exam score awaiting approval.*Mathematics/}).click();
  await admin.getByRole('button',{name:'Approval notifications, 0 unread'}).waitFor();
  await admin.getByRole('button',{name:'Refresh scores'}).click();
  const row = admin.getByRole('row').filter({hasText:'Mathematics'}).filter({hasText:'82%'});
  await row.getByRole('button',{name:/Approve Result/}).waitFor();
  assert.equal(await admin.getByRole('button',{name:/Approve Result/}).count(),1);
  const names = admin.locator('tr[id^="score-review-"] td:first-child strong');
  const boardSearch = admin.getByRole('searchbox',{name:/Search uploaded scores/});
  assert.deepEqual(await names.allTextContents(), ['TEST LEARNER','ZED EXAMPLE']);
  await admin.getByLabel('Sort uploaded scores by student name').selectOption('desc');
  assert.deepEqual(await names.allTextContents(), ['ZED EXAMPLE','TEST LEARNER']);
  const byClass = admin.getByLabel('Filter uploaded scores by class');
  const bySubject = admin.getByLabel('Filter uploaded scores by subject');
  assert.equal(await row.locator('td').nth(1).innerText(), student.sub_class);
  assert.equal(await row.locator('td').nth(4).innerText(), '40');
  await byClass.selectOption('Basic 6A');
  await row.waitFor({state:'detached'});
  assert.deepEqual(await names.allTextContents(), ['ZED EXAMPLE']);
  await bySubject.selectOption('Mathematics');
  await admin.getByText('No scores match these filters.').waitFor();
  await byClass.selectOption('');
  await row.waitFor();
  assert.deepEqual(await names.allTextContents(), ['TEST LEARNER']);
  await boardSearch.fill('zed');
  assert.equal(await names.count(), 0);
  await admin.getByRole('button',{name:'Clear filters'}).click();
  await boardSearch.fill('example zed');
  assert.deepEqual(await names.allTextContents(), ['ZED EXAMPLE']);
  await boardSearch.fill('missing');
  await admin.getByText('No students match this search.').waitFor();
  await admin.getByRole('button',{name:'Clear search'}).click();
  assert.equal(await names.count(),2);
  await boardSearch.fill('test-kg2');
  assert.deepEqual(await names.allTextContents(), ['TEST LEARNER']);
  await row.getByRole('button',{name:/Approve Result/}).click();
  await admin.getByRole('button',{name:/Approve Result/}).waitFor({state:'detached'});
  assert.equal(saved.status,'Published');
  await admin.getByRole('button',{name:'Approval notifications, 0 unread'}).click();
  await admin.getByText('No notifications yet').waitFor();
  console.log('PASS: KG 2' + section + ' submission alerted Head Admin, opened the board and cleared on approval');
} catch (error) {
  for (const ctx of browser.contexts()) for (const page of ctx.pages()) console.error((await page.locator('body').innerText()).slice(-1300));
  throw error;
} finally { await browser.close(); }
