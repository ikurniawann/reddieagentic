// The console's home page (EPIC-031): numbers and recent activity from real
// data, for one viewer. Team-wide numbers are counts only; anything with a
// title or a name is limited to what this viewer may see (their own chats,
// the team's routine reports, files that are not someone else's private ones).
const WIB_MS = 7 * 3600 * 1000;

// Start of today in WIB, as a timestamp.
function startOfWibDay(ms) {
  const d = new Date(ms + WIB_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - WIB_MS;
}

// workspace 'team': team-wide counts, without trial accounts' messages.
// workspace 'trial': everything is the viewer's own (EPIC-034).
function createConsoleSummary({ db, agents, agentFiles = null, folders = null, workspace = 'team', now = () => Date.now() }) {
  const trial = workspace === 'trial';
  const count = (sql, ...args) => db.prepare(sql).get(...args).n;
  // Which conversations a count covers.
  const convScope = (user) => (trial ? `c.user_id = ${Number(user.id)}` : 'c.user_id NOT IN (SELECT user_id FROM trial_accounts)');

  function files(user) {
    if (!agentFiles) return [];
    const out = [];
    for (const a of (folders ? folders.ids(user) : agents)) {
      try { for (const f of agentFiles.list(a, user)) out.push({ ...f, agentId: a }); } catch (e) { /* an unreadable folder counts as empty */ }
    }
    return out;
  }

  function summary(user) {
    const t = now();
    const today = startOfWibDay(t);
    const visibleFiles = files(user);

    const chats = db.prepare(`SELECT m.created_at AS at, c.id AS conversation, c.title, c.agent_id, ca.name AS persona
                                FROM messages m JOIN conversations c ON c.id = m.conversation_id
                                LEFT JOIN console_agents ca ON ca.id = c.persona_id
                               WHERE c.user_id = ? AND m.role = 'assistant'
                               ORDER BY m.id DESC LIMIT 5`).all(user.id)
      .map((r) => ({ kind: 'chat', at: r.at, title: r.title || 'Percakapan', agent: r.persona || r.agent_id }));
    const runs = trial ? [] : db.prepare(`SELECT id, title, status, agent_id, created_at AS at FROM reports
                              WHERE kind = 'routine' ORDER BY created_at DESC LIMIT 5`).all()
      .map((r) => ({ kind: 'routine', at: r.at, title: r.title, status: r.status, agent: r.agent_id, reportId: r.id }));
    const newFiles = visibleFiles.slice().sort((a, b) => b.modified - a.modified).slice(0, 5)
      .map((f) => ({ kind: 'file', at: f.modified, title: f.originalName, agent: f.agentId, source: f.source }));

    return {
      today: {
        answers: count(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.role = 'assistant' AND m.created_at >= ? AND ${convScope(user)}`, today),
        questions: count(`SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.role = 'user' AND m.created_at >= ? AND ${convScope(user)}`, today)
      },
      conversations: count('SELECT COUNT(*) AS n FROM conversations WHERE user_id = ? AND archived = 0', user.id),
      // EPIC-045: a trial account's own schedules.
      routines: trial ? {
        enabled: count('SELECT COUNT(*) AS n FROM agent_schedules WHERE enabled = 1 AND user_id = ?', user.id),
        total: count('SELECT COUNT(*) AS n FROM agent_schedules WHERE user_id = ?', user.id)
      } : {
        enabled: count('SELECT COUNT(*) AS n FROM agent_routines WHERE enabled = 1'),
        total: count('SELECT COUNT(*) AS n FROM agent_routines')
      },
      files: { total: visibleFiles.length, byAgent: visibleFiles.filter((f) => f.source === 'agent').length },
      agents: { extra: trial
        ? count("SELECT COUNT(*) AS n FROM console_agents WHERE enabled = 1 AND workspace = 'trial' AND owner_id = ?", user.id)
        : count("SELECT COUNT(*) AS n FROM console_agents WHERE enabled = 1 AND workspace = 'team'") },
      activity: [...chats, ...runs, ...newFiles].sort((a, b) => b.at - a.at).slice(0, 6)
    };
  }

  return { summary };
}

module.exports = { createConsoleSummary, startOfWibDay };
