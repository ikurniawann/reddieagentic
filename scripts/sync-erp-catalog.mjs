// Copies the Reddie ERP module catalog into lib/erp-catalog.json.
//
// The wizard recommends ERP modules, and the ERP (erpos) is the only place
// that defines them. This script reads the ERP's own TypeScript sources
// (registry, industry presets, trial policy, Indonesian labels) and writes one
// JSON snapshot, so nobody retypes module keys by hand.
//
// Usage: node --experimental-strip-types scripts/sync-erp-catalog.mjs /path/to/erpos
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const erp = path.resolve(process.argv[2] || '');
const src = path.join(erp, 'src');
if (!fs.existsSync(path.join(src, 'lib/modules/registry.ts'))) {
  console.error('usage: node --experimental-strip-types scripts/sync-erp-catalog.mjs <erpos folder>');
  process.exit(1);
}

// The ERP imports with the "@/" alias and without file extensions.
const asFile = (p) => [p, p + '.ts', path.join(p, 'index.ts')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
registerHooks({
  resolve(spec, ctx, next) {
    let base = null;
    if (spec.startsWith('@/')) base = path.join(src, spec.slice(2));
    else if (spec.startsWith('.') && ctx.parentURL && ctx.parentURL.startsWith('file:')) base = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec);
    const file = base && asFile(base);
    return file ? { url: pathToFileURL(file).href, shortCircuit: true } : next(spec, ctx);
  },
});

const load = (rel) => import(pathToFileURL(path.join(src, rel)).href);
const reg = await load('lib/modules/registry.ts');
const pre = await load('lib/modules/industry-presets.ts');
const trial = await load('lib/modules/trial-policy.ts');
const { settings } = await load('lib/i18n/messages/id/settings.ts');
const { onboarding } = await load('lib/i18n/messages/id/onboarding.ts');
const t = (key) => settings[key] ?? onboarding[key] ?? null;
const must = (key) => { const v = t(key); if (!v) throw new Error('label hilang: ' + key); return v; };

const modules = reg.MODULES.map((m) => ({
  key: m.key,
  name: must(m.labelKey),
  desc: t(m.labelKey + 'Desc') || '',
  category: m.category,
  ...(m.core ? { core: true } : {}),
  ...(m.requires ? { requires: [...m.requires] } : {}),
  ...(m.defaultEnabled === false ? { defaultOff: true } : {}),
  ...(trial.isModuleAllowedForTrial(m.key) ? {} : { trialBlocked: true }),
}));
const entry = (e) => ({ key: e.key, reason: t(e.reason) || t('onboarding.reason.module.' + e.key) || '' });
const out = {
  source: 'erpos',
  categories: reg.MODULE_CATEGORIES.map((key) => ({ key, label: must('settings.modules.category.' + key) })),
  modules,
  industries: reg.INDUSTRIES.map((key) => ({ key, label: must('settings.modules.industry.option.' + key) })),
  sizes: reg.BUSINESS_SIZES.map((key) => ({ key, label: must('settings.modules.size.option.' + key) })),
  needs: pre.ONBOARDING_NEEDS.map((key) => ({
    key,
    label: must('onboarding.need.' + key),
    desc: t('onboarding.need.' + key + 'Desc') || '',
    modules: [...pre.NEED_MODULES[key]],
    reason: t('onboarding.reason.need.' + key) || '',
    ...(key.startsWith('clinic_') ? { clinicOnly: true } : {}),
  })),
  presets: Object.fromEntries(reg.INDUSTRIES.map((key) => [key, {
    recommended: pre.INDUSTRY_PRESETS[key].recommended.map(entry),
    optional: pre.INDUSTRY_PRESETS[key].optional.map(entry),
  }])),
  reasons: { dependency: must('onboarding.reason.dependency'), size: must('onboarding.reason.size') },
};

// Self-check against the ERP's own recommender, so the JS port in lib/erp-catalog.js can be tested.
out.samples = [
  { industry: 'fnb', size: 'micro', needs: ['online'] },
  { industry: 'manufacturing', size: 'large', needs: ['production', 'fleet'] },
  { industry: 'clinic', size: 'small', needs: ['clinic_dental', 'membership'] },
  { industry: 'legal', size: 'medium', needs: ['investor', 'clinic_eye'] },
  { industry: 'holding', size: 'micro', needs: [] },
].map((input) => {
  const r = pre.recommendModules(input);
  return { input, recommended: r.recommended.map((x) => x.key), optional: r.optional.map((x) => x.key), notNeeded: r.notNeeded, core: r.core };
});

const dest = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'erp-catalog.json');
fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${path.relative(process.cwd(), dest)}: ${modules.length} modul, ${out.industries.length} industri, ${out.needs.length} kebutuhan`);
