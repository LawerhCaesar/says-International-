import {useEffect, useState} from 'react';
import {api} from '../../services/api';
import {billingQuery, verifiedSchedule} from '../../lib/billingChecks';

export function useBillReadiness(year,term,levels,studentId,snapshot,enabled=true,onMissing) {
  const [state,setState] = useState({});
  const key = JSON.stringify([year,term,levels,studentId,snapshot?.version,enabled]);
  useEffect(()=>{
    if (!enabled) return;
    let current = true;
    setState({});
    async function validate() {
      const queries = [...new Set(levels)].map(level=>billingQuery(year,term,level,null,studentId));
      const checks = await Promise.all(queries.map(query=>api.getBillReadiness(query)));
      const rates = snapshot || await api.getFeeTemplates({academicYear:year,academicTerm:term});
      const sources = checks.map((result,i)=>verifiedSchedule(rates,queries[i],result));
      if (current) setState({key,source:sources[0],issue:''});
    }
    validate().catch(error=>{
      if (!current) return;
      setState({key,issue:error.message});
      if (error.status===404) onMissing?.();
    });
    return ()=>{current=false;};
  },[key]);
  return enabled && state.key===key ? state : {issue:'Checking billing readiness…'};
}
