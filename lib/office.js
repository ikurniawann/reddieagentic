// Digital Virtual Office (EPIC-048): the 3D office shows the viewer's real
// agents. An agent sits at its desk while it is answering, and the feed lists
// what the agents really did. Titles come only from the viewer's own
// conversations and schedules; another member's chat shows as "Melayani
// anggota tim" with no title, like the home page counts (EPIC-031).
const WIB_MS = 7 * 3600 * 1000;
const startOfWibDay = (ms) => { const d = new Date(ms + WIB_MS); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - WIB_MS; };
const CHANNEL = { whatsapp: 'Membalas WhatsApp', telegram: 'Membalas Telegram', schedule: 'Menjalankan jadwal' };
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function createOffice({ db, agents, consoleAgents = null, inflight, workspace = 'team', now = () => Date.now() }) {
  const trial = workspace === 'trial';
  const keyOf = (personaId) => personaId || 'main';
  const doing = (channel, title) => (CHANNEL[channel] || 'Menjawab chat') + (title ? ': ' + clip(title, 60) : '');

  function snapshot(user) {
    const t = now();
    const list = [];
    if (!trial) list.push({ key: 'main', name: agents[0].charAt(0).toUpperCase() + agents[0].slice(1), role: 'Agent utama', color: null, on: true });
    for (const a of consoleAgents ? consoleAgents.list(user) : []) list.push({ key: a.id, name: a.name, role: a.role || 'Agent', color: a.color || null, on: !!a.enabled });
    const byKey = new Map(list.map((a) => [a.key, Object.assign(a, { busy: false, task: '', today: 0, lastAt: null })]));

    // Who is answering right now. A trial account sees only its own turns.
    const conv = db.prepare('SELECT id, user_id, persona_id, title, channel FROM conversations WHERE id = ?');
    for (const id of inflight.keys()) {
      const c = conv.get(id);
      if (!c || (trial && c.user_id !== user.id)) continue;
      const a = byKey.get(keyOf(c.persona_id));
      if (!a) continue;
      a.busy = true;
      a.task = c.user_id === user.id ? doing(c.channel, c.title) : 'Melayani anggota tim';
    }

    // Answers today per agent: team-wide counts for the team, own for a trial account.
    const scope = trial ? 'c.user_id = ?' : 'c.user_id NOT IN (SELECT user_id FROM trial_accounts) AND ? IS NOT NULL';
    for (const r of db.prepare(`SELECT c.persona_id AS pid, COUNT(*) AS n, MAX(m.created_at) AS last
                                  FROM messages m JOIN conversations c ON c.id = m.conversation_id
                                 WHERE m.role = 'assistant' AND m.created_at >= ? AND ${scope}
                                 GROUP BY c.persona_id`).all(startOfWibDay(t), user.id)) {
      const a = byKey.get(keyOf(r.pid));
      if (a) { a.today = r.n; a.lastAt = r.last; }
    }

    // The feed: the viewer's own conversations and schedules.
    const feed = [];
    for (const r of db.prepare(`SELECT m.id, m.role, m.created_at AS at, c.persona_id AS pid, c.title, c.channel
                                  FROM messages m JOIN conversations c ON c.id = m.conversation_id
                                 WHERE c.user_id = ? AND m.role IN ('assistant', 'error')
                                 ORDER BY m.id DESC LIMIT 25`).all(user.id)) {
      if (!byKey.has(keyOf(r.pid))) continue;
      const text = r.role === 'error' ? 'Gagal menjawab: ' + clip(r.title || 'percakapan', 60)
        : (r.channel === 'whatsapp' ? 'Membalas WhatsApp' : r.channel === 'telegram' ? 'Membalas Telegram' : r.channel === 'schedule' ? 'Menyelesaikan jadwal' : 'Menjawab chat') + ': ' + clip(r.title || 'Percakapan', 60);
      feed.push({ id: 'm' + r.id, agent: keyOf(r.pid), text, at: r.at });
    }
    for (const r of db.prepare(`SELECT id, persona_id AS pid, title, last_run_at AS at, last_status AS status
                                  FROM agent_schedules WHERE user_id = ? AND last_run_at IS NOT NULL
                                 ORDER BY last_run_at DESC LIMIT 10`).all(user.id)) {
      if (!byKey.has(keyOf(r.pid))) continue;
      feed.push({ id: 's' + r.id + '-' + r.at, agent: keyOf(r.pid), text: (r.status === 'error' ? 'Jadwal gagal: ' : 'Menjalankan jadwal: ') + clip(r.title, 60), at: r.at });
    }
    feed.sort((x, y) => y.at - x.at);
    return { agents: list, feed: feed.slice(0, 30), at: t };
  }

  return { snapshot };
}

module.exports = { createOffice };
