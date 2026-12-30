const normalized = value => String(value || '').trim().toLowerCase();

export function billCatalogueClass(snapshot, student, requestedClass) {
  const level = String(student.level || student.classLevel || requestedClass || '').trim();
  if (!level) throw new Error('Choose a class before posting.');
  const section = student.classSection || student.class_section || student.subClass || student.section || student.stream;
  const base = level.replace(/(\d)\s*[a-d]$/i, '$1');
  const requestedBase = normalized(requestedClass).replace(/(\d)\s*[a-d]$/, '$1');
  let specific = level;
  if (section) specific = /^[a-d]$/i.test(section) ? base + section : section;
  else if (level === base && requestedBase === normalized(base)) specific = requestedClass;
  const keys = Object.keys(snapshot.feeSchedule);
  const key = [specific, level, base].filter(Boolean).map(name =>
    keys.find(k => normalized(k) === normalized(name))).find(Boolean);
  const period = snapshot.academicYear + ' ' + snapshot.academicTerm;
  if (!key) throw new Error('Save the fee catalogue for ' + level + ' in Rates & Schedule for ' + period + ' before posting.');
  return key;
}

export function resolveBillCatalogue(snapshot, student, requestedClass, items, allowCustomRates = false) {
  const key = billCatalogueClass(snapshot, student, requestedClass);
  const period = snapshot.academicYear + ' ' + snapshot.academicTerm;
  const catalog = snapshot.feeSchedule[key].baseBill;
  const used = new Set();
  const lines = items.map(item => {
    const matches = catalog.filter(row => item.serviceId ? row.id === item.serviceId :
      normalized(row.details) === normalized(item.details));
    const row = matches[0];
    if (matches.length !== 1 || used.has(row) || normalized(row.details) !== normalized(item.details)) {
      throw new Error('Check ' + item.details + ' in Rates & Schedule. Load the saved fees for ' + key + ' ' + period + ' and resolve missing or duplicate items.');
    }
    if (!allowCustomRates && Number(row.amount) !== item.amount) {
      throw new Error('Rates changed for ' + key + ' ' + period + '. Load and review the saved rates before posting.');
    }
    used.add(row);
    return { ...item, serviceId: row.id || '' };
  });
  return { key, lines };
}
