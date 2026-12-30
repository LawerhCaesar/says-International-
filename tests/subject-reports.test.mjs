import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSubjectReport, loadReportBatch, loadReportRoster, reportGroups } from '../src/lib/subjectReports.js';
const scope = { academic_year: '2026/2027', term: 'Term 1', class_level: 'KG 2', subject: 'Mathematics' };
const a = {
  ...scope,
  class_level: 'Kindergarten 2',
  id: 'sheet1',
  entry_key: 'sheet1',
  student_id: '11111111-1111-4111-8111-111111111111',
  status: 'Approved',
  approval_version: 2,
  updated_at: '2026-12-01T10:00:00Z',
  arrival_test: 80,
  class_test_1: 80,
  class_test_2: 80,
  class_test_3: 80,
  class_test_total: 320,
  class_score_converted: 40,
  raw_exam_score: 84,
  exam_score_converted: 42,
  total_score: 82,
};
const b = {
  ...a,
  id: 'sheet2',
  entry_key: 'sheet2',
  student_id: '22222222-2222-4222-8222-222222222222',
  total_score: 0,
  raw_exam_score: null,
};
const roster = [
  { id: a.student_id, student_name: 'A' },
  { id: b.student_id, student_name: 'B' },
];
const mock =
  (results, sheets = [], students = roster) =>
  async (url) => ({
    data: url.startsWith('/students?') ? { students } : url.startsWith('/results?') ? results : sheets,
  });
test('saved components and metadata survive duplicates, older approvals and newer pending drafts', async () => {
  const { rows } = await loadSubjectReport(
    mock(
      [
        { ...a, result_id: 'r' },
        b,
        { ...a, approval_version: 1, total_score: 20 },
        { ...a, status: 'Pending', approval_version: 3, total_score: 94 },
        { ...a, term: 'Term 2' },
        { ...a, subject: 'Science' },
      ],
      [a],
    ),
    scope,
    false,
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { ...a, student_name: 'A', student_code: undefined, result_id: 'r' });
  assert.equal(rows[1].total_score, 0);
  assert.equal(rows[1].raw_exam_score, null);
});
test('consolidation counts zero, omits null-only subjects and never sends subject', async () => {
  const request = mock(
    [
      a,
      b,
      { ...a, subject: 'Science', entry_key: 's', total_score: 60 },
      { ...b, subject: 'Art', entry_key: 'art', total_score: null },
    ],
    [a, b],
  );
  const result = await loadSubjectReport(
    (url) => {
      assert.doesNotMatch(url, /subject=|sub_class=/);
      return request(url);
    },
    scope,
    true,
  );
  assert.equal(result.total, 142);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows[0], {
    subject: 'Mathematics',
    count: 2,
    total: 82,
    maximum: 200,
    average: '41.00%',
    highest: 82,
    lowest: 0,
  });
});
test('read all pages and expand detail before totals', async () => {
  const report = await loadSubjectReport(
    async (url) => {
      if (url.startsWith('/students?')) return { data: roster };
      if (url.startsWith('/results?'))
        return { data: { results: url.includes('page=2') ? [b] : [a], total: 2 } };
      if (url.startsWith('/sims/score-sheets?')) return { data: [{ id: 'sheet1' }] };
      assert.equal(url, '/sims/score-sheets/sheet1');
      return { data: { sheet: a } };
    },
    scope,
    true,
  );
  assert.equal(report.rows[0].count, 2);
});
test('both sources and historical roster fail closed', async () => {
  for (const path of ['/results', '/sims/score-sheets', '/students'])
    for (const status of [401, 403, 409]) {
      const failure = Object.assign(new Error('Blocked'), { status });
      await assert.rejects(
        loadSubjectReport(
          async (url) => {
            if (url.startsWith(path)) throw failure;
            return mock([a], [a])(url);
          },
          scope,
          false,
        ),
        (e) => e === failure,
      );
    }
  await assert.rejects(loadSubjectReport(mock([a], [], []), scope, false), /historical register/);
  await assert.rejects(loadSubjectReport(mock([a], [{ ...a, total_score: 74 }]), scope, false), /disagree/);
  await assert.rejects(loadSubjectReport(mock({ results: [a], total: 2 }), scope, false), /incomplete/);
  await assert.rejects(
    loadSubjectReport(mock([a]), { ...scope, sub_class: 'Kindergarten 2A' }, false),
    /subclass/,
  );
});

test('batch keeps selected subclasses separate and supports a whole second class', async () => {
  const groups = reportGroups(['KG 2', 'Basic 1'], { 'KG 2': ['KG 2A', 'KG 2B'] });
  const calls = [];
  const reports = await loadReportBatch(async (url) => {
    const params = new URL(url, 'https://school.test').searchParams;
    if (url.startsWith('/students?')) {
      calls.push(params.get('sub_class') || params.get('class_level'));
      assert.equal(params.has('subject'), false);
      return { data: roster };
    }
    assert.equal(params.get('subject'), scope.subject);
    assert.equal(params.get('academic_year'), scope.academic_year);
    assert.equal(params.has('student_ids'), false);
    return { data: url.startsWith('/results?') ? [{ ...a, ...Object.fromEntries(params) }] : [] };
  }, scope, groups, false);
  assert.deepEqual(calls, ['KG 2A', 'KG 2B', 'Basic 1']);
  assert.deepEqual(reports.map((report) => report.rows.length), [1, 1, 1]);
});

test('specific students are scoped per class, keep zero, and exclude unselected or pending marks', async () => {
  const reports = await loadReportBatch(mock([a, b, { ...a, class_level: 'Basic 1', status: 'Pending' }]),
    scope, [
      { class_level: 'KG 2', student_ids: [b.student_id] },
      { class_level: 'Basic 1', student_ids: [a.student_id] },
    ], false);
  assert.deepEqual(reports[0].rows.map((r) => [r.student_name, r.total_score]), [['B', 0]]);
  assert.deepEqual(reports[1].rows, []);
  for (const student_ids of [[], ['invalid'], [a.student_id]]) {
    await assert.rejects(loadSubjectReport(mock([b], [], [roster[1]]), { ...scope, student_ids }, false),
      /selection is no longer valid/);
  }
});

test('student picker reads all register pages and excludes unrelated classes and subclasses', async () => {
  const students = await loadReportRoster(async (url) => {
    assert.match(url, /^\/students\?/);
    assert.match(url, /sub_class=KG\+2A/);
    assert.doesNotMatch(url, /subject=/);
    return { data: { total: 3, students: url.includes('page=2')
      ? [{ ...roster[1], sub_class: 'Kindergarten 2A' }]
      : [{ ...roster[0], sub_class: 'KG 2B' }, { ...roster[0], class_level: 'Basic 1' }] } };
  }, scope, { class_level: 'KG 2', sub_class: 'KG 2A' });
  assert.deepEqual(students.map((s) => s.name), ['B']);
});

test('failed or superseded batches never return partial reports', async () => {
  const groups = reportGroups(['KG 2', 'Basic 1'], {});
  await assert.rejects(loadReportBatch(async (url) => {
    if (url.includes('Basic+1')) throw new Error('Unavailable');
    return mock([a])(url);
  }, scope, groups, false), /Unavailable/);
  let current = true;
  const cancelled = await loadReportBatch(async (url) => {
    current = false;
    return mock([a])(url);
  }, scope, groups, false, () => current);
  assert.deepEqual(cancelled, []);
});
