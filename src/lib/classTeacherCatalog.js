import { canonicalSchoolClass } from './classLabelMatch.js';

const text = value => String(value ?? '').trim();
const key = value => canonicalSchoolClass(value).toLowerCase();

// The active-only catalogue also supports bare names and rows without status fields.
function active(row) {
  if (!row || row.deleted_at || row.archived_at || row.is_deleted || row.is_archived) return false;
  return [row.is_active, row.isActive, row.active].every(flag =>
    flag == null || /^(true|1)$/i.test(text(flag))
  ) && (!row.status || /^(active|enabled)$/i.test(text(row.status)));
}

export function classTeacherCatalog(classes, subclasses) {
  const options = new Map();
  for (const row of classes.filter(active)) {
    const name = text(typeof row === 'string' ? row : row.name || row.class_name || row.className || row.class_level);
    if (name && !options.has(name)) options.set(name, { name, id: text(row.id || row.class_id), sections: [] });
  }
  const parents = [...options.values()];
  for (const row of subclasses.filter(active)) {
    const name = text(typeof row === 'string' ? row : row.name || row.sub_class || row.subClass || row.subclass_name);
    if (!name) continue;
    const parentId = text(row.class_id || row.classId || row.parent_class_id || row.class_level_id);
    const label = text(row.className || row.class_name || row.classLevel || row.class_level || row.level || row.parent_class);
    const matches = parents.filter(parent => {
      if (parentId && parent.id !== parentId) return false;
      if (label) return key(label) === key(parent.name);
      if (parentId) return true;
      // Unlinked labels must identify exactly one level, e.g. Basic 1A, never Basic 10.
      return /^[a-z]$/.test(key(name).slice(-1)) && key(name).slice(0,-1).trim() === key(parent.name);
    });
    if (matches.length === 1 && !matches[0].sections.includes(name)) matches[0].sections.push(name);
  }
  return parents;
}

export function validClassTeacherSelection(options, name, section) {
  const parent = options.find(item => item.name === name);
  return Boolean(parent && (parent.sections.length ? parent.sections.includes(section) : !section));
}
