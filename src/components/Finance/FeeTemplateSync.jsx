import React, { useRef, useState } from 'react';
import { api } from '../../services/api';

export default function FeeTemplateSync({ academicYear, academicTerm, classKey, rates, onLoaded }) {
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('Load the saved catalogue before editing. Saving rates does not post bills.');
  const lock = useRef(false);

  const run = async save => {
    if (lock.current || !academicYear || !academicTerm || (save && !snapshot)) return;
    lock.current = true;
    setBusy(true);
    try {
      let saved;
      if (save) {
        const baseBill = rates.baseBill.map(item => ({ ...item, id: item.id || crypto.randomUUID() }));
        const missing = baseBill.find(item => ![item.accountCode, item.account_code, item.accountName,
          item.account_name, item.accountId, item.account_id, item.billAccount].some(Boolean));
        if (missing) throw new Error('Enter the saved income account code for ' + missing.details + '.');
        saved = await api.saveFeeTemplates({
          academicYear, academicTerm, expectedVersion: snapshot.version,
          feeSchedule: { ...snapshot.feeSchedule, [classKey]: { ...rates, baseBill } },
          stationerySchedule: snapshot.stationerySchedule,
        });
      } else {
        saved = await api.getFeeTemplates({ academicYear, academicTerm });
      }
      if (saved.academicYear !== academicYear || saved.academicTerm !== academicTerm) throw new Error('Incorrect catalogue period.');
      const config = saved.feeSchedule[classKey];
      if (save && (!config || saved.version <= snapshot.version)) throw new Error('Save was not confirmed. Reload the catalogue.');
      if (!save && config && !window.confirm('Replace the local rates for ' + classKey + ' with the saved rates?')) return;
      if (config) onLoaded(config);
      setSnapshot(saved);
      setNotice(save ? 'Class rates saved to the database.' : config ? 'Saved rates loaded.' :
        'No saved rates for this section. Review the local rates and account codes before saving.');
    } catch (error) {
      if ([409, 412].includes(error.status)) setSnapshot(null);
      setNotice(error.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return <section className="no-print" style={{ padding:16, marginBottom:20, background:'#f0f9ff', borderRadius:10 }}>
    <h3>Shared fee catalogue · {classKey} · {academicYear} · {academicTerm}</h3>
    <p role="status">{notice}</p>
    <button type="button" disabled={busy || !academicYear || !academicTerm} onClick={() => run(false)}>Load saved rates</button>{' '}
    <button type="button" disabled={busy || !snapshot} onClick={() => run(true)}>Save class rates to database</button>
  </section>;
}
