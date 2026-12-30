// Drafts describe today's roster. Submitted lines are a snapshot that must
// remain available to the reviewer even when a staff member leaves.
export function requiresPayrollReturn(period) {
  const invalid = () => { throw new Error('Incomplete or inconsistent payroll response. Refresh before continuing.'); };
  function ids(rows) {
    if (!Array.isArray(rows)) invalid();
    const result = new Set();
    for (const row of rows) {
      if (typeof row?.staff_id !== 'string' || !row.staff_id.trim() || result.has(row.staff_id)) invalid();
      result.add(row.staff_id);
    }
    return result;
  }
  if (period?.complete !== true) invalid();
  ids(period.staff);
  const { run } = period;
  if (run === null) return false;
  const frozen = ids(run?.lines);
  if (!frozen.size || (run.stale && run.status !== 'draft')) invalid();
  if (run.stale || !['draft', 'submitted'].includes(run.status)) return false;
  const eligible = period.staff.filter(person => person.eligible);
  const changed = eligible.length !== frozen.size ||
    eligible.some(person => !person.profile || !frozen.has(person.staff_id));
  if (changed && run.status === 'draft') invalid();
  return changed;
}
