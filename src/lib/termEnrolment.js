const key = value => String(value || '').toLowerCase().replace(/\s+/g, '').replace(/^kg(?=\d)/, 'kindergarten');
const section = (level, value) => /^[a-z]$/i.test(value) ? key(level) + key(value) : key(value);

export async function enrolmentPeriod(api, input = {}) {
  let academicYear = input.academicYear || input.academic_year;
  let academicTerm = input.academicTerm || input.academic_term || input.term;
  if (!academicYear || !academicTerm) {
    const raw = await api.getAcademicSettings();
    const settings = raw?.settings || raw?.data || raw;
    academicYear ||= settings?.academicYear || settings?.academic_year;
    academicTerm ||= settings?.academicTerm || settings?.academic_term;
  }
  if (!academicYear?.trim() || !academicTerm?.trim())
    throw new Error('Select an academic year and term in Academic Settings before onboarding.');
  return { academicYear: academicYear.trim(), academicTerm: academicTerm.trim() };
}

export async function ensureTermEnrolment(api, input, confirmed) {
  const { studentId, classLevel, classSection, academicYear, term } = input;
  if (!studentId || !classLevel || !classSection || !academicYear || !term)
    throw new Error('Check the student, class, subclass, academic year and term.');
  const read = async () => {
    const rows = await api.getSemesterRegistrations({studentId, academicYear, term});
    if (!Array.isArray(rows) || rows.length > 1)
      throw new Error('The database returned an ambiguous term enrolment. Ask the Head Admin to review it.');
    return rows[0];
  };
  let row = confirmed ?? await read();
  if (!row) {
    await api.createSemesterRegistration(input);
    row = await read();
  }
  if (!row?.id || (row.student_uuid || row.student_id) !== studentId ||
      row.academic_year !== academicYear || row.term !== term ||
      key(row.class_level) !== key(classLevel) ||
      section(classLevel, row.class_section) !== section(classLevel, classSection) ||
      !['active','enrolled'].includes(key(row.status)))
    throw new Error('The database did not confirm a matching active enrolment. Check the class and subclass.');
  // Older semester reads omit these links. New atomic onboarding must attest verification.
  if ((confirmed && row.report_scope_verified !== true) || row.report_scope_verified === false ||
      ['period_id','class_catalog_id','subclass_catalog_id'].some(field => field in row && !row[field]))
    throw new Error('Teacher access is unverified. Ask the Head Admin to check the report period and class links.');
  return row;
}
