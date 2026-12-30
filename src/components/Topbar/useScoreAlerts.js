import { useMemo, useState } from 'react';
import { canApproveScore } from '../../lib/scoreScope';

export function useScoreAlerts(results, account) {
  // Keep read state within the signed-in session. A new revision is a new alert.
  const [seen, setSeen] = useState(new Map());
  const alerts = useMemo(() => {
    if (!account) return [];
    const byId = new Map();
    for (const score of results || []) {
      const id = score.backendId || score.id;
      if (!id || !canApproveScore(score)) continue;
      const key = JSON.stringify([account, id, score.version, score.decisionRevision, score.updatedAt]);
      const state = seen.get(key);
      if (state !== 'cleared') byId.set(id, { id, key, score, read: state === 'read' });
    }
    return [...byId.values()].sort((a,b) => Number(a.read) - Number(b.read)
      || (Date.parse(b.score.updatedAt) || 0) - (Date.parse(a.score.updatedAt) || 0));
  }, [results, account, seen]);
  function mark(items, state = 'read') {
    setSeen(previous => {
      const next = new Map(previous);
      for (const item of items) next.set(item.key, state);
      return next;
    });
  }
  return { alerts, mark };
}
