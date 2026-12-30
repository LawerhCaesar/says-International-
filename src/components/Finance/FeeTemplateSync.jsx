import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { catalogueIncomeAccounts, changeCatalogueAccount } from '../../lib/feeTemplateContract.js';

export default function FeeTemplateSync({ academicYear, academicTerm, feeSchedule, stationerySchedule, onLoaded }) {
  const [version,setVersion] = useState(null);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('Template edits below are browser-local drafts until saved to the shared database. Posted invoices are separate records.');
  const lock = useRef(false);
  const [accounts,setAccounts] = useState([]);
  const [accountNotice,setAccountNotice] = useState('');
  const [mappingClass,setMappingClass] = useState('');
  const periodKey = `${academicYear}:${academicTerm}`;
  const currentPeriod = useRef(periodKey);
  currentPeriod.current=periodKey;
  const loadedPeriod = useRef(null);
  useEffect(()=>{setVersion(null);loadedPeriod.current=null;setMappingClass('');},[periodKey]);
  const run = async save => {
    if (lock.current || !academicYear || !academicTerm) return;
    if (!save && !window.confirm('Replace current fee and stationery template drafts with the saved school templates?')) return;
    if (save && (version === null || loadedPeriod.current!==periodKey)) return;
    const requestedPeriod=periodKey;
    lock.current=true;setBusy(true);
    try {
      const saved = save
        ? await api.saveFeeTemplates({academicYear,academicTerm,feeSchedule,stationerySchedule,expectedVersion:version})
        : await api.getFeeTemplates({academicYear,academicTerm});
      if (saved.academicYear !== academicYear || saved.academicTerm !== academicTerm) throw new Error('The backend returned templates for a different academic period. No drafts were replaced.');
      if(currentPeriod.current!==requestedPeriod) throw new Error('The academic period changed. Reload templates for the selected period before saving.');
      setVersion(saved.version);
      loadedPeriod.current=requestedPeriod;
      onLoaded(saved);
      if(!save) {
        try {setAccounts(catalogueIncomeAccounts(await api.getPaymentAccounts()));setAccountNotice('');}
        catch(error){setAccountNotice(`Income accounts could not load: ${error.message}`);}
      }
      setNotice(save ? 'Shared templates saved to the backend. Other devices can load them. Existing invoices were not changed.' : 'Shared templates loaded. Make your changes, then save them to the database.');
    } catch(error) {
      if ([409,412].includes(error.status)) setVersion(null);
      setNotice([404,405].includes(error.status) ? 'Shared fee-template storage is not available on the backend yet. These remain local drafts; nothing was saved to the shared database.' : `Templates not synchronized: ${error.message}`);
    } finally {lock.current=false;setBusy(false);}
  };
  const classes=Object.keys(feeSchedule);
  const selectedClass=classes.includes(mappingClass)?mappingClass:classes[0];
  const updateMapping=(group,index,id)=>{
    try {
      const updated=changeCatalogueAccount(feeSchedule,selectedClass,group,index,accounts.find(account=>String(account.id)===id));
      onLoaded({feeSchedule:updated,stationerySchedule});
      setNotice('Account mapping changed in this draft. Save templates to apply it to future bills. Existing bills and payments are unchanged.');
    } catch(error){setNotice(error.message);}
  };
  return <section aria-label="Shared fee templates" style={{padding:16,marginBottom:20,background:'#f0f9ff',border:'1px solid #bae6fd',borderRadius:10}}>
    <h3>Shared school fee templates</h3><p>{academicYear || 'Year not configured'} · {academicTerm || 'Term not configured'}{version !== null ? ` · Version ${version}` : ''}</p>
    <p role="status">{notice}</p>
    <button type="button" disabled={busy || !academicYear || !academicTerm} onClick={()=>run(false)}>Load saved templates</button>{' '}
    <button type="button" disabled={busy || version === null} onClick={()=>run(true)}>{busy?'Synchronizing…':'Save templates to database'}</button>
    {version === null && <p>Load the latest shared templates before saving to avoid overwriting another administrator’s changes.</p>}
    <details style={{marginTop:12}}>
      <summary>Fee income-account mappings</summary>
      <p>Load saved templates, choose an active income account for each fee, then save. Changes apply to future bills; existing invoices and payments keep their saved details.</p>
      {accountNotice && <p role="alert">{accountNotice}</p>}
      <label>Catalogue class <select value={selectedClass || ''} onChange={event=>setMappingClass(event.target.value)} disabled={busy || version===null}>
        {classes.map(name=><option key={name} value={name}>{name}</option>)}
      </select></label>
      {selectedClass && ['baseBill','optionalBills'].map(group=><div key={group}>
        <h4>{group==='baseBill'?'Compulsory fees':'Optional offerings'}</h4>
        {(feeSchedule[selectedClass]?.[group] || []).map((item,index)=><label key={item.id || index} style={{display:'flex',gap:12,margin:'8px 0',alignItems:'center'}}>
          <span style={{minWidth:180}}>{item.details}</span>
          <select aria-label={`${selectedClass} ${item.details} income account`} value={String(item.account_id || item.accountId || '')}
            disabled={busy || version===null || !accounts.length} onChange={event=>updateMapping(group,index,event.target.value)}>
            <option value="">Select a saved income account</option>
            {accounts.map(account=><option key={account.id} value={String(account.id)}>{account.code} · {account.name}</option>)}
          </select>
        </label>)}
      </div>)}
    </details>
  </section>;
}
