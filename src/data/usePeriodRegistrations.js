import { useEffect, useState } from 'react';
import { api, extractExamRegistrations, getAuthUser } from '../services/api';
import { portalForRole } from '../lib/recordRules';

const empty = [];
export function usePeriodRegistrations(store, year, term, explicit = true) {
  const settings = store.academicSettings || {};
  const user = getAuthUser();
  const teacher = portalForRole(user?.role) === 'teacher';
  const current = year === (settings.academicYear || settings.academic_year)
    && term === (settings.academicTerm || settings.academic_term);
  const key = teacher && explicit && !current && year && term ? JSON.stringify([user.id, year, term]) : '';
  const revision = key ? JSON.stringify(store.examRegistrations?.map(row => [row.id, row.status])) : '';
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
  if (!key) return { rows: store.examRegistrations || empty, error: store.syncErrors?.examRegsRes };
  return response?.key === key ? response : { rows: empty, loading: true };
}
