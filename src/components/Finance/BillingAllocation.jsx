import React, {useEffect,useState} from 'react';
import {api, getAuthUser, request} from '../../services/api';
import {readAll} from '../../lib/readAll';
import {billingClass, allBillingClasses} from '../../lib/billingSetup';

const activeSub = user => user?.role==='sub_admin' && user.is_active!==false && user.isActive!==false && !!user.id;
const canAssign = () => ['admin','head_admin','super_admin','sims_admin'].includes(getAuthUser()?.role);

export default function BillingAllocation() {
  const [users,setUsers]=useState([]);
  const [classes,setClasses]=useState([]);
  const [id,setId]=useState('');
  const [selection,setSelection]=useState('');
  const [busy,setBusy]=useState(true);
  const [notice,setNotice]=useState('');
  const [revision,reload]=useState(0);
  const selected=users.find(u=>u.id===id);
  const schoolWide=billingClass(selected)===allBillingClasses;
  useEffect(()=>{
    if (!canAssign()) return;
    let current=true;
    setBusy(true); setNotice(''); setUsers([]); setId(''); setSelection('');
    Promise.all([readAll(request,'/users',{role:'sub_admin',is_active:true},['users','items']),api.getClassTeacherCatalog()])
      .then(([rows,catalog])=>{
        if (!current) return;
        const options=catalog.flatMap(c=>[c.name,...c.sections]);
        setClasses(options.filter(name=>options.indexOf(name)===options.lastIndexOf(name)));
        setUsers(rows.filter(activeSub));
      }).catch(e=>{if(current)setNotice(e.message);}).finally(()=>{if(current)setBusy(false);});
    return ()=>{current=false;};
  },[revision]);
  const save=async()=>{
    if (schoolWide || !canAssign() || busy || !selected || !classes.includes(selection)) return;
    const path='/users/'+encodeURIComponent(id);
    const read=async()=>{
      const result=await request(path,{cache:'no-store'});
      const user=result.user || result;
      if (!activeSub(user) || user.id!==id) throw new Error('Sub Admin account changed. Reload the list.');
      return user;
    };
    setBusy(true);setNotice('');
    try {
      const before=await read();
      if (billingClass(before)!==billingClass(selected)) throw new Error('Allocation changed. Reload before saving.');
      // Older user updates clear existing non-teacher assignments. Never risk losing a saved grant.
      if (billingClass(before) && !before.billing_class_supported)
        throw new Error('This backend cannot safely replace the existing allocation. Ask the backend administrator to enable billing class updates.');
      await request(path,{method:'PUT',body:JSON.stringify({main_class:selection})});
      const saved=await read();
      setUsers(rows=>rows.map(row=>row.id===id?saved:row));
      if (billingClass(saved)!==selection) throw new Error('The backend did not retain the Sub Admin billing class. Ask the backend administrator to enable billing class updates.');
      setNotice('Saved and verified billing class · '+selection);
    } catch(e){setNotice(e.message);} finally {setBusy(false);}
  };
  if (!canAssign()) return null;
  return <section className="billing-setup no-print" id="billing-allocation">
    <h3>Sub Admin billing class</h3>
    {schoolWide ? <p>All active Sub Admins have billing access from Creche through Basic 9 under the school policy.</p>
      : <p>Select an account to check its billing access.</p>}
    <label>Sub Admin <select aria-label="Sub Admin" disabled={busy} value={id} onChange={e=>{setId(e.target.value);setSelection('');setNotice('');}}>
      <option value="">Choose Sub Admin</option>{users.map(u=><option key={u.id} value={u.id}>{u.fullName || u.full_name || u.username} · {u.username || u.email}</option>)}
    </select></label>
    <label>Billing class <select aria-label="Billing class" disabled={schoolWide || !selected || busy} value={selection} onChange={e=>{setSelection(e.target.value);setNotice('');}}>
      <option value="">Choose class or section</option>{classes.map(name=><option key={name}>{name}</option>)}
    </select></label>
    <button type="button" disabled={schoolWide || busy || !selection || selection===billingClass(selected)} onClick={save}>Save billing class</button>
    <button type="button" disabled={busy} onClick={()=>reload(n=>n+1)}>Reload allocations</button>
    {selected && <p>Current billing class · {billingClass(selected) || 'Unassigned'}</p>}
    <p role="status">{busy?'Checking allocations…':notice || (!users.length?'No active Sub Admin accounts found.':'')}</p>
  </section>;
}
