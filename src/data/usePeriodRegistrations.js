import { useEffect, useState } from 'react';
import { api, extractExamRegistrations, getAuthUser } from '../services/api';
import { portalForRole } from '../lib/recordRules';

const empty = [];
export function usePeriodRegistrations(store, year, term, explicit = true, { fresh = false, classLevel, subClass, learner, scoring = false } = {}) {
  const settings = store.academicSettings || {};
  const user = getAuthUser();
  const teacher = portalForRole(user?.role) === 'teacher';
  const current = year === (settings.academicYear || settings.academic_year)
    && term === (settings.academicTerm || settings.academic_term);
  const [attempt, setAttempt] = useState(0);
  const key = (teacher || (fresh && portalForRole(user?.role) === 'admin')) && (fresh || (explicit && !current)) && year && term ? JSON.stringify([user.id,user.role,year,term,classLevel,subClass,learner,attempt]) : '';
  const revision = key ? JSON.stringify(store.examRegistrations?.map(row => [row.id, row.status, row.subjects, row.scoreEntryStatus, row.scoreEntryReady, row.scoreEntrySubjects])) : '';
  const [response, setResponse] = useState(null);
  useEffect(() => {
    if (!key) return;
    let active = true;
    let pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await api.getExamRegistrations({ academic_year: year, term,
          ...(classLevel && classLevel!=='All'?{class_level:classLevel}:{}),
          ...(subClass && subClass!=='All'?{sub_class:subClass}:{}) });
        const rows=extractExamRegistrations(data);
        if (active) setResponse({key, rows:teacher && scoring ? rows.map(row=>({...row,
          scoreEntrySubjects:row.scoreEntryReady===true && row.scoreEntryStatus==='ready' && Array.isArray(row.scoreEntrySubjects)
            ? row.scoreEntrySubjects : []
        })) : rows});
      } catch (error) {
        if (active) setResponse({ key, rows: empty, error: error.payload?.detail?.message || error.message });
      } finally {
        pending = false;
      }
    };
    load();
    if (fresh) window.addEventListener('focus', load);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
    };
  }, [key, year, term, revision, fresh]);
  const retry = () => {
    if (key) setAttempt(n => n + 1);
    store.refreshBackendData?.();
  };
  const result = !key && teacher && scoring ? {rows:empty} : !key ? { rows: store.examRegistrations || empty, error: store.syncErrors?.examRegsRes }
    : response?.key === key ? response : { rows: empty, loading: true };
  return { ...result, retry, scopeStore: { ...store, teacherScope:teacher && scoring, examRegistrations: result.rows,
    syncErrors: { ...store.syncErrors, examRegsRes: result.error } } };
}
