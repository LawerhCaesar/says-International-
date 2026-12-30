import { useEffect, useState } from 'react';
import { api, extractExamRegistrations, getAuthUser } from '../services/api';
import { portalForRole } from '../lib/recordRules';

const empty = [];
export function usePeriodRegistrations(store, year, term, explicit = true, { fresh = false } = {}) {
  const settings = store.academicSettings || {};
  const user = getAuthUser();
  const teacher = portalForRole(user?.role) === 'teacher';
  const current = year === (settings.academicYear || settings.academic_year)
    && term === (settings.academicTerm || settings.academic_term);
  const [attempt, setAttempt] = useState(0);
  const key = teacher && (fresh || (explicit && !current)) && year && term ? JSON.stringify([user.id, year, term, attempt]) : '';
  const revision = key ? JSON.stringify(store.examRegistrations?.map(row => [row.id, row.status, row.subjects])) : '';
  const [response, setResponse] = useState(null);
  useEffect(() => {
    if (!key) return;
    let active = true;
    setResponse(null);
    api.getExamRegistrations({ academic_year: year, term }).then(data => {
      if (active) setResponse({ key, rows: extractExamRegistrations(data) });
    }).catch(error => {
      if (active) setResponse({ key, rows: empty, error: error.payload?.detail?.message || error.message });
    });
    return () => { active = false; };
  }, [key, year, term, revision]);
  const retry = () => {
    if (key) setAttempt(n => n + 1);
    store.refreshBackendData?.();
  };
  const result = !key ? { rows: store.examRegistrations || empty, error: store.syncErrors?.examRegsRes }
    : response?.key === key ? response : { rows: empty, loading: true };
  return { ...result, retry, scopeStore: { ...store, examRegistrations: result.rows,
    syncErrors: { ...store.syncErrors, examRegsRes: result.error } } };
}
