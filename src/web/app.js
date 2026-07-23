/* Telegram Chat Workforce — dashboard SPA (vanilla, no build step). */

const main = document.getElementById('main');
const nav = document.getElementById('nav');

// Optional bearer token stored locally (matches DASHBOARD_TOKEN on the server).
const token = localStorage.getItem('dash_token') || '';
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  if (res.status === 401) {
    const t = prompt('Dashboard token required:');
    if (t) { localStorage.setItem('dash_token', t); location.reload(); }
    throw new Error('unauthorized');
  }
  return res.json();
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const initials = (name) => (name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

// ── Router ───────────────────────────────────────────────────
const views = {};
function go(view) {
  nav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  location.hash = view;
  (views[view] || views.overview)();
}
nav.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (btn) go(btn.dataset.view);
});

// ── Overview ─────────────────────────────────────────────────
views.overview = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const o = await api('/api/overview');
  const stat = (label, value, sub = '') =>
    `<div class="card stat"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;
  main.innerHTML = `
    <h1>Overview</h1>
    <p class="subtitle">Workforce status at a glance</p>
    <div class="grid stats">
      ${stat('Messages today', o.messages_today, `${o.inbound_today} inbound`)}
      ${stat('Resolution rate', o.resolution_rate + '%', `${o.resolved} resolved`)}
      ${stat('Orders', o.orders)}
      ${stat('Leads', o.leads)}
      ${stat('Open chats', o.open_conversations)}
      ${stat('Needs human', o.conversations_needing_help, 'AI paused')}
      ${stat('Escalations', o.escalated)}
      ${stat('Pending approvals', o.pending_approvals)}
      ${stat('Active agents', o.active_agents)}
    </div>
    <div class="grid two-col">
      <div class="card">
        <h3 style="margin-top:0">Agent performance (today)</h3>
        <table><thead><tr><th>Agent</th><th>Handled</th><th>Escalations</th></tr></thead><tbody>
        ${o.per_agent.map((a) => `<tr><td>${esc(a.name)} ${a.visible ? '' : '<span class="tag">invisible</span>'}<div class="conv-item snip">${esc(a.role)}</div></td><td>${a.handled}</td><td>${a.escalations}</td></tr>`).join('')}
        </tbody></table>
      </div>
      <div class="card">
        <h3 style="margin-top:0">System</h3>
        <p>Model provider: <strong>${esc(o.model_provider)}</strong></p>
        <p>Telegram: <strong>${o.telegram_connected ? '🟢 connected' : '🟡 not configured'}</strong></p>
        <p class="subtitle">Try the <a href="#simulator" onclick="return false" data-goto="simulator" style="color:var(--accent)">Simulator</a> to watch the supervisor route a message across the workforce.</p>
      </div>
    </div>`;
  main.querySelector('[data-goto]')?.addEventListener('click', () => go('simulator'));
};

// ── Workforce ────────────────────────────────────────────────
views.workforce = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const agents = await api('/api/agents');
  main.innerHTML = `
    <h1>Workforce</h1>
    <p class="subtitle">One invisible supervisor plus configurable specialists. Click Edit to change personality, tasks and permissions — no code.</p>
    <div class="grid agent-grid">
      ${agents.map(agentCard).join('')}
    </div>`;
  main.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => editAgent(b.dataset.edit)));
  main.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
    const a = agents.find((x) => x.id === b.dataset.toggle);
    await api(`/api/agents/${a.id}`, { method: 'PUT', body: JSON.stringify({ status: a.status === 'active' ? 'paused' : 'active' }) });
    views.workforce();
  }));
};

function agentCard(a) {
  const cfg = a.config || {};
  return `<div class="card agent-card">
    <div class="top">
      <div class="avatar">${initials(a.name)}</div>
      <span class="badge ${a.is_supervisor ? 'super' : a.status}">${a.is_supervisor ? 'supervisor' : a.status}</span>
    </div>
    <h3>${esc(a.name)}</h3>
    <div class="role">${esc(a.role)}</div>
    <div class="agent-meta">
      <span>Dept: ${esc(a.department || '—')}</span>
      <span>Priority: ${cfg.routing?.priority ?? '—'}</span>
      <span>Handled: ${a.handled_today}</span>
    </div>
    <div class="agent-meta">
      <span>${a.visible ? '👁️ visible to customers' : '🕶️ invisible'}</span>
    </div>
    <div class="agent-actions">
      <button class="btn small" data-edit="${a.id}">Edit</button>
      ${a.is_supervisor ? '' : `<button class="btn small ghost" data-toggle="${a.id}">${a.status === 'active' ? 'Pause' : 'Activate'}</button>`}
    </div>
  </div>`;
}

async function editAgent(id) {
  const data = await api(`/api/agents/${id}`);
  const cfg = data.config;
  const caps = cfg.capabilities || {};
  const idn = cfg.identity || {};
  const capRow = (key, label) => `<div class="toggle"><input type="checkbox" id="cap_${key}" ${caps[key] ? 'checked' : ''}/><label for="cap_${key}" style="margin:0">${label}</label></div>`;
  const sel = (id2, val, opts) => `<select id="${id2}">${opts.map((o) => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">
    <div class="section-head" style="margin-top:0"><h2 style="margin:0">Edit ${esc(cfg.name)}</h2><button class="btn ghost small" id="mclose">✕</button></div>
    <label>Display name</label><input id="f_name" value="${esc(cfg.name)}"/>
    <label>Role</label><input id="f_role" value="${esc(cfg.role)}"/>
    <label>Mission</label><textarea id="f_mission" rows="2">${esc(cfg.instructions?.mission || '')}</textarea>
    <div class="row">
      <div style="flex:1"><label>Tone</label>${sel('f_tone', idn.tone, ['friendly', 'neutral', 'persuasive', 'clear', 'community_first', 'promotional'])}</div>
      <div style="flex:1"><label>Emoji usage</label>${sel('f_emoji', idn.emoji_usage, ['none', 'light', 'medium', 'heavy'])}</div>
    </div>
    <div class="row">
      <div style="flex:1"><label>Formality</label>${sel('f_formality', idn.formality, ['casual', 'neutral', 'formal'])}</div>
      <div style="flex:1"><label>Reply length</label>${sel('f_len', cfg.model?.max_response_length, ['short', 'medium', 'long'])}</div>
    </div>
    <div class="row">
      <div style="flex:1"><label>Priority (routing weight)</label><input id="f_priority" type="number" value="${cfg.routing?.priority ?? 50}"/></div>
      <div style="flex:1"><label>Visible to customers</label><div class="toggle"><input type="checkbox" id="f_visible" ${cfg.visible ? 'checked' : ''}/><label for="f_visible" style="margin:0">Show agent badge</label></div></div>
    </div>
    <label>Tasks / capabilities</label>
    ${capRow('answer_questions', 'Answer questions')}
    ${capRow('search_knowledge', 'Search the knowledge base')}
    ${capRow('recommend_product', 'Recommend products')}
    ${capRow('collect_lead', 'Capture lead information')}
    ${capRow('create_order', 'Create orders')}
    ${capRow('update_order', 'Update orders')}
    ${capRow('send_campaign', 'Send promotional messages')}
    ${capRow('issue_refund', 'Issue refunds')}
    ${capRow('escalate_to_human', 'Escalate to humans')}
    <div class="agent-actions" style="margin-top:18px"><button class="btn" id="msave">Save changes</button></div>
  </div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  bg.querySelector('#mclose').onclick = close;
  bg.querySelector('#msave').onclick = async () => {
    cfg.name = val('f_name'); cfg.display_name = cfg.name;
    cfg.role = val('f_role');
    cfg.instructions = cfg.instructions || {}; cfg.instructions.mission = val('f_mission');
    cfg.identity = { ...idn, tone: val('f_tone'), emoji_usage: val('f_emoji'), formality: val('f_formality') };
    cfg.model = { ...(cfg.model || {}), max_response_length: val('f_len') };
    cfg.routing = { ...(cfg.routing || {}), priority: parseInt(val('f_priority'), 10) || 50 };
    cfg.visible = document.getElementById('f_visible').checked;
    cfg.capabilities = {};
    ['answer_questions', 'search_knowledge', 'recommend_product', 'collect_lead', 'create_order', 'update_order', 'send_campaign', 'issue_refund', 'escalate_to_human'].forEach((k) => {
      cfg.capabilities[k] = document.getElementById('cap_' + k).checked;
    });
    await api(`/api/agents/${id}`, { method: 'PUT', body: JSON.stringify({ config: cfg }) });
    close(); views.workforce();
  };
}
const val = (id) => document.getElementById(id).value;

// ── Inbox ────────────────────────────────────────────────────
views.inbox = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const convos = await api('/api/conversations');
  main.innerHTML = `
    <h1>Inbox</h1>
    <p class="subtitle">Every conversation the workforce is handling. Pause the AI to take over.</p>
    <div class="inbox">
      <div class="card conv-list" id="convlist">
        ${convos.length ? convos.map((c) => `
          <div class="conv-item" data-conv="${c.id}">
            <div class="name">${esc(c.customer)} ${c.ai_paused ? '<span class="tag" style="color:var(--amber)">human</span>' : ''}</div>
            <div class="snip">${esc(c.last_text || '')}</div>
          </div>`).join('') : '<div class="empty">No conversations yet. Try the Simulator.</div>'}
      </div>
      <div class="card" id="convpane"><div class="empty">Select a conversation</div></div>
    </div>`;
  main.querySelectorAll('[data-conv]').forEach((el) => el.addEventListener('click', () => {
    main.querySelectorAll('.conv-item').forEach((x) => x.classList.remove('active'));
    el.classList.add('active');
    openConversation(el.dataset.conv);
  }));
};

async function openConversation(id) {
  const pane = document.getElementById('convpane');
  pane.innerHTML = '<div class="loading">Loading…</div>';
  const d = await api(`/api/conversations/${id}`);
  const c = d.conversation;
  const cust = d.customer || {};
  pane.innerHTML = `
    <div class="section-head" style="margin-top:0">
      <div><strong>${esc(cust.name || 'Customer')}</strong> <span class="tag">${esc(c.chat_type)}</span> ${c.ai_paused ? '<span class="tag" style="color:var(--amber)">AI paused</span>' : '<span class="tag" style="color:var(--green)">AI active</span>'}</div>
      <div>
        ${c.ai_paused
          ? `<button class="btn small" data-resume="${id}">Resume AI</button>`
          : `<button class="btn small ghost" data-pause="${id}">Pause / take over</button>`}
        <button class="btn small ghost" data-resolve="${id}">Resolve</button>
      </div>
    </div>
    <div class="agent-meta" style="margin-bottom:10px">
      <span>Stage: ${esc(cust.lead_stage || '—')}</span>
      <span>Marketing: ${cust.marketing_opt_in ? 'opted in' : 'off'}</span>
      <span>LTV: $${cust.lifetime_value ?? 0}</span>
    </div>
    <div class="msgs">
      ${d.messages.map((m) => `<div class="msg ${m.direction}"><div class="who">${esc(m.sender)}${m.intent ? ' · ' + esc(m.intent) : ''}</div>${esc(m.text)}</div>`).join('')}
    </div>`;
  pane.querySelector('[data-pause]')?.addEventListener('click', async (e) => { await api(`/api/conversations/${e.target.dataset.pause}/pause`, { method: 'POST' }); openConversation(id); views.inbox && refreshList(); });
  pane.querySelector('[data-resume]')?.addEventListener('click', async (e) => { await api(`/api/conversations/${e.target.dataset.resume}/resume`, { method: 'POST' }); openConversation(id); });
  pane.querySelector('[data-resolve]')?.addEventListener('click', async (e) => { await api(`/api/conversations/${e.target.dataset.resolve}/resolve`, { method: 'POST' }); openConversation(id); });
}
function refreshList() { /* lightweight: reload inbox list */ }

// ── Knowledge ────────────────────────────────────────────────
views.knowledge = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const k = await api('/api/knowledge');
  main.innerHTML = `
    <h1>Knowledge</h1>
    <p class="subtitle">Agents answer only from approved knowledge. Confidence gates whether they answer, qualify or escalate.</p>
    <div class="card">
      <div class="section-head" style="margin-top:0"><h3 style="margin:0">FAQ (${k.faqs.length})</h3><button class="btn small" id="addfaq">+ Add FAQ</button></div>
      <table><thead><tr><th>Question</th><th>Answer</th><th>Tags</th><th></th></tr></thead><tbody>
        ${k.faqs.map((f) => `<tr><td>${esc(f.question)}</td><td>${esc(f.answer)}</td><td>${(f.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</td><td><button class="btn small danger" data-delfaq="${f.id}">✕</button></td></tr>`).join('')}
      </tbody></table>
    </div>
    <div class="card" style="margin-top:16px">
      <h3 style="margin-top:0">Knowledge documents (${k.knowledge.length})</h3>
      <table><thead><tr><th>Title</th><th>Category</th><th>Scope</th></tr></thead><tbody>
        ${k.knowledge.map((d) => `<tr><td>${esc(d.title)}<div class="conv-item snip">${esc((d.content || '').slice(0, 90))}…</div></td><td>${esc(d.category)}</td><td>${(d.agent_scope || []).length ? (d.agent_scope).map((s) => `<span class="tag">${esc(s)}</span>`).join('') : '<span class="tag">all agents</span>'}</td></tr>`).join('')}
      </tbody></table>
    </div>`;
  main.querySelector('#addfaq').onclick = addFaq;
  main.querySelectorAll('[data-delfaq]').forEach((b) => b.addEventListener('click', async () => { await api(`/api/knowledge/faq/${b.dataset.delfaq}`, { method: 'DELETE' }); views.knowledge(); }));
};

function addFaq() {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal"><h2 style="margin-top:0">New FAQ</h2>
    <label>Question</label><input id="q"/>
    <label>Answer</label><textarea id="a" rows="4"></textarea>
    <label>Tags (comma separated)</label><input id="t"/>
    <div class="agent-actions" style="margin-top:16px"><button class="btn" id="save">Save</button><button class="btn ghost" id="cancel">Cancel</button></div></div>`;
  document.body.appendChild(bg);
  bg.querySelector('#cancel').onclick = () => bg.remove();
  bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
  bg.querySelector('#save').onclick = async () => {
    const body = { question: val('q'), answer: val('a'), tags: val('t').split(',').map((s) => s.trim()).filter(Boolean) };
    if (!body.question || !body.answer) return alert('Question and answer are required');
    await api('/api/knowledge/faq', { method: 'POST', body: JSON.stringify(body) });
    bg.remove(); views.knowledge();
  };
}

// ── Products ─────────────────────────────────────────────────
views.products = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const products = await api('/api/products');
  main.innerHTML = `
    <h1>Products</h1>
    <p class="subtitle">Catalogue the Sales and Order agents draw on.</p>
    <div class="grid agent-grid">
      ${products.map((p) => `<div class="card"><h3 style="margin-top:0">${esc(p.name)}</h3><div class="role">${esc(p.currency)} ${p.price} · ${esc(p.type)}</div><p>${esc(p.description || '')}</p>${(p.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>`).join('')}
    </div>`;
};

// ── Approvals ────────────────────────────────────────────────
views.approvals = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const items = await api('/api/approvals');
  main.innerHTML = `
    <h1>Approvals</h1>
    <p class="subtitle">High-risk actions (discounts, refunds, campaigns) wait here for a human.</p>
    <div class="card">
      ${items.length ? `<table><thead><tr><th>Type</th><th>Summary</th><th>Status</th><th>When</th><th></th></tr></thead><tbody>
        ${items.map((a) => `<tr><td>${esc(a.type)}</td><td>${esc(a.summary || '')}</td><td>${statusBadge(a.status)}</td><td class="mono">${esc(a.created_at.slice(0, 16))}</td><td>${a.status === 'pending' ? `<button class="btn small" data-appr="${a.id}">Approve</button> <button class="btn small danger" data-rej="${a.id}">Reject</button>` : ''}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No approvals pending. 🎉</div>'}
    </div>`;
  main.querySelectorAll('[data-appr]').forEach((b) => b.addEventListener('click', async () => { await api(`/api/approvals/${b.dataset.appr}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'approve' }) }); views.approvals(); }));
  main.querySelectorAll('[data-rej]').forEach((b) => b.addEventListener('click', async () => { await api(`/api/approvals/${b.dataset.rej}/decision`, { method: 'POST', body: JSON.stringify({ decision: 'reject' }) }); views.approvals(); }));
};
const statusBadge = (s) => `<span class="badge ${s === 'approved' ? 'active' : s === 'pending' ? 'paused' : ''}">${s}</span>`;

// ── Simulator ────────────────────────────────────────────────
const SUGGESTIONS = [
  'What is your return policy?',
  'How much is the Growth plan?',
  'I want to order the Growth Plan',
  'My order hasn\'t arrived, where is it?',
  'This is terrible, I want a refund now',
  'Can I get a discount?',
  '/products',
  'I want to talk to a human',
];
let simHistory = [];
views.simulator = async () => {
  main.innerHTML = `
    <h1>Simulator</h1>
    <p class="subtitle">Send a message as a Telegram customer and watch the supervisor classify, route and reply. No live bot required.</p>
    <div class="sim">
      <div class="card sim-chat">
        <div class="sim-msgs" id="simmsgs">${simHistory.map(renderSimMsg).join('') || '<div class="empty">Say hello 👋</div>'}</div>
        <div class="suggest">${SUGGESTIONS.map((s) => `<button data-sg="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        <div class="sim-input"><input id="siminput" placeholder="Type a customer message…" /><button class="btn" id="simsend">Send</button></div>
        <div style="margin-top:8px"><label style="display:inline">Chat type</label> <select id="simchat" style="width:auto;display:inline"><option value="private">private</option><option value="group">group</option></select></div>
      </div>
      <div class="card meta-panel">
        <h3 style="margin-top:0">Routing trace</h3>
        <div id="simmeta"><div class="empty">Send a message to see how it was routed.</div></div>
      </div>
    </div>`;
  const input = document.getElementById('siminput');
  const send = async () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    simHistory.push({ role: 'user', text });
    renderSim();
    const result = await api('/api/simulate', { method: 'POST', body: JSON.stringify({ text, chatType: document.getElementById('simchat').value }) });
    for (const r of (result.replies || [])) simHistory.push({ role: 'agent', text: r.text, badge: r.badge });
    if (!result.replies?.length) simHistory.push({ role: 'system', text: `(no reply — ${result.meta?.silentInGroup ? 'agent stayed silent in group' : result.meta?.aiPaused ? 'AI paused' : 'suppressed'})` });
    renderSim(result.meta);
  };
  document.getElementById('simsend').onclick = send;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  main.querySelectorAll('[data-sg]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.sg; send(); }));
};
function renderSimMsg(m) {
  if (m.role === 'system') return `<div class="msg internal">${esc(m.text)}</div>`;
  const who = m.role === 'user' ? 'Customer' : (m.badge || 'Agent');
  return `<div class="msg ${m.role === 'user' ? 'inbound' : 'outbound'}"><div class="who">${esc(who)}</div>${esc(m.text)}</div>`;
}
function renderSim(meta) {
  const box = document.getElementById('simmsgs');
  if (box) { box.innerHTML = simHistory.map(renderSimMsg).join(''); box.scrollTop = box.scrollHeight; }
  if (meta) {
    const m = document.getElementById('simmeta');
    const c = meta.classification || {};
    m.innerHTML = `
      <p><strong>Intent:</strong> ${esc(c.primary_intent || '—')} <span class="tag">conf ${c.confidence ?? '—'}</span></p>
      <p><strong>Sentiment:</strong> ${esc(c.sentiment || '—')} · <strong>Urgency:</strong> ${esc(c.urgency || '—')}</p>
      <p><strong>Lead agent:</strong> ${esc(meta.agent?.name || '—')} (${esc(meta.agent?.role || '')})</p>
      ${meta.knowledge ? `<p><strong>Knowledge:</strong> ${esc(meta.knowledge.band)} (${meta.knowledge.confidence})<br>${(meta.knowledge.hits || []).map((h) => `<span class="tag">${esc(h)}</span>`).join('') || '<span class="tag">none</span>'}</p>` : ''}
      ${meta.escalated ? '<p style="color:var(--amber)"><strong>⚠ Escalated to human</strong></p>' : ''}
      ${meta.approval ? '<p style="color:var(--amber)"><strong>⏸ Approval required</strong></p>' : ''}
      <p><strong>Provider:</strong> ${esc(meta.provider || '—')}</p>
      <details><summary>Agent ranking</summary><pre>${esc(JSON.stringify(meta.selection || [], null, 2))}</pre></details>`;
  }
}

// ── Audit ────────────────────────────────────────────────────
views.audit = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const events = await api('/api/audit');
  main.innerHTML = `
    <h1>Audit trail</h1>
    <p class="subtitle">Every agent action is logged for governance.</p>
    <div class="card">
      ${events.length ? `<table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead><tbody>
      ${events.map((e) => `<tr><td class="mono">${esc(e.created_at.slice(0, 19))}</td><td class="mono">${esc(e.actor)}</td><td>${esc(e.action)}</td><td class="mono">${esc((e.target || '').slice(0, 12))}</td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No events yet.</div>'}
    </div>`;
};

// ── Telegram ─────────────────────────────────────────────────
views.telegram = async () => {
  main.innerHTML = '<div class="loading">Loading…</div>';
  const s = await api('/api/telegram/status');
  const conn = s.connection || {};
  main.innerHTML = `
    <h1>Telegram connection</h1>
    <p class="subtitle">Connect one bot; the whole workforce operates behind it.</p>
    <div class="card">
      <p><strong>Status:</strong> ${s.configured ? '🟢 token configured' : '🟡 no token set'}</p>
      <p><strong>Bot:</strong> ${conn.bot_username ? '@' + esc(conn.bot_username) : '—'}</p>
      <p><strong>Mode:</strong> ${esc(s.mode)}</p>
      <p><strong>Last checked:</strong> ${esc(conn.last_checked_at || '—')}</p>
    </div>
    <div class="card" style="margin-top:16px">
      <h3 style="margin-top:0">Connection wizard</h3>
      <ol style="color:var(--muted);line-height:1.9">
        <li>Create a bot with <a href="https://t.me/BotFather" style="color:var(--accent)">@BotFather</a></li>
        <li>Copy <code class="mono">.env.example</code> → <code class="mono">.env</code> and paste your <code class="mono">TELEGRAM_BOT_TOKEN</code></li>
        <li>Choose <code class="mono">TELEGRAM_MODE=polling</code> (dev) or <code class="mono">webhook</code> (prod)</li>
        <li>Restart the server — the workforce goes live</li>
        <li>Message your bot on Telegram, or add it to a group</li>
      </ol>
    </div>`;
};

// ── boot ─────────────────────────────────────────────────────
(async () => {
  try {
    const o = await api('/api/overview');
    document.getElementById('provider-badge').textContent = 'model: ' + o.model_provider;
    document.getElementById('provider-badge').classList.add('ok');
    const tg = document.getElementById('tg-badge');
    tg.textContent = 'telegram: ' + (o.telegram_connected ? 'live' : 'off');
    tg.classList.add(o.telegram_connected ? 'ok' : 'off');
  } catch { /* auth handled in api() */ }
  go((location.hash || '#overview').slice(1));
})();
