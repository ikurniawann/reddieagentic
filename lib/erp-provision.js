'use strict';
// Reddie ERP setup, stage two: make the ERP tenant from a saved setup.
//
// The console holds one machine token for the ERP (CHAT_ERP_PROVISION_TOKEN) and
// sends the saved industry, size, needs and modules to the ERP's provisioning
// endpoint. The ERP makes a trial tenant, decides which chosen modules a trial
// may use, and emails the password link to the address given here. With
// CHAT_ERP_INITIAL_PASSWORD set, the tenant starts with that password instead and
// no email is sent. One tenant per console account.
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,80}\.[^\s@]{2,24}$/;
const PHONE = /^\+?[0-9 ()-]{8,20}$/;

function createErpProvision({ db, url = '', token = '', initialPassword = '', fetchImpl = globalThis.fetch, timeoutMs = 20000, now = () => Date.now(), onEvent = null }) {
  const base = String(url || '').replace(/\/+$/, '');
  const available = /^https?:\/\//.test(base) && !!token && typeof fetchImpl === 'function';
  const busy = new Set();   // user ids with a request to the ERP in flight
  // The tenant exists once the ERP says so: a failed audit write must not hide that.
  const note = (event, user, detail) => { try { if (onEvent) onEvent(event, user.username, detail); } catch (e) { /* audit is best effort here */ } };

  function status(user) {
    const r = db.prepare('SELECT erp_company_id, erp_email, erp_status, erp_pending_json, erp_login_url, erp_created_at FROM erp_setups WHERE user_id = ?').get(user.id);
    if (!r || !r.erp_company_id) return { available, tenant: null };
    return { available, tenant: { email: r.erp_email, status: r.erp_status, pending: JSON.parse(r.erp_pending_json || '[]'), loginUrl: r.erp_login_url, createdAt: r.erp_created_at, ...(initialPassword ? { initialPassword } : {}) } };
  }

  async function create(user, input) {
    if (!available) throw httpErr(503, 'Pembuatan Reddie ERP belum diaktifkan di server ini.');
    const setup = db.prepare('SELECT * FROM erp_setups WHERE user_id = ?').get(user.id);
    if (!setup) throw httpErr(400, 'Simpan setup dulu sebelum membuat Reddie ERP.');
    if (setup.erp_company_id) throw httpErr(409, 'Reddie ERP untuk akun ini sudah dibuat.');
    const b = input || {};
    const body = {
      org_name: text(b.company, 150) || setup.company,
      pic_name: text(b.name, 150),
      pic_email: text(b.email, 150).toLowerCase(),
      pic_phone: text(b.phone, 20),
      industry: setup.industry,
      business_size: setup.size,
      industry_note: setup.industry_detail,
      needs: JSON.parse(setup.needs_json),
      modules: JSON.parse(setup.modules_json),
      source: 'console',
      ...(initialPassword ? { initial_password: initialPassword } : {}),
    };
    if (body.org_name.length < 2) throw httpErr(400, 'Isi nama usaha.');
    if (body.pic_name.length < 2) throw httpErr(400, 'Isi nama Anda.');
    if (!EMAIL.test(body.pic_email)) throw httpErr(400, 'Email tidak valid.');
    if (!PHONE.test(body.pic_phone)) throw httpErr(400, 'Nomor telepon tidak valid.');
    if (busy.has(user.id)) throw httpErr(409, 'Reddie ERP sedang dibuat. Tunggu sebentar.');
    busy.add(user.id);
    try {
      let res, out;
      try {
        res = await fetchImpl(`${base}/api/provisioning/tenants`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        out = await res.json().catch(() => null);
      } catch (e) {
        throw httpErr(502, 'Reddie ERP tidak menjawab. Coba lagi beberapa saat lagi.');
      }
      if (res.status === 409) throw httpErr(409, 'Email ini sudah punya akun Reddie ERP. Pakai email lain atau masuk dengan akun itu.');
      if (res.status === 429) throw httpErr(429, 'Terlalu banyak permintaan ke Reddie ERP. Coba lagi nanti.');
      // 400 from the ERP names a field or a key; 401/403 mean the console's own token is wrong.
      if (res.status === 400) throw httpErr(400, text(out && out.error, 200) || 'Data ditolak Reddie ERP.');
      const d = out && out.data;
      if (res.status !== 201 || !d || !d.company_id) {
        note('erp_tenant_failed', user, `status ${res.status}`);
        throw httpErr(502, 'Reddie ERP menolak permintaan. Hubungi admin.');
      }
      const pending = (Array.isArray(d.pending_modules) ? d.pending_modules : []).map((k) => text(k, 60)).slice(0, 200);
      db.prepare(`UPDATE erp_setups SET erp_company_id = ?, erp_email = ?, erp_status = ?, erp_pending_json = ?, erp_login_url = ?, erp_created_at = ?,
                    company = CASE WHEN company = '' THEN ? ELSE company END
                  WHERE user_id = ?`)
        .run(text(d.company_id, 64), body.pic_email, text(d.status, 20) || 'trial', JSON.stringify(pending), `${base}/login`, now(), body.org_name, user.id);
      note('erp_tenant_created', user, `${setup.industry} ${setup.size} ${body.modules.length} modul, ${pending.length} menunggu aktivasi`);
      return status(user);
    } finally { busy.delete(user.id); }
  }

  return { available, status, create };
}

module.exports = { createErpProvision };
