import { canonicalSchoolClass } from './classLabelMatch.js';

export const states = { missing:'Missing enrolment', unverified:'Awaiting verification', verified:'Verified', conflict:'Requires review' };
const uuid = value => typeof value==='string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export function canReviewEnrolments(user) {
  const role=user?.canonical_role || user?.canonicalRole || user?.accountRole || user?.account_role || user?.role;
  return ['admin','sims_admin','super_admin','head_admin'].includes(role);
}

export function setupOptions(setup,scope) {
  if (![setup?.catalog,setup?.periods,setup?.form_assignments].every(Array.isArray))
    throw new Error('Incomplete academic setup. Refresh to retry.');
  const active=setup.catalog.filter(c=>c.is_active && c.name);
  const byKind=kind=>active.filter(c=>c.kind===kind);
  const periods=setup.periods.filter(p=>p.is_active!==false);
  const years=byKind('year').filter(y=>periods.some(p=>p.year_id===y.id));
  const year=years.find(y=>y.name===scope.academic_year);
  const forYear=periods.filter(p=>p.year_id===year?.id);
  const terms=byKind('term').filter(t=>forYear.some(p=>p.term_id===t.id));
  const term=terms.find(t=>t.name===scope.term);
  const period=forYear.find(p=>p.term_id===term?.id);
  const classes=byKind('class');
  const level=classes.find(c=>c.name===scope.class_level);
  const sections=byKind('subclass').filter(s=>level && s.parent_name===level.name);
  const section=sections.find(s=>s.name===scope.sub_class);
  return {active,years:years.map(y=>y.name),terms:terms.map(t=>t.name),period,classes,level,sections,section};
}

export function sameSection(level,section,scope) {
  const clean=s=>canonicalSchoolClass(s).toLowerCase().replace(/\s/g,'');
  const full=(c,s)=>clean(s).startsWith(clean(c))?clean(s):clean(c)+clean(s);
  return !!section && clean(level)===clean(scope.class_level) && full(level,section)===full(scope.class_level,scope.sub_class);
}

function verifiedFor(row,review) {
  return row.report_scope_verified===true && /^(active|enrolled)$/i.test(row.status) &&
    ['school_id','academic_year','term','period_id','class_catalog_id','subclass_catalog_id'].every(k=>row[k]===review[k]) &&
    sameSection(row.class_level,row.class_section,review);
}

export function validateReview(data,scope,options) {
  const validStudent=s=>uuid(s?.student_id) && s.student_name && s.student_code && Object.hasOwn(states,s.verification_status)
    && typeof s.bulk_eligible==='boolean' && typeof s.exam_registered==='boolean' && Array.isArray(s.registrations)
    && s.registrations.every(r=>uuid(r?.id) && r.student_id===s.student_id && r.school_id===data.school_id)
    && (s.verification_status!=='verified' || s.registrations.some(r=>verifiedFor(r,data)));
  if (data?.complete!==true || !Number.isInteger(data.school_id) ||
      !['academic_year','term','class_level','sub_class'].every(k=>data[k]===scope[k]) ||
      ![data.period_id,data.class_catalog_id,data.subclass_catalog_id].every(uuid) ||
      data.period_id!==options.period.id || data.class_catalog_id!==options.level.id || data.subclass_catalog_id!==options.section.id ||
      !Array.isArray(data.students) || !data.students.every(validStudent) ||
      new Set(data.students.map(s=>s.student_id)).size!==data.students.length)
    throw new Error('Incomplete or mismatched enrolment register. Refresh to retry.');
  return data;
}

export function eligible(s) {
  if (s.bulk_eligible!==true || !uuid(s.student_id)) return false;
  if (s.verification_status==='missing') return s.registrations.length===0;
  const [record]=s.registrations;
  return s.verification_status==='unverified' && s.registrations.length===1 && uuid(record.id)
    && record.student_id===s.student_id && record.report_scope_verified===false;
}

export function bulkPayload(scope,rows,reason,confirmed) {
  if (confirmed!==true || !reason.trim() || !rows.length || rows.length>200 ||
      !rows.every(eligible) || new Set(rows.map(s=>s.student_id)).size!==rows.length)
    throw new Error('Confirm the signed register and select 1–200 distinct eligible learners.');
  return {...scope,signed_register_confirmed:true,reason:reason.trim(),students:rows.map(s=>({
    student_id:s.student_id,expected_registration_id:s.registrations[0]?.id ?? null
  }))};
}

export function confirmVerification(result,review,requested,bulk) {
  const rows=bulk?result?.registrations:[result];
  const count=requested.length;
  if ((bulk && (result?.verified_count!==count || !Number.isInteger(result.changed_count) ||
      result.changed_count<0 || result.changed_count>count)) ||
      !Array.isArray(rows) || rows.length!==count || new Set(rows.map(r=>r?.id)).size!==count ||
      !requested.every(s=>{
        const r=rows.find(row=>row?.student_id===s.student_id);
        return uuid(r?.id) && (!s.expected_registration_id || r.id===s.expected_registration_id) && verifiedFor(r,review);
      })) throw new Error('Verification could not be confirmed. Review the register.');
}

export function reviewError(err) {
  const detail=err.payload?.detail;
  const message=(Array.isArray(detail)?detail.map(d=>d.msg).join(', '):detail?.message || (typeof detail==='string' && detail)) || err.message;
  if (err.status===401) return 'Please sign in again to continue.';
  if (err.status===403) return 'Insufficient permission to access this resource.';
  if (err.status===404) return 'Academic resource not found.';
  if (err.status===409) return 'Conflict. '+message+' Review the refreshed register.';
  if (err.status>=500) return 'Academic service unavailable. Please retry.';
  return message || 'Unable to load academic records. Please retry.';
}
