// Phosphor moderation: Report dialogs, the Reports tab for server moderators (warn, time out, kick, ban, delete) and the full Admin panel
// bans: a suspension that also blocks the person from making new accounts on their device and network
const banText = (r) => (r && r.owned && r.owned.length ? ' You are now the owner of ' + r.owned.join(', ') + '!' : '') + (r && r.alts && r.alts.length ? ' Others used the same device: ' + r.alts.map((a) => '@' + a.username).join(', ') + '.' : '');
const BAN_ASK = 'This also stops them from making new accounts on their device and on their network (for 30 days). Why are they banned? (they will see it when they try to sign in)';
// (overview, all reports, people with suspensions, servers, the admin log). Warnings, clearing messages and locking a channel live here too.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib, avatar, myPerm, guard } = A;
  const { S, P } = window.PH;
  const V = (window.PHV = window.PHV || {});
  V.r_flag = '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>';
  V.r_shield = '<path d="M12 3 5 6v5.5c0 4.2 2.9 8 7 9.5 4.1-1.5 7-5.3 7-9.5V6z"/><path d="m9 12 2 2 4-4"/>';

  const REASONS = [
    ['spam', 'Spam or scams', 'Unwanted ads, links, fake offers'], ['harassment', 'Harassment or bullying', 'Targeting or insulting someone'], ['hate', 'Hate', 'Attacks on who someone is'],
    ['sexual', 'Sexual content', 'Not suitable for this place'], ['violence', 'Violence or threats', 'Hurting or scaring people'], ['impersonation', 'Impersonation', 'Pretending to be someone else'],
    ['self-harm', 'Self-harm', 'Someone may be in danger'], ['illegal', 'Illegal content', ''], ['other', 'Something else', 'Tell us more below']];
  const reasonName = (k) => (REASONS.find((r) => r[0] === k) || [k, k])[1];
  const modal = (t, b, f, c) => window.PHS.modal(t, b, f, c);
  const ago = (t) => { const s = Math.max(1, Math.round((Date.now() - t) / 1000)); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
  const isMod = (s) => s && (myPerm(s, P.MANAGE_MESSAGES) || myPerm(s, P.KICK) || myPerm(s, P.BAN) || myPerm(s, P.MANAGE_SERVER));
  const ask = (title, label, ok, cb, min) => {
    const inp = h('textarea', { rows: 3, maxlength: 300, placeholder: label });
    const btn = h('button', { class: 'btn pri', text: ok });
    const m = modal(title, h('div', {}, inp), btn);
    btn.onclick = async () => { if (inp.value.trim().length < (min || 0)) return toast('Please write a short reason!', true); btn.disabled = true; try { await cb(inp.value.trim()); m.close(); } catch (e) { toast(e.message, true); btn.disabled = false; } };
    inp.focus();
  };

  // what a site mod may do (the powers a site admin switched on); site admins may do all of it
  const SMB = { REPORTS: 1, MESSAGES: 2, SERVERS: 4, DISCOVER: 8, LOOKUP: 16, LOG: 32, SUSPEND: 64, ADD_MEMBERS: 128, PRETEND_OWNER: 256, SPEAK_AS: 512, EDIT_MESSAGES: 1024, BADGES: 2048, BAN: 4096, DELETE_SERVERS: 8192, ARCHIVES: 16384, EMAILS: 32768 };
  const smHas = (bit) => !!S.admin || ((S.modPerms || 0) & bit) === bit;
  // suspend for a chosen time: the reason and how long (minutes); 0 = until somebody lifts it
  const SUSP_FOR = [['15', '15 minutes'], ['60', '1 hour'], ['360', '6 hours'], ['1440', '1 day'], ['4320', '3 days'], ['10080', '1 week'], ['43200', '30 days'], ['0', 'Until I lift it']];
  const askSuspend = (user, cb) => {
    const inp = h('textarea', { rows: 3, maxlength: 200, placeholder: 'Why is this account suspended? (they will see it when they try to sign in)' });
    const dur = h('select', { style: 'margin-top:8px;width:100%' }, ...SUSP_FOR.map(([v, l]) => h('option', { value: v, text: l })));
    dur.value = '1440';
    const btn = h('button', { class: 'btn dng', text: 'Suspend' });
    const m = modal('Suspend @' + user.username, h('div', {}, inp, h('label', { class: 'f', text: 'For how long?' }), dur), btn);
    btn.onclick = async () => { if (inp.value.trim().length < 3) return toast('Please write a short reason!', true); btn.disabled = true; try { await cb(inp.value.trim(), Number(dur.value)); m.close(); } catch (e) { toast(e.message, true); btn.disabled = false; } };
    inp.focus();
  };
  const leftText = (until) => { if (!until) return ''; const mins = Math.max(0, Math.round((until - Date.now()) / 60000)); return mins >= 2880 ? ' (' + Math.round(mins / 1440) + ' days left)' : mins >= 120 ? ' (' + Math.round(mins / 60) + ' hours left)' : ' (' + mins + ' min left)'; };
  // put a person into a server without an invite; "as the owner" makes it show as invited by the owner (needs its own power)
  async function addPerson(preUser, preServer) {
    const who = h('input', { type: 'text', placeholder: 'Username', maxlength: 40, value: preUser ? preUser.username : '' });
    const srv = h('select', { style: 'width:100%' }, h('option', { value: '', text: preServer ? preServer.name : 'Loading servers…' }));
    const owner = h('input', { type: 'checkbox' });
    const row = smHas(SMB.PRETEND_OWNER) ? h('label', { style: 'display:flex;gap:8px;align-items:center;margin-top:10px' }, owner, h('span', { text: 'Make it look like the owner invited them' })) : null;
    const btn = h('button', { class: 'btn pri', text: 'Add to server' });
    const m = modal('Add a person to a server', h('div', {}, h('label', { class: 'f', text: 'Who' }), who, h('label', { class: 'f', text: 'Which server' }), srv, row, h('div', { class: 'muted', style: 'font-size:12px;margin-top:8px', text: 'Everything you do here is written in the admin log under your name!' })), btn);
    if (preServer) srv.value = String(preServer.id);
    else api('GET', '/api/admin/servers?q=').then((r) => { srv.textContent = ''; srv.append(h('option', { value: '', text: 'Pick a server…' }), ...r.servers.map((s) => h('option', { value: s.id, text: s.name + ' (' + s.members + ' members)' }))); }).catch((e) => { srv.firstChild.textContent = e.message; });
    btn.onclick = async () => { if (!who.value.trim() || !srv.value) return toast('Type a username and pick a server!', true); btn.disabled = true; try { await api('POST', '/api/servers/' + srv.value + '/add-member', { username: who.value.trim(), as_owner: !!owner.checked }); toast('Added ' + who.value.trim() + '!'); m.close(); } catch (e) { toast(e.message, true); btn.disabled = false; } };
  }

  // ---------- reporting ----------
  function report(kind, id, opts) {
    opts = opts || {};
    let reason = '';
    const note = h('textarea', { rows: 3, maxlength: 500, placeholder: 'Anything that helps us understand (optional)' });
    const list = h('div', { class: 'rp-list' });
    const btn = h('button', { class: 'btn pri', text: 'Send report', disabled: true });
    for (const [k, l, d] of REASONS) list.append(h('button', { type: 'button', class: 'rp-opt', 'data-r': k, onclick: () => { reason = k; list.querySelectorAll('.rp-opt').forEach((b) => b.classList.toggle('on', b.dataset.r === k)); btn.disabled = false; } }, h('b', { text: l }), d ? h('span', { text: d }) : null));
    const who = { message: 'this message', user: 'this person', server: 'this server', item: 'this item' }[kind];
    const priv = kind === 'message' && opts.dm;
    const m = modal('Report ' + (opts.label || who), h('div', {}, h('div', { class: 'muted', style: 'margin-bottom:8px', text: priv ? 'This chat is private. Reporting shows this message to the Phosphor team (admins) only.' : opts.server_id || kind === 'server' ? 'Moderators of this server and the Phosphor team will see your report.' : 'The Phosphor team will see your report.' }), h('label', { class: 'f', text: 'What is wrong?' }), list, h('label', { class: 'f', style: 'margin-top:10px', text: 'More details' }), note), btn);
    btn.onclick = async () => {
      btn.disabled = true;
      try { await api('POST', '/api/reports', { kind, target_id: id, reason, note: note.value, server_id: opts.server_id }); m.close(); toast('Thank you! Your report was sent.'); } catch (e) { toast(e.message, true); btn.disabled = false; }
    };
  }

  // ---------- warnings ----------
  function warn(s, user, done) {
    ask('Warn ' + user.display, 'Write what the warning is for (they will see it)', 'Send warning', async (reason) => { const r = await api('POST', '/api/servers/' + s.id + '/members/' + user.id + '/warn', { reason }); toast(user.display + ' was warned (' + r.count + ' warning' + (r.count === 1 ? '' : 's') + ' so far).'); if (done) done(); }, 3);
  }
  async function warnings(s, user) {
    const box = h('div', { class: 'wn-list' });
    const m = modal('Warnings for ' + user.display, box);
    const load = async () => {
      box.textContent = '';
      try {
        const r = await api('GET', '/api/servers/' + s.id + '/members/' + user.id + '/warnings');
        if (!r.warnings.length) box.append(h('div', { class: 'muted', text: 'No warnings. A clean record!' }));
        for (const w of r.warnings) box.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: w.reason }), h('div', { class: 'muted', text: 'by ' + (w.mod ? w.mod.display : '?') + ' · ' + ago(w.created) })), h('button', { class: 'btn sm dng', text: 'Remove', onclick: guard(async () => { await api('DELETE', '/api/warnings/' + w.id); load(); }) })));
      } catch (e) { box.append(h('div', { class: 'muted', text: e.message })); }
    };
    load();
    void m;
  }

  // ---------- clear messages and lock a channel ----------
  function purge(s, ch) {
    const count = h('input', { type: 'number', min: 1, max: 100, value: 20 });
    const who = h('select', {}, h('option', { value: '', text: 'Everyone' }), ...(S.members[s.id] || []).map((u) => h('option', { value: u.id, text: u.nick || u.display })));
    const btn = h('button', { class: 'btn dng', text: 'Clear messages' });
    const m = modal('Clear recent messages in #' + ch.name, h('div', {}, h('div', { class: 'muted', style: 'margin-bottom:8px', text: 'This removes the newest messages for everyone. It cannot be undone, and it is written in the audit log.' }), h('label', { class: 'f', text: 'How many (1 to 100)' }), count, h('label', { class: 'f', style: 'margin-top:8px', text: 'Only from' }), who), btn);
    btn.onclick = async () => { btn.disabled = true; try { const r = await api('POST', '/api/servers/' + s.id + '/purge', { channel_id: ch.id, count: Number(count.value), user_id: who.value || undefined }); A.dropMessages(r.channel_id, r.ids); toast(r.removed + ' message' + (r.removed === 1 ? '' : 's') + ' removed.'); m.close(); } catch (e) { toast(e.message, true); btn.disabled = false; } };
  }
  const lock = (ch) => guard(async () => { const r = await api('PUT', '/api/channels/' + ch.id + '/lock', { locked: !ch.locked }); toast(r.locked ? 'Channel locked: only moderators can write.' : 'Channel unlocked!'); })();

  // ---------- report cards (server moderators and admins) ----------
  function reportCard(r, mode, refresh) {
    const s = r.server_id ? A.srv(r.server_id) || (mode === 'admin' ? { id: r.server_id, name: r.server_name } : null) : null;
    const tu = r.target_user;
    const act = h('div', { class: 'rp-acts' });
    const run = (fn) => guard(async () => { await fn(); refresh(); });
    const add = (label, fn, cls) => act.append(h('button', { class: 'btn sm' + (cls ? ' ' + cls : ''), text: label, onclick: fn }));
    if (r.status === 'open') {
      if (r.kind === 'message') add('Delete message', run(async () => { await api('DELETE', mode === 'admin' ? '/api/admin/messages/' + r.target_id : '/api/messages/' + r.target_id); }), 'dng');
      if (tu && s && mode !== 'admin' || tu && s && mode === 'admin' && isMod(s)) {
        add('Warn', () => warn(s, tu, refresh));
        if (myPerm(s, P.MANAGE_ROLES) || myPerm(s, P.KICK) || myPerm(s, P.MANAGE_SERVER)) add('Time out 1 h', run(async () => { await api('PATCH', '/api/servers/' + s.id + '/members/' + tu.id, { timeout: 60 }); toast('Timed out for an hour.'); }));
        if (myPerm(s, P.KICK)) add('Remove', () => confirm('Remove ' + tu.display + ' from ' + s.name + '?') && run(async () => { await api('DELETE', '/api/servers/' + s.id + '/members/' + tu.id); })(), 'dng');
        if (myPerm(s, P.BAN)) add('Ban', () => ask('Ban ' + tu.display, 'Reason for the ban', 'Ban', async (reason) => { await api('PUT', '/api/servers/' + s.id + '/bans/' + tu.id, { reason }); refresh(); }, 0), 'dng');
      }
      if (mode === 'admin') {
        if (tu && smHas(SMB.SUSPEND)) add('Suspend account…', () => askSuspend(tu, async (reason, minutes) => { await api('POST', '/api/admin/users/' + tu.id + '/suspension', { suspended: true, reason, minutes }); toast('Account suspended.'); refresh(); }), 'dng');
        if (tu) add('Ban account…', () => ask('Ban @' + tu.username, BAN_ASK, 'Ban', async (reason) => { const r2 = await api('POST', '/api/admin/users/' + tu.id + '/ban', { banned: true, reason }); toast('Account banned.' + banText(r2)); refresh(); }, 3), 'dng');
        if (r.kind === 'server') add('Hide from Discover', run(async () => { await api('POST', '/api/admin/servers/' + r.target_id + '/hide', { hidden: true }); toast('Server hidden from Discover.'); }), 'dng');
        if (r.kind === 'item') add('Remove item', run(async () => { await api('DELETE', '/api/admin/discover/' + r.target_id); toast('Item removed.'); }), 'dng');
      }
      add('Resolve', () => ask('Resolve report', 'What was done? (optional)', 'Resolve', async (t) => { await api('PATCH', '/api/reports/' + r.id, { status: 'resolved', resolution: t }); refresh(); }, 0), 'pri');
      add('Dismiss', run(async () => { await api('PATCH', '/api/reports/' + r.id, { status: 'dismissed', resolution: 'No action needed' }); }));
    } else add('Reopen', run(async () => { await api('PATCH', '/api/reports/' + r.id, { status: 'open' }); }));
    return h('div', { class: 'rp-card' },
      h('div', { class: 'rp-top' }, h('span', { class: 'rp-reason', text: reasonName(r.reason) }), h('span', { class: 'rp-kind', text: { message: 'Message', user: 'Person', server: 'Server', item: 'Discover item' }[r.kind] + (r.server_name && mode === 'admin' ? ' · ' + r.server_name : '') }), h('span', { class: 'muted', text: ago(r.created) })),
      h('div', { class: 'rp-snap', text: r.snapshot || '(nothing saved)' }),
      r.note ? h('div', { class: 'rp-note', text: '“' + r.note + '”' }) : null,
      h('div', { class: 'muted rp-who' }, 'Reported by ', h('b', { text: r.reporter ? r.reporter.display : '?' }), tu ? [' · about ', h('b', { text: '@' + tu.username })] : null, r.others ? ' · ' + r.others + ' other report' + (r.others === 1 ? '' : 's') + ' about them' : ''),
      r.status !== 'open' ? h('div', { class: 'muted rp-who', text: (r.status === 'resolved' ? 'Resolved' : 'Dismissed') + ' by ' + (r.resolver ? r.resolver.display : '?') + (r.resolution ? ': ' + r.resolution : '') }) : null,
      act);
  }
  function reportsList(el, url, mode, empty) {
    let done = false;
    const head = h('div', { class: 'rp-tabs' });
    const list = h('div', { class: 'rp-listwrap' });
    const load = async () => {
      head.textContent = '';
      for (const [k, l] of [[false, 'Open'], [true, 'Handled']]) head.append(h('button', { class: 'dtab' + (done === k ? ' on' : ''), text: l, onclick: () => { done = k; load(); } }));
      list.textContent = '';
      list.append(h('div', { class: 'muted', text: 'Loading...' }));
      try {
        const r = await api('GET', url + (url.includes('?') ? '&' : '?') + 'status=' + (done ? 'done' : 'open'));
        list.textContent = '';
        if (!r.reports.length) list.append(h('div', { class: 'dempty' }, h('b', { text: done ? 'Nothing handled yet' : 'No open reports' }), h('div', { class: 'muted', text: empty })));
        for (const x of r.reports) list.append(reportCard(x, mode, load));
      } catch (e) { list.textContent = ''; list.append(h('div', { class: 'muted', text: e.message })); }
    };
    el.append(head, list);
    load();
  }
  // the Reports tab in Server settings
  function serverReportsPane(el, s) {
    el.append(h('h4', { text: 'Reports' }), h('div', { class: 'muted', style: 'margin-bottom:8px', text: 'What members reported in this server. Warn, time out, remove or ban from here, then mark it handled!' }));
    reportsList(el, '/api/servers/' + s.id + '/reports', 'server', 'When someone reports a message or a person here, it shows up in this list.');
  }

  // ---------- Admin ----------
  async function adminPane(el) {
    el.append(h('h4', { text: S.admin ? 'Admin' : 'Site mod' }));
    let tab = 'overview';
    const nav = h('div', { class: 'dtabs', style: 'margin-bottom:12px' });
    const body = h('div', {});
    const TABS = [['overview', 'Overview'], ['reports', 'Reports'], ['people', 'People'], ['servers', 'Servers'], ['archive', 'Archive'], ['mods', 'Site mods'], ['log', 'Log']].filter((t) => !(S.mod && !S.admin && t[0] === 'mods')).filter((t) => S.admin || ({ reports: SMB.REPORTS, people: SMB.LOOKUP, servers: SMB.SERVERS, log: SMB.LOG, archive: SMB.ARCHIVES })[t[0]] === undefined || smHas(({ reports: SMB.REPORTS, people: SMB.LOOKUP, servers: SMB.SERVERS, log: SMB.LOG, archive: SMB.ARCHIVES })[t[0]]));   // site mods get everything except Site mods
    const draw = () => {
      nav.textContent = '';
      for (const [k, l] of TABS) nav.append(h('button', { class: 'dtab' + (tab === k ? ' on' : ''), text: l, onclick: () => { tab = k; draw(); } }));
      body.textContent = '';
      ({ overview: aOverview, reports: aReports, people: aPeople, servers: aServers, archive: aArchive, mods: aMods, log: aLog })[tab](body);
    };
    el.append(nav, body);
    draw();
  }
  async function aOverview(el) {
    const r = await api('GET', '/api/admin/overview').catch((e) => (toast(e.message, true), null));
    if (!r) return;
    const stat = (n, l, warn) => h('div', { class: 'ad-stat' + (warn && n ? ' warn' : '') }, h('b', { text: String(n) }), h('span', { text: l }));
    el.append(h('div', { class: 'ad-stats' }, stat(r.reports_open, 'open reports', true), stat(r.suspended, 'suspended', false), stat(r.users, 'people', false), stat(r.new_users_week, 'new this week', false), stat(r.servers, 'servers', false), stat(r.channels, 'channels', false), stat(r.messages, 'messages', false), stat(r.discover, 'in Discover', false), stat(r.emojis, 'custom emojis', false), stat(r.reports_total, 'reports ever', false)));
  }
  function aReports(el) { reportsList(el, '/api/admin/reports', 'admin', 'Reports from every server and from private chats show up here.'); }
  function aPeople(el) {
    const q = h('input', { type: 'search', placeholder: 'Search people by name or username...' });
    const list = h('div', { class: 'ad-list' });
    let t = 0;
    const load = async () => {
      list.textContent = '';
      try {
        const r = await api('GET', '/api/admin/users?q=' + encodeURIComponent(q.value.trim()));
        for (const u of r.users) {
          const banBtn = u.admin ? null : u.banned ? h('button', { class: 'btn sm', text: 'Unban', onclick: guard(async () => { await api('POST', '/api/admin/users/' + u.id + '/ban', { banned: false }); load(); }) }) : h('button', { class: 'btn sm dng', text: 'Ban…', onclick: () => ask('Ban @' + u.username, BAN_ASK, 'Ban', async (reason) => { const r2 = await api('POST', '/api/admin/users/' + u.id + '/ban', { banned: true, reason }); toast('Banned!' + banText(r2)); load(); }, 3) });
          const btn = u.admin ? h('span', { class: 'muted', text: 'Admin' }) : u.banned ? null : u.suspended ? h('button', { class: 'btn sm', text: 'Unsuspend', onclick: guard(async () => { await api('POST', '/api/admin/users/' + u.id + '/suspension', { suspended: false }); load(); }) })
            : h('button', { class: 'btn sm dng', text: 'Suspend…', onclick: () => askSuspend(u, async (reason, minutes) => { await api('POST', '/api/admin/users/' + u.id + '/suspension', { suspended: true, reason, minutes }); load(); }) });
          const bbtn = h('button', { class: 'btn sm', type: 'button', text: 'Badges…', onclick: () => window.PHBG.manage(u, load) });
          list.append(h('div', { class: 'lrow' + (u.suspended ? ' ad-susp' : '') }, h('div', { class: 'g' }, h('b', { text: u.display }), window.PHBG ? window.PHBG.chips(u.id) : null, h('span', { class: 'muted', text: ' @' + u.username }), u.banned ? h('span', { class: 'rp-reason', text: 'Banned' }) : u.suspended ? h('span', { class: 'rp-reason', text: 'Suspended' }) : null,
            h('div', { class: 'muted', text: u.servers + ' servers · ' + u.messages + ' messages · ' + u.reports + ' report' + (u.reports === 1 ? '' : 's') + ' about them' + (u.email ? ' · ' + u.email : '') + (u.suspended && u.suspend_reason ? ' · ' + u.suspend_reason + leftText(u.suspend_until) : '') })), h('div', { style: 'display:flex;gap:6px;align-items:center' }, smHas(SMB.ADD_MEMBERS) && !u.banned ? h('button', { class: 'btn sm', type: 'button', text: 'Add to server…', onclick: () => addPerson(u) }) : null, smHas(SMB.BADGES) ? bbtn : null, smHas(SMB.SUSPEND) ? btn : null, smHas(SMB.BAN) ? banBtn : null)));   // ban and badges are for site admins; suspending and adding people to servers are site mod powers an admin can switch on
        }
        if (!r.users.length) list.append(h('div', { class: 'muted', text: 'Nobody found.' }));
      } catch (e) { list.append(h('div', { class: 'muted', text: e.message })); }
    };
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
    el.append(q, list);
    load();
  }
  function aServers(el) {
    const q = h('input', { type: 'search', placeholder: 'Search servers...' });
    const list = h('div', { class: 'ad-list' });
    let t = 0;
    const load = async () => {
      list.textContent = '';
      try {
        const r = await api('GET', '/api/admin/servers?q=' + encodeURIComponent(q.value.trim()));
        for (const s of r.servers) list.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: s.name }), s.discoverable ? h('span', { class: 'rp-kind', text: 'In Discover' }) : null, s.admin_hidden ? h('span', { class: 'rp-reason', text: 'Hidden by admin' }) : null,
          h('div', { class: 'muted', text: s.members + ' members · owner @' + (s.owner ? s.owner.username : '?') + ' · ' + s.reports + ' report' + (s.reports === 1 ? '' : 's') })),
          h('button', { class: 'btn sm', text: 'Open', onclick: guard(async () => { await adminServer(s.id); const m = document.querySelector('.modal-bg'); if (m) m.remove(); A.openServer(s.id); }) }),
          h('button', { class: 'btn sm', text: 'Settings', onclick: guard(async () => { const sv = await adminServer(s.id); window.PHS.serverSettings(sv); }) }),
          h('button', { class: 'btn sm' + (s.admin_hidden ? '' : ' dng'), text: s.admin_hidden ? 'Allow in Discover' : 'Hide from Discover', onclick: guard(async () => { await api('POST', '/api/admin/servers/' + s.id + '/hide', { hidden: !s.admin_hidden }); load(); }) })));
        if (!r.servers.length) list.append(h('div', { class: 'muted', text: 'No servers found.' }));
      } catch (e) { list.append(h('div', { class: 'muted', text: e.message })); }
    };
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
    el.append(q, list);
    load();
  }
  // an admin can open any server (it joins the rail until the page is refreshed) and use its full settings: channels, roles, members, emojis, bans, everything
  async function adminServer(id) {
    let s = A.srv(id);
    if (s && !s.admin_visit && s.my) return s;
    const r = await api('GET', '/api/admin/servers/' + id + '/full');
    s = r.server;
    s.admin_visit = true;
    const at = S.servers.findIndex((x) => x.id === id);
    if (at >= 0) S.servers[at] = s; else S.servers.push(s);
    S.emojis = S.emojis.filter((e) => e.server_id !== id).concat(r.emojis);
    try { await A.loadMembers(id); } catch (e) { /* the list loads when the server is opened */ }
    A.renderRail();
    return s;
  }
  // accounts people closed with "Archive my account": a special folder for site staff, where they can be restored or deleted for good
  async function aArchive(el) {
    el.append(h('div', { class: 'muted', style: 'margin-bottom:10px', text: 'These accounts were closed by their owners. Nobody else can see them and they cannot sign in. Restoring brings the account back with its servers, friends and settings!' }));
    const list = h('div', { class: 'ad-list' });
    el.append(list);
    const load = async () => {
      list.textContent = '';
      try {
        const r = await api('GET', '/api/admin/archive');
        if (!r.accounts.length) list.append(h('div', { class: 'muted', text: 'The archive is empty!' }));
        for (const a of r.accounts) list.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: a.display || a.username }), h('span', { class: 'muted', text: ' @' + a.username }), h('div', { class: 'muted', text: 'Archived ' + ago(a.archived) + ' · ' + a.servers + ' servers · ' + a.friends + ' friend entries' + (a.email ? ' · ' + a.email : '') + (a.bio ? ' · ' + a.bio : '') })),
          h('div', { style: 'display:flex;gap:6px' }, h('button', { class: 'btn sm pri', text: 'Restore', onclick: guard(async () => { const x = await api('POST', '/api/admin/archive/' + a.id + '/restore'); toast('Restored @' + x.username + '!'); load(); }) }),
            h('button', { class: 'btn sm dng', text: 'Delete for good', onclick: guard(async () => { if (!confirm('Delete the archived account @' + a.username + ' for good?')) return; await api('DELETE', '/api/admin/archive/' + a.id); toast('Deleted!'); load(); }) }))));
      } catch (e) { list.append(h('div', { class: 'muted', text: e.message })); }
    };
    load();
  }
  // site admins appoint site mods (they can run every server and handle reports, but cannot ban or suspend accounts)
  async function aMods(el) {
    el.append(h('div', { class: 'muted', style: 'margin-bottom:10px', text: 'Site admins can do everything. Site mods can only do what you switch on for them below. Only a site admin can appoint mods and change their powers!' }));
    const who = h('input', { type: 'text', placeholder: 'Username to make a site mod', maxlength: 40 });
    const list = h('div', { class: 'ad-list' });
    const load = async () => {
      list.textContent = '';
      try {
        const r = await api('GET', '/api/admin/mods');
        for (const n of r.fixed) list.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: '@' + n }), h('div', { class: 'muted', text: 'Set in the Phosphor settings (cannot be removed here)' }))));
        for (const x of r.mods) {
          let perms = x.perms;
          const boxes = h('div', { class: 'smperms', style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:4px 14px;margin-top:8px' }, ...r.list.map((p) => {
            const cb = h('input', { type: 'checkbox' }); cb.checked = (perms & p.bit) === p.bit;
            cb.addEventListener('change', guard(async () => { perms = cb.checked ? perms | p.bit : perms & ~p.bit; await api('PATCH', '/api/admin/mods/' + x.user.id, { perms }); toast('Saved!'); }));
            return h('label', { title: p.about, style: 'display:flex;gap:6px;align-items:center;font-size:12.5px' }, cb, h('span', { text: p.name }));
          }));
          list.append(h('div', { class: 'lrow', style: 'flex-wrap:wrap' }, h('div', { class: 'g' }, h('b', { text: x.user.display + ' (@' + x.user.username + ')' }), h('div', { class: 'muted', text: 'Appointed ' + ago(x.created) })), h('button', { class: 'btn sm dng', text: 'Remove', onclick: guard(async () => { await api('DELETE', '/api/admin/mods/' + x.user.id); toast('Not a site mod anymore!'); load(); }) }), h('div', { style: 'flex-basis:100%' }, boxes)));
        }
        if (!r.fixed.length && !r.mods.length) list.append(h('div', { class: 'muted', text: 'No site mods yet.' }));
      } catch (e) { list.append(h('div', { class: 'muted', text: e.message })); }
    };
    const add = guard(async () => { if (!who.value.trim()) return; await api('POST', '/api/admin/mods', { username: who.value.trim() }); toast('New site mod!'); who.value = ''; load(); });
    who.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    el.append(h('div', { class: 'mv-row', style: 'display:flex;gap:8px;margin-bottom:10px' }, who, h('button', { class: 'btn', text: 'Make site mod', onclick: add })), list);
    load();
  }
  async function aLog(el) {
    try {
      const r = await api('GET', '/api/admin/log');
      if (!r.log.length) el.append(h('div', { class: 'muted', text: 'No admin actions yet.' }));
      for (const l of r.log) el.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: (l.admin ? l.admin.display : '?') + ' · ' + l.action.replace(/_/g, ' ') }), h('div', { class: 'muted', text: [l.target, l.detail].filter(Boolean).join(' · ') + ' · ' + ago(l.created) }))));
    } catch (e) { el.append(h('div', { class: 'muted', text: e.message })); }
  }

  // ---------- the Moderation view: everything a moderator can do about one person, in one place ----------
  const MOD_BITS = () => [P.MANAGE_ROLES, P.TIMEOUT, P.KICK, P.BAN, P.MANAGE_NICKS, P.MANAGE_MESSAGES, P.MUTE_MEMBERS, P.MANAGE_SERVER];
  const canModerate = (s, id) => id !== S.me.id && ((!!s && MOD_BITS().some((b) => myPerm(s, b))) || !!S.admin || !!S.mod);
  async function modView(s, user, mem) {
    const id = user.id;
    const name = () => (mem && mem.nick) || user.display;
    const body = h('div', { class: 'mv' });
    const m = modal('Moderation: ' + name(), body, null, 'mv-modal');
    const card = (title, hint, ...kids) => h('section', { class: 'mv-card' }, h('h5', { text: title }), hint ? h('div', { class: 'muted mv-hint', text: hint }) : null, ...kids);
    const row = (...kids) => h('div', { class: 'mv-row' }, ...kids);
    const refreshMembers = () => { if (A.renderMembers) A.renderMembers(); };
    let info = {};
    try { info = (await api('GET', '/api/users/' + id)).user || {}; } catch (e) { /* the basics are enough */ }
    const fmtDate = (t) => (t ? new Date(t).toLocaleDateString() : 'unknown');
    // ---- who ----
    const sk = (S.status || {})[id] || (mem && mem.status) || 'offline';
    const sd = A.STATUS[sk] || A.STATUS.offline;
    const idBtn = h('button', { class: 'btn sm', type: 'button', text: 'Copy ID ' + id, onclick: () => navigator.clipboard.writeText(String(id)).then(() => toast('ID copied!')) });
    body.append(h('div', { class: 'mv-who' }, avatar(user, 'lg', sk), h('div', { class: 'g' }, h('b', { class: 'mv-name', text: name() }), h('div', { class: 'muted', text: '@' + user.username + (info.pronouns ? ' · ' + info.pronouns : '') }),
      h('div', { class: 'mv-facts muted' }, h('span', { text: 'Status: ' + sd.n }), h('span', { text: 'Joined Phosphor ' + fmtDate(info.created) }), mem && mem.joined ? h('span', { text: 'Joined here ' + fmtDate(mem.joined) }) : null,
        mem && mem.timeout > Date.now() ? h('span', { class: 'mv-bad', text: 'Timed out until ' + new Date(mem.timeout).toLocaleString() }) : null)), idBtn));
    const grid = h('div', { class: 'mv-grid' });
    body.append(grid);

    if (s && mem) {
      const myTop = s.my.owner || S.admin || S.mod ? 1e9 : Math.max(-1, ...s.roles.filter((x) => (s.my.role_ids || []).includes(x.id)).map((x) => x.position));
      // ---- roles ----
      if (myPerm(s, P.MANAGE_ROLES) && s.roles.some((x) => !x.is_default)) {
        const box = h('div', { class: 'mv-roles' });
        const draw = () => {
          box.textContent = '';
          for (const r of s.roles.filter((x) => !x.is_default)) {
            const has = mem.role_ids.includes(r.id), can = s.my.owner || S.admin || S.mod || r.position < myTop;
            box.append(h('button', { type: 'button', class: 'rolepick-btn' + (has ? ' on' : ''), disabled: !can, style: '--rc:' + (r.color || 'var(--accent)'), title: !can ? 'That role is above yours' : has ? 'Take ' + r.name + ' away' : 'Give ' + r.name,
              onclick: guard(async () => { const res = await api(has ? 'DELETE' : 'PUT', '/api/servers/' + s.id + '/members/' + id + '/roles/' + r.id); mem.role_ids = res.role_ids; draw(); refreshMembers(); }) }, h('i', { class: 'swatch', style: 'background:' + (r.color || 'var(--accent)') }), r.name));
          }
        };
        draw();
        grid.append(card('Roles', 'Click a role to give it or take it away.', box));
      }
      // ---- nickname ----
      if (myPerm(s, P.MANAGE_NICKS)) {
        const nick = h('input', { type: 'text', maxlength: 32, value: mem.nick || '', placeholder: user.display });
        const save = (v) => guard(async () => { await api('PATCH', '/api/servers/' + s.id + '/members/' + id, { nick: v }); mem.nick = v; refreshMembers(); toast('Nickname saved!'); })();
        grid.append(card('Nickname', 'Only changes the name shown in this server.', row(nick, h('button', { class: 'btn pri sm', type: 'button', text: 'Save', onclick: () => save(nick.value) }), h('button', { class: 'btn sm', type: 'button', text: 'Reset', onclick: () => { nick.value = ''; save(''); } }))));
      }
      // ---- time out ----
      if (myPerm(s, P.TIMEOUT)) {
        const dur = h('select', {}, ...[[1, '1 minute'], [5, '5 minutes'], [10, '10 minutes'], [60, '1 hour'], [1440, '1 day'], [10080, '1 week']].map(([v, l]) => h('option', { value: v, text: l })));
        grid.append(card('Time out', 'They can read, but cannot write, talk or react until it ends.', row(dur,
          h('button', { class: 'btn sm', type: 'button', text: 'Time out', onclick: guard(async () => { await api('PATCH', '/api/servers/' + s.id + '/members/' + id, { timeout: Number(dur.value) }); mem.timeout = Date.now() + Number(dur.value) * 60000; toast('Timed out!'); m.close(); }) }),
          h('button', { class: 'btn sm', type: 'button', text: 'End time-out', onclick: guard(async () => { await api('PATCH', '/api/servers/' + s.id + '/members/' + id, { timeout: 0 }); mem.timeout = 0; toast('Time-out ended!'); m.close(); }) }))));
      }
      // ---- warnings ----
      if (isMod(s)) {
        const list = h('div', { class: 'wn-list mv-list' });
        const load = async () => {
          list.textContent = '';
          try {
            const r = await api('GET', '/api/servers/' + s.id + '/members/' + id + '/warnings');
            if (!r.warnings.length) list.append(h('div', { class: 'muted', text: 'No warnings. A clean record!' }));
            for (const w of r.warnings) list.append(h('div', { class: 'lrow' }, h('div', { class: 'g' }, h('b', { text: w.reason }), h('div', { class: 'muted', text: 'by ' + (w.mod ? w.mod.display : '?') + ' · ' + ago(w.created) }))));
          } catch (e) { list.append(h('div', { class: 'muted', text: e.message })); }
        };
        load();
        grid.append(card('Warnings', 'They see the reason you write.', list, row(h('button', { class: 'btn sm', type: 'button', text: 'Warn…', onclick: () => warn(s, { id, display: name() }, load) }))));
      }
      // ---- clear their messages ----
      if (myPerm(s, P.MANAGE_MESSAGES)) {
        const chans = s.channels.filter((c) => c.type !== 'voice' && c.type !== 'thread' && ['text', 'announcement'].includes(c.type));
        const ch = h('select', {}, ...chans.map((c) => h('option', { value: c.id, text: '#' + c.name })));
        const n = h('input', { type: 'number', min: 1, max: 100, value: 20, style: 'width:80px' });
        grid.append(card('Clear their recent messages', 'Removes their newest messages in one channel. It cannot be undone, and it is written in the audit log!', row(ch, n,
          h('button', { class: 'btn dng sm', type: 'button', text: 'Clear', onclick: guard(async () => { if (!confirm('Remove up to ' + n.value + ' recent messages from ' + name() + '?')) return; const r = await api('POST', '/api/servers/' + s.id + '/purge', { channel_id: Number(ch.value), count: Number(n.value), user_id: id }); A.dropMessages(r.channel_id, r.ids); toast(r.removed + ' message' + (r.removed === 1 ? '' : 's') + ' removed!'); }) }))));
      }
      // ---- voice ----
      const vc = Object.keys(S.voice || {}).find((k) => (S.voice[k] || []).some((x) => x.user.id === id));
      if (vc && myPerm(s, P.MUTE_MEMBERS)) {
        const c = s.channels.find((x) => x.id === Number(vc));
        grid.append(card('Voice', 'They are in ' + (c ? '#' + c.name : 'a voice channel') + ' right now!', row(h('button', { class: 'btn sm', type: 'button', text: 'Disconnect from voice', onclick: guard(async () => { await api('DELETE', '/api/voice/members/' + id); toast('Disconnected!'); m.close(); }) }))));
      }
      // ---- remove and ban ----
      if (myPerm(s, P.KICK) || myPerm(s, P.BAN)) {
        const btns = [];
        if (myPerm(s, P.KICK)) btns.push(h('button', { class: 'btn dng sm', type: 'button', text: 'Remove from server', onclick: () => { if (confirm('Remove ' + name() + ' from ' + s.name + '? They can join again with an invite.')) guard(async () => { await api('DELETE', '/api/servers/' + s.id + '/members/' + id); toast('Removed!'); m.close(); refreshMembers(); })(); } }));
        if (myPerm(s, P.BAN)) btns.push(h('button', { class: 'btn dng sm', type: 'button', text: 'Ban…', onclick: () => ask('Ban ' + name(), 'Why is this person banned? (written in the audit log)', 'Ban', async (reason) => { await api('PUT', '/api/servers/' + s.id + '/bans/' + id, { reason }); toast('Banned!'); m.close(); refreshMembers(); }) }));
        grid.append(card('Remove or ban', 'Be careful: these are serious!', row(...btns)));
        grid.lastChild.classList.add('mv-danger');
      }
    }
    // ---- site admins ----
    if (smHas(SMB.LOOKUP)) {
      const box = h('div', { class: 'mv-row' }, h('span', { class: 'muted', text: 'Loading...' }));
      grid.append(card('Site staff', 'Visible to site staff only.', box));
      try {
        const r = await api('GET', '/api/admin/users?q=' + encodeURIComponent(user.username));
        const u = (r.users || []).find((x) => x.id === id);
        box.textContent = '';
        if (u) box.append(h('button', { class: 'btn sm', type: 'button', text: 'Badges…', onclick: () => window.PHBG.manage(u) }));
        if (!u) box.append(h('span', { class: 'muted', text: 'No account details found.' }));
        else if (u.admin) box.append(h('span', { class: 'muted', text: 'This person is a site admin.' }));
        else {
          const sus = () => askSuspend(u, async (reason, minutes) => { await api('POST', '/api/admin/users/' + id + '/suspension', { suspended: true, reason, minutes }); toast('Suspended!'); m.close(); });
          box.append(h('div', { class: 'muted', style: 'flex-basis:100%', text: u.servers + ' servers · ' + u.messages + ' messages · ' + u.reports + ' report' + (u.reports === 1 ? '' : 's') + ' about them' + (u.banned ? ' · Banned' + (u.suspend_reason ? ': ' + u.suspend_reason.replace(/^Banned: /, '') : '') : u.suspended ? ' · Suspended' + (u.suspend_reason ? ': ' + u.suspend_reason : '') : '') }),
            u.banned ? null : u.suspended ? h('button', { class: 'btn sm', type: 'button', text: 'Unsuspend', onclick: guard(async () => { await api('POST', '/api/admin/users/' + id + '/suspension', { suspended: false }); toast('Unsuspended!'); m.close(); }) }) : h('button', { class: 'btn dng sm', type: 'button', text: 'Suspend…', onclick: sus }),
            u.banned ? h('button', { class: 'btn sm', type: 'button', text: 'Unban', onclick: guard(async () => { await api('POST', '/api/admin/users/' + id + '/ban', { banned: false }); toast('Ban lifted!'); m.close(); }) }) : h('button', { class: 'btn dng sm', type: 'button', text: 'Ban…', onclick: () => ask('Ban @' + u.username, BAN_ASK, 'Ban', async (reason) => { const r2 = await api('POST', '/api/admin/users/' + id + '/ban', { banned: true, reason }); toast('Banned!' + banText(r2)); m.close(); }, 3) }));
        }
      } catch (e) { box.textContent = e.message; }
    }
    if (!grid.children.length) grid.append(h('div', { class: 'muted', text: 'You do not have any moderation powers here!' }));
  }

  // ---------- live events ----------
  function onEvent(t, d) {
    if (t === 'report_new') { A.sfx && A.sfx('mention'); toast('New report: ' + reasonName(d.reason) + (d.server_id && A.srv(d.server_id) ? ' in ' + A.srv(d.server_id).name : '') + '. See Server settings > Reports or Settings > Admin.'); }
    else if (t === 'warned') { A.sfx && A.sfx('mention'); const m = modal('A moderator warned you', h('div', {}, h('p', { text: 'In ' + d.server_name + ':' }), h('p', { style: 'font-weight:700', text: d.reason }), h('div', { class: 'muted', text: 'Please follow the server rules. Repeated warnings can lead to a time-out, removal or a ban.' })), h('button', { class: 'btn pri', text: 'I understand', onclick: () => m.close() })); }
  }

  // a site admin bans the whole account (also used from the members list in server settings); owners of servers they ban become yours
  const banAccount = (u, done) => ask('Ban @' + u.username, BAN_ASK, 'Ban', async (reason) => { const r2 = await api('POST', '/api/admin/users/' + u.id + '/ban', { banned: true, reason }); toast('Account banned.' + banText(r2)); if (done) done(r2); }, 3);
  window.PHM = { addPerson, smHas,  banAccount, adminServer, report, warn, warnings, purge, lock, serverReportsPane, adminPane, onEvent, isMod, modView, canModerate };
})();
