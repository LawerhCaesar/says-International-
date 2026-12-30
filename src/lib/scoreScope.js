import { portalForRole } from './recordRules.js';
import { reportClass } from './terminalReportRecords.js';

const text = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const termKey = value => text(value).replace(/\s/g, '').replace(/^(1st|2nd|3rd)term$/, (_, n) => 'term' + n[0]).replace(/^term0*/, 'term');
const yearKey = value => text(value).replace(/[\s/-]/g, '');
const periodMatches = (row, scope) => termKey(row.term) === termKey(scope.term)
  && yearKey(row.year || row.academicYear) === yearKey(scope.year);
function studentMatches(row, student) {
  const ids = [student.id, student.studentId, student.studentUuid].filter(Boolean).map(text);
  return [row.studentId, row.studentUuid, row.studentCode].some(id => id && ids.includes(text(id)));
}

export function isPublished(row) {
  return row?.isPublished === true || row?.is_published === true || /^(published|approved)$/i.test(text(row?.status));
}

// The server's entry key is opaque. A learner's score is unique within subject and period.
export function matchesScoreEntry(row, student, scope) {
  return text(row.subject) === text(scope.subject) && periodMatches(row, scope) && studentMatches(row, student);
}

export function findScoreEntry(records, student, scope) {
  const matches = records.filter(row => matchesScoreEntry(row, student, scope));
  return matches.find(isPublished) || matches[0];
}

function sameClass(label, scope) {
  if (!label || !scope.classLevel) return true;
  const target = reportClass(scope.classLevel);
  const actual = reportClass(label);
  const section = scope.subClass && scope.subClass !== 'All' ? scope.subClass : target.section;
  const key = value => text(value).replace(/\s/g, '');
  const qualified = /^[a-z]$/i.test(section) ? target.level + section : reportClass(section).section || section;
  return key(actual.level) === key(target.level)
    && (!actual.section || !section || key(actual.section) === key(qualified));
}

export function canApproveScore(row) {
  return !isPublished(row) && text(row?.status).replace(/[_-]+/g, ' ') === 'pending approval'
    && row.hasExamScore === true && !row.declineNote;
}

export function matchesRegistration(row, scope, student) {
  if (!row.studentId || !row.classLevel || !periodMatches(row, scope)) return false;
  if (/^(cancelled|canceled|rejected|inactive|deleted|withdrawn)\b/i.test(text(row.status))) return false;
  if (student && !studentMatches(row, student)) return false;
  const section = text(row.subClass);
  const sectionLabel = /^[a-z]$/.test(section) ? reportClass(row.classLevel).level + section : section;
  return sameClass(row.classLevel, scope)
    && (!reportClass(sectionLabel).section || sameClass(sectionLabel, scope));
}

export function hasRegistration(registrations, scope, student) {
  return registrations.some(row => matchesRegistration(row, scope, student) && row.subjects?.length);
}

function eligibleSubjects(row) {
  const names = row.subjects || [];
  if (row.scoreEntryReady === false || (row.scoreEntryStatus && text(row.scoreEntryStatus) !== 'ready')) return [];
  if (row.scoreEntrySubjects === undefined) return row.scoreEntryReady === undefined && !row.scoreEntryStatus ? names : [];
  if (!Array.isArray(row.scoreEntrySubjects)) return [];
  const eligible = row.scoreEntrySubjects.map(text);
  return names.filter(name => eligible.includes(text(name)));
}

export function registeredForSubject(registrations, scope, student) {
  return registrations.some(row => matchesRegistration(row, scope, student)
    && eligibleSubjects(row).some(subject => text(subject) === text(scope.subject)));
}

export function scoreSubjects({teacherScope = false, subjects = [], teachingAssignments = [], examRegistrations = [], syncErrors, showingCachedData}, user, scope = {}, student) {
  const teacher = scope.requireRegistration || portalForRole(user.role) === 'teacher';
  if (teacherScope) {
    if (syncErrors?.examRegsRes || !scope.classLevel || !scope.year || !scope.term) return [];
    const matches=examRegistrations.filter(row=>matchesRegistration(row,scope,student));
    if (student && matches.length!==1) return [];
    return [...new Set(matches.flatMap(eligibleSubjects))];
  }
  if (teacher && (!scope.classLevel || !scope.year || !scope.term || showingCachedData
    || syncErrors?.examRegsRes || syncErrors?.subjectsRes || syncErrors?.teachingAssignmentsRes)) return [];
  const ids = [user.id,user.userId,user.user_id,user.staff_id,user.staffId,user.staff_code,user.email].filter(Boolean).map(text);
  const userId = user.userId || user.user_id || user.id;
  const own = teachingAssignments.filter(row => row.userId && userId
    ? text(row.userId) === text(userId)
    : [row.staffId, row.staffCode, row.email].some(id => id && ids.includes(text(id))));
  const assigned = own.flatMap(row => {
    const classes = row.allocationClass ? [row.allocationClass] : row.classes || [];
    if (classes.length && !classes.some(label => sameClass(label, scope))) return [];
    return row.allocatedSubject ? [row.allocatedSubject] : row.subjects || [];
  }).map(text);
  const registrations = examRegistrations.filter(row => matchesRegistration(row, scope, student));
  const registered = new Set(registrations.flatMap(row => {
    return teacher ? eligibleSubjects(row) : row.subjects || [];
  }).map(text));
  const restrict = own.some(row => row.allocatedSubject || row.subjects?.length);
  return subjects.filter(name => (!restrict || assigned.includes(text(name)))
    && ((!teacher && !registrations.length) || registered.has(text(name))));
}

// A period registration can differ from the learner's current placement.
export function periodPlacement(student, registrations, scope) {
  const rows = registrations.filter(row => matchesRegistration(row, { ...scope, classLevel: '' }, student)
    && (!scope.subject || row.subjects?.some(subject => text(subject) === text(scope.subject))));
  if (rows.length > 1) throw new Error('Conflicting period registrations. Ask the administrator to reconcile duplicate registrations.');
  const levels = new Set();
  const sections = new Set();
  for (const row of rows) {
    const cls = reportClass(row.classLevel);
    levels.add(cls.level);
    for (const label of [cls.section, row.subClass].filter(Boolean)) {
      const section = reportClass(/^[a-z]$/i.test(label) ? cls.level + label : label);
      if (section.section && text(section.level) !== text(cls.level)) throw new Error('Registration class and subclass disagree. Check Exam Registration.');
      sections.add(section.section || section.level);
    }
  }
  if (levels.size > 1 || sections.size > 1)
    throw new Error('Conflicting period registrations. Ask the administrator to verify enrolment.');
  return { level: [...levels][0], section: [...sections][0] };
}

// Bind a selection to the submission the reviewer saw, not just its reusable row ID.
export function scoreReviewKey(row) {
  return JSON.stringify([row.backendId || row.id, row.studentId, row.subject, row.year, row.term,
    row.classLevel, row.subClass, row.classScore, row.examScoreConverted, row.score, row.grade,
    row.updatedAt, row.decisionRevision]);
}
