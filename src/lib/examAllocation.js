import { sameSection } from './enrolmentReview.js';

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export function staffPairs(staff) {
  if (!uuid(staff?.id) || !Array.isArray(staff.teaching_assignments))
    throw new Error('Reload the complete staff profile before editing.');
  return staff.teaching_assignments.map(({class_level, subject}) => ({class_level, subject}));
}

export function validatePairs(pairs, classes, subjects) {
  if (!pairs.length || pairs.length > 50) throw new Error('Select 1–50 class and subject pairs.');
  const keys = pairs.map(({class_level, subject}) => {
    if (!classes.includes(class_level) || !subjects.includes(subject)) throw new Error('Choose an active class and subject for each row.');
    return JSON.stringify([class_level, subject]).toLowerCase();
  });
  if (new Set(keys).size !== keys.length) throw new Error('Remove duplicate class and subject pairs.');
}

export function bulkPayload(input) {
  const { academicYear, term, classLevel, examType, examCenter, students, subjects } = input;
  if (![academicYear,term,classLevel,examType,examCenter].every(v=>typeof v === 'string' && v.trim()))
    throw new Error('Choose a year, term, class, exam and hall.');
  const ids = students.map(s => s.studentUuid);
  if (!ids.length || ids.length > 1000 || !ids.every(uuid) || new Set(ids.map(id=>id.toLowerCase())).size !== ids.length)
    throw new Error('Select 1–1,000 distinct learners with database UUIDs.');
  if (!subjects.length || subjects.length > 30 || subjects.some(s=>!s.trim()) || new Set(subjects.map(s=>s.trim().toLowerCase())).size !== subjects.length)
    throw new Error('Select 1–30 distinct subjects.');
  const sections = new Set(students.map(s=>s.subClass));
  if (students.some(s=>!s.subClass || s.classLevel !== classLevel || s.blocked))
    throw new Error('Review the verified class and section for each learner.');
  return {student_ids:ids, academic_year:academicYear, term, class_level:classLevel,
    ...(sections.size === 1 ? {class_section:students[0].subClass} : {}),
    exam_type:examType, exam_center:examCenter, subjects};
}

export function examCandidates(review, exams, scope) {
  if (review?.complete !== true || !Array.isArray(review.students) ||
      Object.keys(scope).some(k=>review[k] !== scope[k])) throw new Error('Incomplete or mismatched enrolment review. Reload before registering.');
  const prior = new Set();
  for (const row of exams) {
    const id = row.student_uuid || row.student_id || row.studentId;
    if (!id) throw new Error('An existing exam has no learner identity. Review the register.');
    prior.add(id);
    if (row.student_code) prior.add(row.student_code);
  }
  return review.students.map(row => {
    const verified = row.verification_status === 'verified' && uuid(row.student_id)
      && row.registrations?.some(r => r.student_id === row.student_id && r.report_scope_verified === true &&
        sameSection(r.class_level, r.class_section, scope) && /^(active|enrolled)$/i.test(r.status) && ['academic_year','term','class_level'].every(k=>r[k] === scope[k]) &&
        ['school_id','period_id','class_catalog_id','subclass_catalog_id'].every(k=>r[k] != null && r[k] === review[k]));
    const registered = row.exam_registered !== false || prior.has(row.student_id) || prior.has(row.student_code);
    return {...row,verified,registered,studentUuid:row.student_id, studentName:row.student_name, studentCode:row.student_code,
      subClass:scope.sub_class, classLevel:scope.class_level,
      blocked:row.is_active===false || /inactive|withdraw|suspend/i.test(row.status) ? 'Inactive' : registered ? 'Prior exam · review individually' : !verified ? 'Enrolment unverified' : ''};
  });
}

export function examError(error) {
  const guidance = {401:'Sign in again.',403:'Your account cannot perform this action.',
    404:'Requested record not found.',409:'Conflict. Review the refreshed records before continuing.',
    500:'Service error. Retry safely.',503:'Service unavailable. Retry safely.',
    422:'Check the active catalogue and verified enrolments.'};
  return [guidance[error.status],error.message].filter(Boolean).join(' ');
}

export function confirmBatch(input, receipt, current) {
  const fail = () => { throw new Error('The receipt and current register could not be reconciled. Review the register before issuing passes again.'); };
  if (receipt.length !== input.students.length) fail();
  const indexes=new Set();
  return input.students.map(student=>{
    const matches = row => row.studentId===student.studentUuid && row.academicYear===input.academicYear &&
      row.term===input.term && sameSection(row.classLevel,row.subClass,{class_level:input.classLevel,sub_class:student.subClass}) &&
      row.subjects.length===input.subjects.length && input.subjects.every(subject=>row.subjects.includes(subject)) &&
      row.examType===input.examType && row.examCenter===input.examCenter && !/cancel|inactive|deleted|withdraw|reject/i.test(row.status);
    const issued=receipt.find(matches);
    const rows=current.filter(r=>r.studentId===student.studentUuid && r.academicYear===input.academicYear && r.term===input.term);
    const row=rows[0];
    if (!issued || rows.length!==1 || !matches(row) || row.id!==issued.id || !row.indexNumber ||
      row.indexNumber!==issued.indexNumber || indexes.has(row.indexNumber)) fail();
    indexes.add(row.indexNumber);
    return row;
  });
}
