import {accountingList} from '../../services/accounting';
import {unassigned} from '../../lib/billingChecks';
import React, {useEffect, useRef, useState} from 'react';
import {api, getAuthUser} from '../../services/api';
import {billingClass, coversClass, saveVerifiedRates, savedRateSource, rateProblem} from '../../lib/billingSetup';

export function useBillingSetup(academicYear, academicTerm, delegated) {
  const key = JSON.stringify([getAuthUser()?.id,academicYear,academicTerm,delegated]);
  const [state,setState] = useState({});
  const active = useRef(0);
  const run = async (operation, message, target) => {
    const token = ++active.current;
    setState(prev=>({key,busy:true,snapshot:prev.key===key ? prev.snapshot : undefined}));
    try {
      const actor = delegated ? await api.getBillingProfile() : null;
      if (token!==active.current) return;
      if (delegated && (actor?.role!=='sub_admin' || (actor.id && String(actor.id)!==String(getAuthUser()?.id))))
        throw new Error('Billing identity could not be verified. Sign in again.');
      if (delegated && !billingClass(actor)) throw new Error(unassigned);
      if (target && delegated && !coversClass(billingClass(actor),target)) throw new Error('Your billing allocation changed. Refresh billing setup.');
      const [snapshot,catalog] = await Promise.all([operation(),api.getBillingCatalog()]);
      if (token!==active.current) return;
      if (snapshot.academicYear!==academicYear || snapshot.academicTerm!==academicTerm) throw new Error('Incorrect fee catalogue period.');
      setState({key,catalog,snapshot,allocation:delegated ? billingClass(actor) : undefined,message});
      return snapshot;
    } catch(error) {
      if (token===active.current && message && error.status===409) {
        await reload();
        if (token+1===active.current) setState(prev=>({...prev,error:error.message}));
      } else if (token===active.current) {
        const notice = error.message || 'Could not verify billing setup.';
        if (message && error.status!==403 && error.status!==401) {
          await reload();
          if (token+1===active.current) setState(prev=>({...prev,message:notice}));
        } else setState({key,error:notice});
      }
    }
  };
  const reload = () => run(()=>api.getFeeTemplates({academicYear,academicTerm}));
  useEffect(()=>{
    if (academicYear && academicTerm) reload();
    else setState({key,error:'Select an academic year and term in Academic Settings.'});
    return ()=>{active.current++;};
  },[key]);
  const current = state.key===key ? state : {busy:true};
  return {...current,reload,save:(classKey,rates)=>run(
    ()=>saveVerifiedRates({...api,incomeAccounts:()=>accountingList("accounts")},current.snapshot,classKey,rates),'Saved and verified in the database · '+classKey,classKey)};
}

export default function FeeTemplateSync({setup, blocked, classKey, rates, source, dirty, onLoaded}) {
  const {snapshot,busy,error,message} = setup;
  const [notice,setNotice] = useState('');
  const lock = useRef(false);
  const run = async save => {
    if (lock.current || busy) return;
    if (save && snapshot?.feeSchedule[classKey] &&
      !window.confirm('Replace the saved rates for '+classKey+' · '+snapshot.academicYear+' '+snapshot.academicTerm+' (version '+snapshot.version+') with the displayed rates?')) return;
    lock.current=true;
    setNotice('');
    try {
      const result = await (save ? setup.save(classKey,rates) : setup.reload());
      if (!result) return;
      const loadedKey = savedRateSource(result,classKey);
      if (!loadedKey) return setNotice('No saved rates for '+classKey+'. Check the fee amounts and income accounts, then save.');
      if (!save && dirty && !window.confirm('Replace the local rates for '+classKey+' with database version '+result.version+'?')) return;
      onLoaded();
    } finally {lock.current=false;}
  };
  return <section id="billing-rates" className="billing-setup no-print">
    <h3>Rates &amp; Schedule · {classKey}</h3>
    <p role="status">{busy ? 'Checking the database…' : error || [message,notice].filter(Boolean).join(' ')}</p>
    {snapshot && <p>{snapshot.academicYear} · {snapshot.academicTerm} · Database version {snapshot.version}
      {source ? ' · Saved rates from '+source : ' · No saved schedule for this class'}</p>}
    {dirty && <p>Unsaved changes for {classKey}. Save the rates or load saved rates to discard your edits.</p>}
    {!busy && source && rateProblem(rates) && <p role="alert">{rateProblem(rates)}</p>}
    <button type="button" disabled={busy} onClick={()=>run(false)}>Load saved rates</button>
    <button type="button" disabled={busy || blocked || !snapshot} onClick={()=>run(true)}>Save class rates to database</button>
  </section>;
}
