// Outgoing email through Resend's HTTP API (EPIC-035): the verification
// email for trial sign-ups. Off until CHAT_RESEND_API_KEY and CHAT_MAIL_FROM
// are set; the key stays server-side and is never logged.
const RESEND_URL = 'https://api.resend.com/emails';

function createMailer({ apiKey, from, url = RESEND_URL, fetchImpl = fetch }) {
  const enabled = () => !!(apiKey && from);

  async function send({ to, subject, html, text }) {
    if (!enabled()) throw new Error('pengirim email belum diatur');
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error('Resend menolak email (' + res.status + (d && d.message ? ': ' + String(d.message).slice(0, 120) : '') + ')');
    }
    return true;
  }

  return { enabled, send };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The verification email, in Bahasa Indonesia, with a plain-text twin.
function verificationEmail({ name, link }) {
  const n = esc(name || 'kamu');
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f7;font-family:Arial,Helvetica,sans-serif;color:#121214">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border:1px solid #ececef;border-radius:20px;padding:32px">
<tr><td style="font-size:12px;font-weight:700;letter-spacing:2px;color:#c62d22">REDDIE AGENT CONSOLE</td></tr>
<tr><td style="padding-top:14px;font-size:24px;font-weight:800;line-height:1.25">Verifikasi email kamu</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#4b4b52">Halo ${n}, terima kasih sudah mendaftar trial Reddie. Klik tombol di bawah untuk memverifikasi email dan membuka console kamu.</td></tr>
<tr><td style="padding-top:24px"><a href="${esc(link)}" style="display:inline-block;background:#c62d22;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:14px 26px;border-radius:12px">Verifikasi email</a></td></tr>
<tr><td style="padding-top:22px;font-size:13px;line-height:1.6;color:#6b6b74">Tautan berlaku 24 jam. Kalau tombol tidak berfungsi, buka alamat ini:<br><a href="${esc(link)}" style="color:#c62d22;word-break:break-all">${esc(link)}</a></td></tr>
<tr><td style="padding-top:22px;font-size:12px;color:#9a9aa3">Kalau kamu tidak mendaftar di reddie.id, abaikan email ini.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `Halo ${name || 'kamu'},\n\nTerima kasih sudah mendaftar trial Reddie. Buka tautan ini untuk memverifikasi email dan membuka console kamu:\n${link}\n\nTautan berlaku 24 jam. Kalau kamu tidak mendaftar di reddie.id, abaikan email ini.\n`;
  return { subject: 'Verifikasi email kamu untuk Reddie', html, text };
}

module.exports = { createMailer, verificationEmail };
