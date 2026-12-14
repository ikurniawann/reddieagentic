'use strict';
// Reddie ERP module catalog and the module recommendation for the setup wizard.
//
// The data is a snapshot of the ERP's own registry, written by
// scripts/sync-erp-catalog.mjs into erp-catalog.json. recommend() below is a
// port of the ERP's recommendModules(); the snapshot carries sample answers
// from the ERP, and the tests compare this port against them.
const C = require('./erp-catalog.json');

const MODULE = new Map(C.modules.map((m) => [m.key, m]));
const INDUSTRY = new Map(C.industries.map((i) => [i.key, i]));
const SIZE = new Map(C.sizes.map((s) => [s.key, s]));
const NEED = new Map(C.needs.map((n) => [n.key, n]));
const CLINICAL = ['clinic', 'hospital'];
// Analytics modules a one-branch business rarely needs, and the ones a business with many branches does.
const MICRO_DEMOTED = new Set(['bi', 'analytics', 'planning', 'governance', 'dataroom', 'bcd-twin']);
const SCALE_PROMOTED = ['bi', 'planning'];

const isCore = (key) => !!(MODULE.get(key) || {}).core;

// Everything a module needs, however deep.
function requiresAll(key, into = new Set()) {
  for (const dep of (MODULE.get(key) || {}).requires || []) {
    if (into.has(dep)) continue;
    into.add(dep);
    requiresAll(dep, into);
  }
  return [...into];
}

// Clinic types are offered to clinics and hospitals only.
function needsFor(industry) {
  const clinical = CLINICAL.includes(industry);
  return C.needs.filter((n) => clinical || !n.clinicOnly).map((n) => n.key);
}

function recommend({ industry, size, needs = [] } = {}) {
  const preset = C.presets[industry] || { recommended: [], optional: [] };
  const rec = new Map();
  const opt = new Map();
  const add = (into, item) => { if (MODULE.has(item.key) && !isCore(item.key) && !into.has(item.key)) into.set(item.key, item); };

  for (const e of preset.recommended) add(size === 'micro' && industry !== 'holding' && MICRO_DEMOTED.has(e.key) ? opt : rec, e);
  const offered = needsFor(industry);
  for (const need of needs) {
    if (!offered.includes(need)) continue;
    const n = NEED.get(need);
    for (const key of n.modules) add(rec, { key, reason: n.reason });
  }
  if (size === 'medium' || size === 'large') for (const key of SCALE_PROMOTED) add(rec, { key, reason: C.reasons.size });
  for (const item of [...rec.values()]) {
    for (const dep of requiresAll(item.key)) add(rec, { key: dep, reason: C.reasons.dependency.replace('{module}', MODULE.get(item.key).name) });
  }
  for (const e of preset.optional) if (!rec.has(e.key)) add(opt, e);
  for (const key of rec.keys()) opt.delete(key);

  const listed = new Set([...rec.keys(), ...opt.keys()]);
  return {
    recommended: [...rec.values()],
    optional: [...opt.values()],
    notNeeded: C.modules.filter((m) => !m.core && !listed.has(m.key)).map((m) => m.key),
    core: C.modules.filter((m) => m.core).map((m) => m.key),
  };
}

// The modules that end up on for a chosen list: unknown keys dropped, core
// modules always on, and whatever a chosen module needs pulled in with it.
function resolve(keys) {
  const on = new Set(C.modules.filter((m) => m.core).map((m) => m.key));
  for (const key of keys || []) {
    if (!MODULE.has(key)) continue;
    on.add(key);
    for (const dep of requiresAll(key)) on.add(dep);
  }
  return C.modules.filter((m) => on.has(m.key)).map((m) => m.key);
}

// What the wizard page needs to draw itself.
function publicCatalog() {
  // Each industry carries the names of its first recommended modules, as a hint on its card.
  const hint = (key) => C.presets[key].recommended.slice(0, 3).map((e) => MODULE.get(e.key).name).join(', ');
  return { categories: C.categories, modules: C.modules, sizes: C.sizes,
    industries: C.industries.map((i) => ({ ...i, hint: hint(i.key) })),
    needs: C.needs.map((n) => ({ key: n.key, label: n.label, desc: n.desc, ...(n.clinicOnly ? { clinicOnly: true } : {}) })) };
}

module.exports = { recommend, resolve, needsFor, requiresAll, publicCatalog, MODULE, INDUSTRY, SIZE, NEED, samples: C.samples };
