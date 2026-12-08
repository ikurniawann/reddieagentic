// The page of one agent (EPIC-061): overview, performance and activity log.
//
// Every number here is counted from rows the app already writes: the agent's
// replies (messages), failed turns (messages of role 'error'), runs of its
// schedules (agent_runs), the files it made (agent_files, listed by the API),
// and its capability requests. Nothing is estimated: there is no "time saved"
// and no "on time", because nothing records them.
//
// Replies are counted across everyone who chats with the agent (a count, never
// content). Schedules, runs and requests are the viewer's own.
const WIB_MS = 7 * 3600 * 1000;
const DAY_MS = 864e5;
const DAY_CHOICES = [7, 30];
const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const wibDate = (ms) => new Date(ms + WIB_MS).toISOString().slice(0, 10);
const wibDay = (ms) => new Date(ms + WIB_MS).getUTCDay();
const dayStart = (ms) => Date.parse(wibDate(ms) + 'T00:00:00Z') - WIB_MS;
const todayAt = (ms, hhmm) => dayStart(ms) + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60000;

function createAgentDetail({ db, now = () => Date.now() }) {
  // agent: { key, personaId, baseAgentId, name, persona, style, avatar, enabled, supervisor, answers }
  // files: what the viewer may see in the agent's Data Room folder
  // options: its capabilities with their on/off state; requests: the viewer's capability requests for it
  function detail({ user, agent, files = [], options = [], requests = [], schedulesAvailable = false, days = 7 }) {
    days = Number(days);
    if (!DAY_CHOICES.includes(days)) throw httpError(400, `periode harus ${DAY_CHOICES.join(' atau ')} hari`);
    const t = now();
    const today = wibDate(t);
    const from = dayStart(t) - (days - 1) * DAY_MS;
    const prevFrom = from - days * DAY_MS;
    const isBase = !agent.personaId;

    // ── replies and failed turns ──
    const where = isBase ? 'c.persona_id IS NULL AND c.agent_id = ?' : 'c.persona_id = ?';
    const who = isBase ? agent.baseAgentId : agent.personaId;
    const msgs = db.prepare(`SELECT m.role, m.created_at, m.rating FROM messages m JOIN conversations c ON c.id = m.conversation_id
                             WHERE m.role IN ('assistant', 'error') AND ${where} AND m.created_at >= ?`).all(who, prevFrom);

    // ── schedules and their runs (the viewer's own) ──
    const schedules = db.prepare('SELECT * FROM agent_schedules WHERE user_id = ? AND persona_id IS ? ORDER BY run_time, id').all(user.id, agent.personaId || null);
    const runs = db.prepare('SELECT * FROM agent_runs WHERE user_id = ? AND persona_id IS ? AND started_at >= ? ORDER BY started_at DESC').all(user.id, agent.personaId || null, prevFrom);

    const series = Array.from({ length: days }, (_, i) => {
      const at = from + i * DAY_MS;
      return { date: wibDate(at), day: DAY_NAMES[wibDay(at)], answers: 0, failed: 0, runsOk: 0, runsFail: 0 };
    });
    const slot = (ms) => series[Math.floor((dayStart(ms) - from) / DAY_MS)];
    const totals = { answers: 0, failed: 0, prevAnswers: 0, runs: 0, runsOk: 0, runsFail: 0, outputs: 0, pending: 0, liked: 0, disliked: 0 };
    for (const m of msgs) {
      if (m.created_at < from) { if (m.role === 'assistant') totals.prevAnswers++; continue; }
      const s = slot(m.created_at);
      if (!s) continue;
      if (m.role === 'assistant') { s.answers++; totals.answers++; } else { s.failed++; totals.failed++; }
      // EPIC-068: thumbs given on answers of the period; unrated answers count for neither.
      if (m.rating === 1) totals.liked++; else if (m.rating === -1) totals.disliked++;
    }
    for (const r of runs) {
      if (r.started_at < from) continue;
      const s = slot(r.started_at);
      if (!s) continue;
      totals.runs++;
      if (r.status === 'done') { s.runsOk++; totals.runsOk++; } else { s.runsFail++; totals.runsFail++; }
    }
    const made = files.filter((f) => f.source === 'agent');
    totals.outputs = made.filter((f) => f.modified >= from).length;
    const pending = requests.filter((r) => r.status === 'pending');
    totals.pending = pending.length;
    // Of everything the agent was asked to finish in the period, the share that ended without an error.
    const attempts = totals.answers + totals.failed;
    const successRate = attempts ? Math.round((totals.answers / attempts) * 1000) / 10 : null;

    // EPIC-069: what the viewer wrote on answers they thumbed down (their own notes only).
    const feedback = db.prepare(`SELECT m.rating_note AS note, m.rated_at AS at, m.conversation_id AS conversationId FROM messages m JOIN conversations c ON c.id = m.conversation_id
                                 WHERE m.rating = -1 AND m.rating_note IS NOT NULL AND c.user_id = ? AND ${where} AND m.rated_at >= ? ORDER BY m.rated_at DESC LIMIT 10`).all(user.id, who, from);
    const rated = totals.liked + totals.disliked;
    const likedRate = rated ? Math.round((totals.liked / rated) * 1000) / 10 : null;

    // ── today ──
    const dow = String(wibDay(t));
    const todayList = schedules.filter((s) => s.enabled && s.days.includes(dow)).map((s) => {
      const ranToday = s.last_run_at && wibDate(s.last_run_at) === today;
      const state = ranToday ? (s.last_status === 'error' ? 'error' : 'done') : (todayAt(t, s.run_time) > t ? 'scheduled' : 'waiting');
      return { id: s.id, time: s.run_time, title: s.title, state, error: ranToday ? s.last_error || null : null };
    });

    // EPIC-063: one-off tasks given to the agent that fall on today.
    const d0 = dayStart(t);
    const jobs = db.prepare(`SELECT * FROM agent_jobs WHERE user_id = ? AND persona_id IS ? AND status != 'cancelled'
                             AND COALESCE(due_at, created_at) >= ? AND COALESCE(due_at, created_at) < ?`).all(user.id, agent.personaId || null, d0, d0 + DAY_MS);
    for (const j of jobs) {
      const at = j.due_at || j.created_at;
      const state = j.status === 'pending' ? (at > t ? 'scheduled' : 'waiting') : j.status;
      todayList.push({ id: 'job-' + j.id, time: new Date(at + WIB_MS).toISOString().slice(11, 16), title: j.title, state, error: j.status === 'error' ? j.error || null : null, job: true });
    }
    todayList.sort((a, b) => a.time.localeCompare(b.time));

    // ── set-up checklist ──
    const items = [];
    if (!isBase) {
      items.push({ id: 'persona', label: 'Tulis instruksi kerja', done: !!(agent.persona && agent.persona.trim()), tab: 'profil' });
      items.push({ id: 'style', label: 'Pilih gaya komunikasi atau foto', done: !!(agent.style || agent.avatar), tab: 'profil' });
      items.push({ id: 'supervisor', label: 'Isi atasan langsung', done: !!agent.supervisor, tab: 'profil' });
    }
    items.push({ id: 'caps', label: 'Nyalakan minimal satu kemampuan', done: options.some((o) => o.on), tab: 'akses' });
    items.push({ id: 'knowledge', label: 'Beri file pengetahuan di Data Room', done: files.length > 0, tab: 'pengetahuan' });
    if (schedulesAvailable) items.push({ id: 'schedule', label: 'Buat satu jadwal rutin', done: schedules.length > 0, tab: 'jadwal' });
    items.push({ id: 'chat', label: 'Kirim pesan pertama', done: (agent.answers || 0) > 0, tab: null });
    const doneN = items.filter((i) => i.done).length;
    const checklist = { done: doneN, total: items.length, percent: Math.round((doneN / items.length) * 100), items };

    // ── needs attention ──
    const attention = [];
    if (agent.enabled === false) attention.push({ kind: 'resting', text: 'Agent sedang istirahat dan tidak menjawab pesan.' });
    if (pending.length) attention.push({ kind: 'requests', text: `${pending.length} permintaan kemampuan menunggu persetujuan.`, tab: 'akses' });
    for (const s of schedules) {
      if (s.enabled && s.last_status === 'error') attention.push({ kind: 'schedule', text: `Jadwal "${s.title}" gagal: ${s.last_error || 'tanpa keterangan'}`, tab: 'jadwal' });
    }
    if (doneN < items.length) attention.push({ kind: 'setup', text: `${items.length - doneN} pengaturan belum lengkap.` });

    // ── activity log ──
    const activity = [];
    for (const r of runs.slice(0, 40)) {
      activity.push({ at: r.finished_at, kind: 'run', ok: r.status === 'done',
        text: r.status === 'done' ? `Menyelesaikan jadwal "${r.title}"` : `Gagal menjalankan jadwal "${r.title}"`, note: r.status === 'done' ? null : r.error });
    }
    for (const f of files.slice(0, 40)) {
      activity.push({ at: f.modified, kind: f.source === 'agent' ? 'output' : 'file', ok: true,
        text: (f.source === 'agent' ? 'Membuat file ' : 'Menerima file ') + f.originalName, note: null });
    }
    for (const r of requests.slice(0, 40)) {
      activity.push({ at: r.createdAt, kind: 'request', ok: true, text: `Mengajukan kemampuan: ${r.title}`, note: null });
      if (r.decidedAt) activity.push({ at: r.decidedAt, kind: 'decision', ok: r.status === 'approved',
        text: `${r.status === 'approved' ? 'Disetujui' : 'Ditolak'}: ${r.title}`, note: r.decidedBy ? 'oleh ' + r.decidedBy : null });
    }
    activity.sort((a, b) => b.at - a.at);

    return {
      days, from: wibDate(from), to: today,
      stats: { answers: agent.answers || 0, schedules: schedules.filter((s) => s.enabled).length, knowledge: files.length },
      checklist, attention, today: todayList,
      schedules: schedules.map((s) => ({ id: s.id, title: s.title, time: s.run_time, days: s.days, enabled: !!s.enabled,
        last: s.last_run_at ? { at: s.last_run_at, status: s.last_status, error: s.last_error } : null })),
      schedulesAvailable,
      performance: { series, totals, successRate, likedRate, feedback },
      outputs: made.slice(0, 6).map((f) => ({ name: f.name, originalName: f.originalName, at: f.modified, size: f.size })),
      knowledge: files.slice(0, 8).map((f) => ({ name: f.name, originalName: f.originalName, at: f.modified, size: f.size, source: f.source || 'upload' })),
      activity: activity.slice(0, 30)
    };
  }

  return { detail, DAY_CHOICES };
}

module.exports = { createAgentDetail };
