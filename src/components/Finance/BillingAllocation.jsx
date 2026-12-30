import React, { useEffect, useState } from 'react';
import { api, getAuthUser, request } from '../../services/api';
import { billingClass, schoolGrant, allBillingClasses } from '../../lib/billingSetup';

export default function BillingAllocation({ userId, onSaved }) {
  const [options, setOptions] = useState([]);
  const [saved, setSaved] = useState('');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const [revision, reload] = useState(0);
  const path = '/users/' + encodeURIComponent(userId);
  const permitted = () => getAuthUser()?.role === 'head_admin' && getAuthUser().id !== userId;
  const read = async () => {
    const result = await request(path, {cache:'no-store'});
    const user = result.user || result;
    if (user.role !== 'sub_admin' || (user.id && user.id !== userId) || user.billing_class_supported === false)
      throw new Error('Save the Sub Admin role and reopen Edit User to verify billing access.');
    return billingClass(user);
  };
  useEffect(() => {
    if (!permitted()) return;
    let active = true;
    setBusy(true);
    setOptions([]);
    setNotice('');
    Promise.all([read(), api.getBillingCatalog()]).then(([value, rows]) => {
      if (!active) return;
      setOptions([allBillingClasses, ...rows.flatMap(row => [row.name, ...row.sections])]);
      setSaved(value);
      setChoice(value);
    }).catch(error => { if (active) setNotice(error.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [userId, revision]);

  async function save() {
    if (!permitted() || busy || !options.includes(choice)) return;
    setBusy(true);
    setNotice('');
    try {
      if (await read() !== saved) throw new Error('The assignment changed. Reload before saving.');
      const grant = choice === allBillingClasses ? schoolGrant : choice;
      const {status, data} = await request(path, {
        method:'PUT', body:JSON.stringify({main_class:grant}), includeResponseMetadata:true
      });
      if (status !== 200 || data.user?.main_class !== grant || await read() !== choice)
        throw new Error('Billing assignment could not be confirmed. Reload before retrying.');
      setSaved(choice);
      await onSaved(choice);
      setNotice('Confirmed billing class · ' + choice);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  if (!permitted()) return null;
  return <div className="billing-setup">
    <label>Assigned Billing Class
      <select disabled={busy} value={choice} onChange={e=>{setChoice(e.target.value);setNotice('');}}>
        <option value="" disabled>Choose class or section</option>
        {options.map(name=><option key={name}>{name}</option>)}
      </select>
    </label>
    <p role="status">{busy ? 'Verifying assignment…' : notice || 'Current assignment · ' + (saved || 'Unassigned')}</p>
    <button type="button" disabled={busy || !choice || choice===saved} onClick={save}>Save billing class</button>
    <button type="button" disabled={busy} onClick={()=>reload(n=>n+1)}>Reload assignment</button>
  </div>;
}
