import { reportClass } from './terminalReportRecords.js';
import { canonicalSchoolClass } from './classLabelMatch.js';

const base = '/academic/terminal-reports';
const transitions = {
  draft: { submit: 'submitted' },
  returned: { submit: 'submitted' },
  submitted: { approve: 'approved', return: 'returned' },
  approved: { issue: 'issued' },
  issued: {},
};

export function reportIdentity(report, scope) {
  const cls = reportClass(report.class_level || scope.class_level);
  const section = report.sub_class || scope.sub_class || cls.section;
  return {
    student_id: String(report.student_id || ''),
    academic_year: scope.academic_year,
    term: scope.term,
    class_level: cls.level,
    sub_class: canonicalSchoolClass(/^[a-z]$/i.test(section) ? cls.level + section : section),
  };
}

export function reportActions(status, reviewer) {
  return Object.keys(transitions[status] || {}).filter(action => reviewer ? action !== 'submit' : action === 'submit');
}

function completeRow(row) {
  return typeof row?.subject === 'string' && row.subject.trim() &&
    [row.class_score, row.exam_score].every(mark => Number.isFinite(mark) && mark >= 0 && mark <= 50) &&
    Number.isFinite(row.total) && Math.abs(row.total - row.class_score - row.exam_score) < 0.001;
}

export async function reportDecision(request, identity, previous, action, reviewer, reason = '') {
  if (!identity.student_id || !identity.academic_year || !identity.term || !identity.class_level)
    throw new Error('Select a learner, class and academic period.');
  if (action && !reportActions(previous?.status, reviewer).includes(action))
    throw new Error('This action is unavailable. Reload the report.');
  if (action === 'return' && !reason.trim()) throw new Error('Enter a reason for returning the report.');
  const response = action
    ? await request(base + '/' + encodeURIComponent(previous.id) + '/' + action, {
        method: 'POST',
        body: JSON.stringify({ ...identity, expected_version: previous.version,
          ...(action === 'return' ? { reason: reason.trim() } : {}) }),
      })
    : await request(base + '/preview?' + new URLSearchParams(identity), { cache: 'no-store' });
  const record = response.data ?? response;
  if (!record.id || !Number.isSafeInteger(record.version) || record.version < 0 ||
      !Object.hasOwn(transitions, record.status) ||
      Object.keys(identity).some(key => record[key] !== identity[key]) ||
      !Array.isArray(record.rows) || !record.rows.length ||
      !record.rows.every(completeRow) ||
      new Set(record.rows.map(row => row.subject.trim().toLowerCase())).size !== record.rows.length ||
      (record.status === 'issued' && !record.issuance_id) ||
      (action && (record.id !== previous.id || record.version <= previous.version ||
        record.status !== transitions[previous.status][action])))
    throw new Error('The server did not confirm this report. Reload before continuing.');
  return record;
}
