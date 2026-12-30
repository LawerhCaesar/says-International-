export async function readAll(request, path, params, keys, missing = 'The requested list is incomplete. Refresh and retry.') {
  const rows = [],
    seen = new Set();
  let page = 1,
    total;
  for (;;) {
    const query = new URLSearchParams(params);
    if (page > 1) query.set('page', page);
    const { data: body, totalCount } = await request(query.size ? path + '?' + query : path, {
      cache: 'no-store',
      includeResponseMetadata: true,
    });
    const data = body.data ?? body;
    const batch = Array.isArray(data) ? data : keys.map((k) => data[k]).find(Array.isArray);
    if (!batch) throw new Error(missing);
    const meta =
      data.pagination ?? body.pagination ?? data.meta ?? body.meta ?? (Array.isArray(data) ? body : data);
    const count = meta.total ?? meta.total_count ?? body.total ?? totalCount;
    if (count != null) {
      if (!Number.isSafeInteger(+count) || +count < 0 || (total != null && total !== +count))
        throw new Error(missing);
      total = +count;
    }
    const signature = JSON.stringify(batch.map((r) => r.id ?? r.registration_id ?? r.entry_key ?? r.student_id ?? r));
    if (seen.has(signature)) throw new Error(missing);
    seen.add(signature);
    rows.push(...batch);
    const more =
      meta.has_more ||
      meta.next ||
      meta.next_page ||
      page < (meta.total_pages ?? meta.pages) ||
      rows.length < total;
    if (!more) {
      if ((total != null && rows.length !== total) || meta.complete === false) throw new Error(missing);
      return rows;
    }
    if (!batch.length || (total != null && rows.length >= total)) throw new Error(missing);
    page++;
  }
}
