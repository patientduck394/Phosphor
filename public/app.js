// Phosphor web app: sign in, servers, channels, chat, emojis, friends and direct messages.
(() => {
  'use strict';
  const P = { ADMIN: 1, MANAGE_SERVER: 2, MANAGE_CHANNELS: 4, MANAGE_ROLES: 8, MANAGE_MESSAGES: 16, KICK: 32, BAN: 64, MANAGE_EMOJIS: 128, CREATE_INVITE: 256, SEND: 512, ATTACH: 1024, REACT: 2048, MENTION_EVERYONE: 4096, VIEW_AUDIT: 8192, MANAGE_NICKS: 16384, CHANGE_NICK: 32768, TIMEOUT: 65536, CONNECT: 131072, MUTE_MEMBERS: 262144, SPLASH: 524288, BYPASS_AUTOMOD: 1048576 };
  const S = { me: null, servers: [], dms: [], reads: {}, friends: [], emojis: [], settings: {}, muted: new Set(), admin: false, cur: { kind: 'home', server: null, channel: null }, msgs: {}, members: {}, typing: {}, status: {}, reply: null, files: [], panel: null, ws: null, tab: 'online', edit: null, events: {}, seenMsg: new Set(), seenReady: false, sentFx: new Set() };
  window.PH = { S, P };

  // ---------- small helpers ----------
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'disabled' || k === 'checked' || k === 'readonly' || k === 'selected' || k === 'multiple') {
        if (v) e.setAttribute(k, '');
        continue;
      }
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') e.style.cssText = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  const $ = (s, r = document) => r.querySelector(s);
  async function api(method, path, body, opts = {}) {
    const init = { method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    if (opts.raw) {
      init.body = opts.raw;
      delete init.headers['content-type'];
    }
    const r = await fetch(path, init);
    let j = null;
    try {
      j = await r.json();
    } catch (e) {
      /* no body */
    }
    if (!r.ok) {
      if (r.status === 401 && S.me && !path.includes('login')) {
        S.me = null;
        showAuth();
      }
      throw new Error((j && j.error) || 'Something went wrong!');
    }
    return j;
  }
  const toast = (t, bad) => {
    const e = h('div', { class: 'toast' + (bad ? ' bad' : ''), text: t });
    $('#toasts').append(e);
    if (window.PH.sfx) window.PH.sfx(bad ? 'error' : 'ok');
    setTimeout(() => e.remove(), 3800);
  };
  const guard = (fn) => async (...a) => {
    const from = a[0] && a[0].currentTarget;   // the button that was pressed (the dialogs use it to know a Save worked)
    // a second press while the first is still working does nothing (spamming Post used to make a post for every press)
    if (from && from.dataset && from.dataset.busy) return;
    if (from && from.dataset) { from.dataset.busy = '1'; from.classList.add('busy'); }
    try {
      const r = await fn(...a);
      if (from) document.dispatchEvent(new CustomEvent('ph-saved', { detail: from }));
      return r;
    } catch (e) {
      toast(e.message, true);
    } finally {
      if (from && from.dataset) { delete from.dataset.busy; from.classList.remove('busy'); }
    }
  };
  const blobUrl = (id) => '/api/blob/' + id;
  // the picture beside a channel name: the icon its people picked (an emoji or a Vadivam icon), or the default for its type
  // Every icon in Phosphor is a real Vadivam icon. The app's own older names (back, gear, r_tag...) are looked up here and drawn with the Vadivam icon that means the same thing;
  // the "off" ones (muted mic, silent speaker...) are the Vadivam icon with a slash across it.
  const VMAP = { back: 'arrow-left', clip: 'paperclip', down: 'arrow-down', edit: 'pencil', forum: 'message-square', gear: 'settings', more: 'ellipsis', msg: 'message-square', smile: 'heart', warn: 'triangle-exclamation-point', filter: 'funnel', logout: 'arrow-left',
    r_camera: 'video', r_compass: 'compass', r_flag: 'flag', r_folderOpen: 'folder', r_forum: 'message-square', r_gallery: 'layout-grid', r_full: 'fullscreen', r_gif: 'film', r_layout: 'layout-grid', r_music: 'disc', r_picture: 'image', r_pin: 'pin', r_pip: 'airplay', r_play: 'play', r_pause: 'pause',
    r_plane: 'send', r_screen: 'monitor', r_shield: 'shield', r_sndbd: 'speaker', r_splash: 'droplets', r_sticker: 'sticker', r_sticky: 'sticky-note', r_tag: 'tag', r_vol: 'volume-2', r_volume: 'volume-2', r_mic: 'mic', r_headphones: 'headphones', r_phone: 'phone', r_bell: 'bell', r_megaphone: 'megaphone',
    r_copy: 'copy', r_link: 'link', r_speaker: 'speaker', r_chevup: 'arrow-up', r_media: 'film', r_update: 'refresh-cw', r_transfer: 'share', r_create: 'plus', r_recall: 'search', r_name: 'user', r_id: 'hash', r_st: 'circle' };
  const VOFF = { r_micOff: 'mic', r_phoneOff: 'phone', r_volumeOff: 'volume-2', r_volx: 'volume-2', r_bellOff: 'bell', r_videoOff: 'video' };
  // Vadivam has no smiley face, so this one is drawn in the same style (round, 1.6 stroke): used for the emoji buttons
  const VOWN = { smile: '<circle cx="12" cy="12" r="9"/><path d="M8.4 14.2c.9 1.4 2.1 2.1 3.6 2.1s2.7-.7 3.6-2.1"/><path d="M9.2 9.6h.01M14.8 9.6h.01"/>' };
  const vicon = (n) => {
    const all = window.PHV_ALL || {};
    if (VOWN[n]) return VOWN[n];
    if (VOFF[n] && all[VOFF[n]]) return all[VOFF[n]] + '<path d="M4 4l16 16"/>';
    if (VMAP[n] && all[VMAP[n]]) return all[VMAP[n]];
    return all[n] || (window.PHV || {})[n] || '';
  };
  const chIco = (c) => {
    const v = c.icon || '';
    if (v.startsWith('v:') && vicon(v.slice(2))) return ico(v.slice(2));
    if (v && !v.startsWith('v:')) return h('span', { class: 'chemoji', text: v });
    return ico(({ announcement: 'msg', forum: 'forum', gallery: 'layout-grid', whiteboard: 'sticky-note', voice: 'volume-2' })[c.type] || 'hash');
  };
  const ico = (n) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '1.6');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = vicon(n); // Vadivam icon markup: fixed text from vadivam.js and vadivam-all.js
    return s;
  };
  const ib = (name, title, on) => h('button', { class: 'ib', title, 'aria-label': title, onclick: on }, ico(name));
  const timeStr = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dateStr = (t) => {
    const d = new Date(t);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return 'Today at ' + timeStr(t);
    const y = new Date(today - 864e5);
    if (d.toDateString() === y.toDateString()) return 'Yesterday at ' + timeStr(t);
    return d.toLocaleDateString() + ' ' + timeStr(t);
  };
  const initials = (u) => (u.display || u.username || '?').trim().slice(0, 2).toUpperCase();
  // ---------- statuses: each has a color and an icon (the icon sits in the little badge on every profile picture) ----------
  window.PHV = window.PHV || {};
  Object.assign(window.PHV, {
    r_st_online: '<circle cx="12" cy="12" r="4.6" fill="currentColor" stroke="none"/>',
    r_st_idle: '<path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7z" fill="currentColor"/>',
    r_st_dnd: '<path d="M6.5 12h11" stroke-width="3.2"/>',
    r_st_relaxing: '<path d="M12 2.5C12.9 8.1 15.9 11.1 21.5 12 15.9 12.9 12.9 15.9 12 21.5 11.1 15.9 8.1 12.9 2.5 12 8.1 11.1 11.1 8.1 12 2.5z" fill="currentColor" stroke="none"/>',
    r_st_gaming: '<rect x="2.8" y="7.6" width="18.4" height="9.6" rx="4.8" fill="currentColor" stroke="none"/><path d="M8 10.6v3.2M6.4 12.2h3.2" stroke="#a371f7" stroke-width="1.8"/><circle cx="15.6" cy="11.2" r="1" fill="#a371f7" stroke="none"/><circle cx="17.8" cy="13.4" r="1" fill="#a371f7" stroke="none"/>',
    r_st_listening: '<path d="M4.2 15.5v-3.2a7.8 7.8 0 0 1 15.6 0v3.2" stroke-width="2.4"/><rect x="2.6" y="13.6" width="4.2" height="6.6" rx="1.8" fill="currentColor" stroke="none"/><rect x="17.2" y="13.6" width="4.2" height="6.6" rx="1.8" fill="currentColor" stroke="none"/>',
    r_st_focusing: '<circle cx="12" cy="12" r="8.2" stroke-width="2.2"/><circle cx="12" cy="12" r="3.4" fill="currentColor" stroke="none"/>',
    r_st_invisible: '<circle cx="12" cy="12" r="5.2" stroke-width="2.6"/>',
    r_st_offline: '<circle cx="12" cy="12" r="5.2" stroke-width="2.6"/>',
  });
  const STATUS = {
    online: { n: 'Online', d: 'Ready to chat', c: '#22c55e', i: 'r_st_online' },
    relaxing: { n: 'Relaxing', d: 'Taking it easy, floating along', c: '#4f8cff', i: 'r_st_relaxing' },
    gaming: { n: 'Gaming', d: 'Playing something', c: '#a371f7', i: 'r_st_gaming' },
    listening: { n: 'Listening', d: 'Into some music', c: '#ec6aa8', i: 'r_st_listening' },
    focusing: { n: 'Focusing', d: 'Deep work, few interruptions', c: '#14b8a6', i: 'r_st_focusing' },
    idle: { n: 'Idle', d: 'Away for a bit', c: '#f59e0b', i: 'r_st_idle' },
    dnd: { n: 'Do not disturb', d: 'No notification pop-ups', c: '#ef4444', i: 'r_st_dnd' },
    invisible: { n: 'Invisible', d: 'Appear offline to everyone', c: '#7b8a86', i: 'r_st_invisible' },
    offline: { n: 'Offline', d: '', c: '#7b8a86', i: 'r_st_offline' },
  };
  const STATUS_LIST = ['online', 'relaxing', 'gaming', 'listening', 'focusing', 'idle', 'dnd', 'invisible'];
  function avatar(u, cls = '', status) {
    const a = h('div', { class: 'av ' + cls, style: u.avatar ? '' : '--av:' + (u.color || '#ff9b3d') });
    if (u.avatar) a.append(h('img', { src: blobUrl(u.avatar), alt: '', loading: 'lazy' }));
    else a.textContent = initials(u);
    if (status !== undefined) { const st = STATUS[status || 'offline'] || STATUS.offline; a.append(h('i', { class: 'dot ' + (status || 'offline'), style: '--stc:' + st.c, title: st.n }, ico(st.i))); }
    return a;
  }
  const srv = (id) => S.servers.find((s) => s.id === id);
  const curServer = () => ((S.cur.kind === 'server' || S.cur.kind === 'favs') ? srv(S.cur.server) || null : null);
  const chanById = (id) => {
    for (const s of S.servers) for (const c of s.channels) if (c.id === id) return { ch: c, server: s };
    const d = S.dms.find((c) => c.id === id);
    return d ? { ch: d, server: null } : null;
  };
  // a site power from the site mod list (site admins have all of them)
  const hasSM = (bit) => ((S.modPerms || 0) & bit) === bit;
  const myPerm = (server, bit) => !!server && (S.admin || S.mod || (server.my.perms & bit) === bit);   // site admins can do everything in every server
  const emojiById = (id) => S.emojis.find((e) => e.id === id);
  const nameOf = (m, serverId) => {
    const s = serverId && S.members[serverId];
    const mm = s && s.find((x) => x.id === m.id);
    return (mm && mm.nick) || m.display || m.username;
  };
  function roleColor(serverId, userId) {
    const s = srv(serverId);
    const mem = s && (S.members[serverId] || []).find((m) => m.id === userId);
    if (!mem) return '';
    const rs = s.roles.filter((r) => mem.role_ids.includes(r.id) && r.color).sort((a, b) => b.position - a.position);
    return rs[0] ? rs[0].color : '';
  }
  // ---------- role styles: a name can be a solid color, a gradient (still or moving), holographic, and glowing ----------
  const HOLO = ['#ff8ad1', '#8ad8ff', '#fff29a'];
  const FX = ['neon', 'aurora', 'fire', 'ocean', 'metal', 'glitch', 'sparkle', 'pulse', 'outline', 'retro'];
  const memberRoles = (serverId, userId) => {
    const s = srv(serverId);
    const mem = s && (S.members[serverId] || []).find((m) => m.id === userId);
    return mem ? s.roles.filter((r) => mem.role_ids.includes(r.id)).sort((a, b) => b.position - a.position) : [];
  };
  // the highest role that has a color or a style decides how the name looks
  const topStyled = (serverId, userId) => memberRoles(serverId, userId).find((r) => r.color || r.style) || null;
  const topIcon = (serverId, userId) => (memberRoles(serverId, userId).find((r) => r.icon) || {}).icon || '';
  // gives an element the look of a role (any object with color and style); used by messages, the member list, mentions, profiles and the style editor
  // the color a person chose for their name in Settings (the starting orange does not count as chosen), used when no role gives the name a color or style
  const ownColor = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) && String(c).toLowerCase() !== '#ff9b3d' ? c : '');
  function styleName(el, role, own) {
    [...el.classList].filter((c) => /^rsx?(-|$)/.test(c)).forEach((c) => el.classList.remove(c));
    el.style.removeProperty('--fx1');
    el.style.removeProperty('--fx2');
    el.style.removeProperty('--g-m');
    el.removeAttribute('data-t');
    el.style.removeProperty('--rs-bg');
    el.style.removeProperty('--rs-c');
    el.style.removeProperty('--rs-glow');
    el.style.color = '';
    if (!role || (!role.style && !role.color)) { if (ownColor(own)) el.style.color = own; return el; }
    const st = role.style;
    if (!st) {
      if (role.color) el.style.color = role.color;
      return el;
    }
    const c1 = st.c1 || role.color || '#ff9b3d';
    if (FX.includes(st.m)) {
      // the extra styles (neon, aurora, fire, ocean, metal, glitch, sparkle, pulse, outline, retro): CSS does the drawing from two colors
      el.style.setProperty('--fx1', c1);
      el.style.setProperty('--fx2', st.c2 || c1);
      el.classList.add('rsx', 'rsx-' + st.m);
      if (st.a) el.classList.add('rsx-a');
      if (st.g) { el.style.setProperty('--rs-glow', c1); el.classList.add('rs-g'); }
      return el;
    }
    if (st.m === 'glossy') {
      // Reflection Shine from the Poolside styles: a pill with a flat white shine on the top half, a soft glow along the bottom and rounded white text
      el.style.setProperty('--g-m', c1);
      el.dataset.t = el.textContent;   // the glossy fill is drawn by ::after from this copy of the words
      el.classList.add('rs-gloss');
      if (st.a) el.classList.add('rs-gloss-a');
      if (st.g) {
        el.style.setProperty('--rs-glow', c1);
        el.classList.add('rs-gloss-g');
      }
      return el;
    }
    if (st.m === 'gradient' || st.m === 'holo') {
      const cols = st.m === 'holo' ? HOLO : [c1, st.c2 || c1];
      el.style.setProperty('--rs-bg', 'linear-gradient(90deg,' + [...cols, cols[0]].join(',') + ')');
      el.classList.add('rs');
      if (st.a) el.classList.add('rs-a');
    } else {
      el.style.color = c1;
    }
    if (st.g) {
      el.style.setProperty('--rs-glow', st.m === 'holo' ? HOLO[0] : c1);
      el.classList.add(st.m === 'solid' || !st.m ? 'rs-sg' : 'rs-g');
    }
    return el;
  }
  const roleIconEl = (icon) => {
    if (!icon) return null;
    const pic = /^b:(\d+)$/.exec(icon);
    return pic ? h('img', { class: 'ricon pic', src: blobUrl(Number(pic[1])), alt: '', title: 'Role icon', loading: 'lazy' }) : h('span', { class: 'ricon', text: icon, title: 'Role icon' });
  };
  // a Server Tag: a short tag (3 to 5 letters) with an icon, worn after a name. The icon is a preset (p:name, a Vadivam icon) or a small picture someone uploaded (b:id)
  const tagEl = (tag) => {
    if (!tag || !tag.t) return null;
    const pic = /^b:(\d+)$/.exec(tag.i || ''), pre = /^p:([a-z0-9-]+)$/.exec(tag.i || '');
    const el = h('span', { class: 'stag', title: 'Server tag: ' + tag.t }, pic ? h('img', { src: blobUrl(Number(pic[1])), alt: '', loading: 'lazy' }) : pre ? ico(pre[1]) : null, h('b', { text: tag.t }));
    if (/^#[0-9a-f]{6}$/i.test(tag.c || '')) {
      el.style.setProperty('--tag-color', tag.c);
      el.style.setProperty('--tag-text', lumOf(tag.c) > 0.45 ? '#1a0d00' : '#ffffff');
    }
    return el;
  };
  const isMuted = (kind, id) => S.muted.has(kind + ':' + id);

  // ---------- sign in ----------
  function showAuth() {
    closeSocket();
    const app = $('#app');
    if (window.PHT) window.PHT.unmount();
    app.textContent = '';
    let mode = 'login';
    const inviteCode = (location.pathname.match(/^\/invite\/([a-fA-F0-9]{8})/) || [])[1];
    const err = h('div', { class: 'err' });
    const user = h('input', { type: 'text', autocomplete: 'username', maxlength: 32, 'aria-label': 'Username' });
    const display = h('input', { type: 'text', maxlength: 32, placeholder: 'Shown to others (optional)' });
    const pw = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 200, 'aria-label': 'Password' });
    const email = h('input', { type: 'email', autocomplete: 'email', maxlength: 120, placeholder: 'you@example.com', 'aria-label': 'Email' });
    const emailLabel = h('label', { class: 'f', text: 'Email' });
    let founders = [];
    api('GET', '/api/signup-info').then((r) => { founders = r.founders || []; markEmail(); }).catch(() => { });
    // founders may sign up without an email, so their field says it is optional
    const markEmail = () => { emailLabel.textContent = founders.includes(user.value.trim().toLowerCase()) ? 'Email (optional for founders)' : 'Email'; };
    user.addEventListener('input', markEmail);
    const dispRow = h('div', { class: 'hide' }, h('label', { class: 'f', text: 'Display name' }), display, emailLabel, email);
    const go = h('button', { class: 'btn pri', style: 'width:100%;margin-top:14px;justify-content:center', text: 'Sign in' });
    const tl = h('button', { class: 'on', text: 'Sign in', type: 'button' });
    const tr = h('button', { text: 'Create account', type: 'button' });
    const setMode = (m) => {
      mode = m;
      tl.className = m === 'login' ? 'on' : '';
      tr.className = m === 'register' ? 'on' : '';
      dispRow.classList.toggle('hide', m === 'login');
      go.textContent = m === 'login' ? 'Sign in' : 'Create account';
      pw.autocomplete = m === 'login' ? 'current-password' : 'new-password';
      err.textContent = '';
    };
    tl.onclick = () => setMode('login');
    tr.onclick = () => setMode('register');
    const submit = async (e) => {
      e.preventDefault();
      err.textContent = '';
      go.disabled = true;
      try {
        await api('POST', mode === 'login' ? '/api/login' : '/api/register', { username: user.value, password: pw.value, display: display.value, email: mode === 'login' ? undefined : email.value });
        await start();
      } catch (x) {
        err.textContent = x.message;
      }
      go.disabled = false;
    };
    const f = h('form', { onsubmit: submit }, h('div', { class: 'tabs' }, tl, tr), h('label', { class: 'f', text: 'Username' }), user, dispRow, h('label', { class: 'f', text: 'Password' }), pw, err, go);
    app.append(h('div', { class: 'auth' }, h('div', { class: 'card' }, h('h1', {}, h('img', { src: '/favicon-96.png?v=5', alt: '' }), 'Phosphor'), h('div', { class: 'muted', text: inviteCode ? 'You were invited to a server! Sign in or make an account to join.' : 'Chat with your friends and communities, in servers, channels and direct messages.' }), f)));
    user.focus();
  }

  // ---------- live connection ----------
  let sockTimer = 0;
  let closed = false;
  function closeSocket() {
    closed = true;
    clearInterval(sockTimer);
    if (S.ws) {
      try {
        S.ws.close();
      } catch (e) {
        /* already closed */
      }
    }
    S.ws = null;
  }
  function openSocket() {
    closed = false;
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    S.ws = ws;
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data);
        onEvent(m.t, m.d);
      } catch (x) {
        console.error(x);
      }
    };
    ws.onopen = () => {
      clearInterval(sockTimer);
      sockTimer = setInterval(() => ws.readyState === 1 && ws.send('{"op":"ping"}'), 30000);
      if (S.wasDown) {
        S.wasDown = false;
        resync();
      }
    };
    ws.onclose = (e) => {
      clearInterval(sockTimer);
      if (closed || e.code === 4001) return;
      S.wasDown = true;
      setTimeout(() => !closed && S.me && openSocket(), 2500);
    };
  }
  async function resync() {
    try {
      const b = await api('GET', '/api/bootstrap');
      applyBoot(b);
      if (S.cur.channel) await loadMessages(S.cur.channel, true);
      render();
    } catch (e) {
      /* try again on next event */
    }
  }

  // ---------- events from the server ----------
  function onEvent(t, d) {
    const cur = S.cur.channel;
    if (t === 'message_create') {
      const msg = d.message;
      const found = chanById(d.channel_id);
      if (found) found.ch.last_message = msg.id;
      const list = S.msgs[d.channel_id];
      if (list && !list.some((m) => m.id === msg.id)) {
        // my own message arriving while its "sending" copy is still on screen: replace the copy instead of adding a second one
        const mine = msg.author.id === S.me.id ? list.findIndex((m) => m.pending && m.content === msg.content) : -1;
        if (mine >= 0) { list.splice(mine, 1, msg); markSent(msg.id); } else list.push(msg);
      }
      if (S.typing[d.channel_id]) {
        delete S.typing[d.channel_id][msg.author.id];
        renderTyping();
      }
      if (d.channel_id === cur && !document.hidden) {
        ackChannel(d.channel_id);
        renderMessages(true);
        if (msg.author.id !== S.me.id && Date.now() - (S.lastRecv || 0) > 400) { S.lastRecv = Date.now(); sfx('recv'); }   // a message arriving in the chat you are looking at
      } else if (msg.author.id !== S.me.id) {
        const r = (S.reads[d.channel_id] ||= { last_id: 0, mentions: 0 });
        r.unread = (r.unread || 0) + 1;
        if ((d.mention_targets || []).includes(S.me.id)) r.mentions++;
        {
          const mentioned = (d.mention_targets || []).includes(S.me.id);
          const muted = found && found.server && (isMuted('channel', d.channel_id) || isMuted('server', found.server.id));
          if (!muted || mentioned) notify(msg, found, mentioned);
        }
      }
      if (!found && d.server_id == null) loadDmsSoon();
      renderSide();
    } else if (t === 'message_update') {
      const list = S.msgs[d.channel_id];
      const i = list ? list.findIndex((m) => m.id === d.message.id) : -1;
      if (i >= 0) { if (list[i].content !== d.message.content) d.message._editFx = Date.now(); else if (list[i]._editFx) d.message._editFx = list[i]._editFx; list[i] = d.message; }   // someone else's edit animates too (yours already did)
      if (d.channel_id === cur) renderMessages();
      if (S.panel && S.panel.kind === 'pins') renderPanel();
    } else if (t === 'messages_purged') {
      dropMessages(d.channel_id, d.ids);
    } else if (t === 'message_delete') {
      const list = S.msgs[d.channel_id];
      if (list) S.msgs[d.channel_id] = list.filter((m) => m.id !== d.message_id);
      if (d.channel_id === cur) renderMessages();
    } else if (t === 'reaction_add' || t === 'reaction_remove') {
      const list = S.msgs[d.channel_id];
      const m = list && list.find((x) => x.id === d.message_id);
      if (m) {
        let r = m.reactions.find((x) => x.emoji === d.emoji);
        if (!r && t === 'reaction_add') m.reactions.push((r = { emoji: d.emoji, count: 0, me: false, users: [] }));
        if (r) {
          r.count = d.count;
          r.users = r.users || [];
          if (t === 'reaction_add') { if (d.user && !r.users.some((u) => u.id === d.user.id) && r.users.length < 10) r.users.push(d.user); } else r.users = r.users.filter((u) => u.id !== d.user_id);
          if (d.user_id === S.me.id) r.me = t === 'reaction_add';
          if (!r.count) m.reactions = m.reactions.filter((x) => x !== r);
        }
        if (d.channel_id === cur) { renderMessages(); if (window.PHX) window.PHX.react(d.message_id, d.emoji, t, d.user_id === S.me.id, r ? r.count : 0); }
      }
    } else if (t === 'typing') {
      const tm = (S.typing[d.channel_id] ||= {});
      tm[d.user_id] = { name: d.name, until: Date.now() + 6000 };
      if (d.channel_id === cur) renderTyping();
      setTimeout(renderTyping, 6200);
    } else if (t === 'presence') {
      S.status[d.user_id] = d.status;
      for (const sid of Object.keys(S.members)) {
        const mm = S.members[sid].find((x) => x.id === d.user_id);
        if (mm) mm.status = d.status;
      }
      renderMembers();
    } else if (t === 'channel_create' || t === 'channel_update') {
      const s = srv(d.channel.server_id);
      if (s) {
        const i = s.channels.findIndex((c) => c.id === d.channel.id);
        if (i >= 0) s.channels[i] = d.channel;
        else s.channels.push(d.channel);
        s.channels.sort((a, b) => a.position - b.position || a.id - b.id);
        render();
      }
    } else if (t === 'channels_reorder') {
      const s = srv(d.server_id);
      if (s) {
        const threads = s.channels.filter((c) => c.type === 'thread');
        const known = new Map(s.channels.map((c) => [c.id, c]));
        s.channels = d.channels.filter((c) => known.has(c.id) || true).concat(threads);
        s.channels.sort((a, b) => a.position - b.position || a.id - b.id);
        renderSide();
      }
    } else if (t === 'channel_delete') {
      const s = srv(d.server_id);
      if (s) s.channels = s.channels.filter((c) => c.id !== d.channel_id);
      if (S.cur.channel === d.channel_id) pickDefault(s);
      render();
    } else if (t === 'server_update') {
      const s = srv(d.server.id);
      if (s) Object.assign(s, d.server);
      render();
    } else if (t === 'notebook') {
      if (window.PHN) window.PHN.sync(d);
    } else if (t === 'tag_update') {
      if (S.me && S.me.tag_server === d.server_id) {
        updateUser({ id: S.me.id, tag: d.tag, ...(d.tag ? {} : { tag_server: null }) });
        render();
      }
      if (S.members[d.server_id]) loadMembers(d.server_id).catch(() => { });
    } else if (t === 'server_added') {
      api('GET', '/api/bootstrap').then((b) => { applyBoot(b); renderRail(); toast('You were added to a server!'); }).catch(() => { });
    } else if (t === 'user_gone') {
      for (const list of Object.values(S.members)) { const i = list.findIndex((x) => x.id === d.user_id); if (i >= 0) list.splice(i, 1); }
      renderMembers();
    } else if (t === 'server_delete') {
      S.servers = S.servers.filter((s) => s.id !== d.server_id);
      if (S.cur.server === d.server_id) goHome();
      else render();
    } else if (t === 'event_update') {
      const list = (S.events[d.event.server_id] = S.events[d.event.server_id] || []);
      const i = list.findIndex((e) => e.id === d.event.id);
      const mine = i >= 0 ? list[i].me : false;
      const ev = { ...d.event, me: d.event.me === undefined ? mine : d.event.me };
      if (i >= 0) list[i] = ev; else list.push(ev);
      list.sort((a, b) => a.starts - b.starts);
      if (window.PHS && window.PHS.refreshEvents) window.PHS.refreshEvents();
    } else if (t === 'event_delete') {
      S.events[d.server_id] = (S.events[d.server_id] || []).filter((e) => e.id !== d.event_id);
      if (window.PHS && window.PHS.refreshEvents) window.PHS.refreshEvents();
    } else if (t === 'event_interest') {
      const e = (S.events[d.server_id] || []).find((x) => x.id === d.event_id);
      if (e) e.interested = d.interested;
      if (window.PHS && window.PHS.refreshEvents) window.PHS.refreshEvents();
    } else if (t === 'role_update') {
      const s = srv(d.role.server_id);
      if (s) {
        const i = s.roles.findIndex((r) => r.id === d.role.id);
        if (i >= 0) s.roles[i] = d.role;
        else s.roles.push(d.role);
        s.roles.sort((a, b) => b.position - a.position);
        refreshMyStanding(s.id);
        if (S.cur.server === s.id) { renderMembers(); renderMessages(); }
      }
    } else if (t === 'role_delete') {
      const s = srv(d.server_id);
      if (s) {
        s.roles = s.roles.filter((r) => r.id !== d.role_id);
        refreshMyStanding(s.id);
      }
    } else if (t === 'member_update') {
      const list = S.members[d.server_id];
      const m = list && list.find((x) => x.id === d.user_id);
      if (m) {
        if (d.role_ids) m.role_ids = d.role_ids;
        if (d.nick !== undefined) m.nick = d.nick;
        if (d.timeout !== undefined) m.timeout = d.timeout;
      }
      if (d.user_id === S.me.id) refreshMyStanding(d.server_id);
      else renderMembers();
    } else if (t === 'member_add') {
      const list = S.members[d.server_id];
      if (list && !list.some((x) => x.id === d.user.id)) list.push(d.user);
      renderMembers();
    } else if (t === 'member_remove') {
      if (S.members[d.server_id]) S.members[d.server_id] = S.members[d.server_id].filter((x) => x.id !== d.user_id);
      renderMembers();
    } else if (t === 'emoji_add' || t === 'emoji_update') {
      const i = S.emojis.findIndex((e) => e.id === d.emoji.id);
      if (i >= 0) S.emojis[i] = d.emoji;
      else S.emojis.push(d.emoji);
      renderMessages();
    } else if (t === 'emoji_delete') {
      S.emojis = S.emojis.filter((e) => e.id !== d.emoji_id);
      renderMessages();
    } else if (t === 'dm_create' || t === 'dm_update') {
      const i = S.dms.findIndex((c) => c.id === d.channel.id);
      if (i >= 0) S.dms[i] = d.channel;
      else S.dms.unshift(d.channel);
      render();
    } else if (t === 'dm_delete') {
      S.dms = S.dms.filter((c) => c.id !== d.channel_id);
      if (S.cur.channel === d.channel_id) goHome();
      else render();
    } else if (t === 'friend_update') {
      const i = S.friends.findIndex((f) => f.user.id === d.user.id);
      if (!d.state) {
        if (i >= 0) S.friends.splice(i, 1);
      } else if (i >= 0) S.friends[i].state = d.state;
      else S.friends.push({ user: d.user, state: d.state });
      if (S.cur.kind === 'home') render();
    } else if (t === 'report_new' || t === 'warned') {
      if (window.PHM) window.PHM.onEvent(t, d);
    } else if (t === 'sticky_set' || t === 'sticky_del' || t === 'stroke_add' || t === 'stroke_del' || t === 'strokes_clear' || t === 'sound_play' || t === 'sounds_update') {
      if (window.PHVV) window.PHVV.onEvent(t, d);
      if (window.PHB) window.PHB.onEvent(t, d);
    } else if (t === 'voice_state') {
      window.PHVC.onState(d);
    } else if (t === 'voice_signal') {
      window.PHVC.onSignal(d).catch((e) => console.error(e));
    } else if (t === 'voice_kicked') {
      window.PHVC.leave(true);
      toast('You were disconnected from voice.', true);
      renderSide();
    } else if (t === 'poll_update') {
      const list = S.msgs[d.channel_id];
      const m = list && list.find((x) => x.id === d.message_id);
      if (m && m.poll) {
        if (d.by === S.me.id) m.poll = d.poll;
        else d.poll.options.forEach((o) => { const mine = m.poll.options.find((x) => x.idx === o.idx); o.me = mine ? mine.me : false; }), (m.poll = d.poll);
        if (d.channel_id === cur) renderMessages();
      }
    } else if (t === 'badges_update') {
      if (window.PHBG) window.PHBG.onEvent(d);
    } else if (t === 'user_update') {
      updateUser(d.user);
      render();
    }
  }
  function updateUser(u) {
    if (!u || u.id == null) return;
    if (window.PHS && window.PHS.invalidateProfile) window.PHS.invalidateProfile(u.id);
    if (S.me && u.id === S.me.id) Object.assign(S.me, u);
    for (const list of Object.values(S.msgs)) for (const m of list) if (m.author && m.author.id === u.id) Object.assign(m.author, u);
    for (const list of Object.values(S.members)) {
      const m = list.find((x) => x.id === u.id);
      if (m) for (const k of ['display', 'color', 'avatar', 'status_text', 'tag']) if (k in u) m[k] = u[k];
    }
  }
  let dmTimer = 0;
  function loadDmsSoon() {
    clearTimeout(dmTimer);
    dmTimer = setTimeout(resync, 300);
  }
  async function refreshMyStanding(sid) {
    try {
      const s = await api('GET', '/api/servers/' + sid);
      const old = srv(sid);
      if (old) {
        old.my = s.my;
        old.channels = s.channels;
      }
      if (S.cur.channel && !chanById(S.cur.channel)) pickDefault(old);
      render();
    } catch (e) {
      /* ignore */
    }
  }
  // A message arrives somewhere you are not looking (another channel, another server, your DMs, or the tab is hidden):
  // you get the sound, and a small clickable pop-up (or a desktop notification when the tab is in the background).
  // Settings > Notifications can limit this to mentions and DMs. Muted channels and servers stay quiet unless you are mentioned.
  // a desktop notification needs a picture it can fetch on its own, so the avatar is downloaded with your sign in and kept as a local blob (one per picture)
  const notifIcons = new Map(), FAVICON = '/favicon-96.png';
  function notifIcon(author) {
    const id = author && author.avatar; if (!id) return Promise.resolve(FAVICON);
    if (notifIcons.has(id)) return notifIcons.get(id);
    const p = fetch(blobUrl(id), { credentials: 'same-origin' }).then((r) => (r.ok ? r.blob() : Promise.reject(r.status))).then((b) => (b && b.size ? URL.createObjectURL(b) : FAVICON)).catch(() => FAVICON);
    notifIcons.set(id, p); if (notifIcons.size > 60) notifIcons.delete(notifIcons.keys().next().value);
    return p;
  }
  function notify(msg, found, mentioned) {
    const dm = !found || !found.server;
    const onlyMentions = S.settings.notify_scope === 'mentions';
    if (onlyMentions && !mentioned && !dm) return;
    if (S.settings.sound !== 'off' && Date.now() - (S.lastBeep || 0) > 1200) {
      S.lastBeep = Date.now();
      if (mentioned) sfx(msg.splash ? 'splash' : 'mention'); else beep();
    }
    const where = dm ? '' : ' in ' + (found.server ? found.server.name + ' · ' : '') + '#' + found.ch.name;
    const title = msg.author.display + where;
    const body = (msg.content || (msg.files && msg.files.length ? 'Sent a file' : '')).replace(/<@&?\d+>/g, '@…').slice(0, 120);
    if (!document.hidden) {
      // you are in the app, just somewhere else: a small pop-up you can click to jump there
      const box = $('#toasts');
      if (!box) return;
      const t = h('button', { class: 'toast ping', type: 'button', onclick: () => { t.remove(); openChannel(msg.channel_id); } }, avatar(msg.author, 'sm'), h('div', { class: 'pg' }, h('b', { text: title }), h('span', { text: body })));
      box.append(t);
      while (box.querySelectorAll('.ping').length > 3) box.querySelector('.ping').remove();
      setTimeout(() => t.classList.add('bye'), 4600);
      setTimeout(() => t.remove(), 5000);
    } else if ('Notification' in window && Notification.permission === 'granted') {
      // the icon is the sender's profile picture; with no picture (a system message, or a sender without one) it is the Phosphor favicon
      notifIcon(msg.author).then((icon) => {
        try {
          const n = new Notification(title, { body, icon, tag: 'ph' + msg.channel_id });
          n.onclick = () => { window.focus(); openChannel(msg.channel_id); n.close(); };
        } catch (e) {
          /* some browsers need a service worker */
        }
      });
    }
  }
  // ---------- the notification sound: the "scoot" preset from Ultrabox / AbyssBox, played with Web Audio ----------
  // Copied from its settings: a chip instrument with the "double saw" wave, "shimmer" unison (2 voices, spread 0.018, expression 0.8), a low-pass note filter
  // (707.11 Hz, linear gain 4) swept by the "flare 1" envelope (speed 32), a 12.5 ms fade-in and a very short fade-out.
  let scootCtx = null;
  const scootWaves = new WeakMap();   // a periodic wave belongs to the audio context that made it
  const SCOOT_SAMPLES = [0, -0.2, -0.4, -0.6, -0.8, -1, 1, -0.8, -0.6, -0.4, -0.2, 1, 0.8, 0.6, 0.4, 0.2];   // "double saw", 16 points
  function scootPeriodicWave(ctx) {
    // the 16-point wave as a sum of sines (a discrete Fourier transform), so the browser can play it at any pitch
    const N = SCOOT_SAMPLES.length;
    const real = new Float32Array(N / 2 + 1);
    const imag = new Float32Array(N / 2 + 1);
    for (let k = 1; k <= N / 2; k++) {
      let re = 0, im = 0;
      for (let n = 0; n < N; n++) { re += SCOOT_SAMPLES[n] * Math.cos((2 * Math.PI * k * n) / N); im -= SCOOT_SAMPLES[n] * Math.sin((2 * Math.PI * k * n) / N); }
      real[k] = re / N * 2;
      imag[k] = im / N * 2;
    }
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }
  // "flare 1" (speed 32): rises for 0.25/sqrt(speed) seconds, then falls away as 1 / (1 + (t - attack) * speed)
  const flare = (t, speed) => { const a = 0.25 / Math.sqrt(speed); return t < a ? t / a : 1 / (1 + (t - a) * speed); };
  function scootNote(ctx, out, freq, start, len, vol) {
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 12;   // linear gain 4 at the cutoff is about 12 dB
    // the cutoff (707.11 Hz) follows the flare envelope for the length of the note
    const steps = 48, curve = new Float32Array(steps);
    for (let k = 0; k < steps; k++) curve[k] = Math.max(70, 707.11 * Math.max(0.12, flare((k / (steps - 1)) * (len + 0.1), 32)) * 1.0);
    filt.frequency.setValueAtTime(curve[0], start);
    filt.frequency.setValueCurveAtTime(curve, start, len + 0.1);
    const amp = ctx.createGain();
    // fade in 12.5 ms, hold, then a very short fade out
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(vol, start + 0.0125);
    amp.gain.setValueAtTime(vol, start + len);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + len + 0.06);
    filt.connect(amp);
    amp.connect(out);
    // shimmer: two voices a hair apart (spread 0.018 of a semitone = about 1.8 cents), each at expression 0.8
    for (const cents of [-0.9, 0.9]) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(scootWaves.get(ctx));
      o.frequency.value = freq;
      o.detune.value = cents;
      const g = ctx.createGain();
      g.gain.value = 0.8 * 0.5;   // unison expression 0.8, wave expression 0.5
      o.connect(g);
      g.connect(filt);
      o.start(start);
      o.stop(start + len + 0.08);
    }
  }
  // a quick two-note scoot up (D5 then A5), played into any audio context
  function scootPlay(ctx, dest, t) {
    if (!scootWaves.has(ctx)) scootWaves.set(ctx, scootPeriodicWave(ctx));
    const out = ctx.createGain();
    out.gain.value = 0.55;
    out.connect(dest);
    scootNote(ctx, out, 587.33, t, 0.09, 0.22);
    scootNote(ctx, out, 880, t + 0.1, 0.18, 0.22);
  }
  // One shared sound engine. Browsers keep an audio context asleep until the page has been clicked or typed into, and a sound asked for by the network
  // (a message arriving) cannot wake it: so it is created and woken on the first touch of the page, and every sound waits for it to be awake before playing.
  const audioReady = (fn) => {
    try {
      scootCtx = scootCtx || new (window.AudioContext || window.webkitAudioContext)();
      const ctx = scootCtx;
      if (ctx.state === 'running') { fn(ctx); return; }
      const go = () => { if (ctx.state === 'running') fn(ctx); };
      const p = ctx.resume();
      if (p && p.then) p.then(go).catch(() => { S.soundWaiting = fn; }); else go();
    } catch (e) { /* no sound */ }
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach((n) => document.addEventListener(n, () => {
    try {
      scootCtx = scootCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (scootCtx.state !== 'running') scootCtx.resume().then(() => { if (S.soundWaiting) { const f = S.soundWaiting; S.soundWaiting = null; f(scootCtx); } }).catch(() => {});
    } catch (e) { /* fine */ }
  }, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && scootCtx && scootCtx.state !== 'running') scootCtx.resume().catch(() => {}); });
  function beep() {
    audioReady((ctx) => scootPlay(ctx, ctx.destination, ctx.currentTime + 0.02));
  }

  // ---------- deleting: hold Shift and there is no question, the message burns away in orange instead ----------
  S.shift = false;
  const setShift = (on) => { if (S.shift !== on) { S.shift = on; document.body.classList.toggle('shift-del', on); } };
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Shift') return;
    if (!S.shift && !e.repeat && S.overMsgs && document.querySelector('.ib[aria-label^="Delete"]')) sfx('spark');   // only while the pointer is over the messages
    setShift(true);
  });
  document.addEventListener('keyup', (e) => { if (e.key === 'Shift') setShift(false); });
  window.addEventListener('blur', () => setShift(false));
  S.overMsgs = false;
  document.addEventListener('mousemove', (e) => { S.overMsgs = !!(e.target.closest && e.target.closest('#msgs')); }, { passive: true });
  document.addEventListener('mouseleave', () => { S.overMsgs = false; });
  // a burst of little orange sparks flying out of an element
  function sparks(from) {
    const r = from.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
      const d = 34 + Math.random() * 46;
      const s = h('i', { class: 'spark' });
      s.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;--dx:' + Math.cos(a) * d + 'px;--dy:' + Math.sin(a) * d + 'px;--sz:' + (3 + Math.random() * 4) + 'px;animation-delay:' + Math.random() * 60 + 'ms';
      document.body.append(s);
      setTimeout(() => s.remove(), 750);
    }
  }
  // deleting is instant: the message leaves the screen at once (a quick burn with Shift, a quick fade otherwise) while the request is already on its way;
  // if the server says no, the message comes back and you are told why
  async function deleteMessage(m, e) {
    const fast = (e && e.shiftKey) || S.shift;
    if (!fast && !confirm('Delete this message?')) return;
    const row = document.querySelector('[data-mid="' + m.id + '"]');
    const btn = e && e.currentTarget;
    const list = S.msgs[m.channel_id];
    const at = list ? list.findIndex((x) => x.id === m.id) : -1;
    if (row) row.classList.add(fast ? 'burn' : 'vanish');
    if (fast) {
      sfx('burn');
      sparks(btn || row || document.body);
    }
    const req = api('DELETE', '/api/messages/' + m.id);   // sent right now, not after the animation
    setTimeout(() => {
      const l = S.msgs[m.channel_id];
      if (l) { const i = l.findIndex((x) => x.id === m.id); if (i >= 0) l.splice(i, 1); }
      if (S.cur.channel === m.channel_id) renderMessages();
    }, fast ? 200 : 110);
    try {
      await req;
    } catch (err) {
      const l = S.msgs[m.channel_id];
      if (l && !l.some((x) => x.id === m.id)) { l.splice(Math.min(Math.max(at, 0), l.length), 0, m); l.sort((p, q) => (typeof p.id === 'number' && typeof q.id === 'number' ? p.id - q.id : 0)); }
      if (S.cur.channel === m.channel_id) renderMessages();
      toast(err.message || 'That message could not be deleted!', true);
    }
  }

  // ---------- Radii files sent in chat: opened in their own app, live (everyone edits one copy) or as a private copy ----------
  const RADII_APPS = { kd: ['writeout', 'Writeout'], kn: ['bitbook', 'Bitbook'], ka: ['amber', 'Amber'], tk: ['taskra', 'Taskra'], kh: ['hexa', 'Hexa'], kv: ['inkpath', 'Inkpath'], zr: ['zonerider', 'Zonerider'], kc: ['cabinet', 'Cabinet'], ks: ['imbuer', 'Imbuer'], kfe: ['formly', 'Formly'], omicron: ['omicron', 'Omicron'] };
  const radiiKind = (name) => {
    if (/\.omicron\.json$/i.test(name)) return RADII_APPS.omicron;
    if (/\.radii$/i.test(name)) return ['radii', 'Radii Office'];
    const m = /\.([a-z]+)$/i.exec(String(name));
    return m ? RADII_APPS[m[1].toLowerCase()] || null : null;
  };
  const siteBase = () => { try { return localStorage.getItem('ph-site') || 'https://radii-office.com'; } catch (e) { return 'https://radii-office.com'; } };

  // ---------- Splash Effects: a message can carry a water effect in a color (it lights up the message and splashes when it arrives) ----------
  window.PHV = window.PHV || {};
  window.PHV.r_plane = '<path d="M21 3 10.2 13.8"/><path d="M21 3l-6.6 18-4.2-7.2L3 9.6 21 3z"/>';
  window.PHV.r_splash = '<path d="M12 3c3.2 4 5.5 6.7 5.5 10a5.5 5.5 0 0 1-11 0C6.5 9.7 8.8 7 12 3z"/><path d="M9.5 13.5a2.7 2.7 0 0 0 2.5 2.5"/>';
  const SP_EFFECTS = [['ripple', 'Ripple', 'Rings spreading across the water'], ['waves', 'Waves', 'Waves rolling past'], ['bubbles', 'Bubbles', 'Bubbles floating up'], ['droplets', 'Droplets', 'Drops falling into the pool'],
    ['caustics', 'Caustics', 'Light dancing on the pool floor'], ['shine', 'Reflection Shine', 'A glint sweeping over glass'], ['tide', 'Tide', 'Water rising and falling'], ['foam', 'Foam', 'Sea foam along the top'], ['visualizer', 'Visualizer', 'Bars bouncing to the music']];
  const SP_COLORS = { cyan: '#22d3ee', sky: '#38bdf8', blue: '#3b82f6', ice: '#bff4ff', deep: '#6d8dff', orange: '#ff9b3d', amber: '#ffc266', sunset: '#ff7a1a' };
  const colorOf = (c) => SP_COLORS[c] || (/^#[0-9a-f]{6}$/i.test(String(c)) ? String(c).toLowerCase() : SP_COLORS.cyan);
  const spName = (id) => (SP_EFFECTS.find((x) => x[0] === id) || [id, id])[1];
  const rnd = (a, b) => a + Math.random() * (b - a);
  // the little pieces an effect is drawn with, kept in one clipped layer inside the message
  function spFx(effect) {
    const fx = h('div', { class: 'sp-fx' });
    const add = (cls, css) => { const i = h('i', { class: cls }); if (css) i.style.cssText = css; fx.append(i); return i; };
    if (effect === 'ripple') for (let i = 0; i < 3; i++) add('r', 'animation-delay:' + i * 1.1 + 's');
    else if (effect === 'waves') { add('w w1'); add('w w2'); }
    else if (effect === 'bubbles') for (let i = 0; i < 10; i++) add('b', 'left:' + rnd(2, 96) + '%;width:' + rnd(4, 11) + 'px;height:' + rnd(4, 11) + 'px;animation-delay:-' + rnd(0, 6) + 's;animation-duration:' + rnd(3.5, 6.5) + 's');
    else if (effect === 'droplets') for (let i = 0; i < 8; i++) add('d', 'left:' + rnd(3, 96) + '%;animation-delay:-' + rnd(0, 4) + 's;animation-duration:' + rnd(2.2, 3.8) + 's');
    else if (effect === 'caustics') { add('c c1'); add('c c2'); }
    else if (effect === 'shine') { add('s0'); add('s1'); }
    else if (effect === 'tide') { add('t t1'); add('t t2'); }
    else if (effect === 'foam') { add('f f1'); add('f f2'); }
    else if (effect === 'visualizer') for (let i = 0; i < 44; i++) add('v', 'left:' + (i * 2.3 + 0.6) + '%;--d:' + rnd(0.28, 0.75).toFixed(2) + 's;animation-delay:-' + rnd(0, 1).toFixed(2) + 's;--top:' + rnd(0.45, 1).toFixed(2));
    return fx;
  }
  // a splash of drops (and a ring) bursting out of an element, in a color
  function splashBurst(from, color, effect) {
    const r = from.getBoundingClientRect();
    const cx = r.left + Math.min(60, r.width / 2);
    const cy = r.top + r.height / 2;
    const n = effect === 'bubbles' ? 12 : 18;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + rnd(-1.25, 1.25);
      const d = rnd(30, 90);
      const s = h('i', { class: 'spark drop' });
      s.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;--dx:' + Math.cos(a) * d + 'px;--dy:' + (Math.sin(a) * d + 22) + 'px;--sz:' + rnd(4, 9) + 'px;--sk:' + color + ';animation-delay:' + rnd(0, 90) + 'ms;animation-duration:' + rnd(.6, 1.0) + 's';
      document.body.append(s);
      setTimeout(() => s.remove(), 1200);
    }
    const ring = h('i', { class: 'spring' });
    ring.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;--sk:' + color;
    document.body.append(ring);
    setTimeout(() => ring.remove(), 1000);
  }
  // the picker: choose an effect and a color; it applies to the next message you send
  // site admins: pick someone to speak as (every message you send goes out under their name, and the admin log records it); empty = yourself again
  function sendAsDialog(ch) {
    const inp = h('input', { type: 'text', maxlength: 40, placeholder: 'Their username', value: S.sendAs || '', 'aria-label': 'Username to send as' });
    const ok = h('button', { class: 'btn pri', text: 'Use this person' }), off = h('button', { class: 'btn', text: 'Send as myself' });
    const m = window.PHS.modal('Send as someone else', h('div', {}, h('p', { class: 'dim' }, 'Your next messages in every channel go out under their name until you switch back. The admin log keeps a note of it!'), inp), h('div', { class: 'row' }, off, ok));
    ok.onclick = () => { const n = inp.value.trim().replace(/^@/, ''); S.sendAs = n || null; m.close(); toast(n ? 'Now sending as @' + n + '!' : 'Sending as yourself again!'); renderMain(); };
    off.onclick = () => { S.sendAs = null; m.close(); toast('Sending as yourself again!'); renderMain(); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
    setTimeout(() => inp.focus(), 30);
  }
  function splashPicker(anchor) {
    const old = document.querySelector('.splash-pop');
    if (old) { old.remove(); return; }
    const pop = h('div', { class: 'splash-pop', role: 'dialog', 'aria-label': 'Splash effect' });
    const cur = () => S.splash || { e: 'ripple', c: 'cyan' };
    const pick = (patch) => { S.splash = { ...cur(), ...patch }; if (S.drawPend) S.drawPend(); draw(); sfx('on'); };
    const draw = () => {
      pop.textContent = '';
      const c = cur();
      pop.append(h('div', { class: 'sp-head' }, h('b', { text: 'Splash effect' }), h('span', { class: 'muted', text: S.splash ? 'Your next message will make a splash!' : 'Pick one to make your next message stand out!' })));
      const grid = h('div', { class: 'sp-grid' });
      for (const [id, label] of SP_EFFECTS) {
        const t = h('button', { type: 'button', class: 'sp sp-tile sp-' + id + (S.splash && c.e === id ? ' on' : ''), title: SP_EFFECTS.find((x) => x[0] === id)[2], onclick: () => pick({ e: id }) }, spFx(id), h('span', { class: 'lbl', text: label }));
        t.style.setProperty('--sp', colorOf(c.c));
        grid.append(t);
      }
      pop.append(grid);
      const cols = h('div', { class: 'sp-cols' });
      for (const k of Object.keys(SP_COLORS)) {
        const b = h('button', { type: 'button', class: 'sp-dot' + (S.splash && c.c === k ? ' on' : ''), title: k[0].toUpperCase() + k.slice(1), 'aria-label': k, onclick: () => pick({ c: k }) });
        b.style.setProperty('--sp', SP_COLORS[k]);
        cols.append(b);
      }
      // a color of your own: a round color box (it opens the color picker)
      const own = h('input', { type: 'color', class: 'sp-own' + (S.splash && c.c[0] === '#' ? ' on' : ''), title: 'A color of your own', 'aria-label': 'Custom color', value: c.c[0] === '#' ? c.c : '#22d3ee' });
      own.addEventListener('change', () => pick({ c: own.value.toLowerCase() }));
      own.addEventListener('input', () => { S.splash = { ...cur(), c: own.value.toLowerCase() }; if (S.drawPend) S.drawPend(); pop.querySelectorAll('.sp-tile').forEach((t) => t.style.setProperty('--sp', own.value)); });
      cols.append(own, h('span', { class: 'muted', style: 'font-size:12px', text: 'Custom' }));
      pop.append(cols, h('div', { class: 'sp-foot' }, h('button', { type: 'button', class: 'btn sm', text: 'No splash', onclick: () => { S.splash = null; if (S.drawPend) S.drawPend(); draw(); } }), h('button', { type: 'button', class: 'btn pri sm', text: 'Done', onclick: () => close() })));
    };
    const close = () => { pop.remove(); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', esc); };
    const away = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    draw();
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.bottom = innerHeight - r.top + 10 + 'px';
    setTimeout(() => { document.addEventListener('mousedown', away, true); document.addEventListener('keydown', esc); }, 0);
  }

  // ---------- the other sounds: small soft synth blips made with Web Audio (no sound files) ----------
  // send: a quick rising whoosh-pop; tick: a tiny click for buttons; open/close: soft up/down sweeps; ok / error: a two-note chime / a low double thud;
  // toggle: on/off blips; mention: a brighter two-note ping; join/leave: voice call arrivals and goodbyes; friend: a happy three-note arpeggio.
  const SFX = {
    send: { ui: 'send', n: [[520, 0, .07, 'sine', .22, 880], [880, .05, .09, 'triangle', .14, 1320]] },
    tick: { ui: 'ui', n: [[1400, 0, .025, 'triangle', .1, 900]] },
    open: { ui: 'ui', n: [[420, 0, .09, 'sine', .14, 760]] },
    close: { ui: 'ui', n: [[700, 0, .08, 'sine', .12, 380]] },
    ok: { ui: 'ui', n: [[660, 0, .09, 'sine', .16], [990, .08, .14, 'sine', .16]] },
    error: { ui: 'ui', n: [[200, 0, .1, 'square', .09, 150], [160, .11, .14, 'square', .09, 120]] },
    on: { ui: 'ui', n: [[600, 0, .06, 'sine', .15], [900, .06, .09, 'sine', .15]] },
    off: { ui: 'ui', n: [[900, 0, .06, 'sine', .15], [600, .06, .09, 'sine', .15]] },
    mention: { ui: 'sound', n: [[880, 0, .1, 'triangle', .2], [1320, .09, .16, 'triangle', .2], [1760, .2, .18, 'sine', .1]] },
    join: { ui: 'sound', n: [[440, 0, .1, 'sine', .2], [660, .1, .1, 'sine', .2], [880, .2, .16, 'sine', .2]] },
    leave: { ui: 'sound', n: [[880, 0, .1, 'sine', .2], [660, .1, .1, 'sine', .2], [440, .2, .16, 'sine', .2]] },
    splash: { ui: 'sound', n: [[900, 0, .08, 'sine', .2, 1500], [1300, .07, .08, 'sine', .16, 700], [620, .16, .16, 'sine', .12, 1100], [1700, .26, .05, 'triangle', .06, 900]] },
    spark: { ui: 'ui', n: [[1800, 0, .05, 'triangle', .1, 2600], [2400, .05, .06, 'triangle', .08, 3200], [2000, .1, .05, 'sine', .06, 3000]] },
    burn: { ui: 'ui', n: [[900, 0, .22, 'sawtooth', .07, 180], [1400, 0, .12, 'triangle', .08, 300]] },
    recv: { ui: 'sound', n: [[740, 0, .06, 'sine', .12, 990], [990, .06, .09, 'sine', .1]] },
    edit: { ui: 'send', n: [[700, 0, .05, 'triangle', .13, 520], [1040, .05, .06, 'triangle', .12, 1240], [1560, .11, .09, 'sine', .08, 1750]] },
    sent: { ui: 'send', n: [[1180, 0, .05, 'triangle', .1, 1500], [1500, .05, .07, 'sine', .08]] },
    friend: { ui: 'sound', n: [[523, 0, .1, 'triangle', .2], [659, .1, .1, 'triangle', .2], [784, .2, .1, 'triangle', .2], [1047, .3, .2, 'triangle', .2]] },
  };
  function sfx(name) {
    const d = SFX[name];
    if (!d || S.settings.sound === 'off') return;
    if (d.ui === 'ui' && S.settings.sound_ui === 'off') return;
    if (d.ui === 'send' && S.settings.sound_send === 'off') return;
    audioReady((ctx) => {
      const t0 = ctx.currentTime + 0.01;
      for (const [f, at, len, type, vol, to] of d.n) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f, t0 + at);
        if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + at + len);
        g.gain.setValueAtTime(0.0001, t0 + at);
        g.gain.exponentialRampToValueAtTime(vol * 0.5, t0 + at + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len + 0.05);
        o.connect(g).connect(ctx.destination);
        o.start(t0 + at);
        o.stop(t0 + at + len + 0.08);
      }
    });
  }
  window.PH.sfx = sfx;
  // a message of mine the server has confirmed: the little "sent" animation and a soft delivered tick (once per message)
  function markSent(id) { if (!S.sentFx.has(id)) S.sentFx.add(id); }   // the send sound already played when you pressed Enter: a second one when the server confirmed it sounded like a double
  // every button, row and tab gets a tiny tick (throttled, and not for typing areas)
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button, .ch, .si, .tab, [role=button], select, label.perm');
    if (!b || b.disabled || b.closest('#cin')) return;
    if (Date.now() - (S.lastTick || 0) < 60) return;
    S.lastTick = Date.now();
    sfx(b.matches('label.perm') ? 'on' : 'tick');
  }, true);

  // ---------- loading ----------
  function applyBoot(b) {
    S.me = b.me;
    S.servers = b.servers;
    S.dms = b.dms;
    S.reads = b.reads;
    S.friends = b.friends;
    S.emojis = b.emojis;
    if (window.PHBG) window.PHBG.map = b.badges || {};
    S.settings = b.settings || {};
    S.muted = new Set(b.muted || []);
    S.admin = b.admin; S.mod = !!b.mod; S.modPerms = b.mod_perms || 0;
    if (window.PHVC) window.PHVC.setStates(b.voice);
    applyTheme();
    if (window.PHF) window.PHF.load();
  }
  // ---------- custom themes: five colors, a moving background and a speed; the whole Poolside look is recolored from them ----------
  const THEME_VARS = ['--bg', '--bg2', '--bg3', '--panel', '--text', '--dim', '--line', '--accent', '--accent2', '--accent-t', '--hover', '--mention', '--cy', '--or', '--or2', '--panel2', '--raise', '--bar', '--input', '--popbg', '--cbox', '--sel', '--men', '--shadow', '--accent-rgb', '--cy-rgb', '--cy2-rgb', '--bgs', '--tr-side', '--tr-main', '--tr-mem', '--tr-box', '--tr-pop'];
  // see-through areas of the interface (the theme editor sliders), each 0 (solid) to 80 (mostly see-through), in this order
  const THEME_TR = [['Server list and channel panel', '--tr-side'], ['Chat area', '--tr-main'], ['Members and side panels', '--tr-mem'], ['Message box', '--tr-box'], ['Menus, popups and windows', '--tr-pop']];
  const THEME_FX = [['none', 'No moving background'], ['waves', 'Waves'], ['bubbles', 'Bubbles'], ['aurora', 'Aurora'], ['stars', 'Twinkling stars'], ['rain', 'Rain'], ['drift', 'Color drift'], ['glow', 'Breathing glow']];
  const THEME_SPEEDS = [[2, 'Slow'], [1, 'Normal'], [0.5, 'Fast']];
  // how the interface itself moves: pop-ins, hovers, menus (the speed and the curve of every animation)
  const THEME_MOTION = [['bouncy', 'Bouncy (springy pops)'], ['smooth', 'Smooth (no bounce)'], ['snappy', 'Snappy (very quick)'], ['dreamy', 'Dreamy (slow and soft)'], ['none', 'None (nothing moves)']];
  // calm themes: neutral surfaces, one quiet accent, no glow (a quieter hierarchy than Poolside Dark)
  const THEME_BUILTIN = [
    { id: 'twilight', n: 'Twilight', c: ['#171a26', '#1f2333', '#d9deec', '#8aa4ff', '#8aa4ff'], a: 'none', s: 1, m: 'smooth', k: 1, builtin: 1 },
    { id: 'graphite', n: 'Graphite', c: ['#161718', '#1f2022', '#e2e3e5', '#d6a35c', '#d6a35c'], a: 'none', s: 1, m: 'smooth', k: 1, builtin: 1 },
    { id: 'dawn', n: 'Dawn (light)', c: ['#f3f0ea', '#fffdf9', '#2b2a28', '#3f7d8c', '#3f7d8c'], a: 'none', s: 1, m: 'smooth', k: 1, builtin: 1 },
  ];
  const THEME_PRESETS = [
    { n: 'Twilight (calm)', c: ['#171a26', '#1f2333', '#d9deec', '#8aa4ff', '#8aa4ff'], a: 'none', s: 1, m: 'smooth', k: 1 },
    { n: 'Frosted Glass', c: ['#0d2a3a', '#16435a', '#e8f8ff', '#ff9b3d', '#5fe0ff'], a: 'none', s: 1, m: 'smooth', g: 1, tr: [45, 35, 45, 40, 30] },
    { n: 'Sunset Pool', c: ['#2b1233', '#3a1a44', '#ffe8d6', '#ff7a1a', '#ff5fa8'], a: 'waves', s: 1 },
    { n: 'Deep Ocean', c: ['#04163a', '#082459', '#d6e6ff', '#ffb066', '#4f8cff'], a: 'bubbles', s: 1 },
    { n: 'Lagoon', c: ['#052b2b', '#07403f', '#d9fff4', '#ffc266', '#34d399'], a: 'aurora', s: 1 },
    { n: 'Midnight Stars', c: ['#0b0b1e', '#14143a', '#e6e6ff', '#ff9b3d', '#a78bfa'], a: 'stars', s: 1 },
    { n: 'Cloud Day', c: ['#eef6ff', '#ffffff', '#12304a', '#e8590c', '#1c7ed6'], a: 'drift', s: 2 },
  ];
  const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v));
  const rgbOf = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16));
  const hexOf = (r) => '#' + r.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mixHex = (a, b, t) => { const x = rgbOf(a), y = rgbOf(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t)); };
  const lumOf = (hx) => { const [r, g, b] = rgbOf(hx).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const cleanTr = (v) => THEME_TR.map((_, i) => { const n = Array.isArray(v) ? Math.round(Number(v[i])) : 0; return Number.isFinite(n) ? Math.max(0, Math.min(80, n)) : 0; });
  const cleanTheme = (t) => {
    if (!t || typeof t !== 'object' || !Array.isArray(t.c) || t.c.length !== 5 || !t.c.every(isHex)) return null;
    return { id: /^[a-z0-9]{4,12}$/.test(t.id || '') ? t.id : 't' + Math.random().toString(36).slice(2, 9), n: String(t.n || 'My theme').replace(/[<>]/g, '').slice(0, 24) || 'My theme', c: t.c.map((x) => x.toLowerCase()), a: THEME_FX.some((f) => f[0] === t.a) ? t.a : 'none', s: [2, 1, 0.5].includes(Number(t.s)) ? Number(t.s) : 1, m: THEME_MOTION.some((f) => f[0] === t.m) ? t.m : 'bouncy', k: t.k ? 1 : 0, g: t.g ? 1 : 0, tr: cleanTr(t.tr), builtin: t.builtin ? 1 : 0 };
  };
  const allThemes = () => [...THEME_BUILTIN.map(cleanTheme), ...getThemes()];
  const getThemes = () => { try { const l = JSON.parse(S.settings.themes || '[]'); return (Array.isArray(l) ? l : []).map(cleanTheme).filter(Boolean).slice(0, 6); } catch (e) { return []; } };
  function themeVars(t) {
    const [bg, panel, text, ac, hl] = t.c;
    const light = lumOf(bg) > 0.5;
    const toward = light ? '#000000' : '#ffffff';
    const away = light ? '#ffffff' : '#000000';
    const a2 = mixHex(ac, toward, 0.28);
    const panel2 = mixHex(panel, toward, 0.07);
    let hlRgb = rgbOf(hl).join(', ');
    let acRgb = rgbOf(ac).join(', ');
    let cy2 = rgbOf(mixHex(hl, toward, 0.4)).join(', ');
    // a calm theme tints its outlines, hovers and glows with a quiet neutral, and keeps the accent for the few things that matter
    if (t.k) { hlRgb = rgbOf(mixHex(text, bg, 0.6)).join(', '); acRgb = rgbOf(mixHex(text, bg, 0.62)).join(', '); cy2 = rgbOf(mixHex(text, bg, 0.45)).join(', '); }
    return {
      '--bg': bg, '--bg2': mixHex(bg, away, 0.3), '--bg3': mixHex(bg, toward, 0.08), '--panel': panel, '--text': text, '--dim': mixHex(text, bg, 0.38), '--line': 'rgba(' + hlRgb + ', ' + (t.k ? '.16' : '.2') + ')',
      '--accent': ac, '--accent2': a2, '--accent-t': lumOf(ac) > 0.45 ? '#1a0d00' : '#ffffff', '--hover': 'rgba(' + hlRgb + ', ' + (t.k ? '.09' : '.1') + ')', '--mention': 'rgba(' + (t.k ? rgbOf(ac).join(', ') : acRgb) + ', .13)',
      '--cy': hl, '--or': ac, '--or2': a2, '--panel2': panel2, '--raise': mixHex(panel, toward, 0.12), '--bar': mixHex(bg, away, 0.3), '--input': 'rgba(' + rgbOf(mixHex(bg, away, 0.45)).join(', ') + ', .7)',
      '--popbg': panel, '--cbox': panel2, '--sel': 'rgba(' + (t.k ? rgbOf(ac).join(', ') : hlRgb) + ', .14)', '--men': mixHex(hl, toward, 0.45), '--shadow': '0 18px 44px rgba(0, 0, 0, .5)',
      '--accent-rgb': acRgb, '--cy-rgb': hlRgb, '--cy2-rgb': cy2, '--bgs': String(t.s),
    };
  }
  // sets (or, with null, clears) the custom colors and the moving background on the page
  function paintTheme(t) {
    const root = document.documentElement;
    for (const k of THEME_VARS) root.style.removeProperty(k);
    root.style.removeProperty('color-scheme');
    delete root.dataset.bgfx;
    delete root.dataset.calm;
    delete root.dataset.glass;
    delete root.dataset.tr;
    if (!t) return;
    // frosted glass and see-through panels
    if (t.g) root.dataset.glass = '1';
    const tr = cleanTr(t.tr);
    if (tr.some((v) => v > 0)) { root.dataset.tr = '1'; THEME_TR.forEach(([, v], i) => root.style.setProperty(v, (100 - tr[i]) + '%')); }
    if (t.k) root.dataset.calm = '1';
    for (const [k, v] of Object.entries(themeVars(t))) root.style.setProperty(k, v);
    root.style.setProperty('color-scheme', lumOf(t.c[0]) > 0.5 ? 'light' : 'dark');
    // (moving backgrounds were removed: themes no longer animate their background)
  }
  const themeCode = (t) => 'PHT1:' + btoa(unescape(encodeURIComponent(JSON.stringify({ n: t.n, c: t.c, a: t.a, s: t.s, m: t.m, k: t.k, g: t.g ? 1 : 0, tr: t.tr }))));
  const themeFromCode = (code) => { try { return cleanTheme({ ...JSON.parse(decodeURIComponent(escape(atob(String(code).trim().replace(/^PHT1:/, ''))))), id: '' }); } catch (e) { return null; } };

  // tell the site which Discover theme you are wearing (Discover shows how many people use each one)
  let themeSrcSent = null;
  function reportThemeSrc() {
    if (!S.me) return;
    const t = S.settings.theme || '';
    let src = '';
    if (/^custom:/.test(t)) { try { src = String((JSON.parse(S.settings.theme_srcs || '{}') || {})[t.slice(7)] || ''); } catch (e) { src = ''; } }
    if (themeSrcSent === null) themeSrcSent = S.settings.theme_src || '';
    if (src === themeSrcSent) return;
    themeSrcSent = src;
    S.settings.theme_src = src;
    api('PUT', '/api/settings', { theme_src: src }).catch(() => { });
  }
  function applyTheme() {
    reportThemeSrc();
    const t = S.settings.theme;
    const custom = /^custom:/.test(t || '') ? allThemes().find((x) => x.id === t.slice(7)) || null : null;
    paintTheme(custom);
    // Poolside Dark is the look unless someone picks another one
    try { localStorage.setItem('ph-theme', t || 'poolside'); } catch (e) { /* fine */ }
    document.documentElement.dataset.theme = custom ? 'poolside' : t === 'light' || t === 'dark' || t === 'auto' ? (t === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t) : 'poolside';
    document.documentElement.dataset.motion = (custom && custom.m) || S.settings.motion || 'bouncy';
    document.documentElement.dataset.density = S.settings.density === 'compact' ? 'compact' : 'cozy';
    document.documentElement.dataset.design = 'clean';
    // Button style and a dropdown caret in the text color of the theme
    document.documentElement.dataset.btn = S.settings.btnstyle === 'solid' ? 'solid' : 'soft';
    try {
      const col = (getComputedStyle(document.documentElement).getPropertyValue('--text') || '#ffffff').trim();
      const hex = /^#[0-9a-f]{6}$/i.test(col) ? col : '#ffffff';
      document.documentElement.style.setProperty('--caret', 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\'%3E%3Cpath d=\'M4.6 8.2a1.7 1.7 0 0 1 1.5-2.5h11.8a1.7 1.7 0 0 1 1.5 2.5l-5.9 9.3a1.7 1.7 0 0 1-2.9 0z\' fill=\'%23' + hex.slice(1) + '\'/%3E%3C/svg%3E")');
    } catch (e) { /* the default white caret stays */ }
    document.documentElement.style.setProperty('--fs', (Number(S.settings.fontsize) || 16) + 'px');
  }
  async function start() {
    const b = await api('GET', '/api/bootstrap');
    applyBoot(b);
    const was = readWhere();   // read before the first draw, which saves "home" over it
    const inv = (location.pathname.match(/^\/invite\/([a-fA-F0-9]{8})/) || [])[1];
    if (inv) {
      history.replaceState(null, '', '/');
      await joinInvite(inv, true);
    }
    if (!S.cur.channel) goHome(true);
    openSocket();
    render();
    if (!inv) await restoreWhere(was).catch(() => {});
    setTimeout(() => { S.seenReady = true; }, 2500);   // messages that arrive after the first load slide in
    if (!S.settings.asked && 'Notification' in window && Notification.permission === 'default') setTimeout(() => api('PUT', '/api/settings', { asked: '1' }).catch(() => {}), 100);
  }
  async function joinInvite(code, quiet) {
    try {
      const r = await api('POST', '/api/invites/' + code + '/join');
      const b = await api('GET', '/api/bootstrap');
      applyBoot(b);
      const s = srv(r.server_id);
      if (s) openServer(s.id);
      if (!quiet) toast('You joined ' + (s ? s.name : 'the server') + '!');
    } catch (e) {
      toast(e.message, true);
    }
  }
  // messages removed in bulk (Clear messages): take them off the screen all at once
  function dropMessages(chId, ids) {
    const gone = new Set(ids || []);
    const list = S.msgs[chId];
    if (list) S.msgs[chId] = list.filter((m) => !gone.has(m.id));
    if (S.cur.channel === chId) renderMessages();
  }
  async function loadMessages(chId, force) {
    if (S.msgs[chId] && !force) return;
    const r = await api('GET', '/api/channels/' + chId + '/messages?limit=60');
    S.msgs[chId] = r.messages;
    S.more = S.more || {};
    S.more[chId] = r.has_more;
  }
  async function loadOlder() {
    const id = S.cur.channel;
    const list = S.msgs[id];
    if (!list || !list.length || !S.more[id]) return;
    const r = await api('GET', '/api/channels/' + id + '/messages?limit=50&before=' + list[0].id);
    S.more[id] = r.has_more;
    S.msgs[id] = r.messages.concat(list);
    const box = $('.msgs');
    const before = box ? box.scrollHeight - box.scrollTop : 0;
    renderMessages();
    if (box) box.scrollTop = box.scrollHeight - before;
  }
  async function loadMembers(sid) {
    const r = await api('GET', '/api/servers/' + sid + '/members');
    S.members[sid] = r.members;
    renderMembers();
    renderMessages();
  }
  // pings you can actually see: a channel's own, plus (for forums and galleries) the ones in their posts; threads show under their channel
  const isBoard = (c) => c.type === 'forum' || c.type === 'gallery';
  const ment = (id) => (S.reads[id] || {}).mentions || 0;
  const chMentions = (s, c) => ment(c.id) + (isBoard(c) ? s.channels.filter((x) => x.parent_id === c.id).reduce((n, t) => n + ment(t.id), 0) : 0);
  const serverMentions = (s) => s.channels.reduce((n, c) => n + (c.type === 'thread' ? ((s.channels.find((p) => p.id === c.parent_id) || { type: 'forum' }).type === 'forum' || (s.channels.find((p) => p.id === c.parent_id) || {}).type === 'gallery' ? 0 : ment(c.id)) : chMentions(s, c)), 0);
  function ackChannel(chId) {
    const found = chanById(chId);
    if (!found) return;
    const r = (S.reads[chId] ||= { last_id: 0, mentions: 0 });
    if (r.last_id >= found.ch.last_message && !r.mentions && !r.unread) return;
    r.last_id = found.ch.last_message;
    r.mentions = 0;
    r.unread = 0;
    api('POST', '/api/channels/' + chId + '/ack', { message_id: found.ch.last_message }).catch(() => {});
  }
  // how many notifications are waiting in a channel (muted places show none, except mentions)
  const waiting = (chId) => (S.reads[chId] || {}).unread || 0;
  const nbadge = (n, extra) => (n > 0 ? h('span', { class: 'nb' + (extra ? ' ' + extra : ''), text: n > 99 ? '99+' : n, title: n + (n === 1 ? ' new message' : ' new messages') }) : null);
  const unread = (ch) => {
    const r = S.reads[ch.id];
    return ch.last_message > (r ? r.last_id : 0);
  };

  // ---------- navigation ----------
  function pickDefault(s) {
    if (!s) return goHome();
    const c = s.channels.find((x) => x.type !== 'voice') || s.channels[0];
    S.cur = { kind: 'server', server: s.id, channel: c ? c.id : null };
  }
  // phone layout: open the content pane for pages that have no channel (Friends, Discover pages)
  function showMain(on) {
    S.keepMain = !!on;
    const sh = document.querySelector('.shell');
    if (sh) sh.classList.toggle('chat', !!on);
  }
  function goHome(quiet) {
    S.cur = { kind: 'home', server: null, channel: null };
    S.panel = null;
    if (!quiet) render();
  }
  async function openServer(id, chId) {
    const s = srv(id);
    if (!s) return;
    S.cur = { kind: 'server', server: id, channel: null };
    const remembered = Number(localStorage.getItem('ph_ch_' + id));
    const c = s.channels.find((x) => x.id === (chId || remembered)) || s.channels[0];
    S.cur.channel = c ? c.id : null;
    S.panel = null;
    S.reply = null;
    S.files = [];
    render();
    if (!S.members[id]) loadMembers(id).catch(() => {});
    if (c) await openChannel(c.id);
  }
  // a voice channel opens its own layout (people, controls, Stickies) and connects you
  async function openVoice(id) {
    await openChannel(id);
    if (window.PHVC && window.PHVC.ch !== id) window.PHVC.join(id);
  }
  async function openChannel(id, opts) {
    const found = chanById(id);
    if (!found) return;
    const wasServer = S.cur.kind === 'server' ? S.cur.server : null, cached = !!S.msgs[id];
    S.cur.channel = id;
    if (opts && opts.fav && S.cur.kind === 'favs') {   // opened from the Favorites page: the Favorites list stays on the left and the chat opens beside it
      S.cur.server = found.server ? found.server.id : null;
      try { if (found.server) localStorage.setItem('ph_ch_' + found.server.id, id); } catch (e) { /* private mode */ }
    } else if (found.server) {
      S.cur.kind = 'server';
      S.cur.server = found.server.id;
      try {
        localStorage.setItem('ph_ch_' + found.server.id, id);
      } catch (e) {
        /* private mode */
      }
    } else S.cur.kind = 'dm';
    S.reply = null;
    S.edit = null;
    S.files = [];
    S.newFrom = (S.reads[id] || { last_id: 0 }).last_id;   // where the "new messages" line goes, taken before the channel counts as read
    if (found.ch.type !== 'voice') ackChannel(id);          // the badges and pings go away right now, not after the messages have loaded
    document.querySelector('.shell') && document.querySelector('.shell').classList.add('chat');
    if (wasServer && found.server && wasServer === found.server.id && $('#side') && $('#main')) {
      // switching channels inside the same server: only the side list highlight and the chat change, the whole screen is not rebuilt (that made every click feel slow)
      rememberWhere(); renderSide(); renderMain(); renderMembers(); renderRail();
      if (window.PHT) { window.PHT.track(); window.PHT.drawTabs(); }
    } else render();
    if (found.ch.type === 'voice') return;
    try {
      await loadMessages(id);
    } catch (e) {
      toast(e.message, true);
    }
    if (S.cur.channel === id) {
      if (!cached) renderMessages(true);   // a channel you have already seen was drawn straight away
      ackChannel(id);
      renderSide();
    }
  }

  // ---------- drawing the app ----------
  // where you were (server, channel, DMs, Discover) is remembered, so a refresh brings you back instead of to the home page
  const whereKey = () => 'ph_where_' + (S.me ? S.me.id : 0);
  function rememberWhere() {
    try { if (S.me && S.cur.kind) localStorage.setItem(whereKey(), JSON.stringify({ k: S.cur.kind, s: S.cur.server || null, c: S.cur.channel || null })); } catch (e) { /* private mode */ }
  }
  const readWhere = () => { try { return JSON.parse(localStorage.getItem(whereKey()) || 'null'); } catch (e) { return null; } };
  async function restoreWhere(w) {
    if (!w || location.hash.startsWith('#/m/')) return;
    if (w.k === 'server' && srv(w.s)) await openServer(w.s, w.c);
    else if (w.k === 'dm' && w.c && chanById(w.c)) await openChannel(w.c);
    else if (w.k === 'discover' && window.PHD) window.PHD.go();
    else if (w.k === 'favs' && window.PHF) { window.PHF.go(); if (w.c && chanById(w.c)) await openChannel(w.c, { fav: true }); }
  }
  function render() {
    rememberWhere();
    const app = $('#app');
    if (!S.me) return;
    let shell = $('.shell', app);
    const chatMode = shell && shell.classList.contains('chat');
    const oldList = shell && shell.querySelector('#side .sb-list'), keepTop = oldList ? oldList.scrollTop : 0, keepKey = S.cur.kind + ':' + (S.cur.server || '');   // the whole screen is rebuilt on every click: remember how far the channel list was scrolled
    // everything but the tab bar is cleared: taking the bar out of the page and putting it back made its tab animation start over (it played twice)
    [...app.children].forEach((c) => { if (c.id !== 'tabbar') c.remove(); });
    // on a phone the content pane is shown while a channel is open, or while Friends / a Discover page was opened on purpose (they have no channel)
    shell = h('div', { class: 'shell' + (chatMode && (S.cur.channel || S.keepMain) ? ' chat' : '') }, h('div', { class: 'rail', id: 'rail' }), h('div', { class: 'sidebar', id: 'side' }), h('div', { class: 'main', id: 'main' }), h('div', { class: 'members hide', id: 'mem' }));
    app.append(shell);
    if (window.PHT) window.PHT.mount(app, shell);   // tabs.js: the tab bar and the arranged order of the panels
    renderRail();
    renderSide();
    if (keepTop && S.scrollKey === keepKey) { const nl = shell.querySelector('#side .sb-list'); if (nl) nl.scrollTop = keepTop; }   // same server: the list stays where you scrolled it
    S.scrollKey = keepKey;
    renderMain();
    renderMembers();
  }
  function renderRail() {
    const r = $('#rail');
    // the icons are built off to the side first: if nothing about them changed, the ones on the page stay (no flicker, no picture reloading)
    const frag = document.createDocumentFragment();
    const homeBadge = S.dms.reduce((n, c) => n + ((S.reads[c.id] || {}).mentions || 0) + (unread(c) && !(S.reads[c.id] || {}).mentions ? 1 : 0), 0) + S.friends.filter((f) => f.state === 'incoming').length;
    const home = h('button', { class: 'si home' + (S.cur.kind !== 'server' && S.cur.kind !== 'discover' && S.cur.kind !== 'favs' ? ' on' : ''), title: 'Direct messages', 'aria-label': 'Direct messages', onclick: () => goHome(), oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Mark all servers as read', run: () => window.PHS.markAllRead() }], null, { x: e.clientX, y: e.clientY }); } }, h('img', { src: '/phosphor-dm.svg?v=1', alt: '' }));
    const homeWaiting = S.dms.reduce((n, c) => n + (isMuted('channel', c.id) ? 0 : waiting(c.id)), 0) + S.friends.filter((f) => f.state === 'incoming').length;
    if (homeWaiting) home.append(nbadge(homeWaiting, 'nbr'));
    frag.append(home, h('button', { class: 'si favbtn' + (S.cur.kind === 'favs' ? ' on' : ''), title: 'Favorites', 'aria-label': 'Favorites', onclick: () => window.PHF && window.PHF.go() }, ico('star')), h('div', { class: 'sep' }));
    const stat = (s) => ({ men: serverMentions(s), un: !isMuted('server', s.id) && s.channels.some((c) => !isMuted('channel', c.id) && unread(c)), wt: isMuted('server', s.id) ? 0 : s.channels.reduce((n, c) => n + (isMuted('channel', c.id) ? 0 : waiting(c.id)), 0) });
    const serverBtn = (s) => {
      const men = serverMentions(s);
      const un = !isMuted('server', s.id) && s.channels.some((c) => !isMuted('channel', c.id) && unread(c));
      const b = h('button', { class: 'si' + (S.cur.server === s.id && S.cur.kind === 'server' ? ' on' : ''), title: s.name, 'aria-label': s.name, onclick: () => openServer(s.id), oncontextmenu: (e) => { e.preventDefault(); window.PHS.railMenu(s, e); }, ontouchstart: (e) => { const t = e.touches[0]; b._lp = setTimeout(() => { b._lp = 0; b._ate = true; window.PHS.railMenu(s, { clientX: t.clientX, clientY: t.clientY }); }, 550); }, ontouchend: (e) => { if (b._lp) clearTimeout(b._lp); if (b._ate) { b._ate = false; e.preventDefault(); } }, ontouchmove: () => { if (b._lp) clearTimeout(b._lp); } }, s.icon ? h('img', { src: blobUrl(s.icon), alt: '' }) : h('span', { text: s.name.slice(0, 2).toUpperCase() }));
      if (un && !men) b.append(h('i', { class: 'pill' }));
      const wt = isMuted('server', s.id) ? 0 : s.channels.reduce((n, c) => n + (isMuted('channel', c.id) ? 0 : waiting(c.id)), 0);
      if (wt) b.append(nbadge(wt, 'nbr'));
      if (men) b.append(h('span', { class: 'badge', text: men > 99 ? '99+' : men }));
      if (window.PHFL) window.PHFL.wire(b, 's', s.id);
      return b;
    };
    for (const it of (window.PHFL ? window.PHFL.items(S.servers) : S.servers.map((s) => ({ t: 's', s })))) frag.append(it.t === 's' ? serverBtn(it.s) : window.PHFL.folder(it, serverBtn, stat));
    frag.append(h('button', { class: 'si discbtn' + (S.cur.kind === 'discover' ? ' on' : ''), title: 'Discover', 'aria-label': 'Discover', onclick: () => window.PHD && window.PHD.go() }, ico('r_compass')));
    frag.append(h('button', { class: 'si add', title: 'Add a server', 'aria-label': 'Add a server', onclick: () => window.PHS.addServer() }, '+'));
    const sig = [...frag.children].map((e) => e.outerHTML).join('');
    if (r._sig === sig && r.children.length) return;
    r._sig = sig;
    r.textContent = '';
    r.append(frag);
  }
  // the side panel is rebuilt on every click; keep the place you scrolled to while you stay in the same server (or the same list)
  function renderSide() {
    const el = $('#side');
    const old = el && el.querySelector('.sb-list');
    const keep = old ? old.scrollTop : 0, key = S.cur.kind + ':' + (S.cur.server || '');
    renderSideNow();
    if (el && keep && el._scrollKey === key) { const nl = el.querySelector('.sb-list'); if (nl) nl.scrollTop = keep; }
    if (el) el._scrollKey = key;
  }
  function renderSideNow() {
    const el = $('#side');
    if (!el) return;
    el.textContent = '';
    const s = curServer();
    const list = h('div', { class: 'sb-list' });
    if (S.cur.kind === 'discover' && window.PHD) { window.PHD.side(el, list); el.append(list, voiceBar(), meBar()); return; }
    if (S.cur.kind === 'favs' && window.PHF) { window.PHF.side(el, list); el.append(list, voiceBar(), meBar()); return; }
    if (!s) {
      el.append(h('div', { class: 'sb-head', onclick: () => goHome() }, h('span', { class: 'sb-title' }, ico('msg'), 'Direct messages'), ib('plus', 'New message', (e) => { e.stopPropagation(); window.PHS.newDm(); })));
      list.append(h('button', { class: 'ch' + (S.cur.kind === 'home' ? ' on' : ''), onclick: () => { showMain(true); goHome(); } }, h('span', { class: 'hash' }, ico('users')), h('span', { class: 'nm', text: 'Friends' })));
      list.append(h('div', { class: 'cat' }, 'Conversations'));
      for (const c of S.dms) {
        const others = c.members.filter((m) => m.id !== S.me.id);
        const title = c.type === 'group' ? c.name || others.map((o) => o.display).join(', ') : (others[0] || { display: 'Just you' }).display;
        const r = S.reads[c.id] || {};
        const row = h('button', { class: 'ch' + (S.cur.channel === c.id ? ' on' : '') + (unread(c) ? ' unread' : ''), onclick: () => openChannel(c.id), oncontextmenu: (e) => { e.preventDefault(); menu([c.type === 'group' ? { label: 'Add this chat to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, 'channel', c.id) } : { label: 'Add ' + (others[0] || S.me).display + ' to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, 'user', (others[0] || S.me).id) }], null, { x: e.clientX, y: e.clientY }); } }, c.type === 'group' ? h('span', { class: 'av sm', text: '#' }) : avatar(others[0] || S.me, 'sm', S.status[(others[0] || {}).id]), h('span', { class: 'nm', text: title }));
        if (waiting(c.id) && !isMuted('channel', c.id)) row.append(nbadge(waiting(c.id)));
        if (r.mentions) row.append(h('span', { class: 'mb', text: '@' + r.mentions }));
        list.append(row);
      }
      if (!S.dms.length) list.append(h('div', { class: 'muted', style: 'padding:8px', text: 'No conversations yet. Press + to start one!' }));
    } else {
      el.append(h('div', { class: 'sb-head' + (s.banner ? ' has-banner' : ''), style: s.banner ? '--bn:url("' + blobUrl(s.banner) + '")' : '', onclick: (e) => window.PHS.serverMenu(s, e.currentTarget) }, h('span', { text: s.name }), h('span', { class: 'muted sb-car' }, ico('arrow-down'))));
      if (window.PHR) window.PHR.side(list, s);   // the Role Picker button sits at the very top, above the channels
      const cats = [];
      for (const c of s.channels) {
        if (c.type === 'thread') continue;
        const name = c.category || 'Channels';
        let g = cats.find((x) => x.name === name);
        if (!g) cats.push((g = { name, list: [] }));
        g.list.push(c);
      }
      for (const g of cats) {
        list.append(h('div', { class: 'cat', 'data-cat': g.name }, h('span', { text: g.name }), myPerm(s, P.MANAGE_CHANNELS) ? h('button', { title: 'Edit category', 'aria-label': 'Edit category', class: 'cat-edit', onclick: (e) => { e.stopPropagation(); window.PHS.categoryMenu(s, g.name, e); } }, ico('edit')) : null, myPerm(s, P.MANAGE_CHANNELS) ? h('button', { title: 'Add a channel', 'aria-label': 'Add a channel', onclick: () => window.PHS.channelEditor(s, null, g.name) }, '+') : null));
        for (const c of g.list) {
          if (c.type === 'thread') continue;
          if (c.type === 'voice') {
            const here = (S.voice[c.id] || []);
            list.append(h('button', { class: 'ch' + (window.PHVC.ch === c.id ? ' on' : ''), 'data-cid': c.id, onclick: () => openVoice(c.id), oncontextmenu: (e) => { e.preventDefault(); window.PHS.channelMenu(s, c, e); } }, h('span', { class: 'hash' }, chIco(c)), h('span', { class: 'nm', text: c.name }), here.length ? h('span', { class: 'muted', style: 'font-size:12px', text: here.length }) : null));
            for (const v of here) list.append(h('div', { class: 'vp', 'data-vu': v.user.id }, avatar(v.user, 'sm'), h('span', { class: 'nm', text: v.user.display }), v.deaf ? ico('r_volumeOff') : v.muted ? ico('r_micOff') : null));
            continue;
          }
          const r = S.reads[c.id] || {};
          const muted = isMuted('channel', c.id);
          // a forum or gallery has no messages of its own: its posts are threads under it, so their unread messages show on the channel itself
          const kids = c.type === 'forum' || c.type === 'gallery' ? s.channels.filter((x) => x.parent_id === c.id && !isMuted('channel', x.id)) : [];
          const kidsUnread = kids.some((t) => unread(t)), kidsWaiting = kids.reduce((n, t) => n + waiting(t.id), 0);
          const row = h('button', { 'data-cid': c.id, class: 'ch' + (S.cur.channel === c.id ? ' on' : '') + (!muted && (unread(c) || kidsUnread) ? ' unread' : '') + (muted ? ' muted2' : '') + (c.locked ? ' locked' : ''), onclick: () => openChannel(c.id), oncontextmenu: (e) => { e.preventDefault(); window.PHS.channelMenu(s, c, e); } }, h('span', { class: 'hash' }, chIco(c)), h('span', { class: 'nm', text: c.name }));
          if (!muted && waiting(c.id) + kidsWaiting) row.append(nbadge(waiting(c.id) + kidsWaiting));
          const cm = chMentions(s, c);
          if (cm) row.append(h('span', { class: 'mb', text: '@' + cm, title: cm + (cm === 1 ? ' mention' : ' mentions') }));
          list.append(row);
          for (const t of (c.type === 'forum' || c.type === 'gallery' ? [] : s.channels.filter((x) => x.parent_id === c.id))) {
            const tr = S.reads[t.id] || {};
            const trow = h('button', { class: 'ch thr' + (S.cur.channel === t.id ? ' on' : '') + (unread(t) ? ' unread' : ''), onclick: () => openChannel(t.id), oncontextmenu: (e) => { e.preventDefault(); window.PHS.channelMenu(s, t, e); } }, h('span', { class: 'hash' }, ico('forum')), h('span', { class: 'nm', text: t.name }));
            if (tr.mentions) trow.append(h('span', { class: 'mb', text: tr.mentions }));
            list.append(trow);
          }
        }
      }
    }
    el.append(list, voiceBar(), meBar());
    if (s && myPerm(s, P.MANAGE_CHANNELS) && window.PHDND) window.PHDND.channels(list, s);   // channels and categories can be dragged into a new order
  }
  function voiceBar() {
    const V = window.PHVC;
    if (!V.ch) return h('div', { class: 'hide' });
    const f = chanById(V.ch);
    return h('div', { class: 'vbar' }, h('div', { class: 'vt' }, h('b', { text: 'Voice connected' }), h('div', { class: 'muted', text: (f ? f.ch.name : '') + (f && f.server ? ' / ' + f.server.name : '') })), h('div', { class: 'vb' }, ib(V.muted || V.deaf ? 'r_micOff' : 'r_mic', V.muted ? 'Unmute' : 'Mute', () => V.setMute()), ib(V.deaf ? 'r_volumeOff' : 'r_headphones', V.deaf ? 'Undeafen' : 'Deafen', () => V.setDeaf()), ib('r_phoneOff', 'Disconnect', () => V.leave())));
  }
  // changing your own status: saved to your settings, told to everyone live, and shown at once
  const setStatus = (v) => {
    S.settings.status = v;
    api('PUT', '/api/settings', { status: v }).catch(() => {});
    if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ op: 'status', status: v }));
    S.status[S.me.id] = v;
    renderSide();
    renderMembers();
    if (S.cur.kind === 'home') render();
  };
  setStatus.menu = (anchor) => {
    const cur = S.settings.status || 'online';
    menu(STATUS_LIST.map((k) => ({ icon: STATUS[k].i, label: STATUS[k].n, checked: cur === k, run: () => setStatus(k) })), anchor);
  };
  window.PH.setStatus = setStatus;
  function meBar() {
    const mine = S.status[S.me.id] || S.settings.status || 'online';
    const pic = avatar(S.me, '', mine === 'invisible' ? 'invisible' : mine);
    pic.style.cursor = 'pointer';
    pic.title = 'Change your status';
    pic.addEventListener('click', (e) => { e.stopPropagation(); setStatus.menu(e.currentTarget); });
    return h('div', { class: 'me' }, pic, h('button', { type: 'button', class: 'who', title: 'Your profile', 'aria-label': 'Your profile', onclick: (e) => { e.stopPropagation(); window.PHS.profile(S.me.id, e.currentTarget); } }, styleName(h('b', { text: S.me.display || S.me.username }), null, S.me.color), h('small', {}, S.me.status_text ? richText(S.me.status_text) : '@' + S.me.username)), ib('gear', 'Settings', () => window.PHS.userSettings()));
  }
  function renderMain() {
    const m = $('#main');
    m.textContent = '';
    if (S.cur.kind === 'discover' && window.PHD) { window.PHD.page(m); return; }
    if (S.cur.kind === 'favs' && window.PHF && !S.cur.channel) { window.PHF.page(m); return; }
    if (S.cur.kind === 'home') {
      m.append(h('div', { class: 'top' }, ib('back', 'Back', () => showMain(false)), h('h2', { text: 'Friends' })));
      m.append(friendsView());
      return;
    }
    const f = chanById(S.cur.channel);
    if (!f) {
      m.append(h('div', { class: 'empty', text: 'Pick a channel to start chatting!' }));
      return;
    }
    const { ch, server } = f;
    if ((ch.type === 'voice' || ch.type === 'whiteboard') && window.PHVV) { window.PHVV.render(m, ch, server); return; }
    if ((ch.type === 'forum' || ch.type === 'gallery') && window.PHB) { window.PHB.render(m, ch, server); return; }
    const dmTitle = !server ? (ch.type === 'group' ? ch.name || ch.members.filter((x) => x.id !== S.me.id).map((o) => o.display).join(', ') : (ch.members.find((x) => x.id !== S.me.id) || S.me).display) : '';
    // Back: on a phone it returns to the list; on a wide window a conversation goes back to the Friends page (server channels have no back, their list is always beside them)
    const goBack = () => {
      const shell = $('.shell');
      if (S.cur.kind === 'favs') { S.cur.channel = null; S.cur.server = null; render(); return; }
      if (matchMedia('(max-width: 860px)').matches) {
        shell.classList.remove('chat');
        S.cur.channel = S.cur.kind === 'server' ? S.cur.channel : null;
      } else if (S.cur.kind !== 'server') goHome();
    };
    const backBtn = ib('back', 'Back', goBack);
    if (!server) backBtn.classList.add('dm-back');
    const top = h('div', { class: 'top' }, backBtn, h('h2', {}, server && ch.type !== 'thread' ? chIco(ch) : ico(ch.type === 'thread' ? 'forum' : server ? 'hash' : 'user'), server ? ch.name : dmTitle));
    if (ch.type === 'thread') {
      const par = server.channels.find((c) => c.id === ch.parent_id);
      top.append(h('button', { class: 'btn sm', style: 'margin-left:8px', onclick: () => par && openChannel(par.id) }, ico('back'), par ? '#' + par.name : 'Back'));
    }
    if (server && ch.topic) top.append(h('div', { class: 'topic', text: ch.topic }));
    else top.append(h('div', { class: 'sp' }));
    top.append(...[ib('pin', 'Pinned messages', () => togglePanel('pins')), ib('star', 'Add this channel to Favorites', (e) => window.PHF && window.PHF.pick(e, window.PHF.kindOfChannel(ch.id), ch.id)), curServer() ? ib('calendar', 'Server events', () => window.PHS.eventsDialog(curServer())) : null, ib('search', 'Search', () => togglePanel('search'))].filter(Boolean));
    top.append(ib('users', server ? 'Members' : 'People in this conversation', () => { const mem = $('#mem'); if (matchMedia('(max-width: 860px)').matches) mem.classList.toggle('phone-open'); else mem.classList.toggle('hide'); renderMembers(); }));
    m.append(top);
    const body = h('div', { style: 'display:flex;flex:1;min-height:0' });
    const col = h('div', { class: 'chatcol', style: 'display:flex;flex-direction:column;flex:1;min-width:0;min-height:0' });
    // the message bar floats over the bottom of the chat: messages scroll under a soft fade, so there is no padded strip above the bar
    const dock = h('div', { class: 'dock' }, h('div', { class: 'typing', id: 'typing' }), composer(ch, server, dmTitle));
    col.append(h('div', { class: 'msgs', id: 'msgs', onscroll: (e) => e.target.scrollTop < 60 && loadOlder().catch(() => {}) }), dock);
    if (S.dockh) col.style.setProperty('--dockh', S.dockh + 'px');
    const mbox = col.querySelector('#msgs');
    const nearBottom = () => mbox.scrollHeight - mbox.scrollTop - mbox.clientHeight < 200;
    // when the bar changes height (a long draft, a reply bar, the box being rebuilt after a send) the list keeps its place at the bottom instead of bouncing up
    if (window.ResizeObserver) new ResizeObserver(() => { const was = nearBottom(); S.dockh = dock.offsetHeight; col.style.setProperty('--dockh', S.dockh + 'px'); if (was) mbox.scrollTop = mbox.scrollHeight; }).observe(dock);
    // pictures, avatars and styled names finish loading after the first layout: stay at the bottom if we were there
    mbox.addEventListener('load', () => { if (Date.now() < (mbox._pinUntil || 0) || nearBottom()) mbox.scrollTop = mbox.scrollHeight; }, true);
    body.append(col, h('div', { id: 'panel' }));
    m.append(body);
    // a DM shows who is in it: open by default in group chats, one click away in a chat with one person
    if (!server) { $('#mem').classList.toggle('hide', ch.type !== 'group'); renderMembers(); }
    renderMessages(true);
    renderTyping();
    renderPanel();
  }
  function friendsView() {
    const tabs = [['online', 'Online'], ['all', 'All'], ['pending', 'Pending'], ['blocked', 'Blocked']];
    const wrap = h('div', { class: 'dmhome' });
    const row = h('div', { class: 'tabsr' });
    for (const [k, l] of tabs) row.append(h('button', { class: S.tab === k ? 'on' : '', text: l, onclick: () => { S.tab = k; renderMain(); } }));
    row.append(h('button', { class: 'btn pri sm', style: 'margin-left:auto', text: 'Add friend', onclick: () => window.PHS.addFriend() }));
    wrap.append(row);
    const want = { online: (f) => f.state === 'friends' && S.status[f.user.id] && S.status[f.user.id] !== 'offline', all: (f) => f.state === 'friends', pending: (f) => f.state === 'incoming' || f.state === 'outgoing', blocked: (f) => f.state === 'blocked' }[S.tab];
    const list = S.friends.filter(want);
    if (!list.length) wrap.append(h('div', { class: 'muted', text: S.tab === 'pending' ? 'No pending requests.' : S.tab === 'blocked' ? 'You have not blocked anyone.' : 'Nobody here yet. Add a friend by their username!' }));
    for (const f of list) {
      const act = h('div', { style: 'display:flex;gap:6px' });
      const fa = (action) => guard(async () => { await api('POST', '/api/friends', { user: f.user.id, action }); });
      if (f.state === 'friends') act.append(h('button', { class: 'btn sm', text: 'Message', onclick: () => messageUser(f.user.id) }), h('button', { class: 'btn sm', text: 'Remove', onclick: fa('remove') }));
      else if (f.state === 'incoming') act.append(h('button', { class: 'btn pri sm', text: 'Accept', onclick: fa('add') }), h('button', { class: 'btn sm', text: 'Ignore', onclick: fa('remove') }));
      else if (f.state === 'outgoing') act.append(h('button', { class: 'btn sm', text: 'Cancel', onclick: fa('remove') }));
      else act.append(h('button', { class: 'btn sm', text: 'Unblock', onclick: fa('unblock') }));
      wrap.append(h('div', { class: 'lrow' }, avatar(f.user, '', S.status[f.user.id] || 'offline'), h('div', { class: 'g' }, h('b', { text: f.user.display }), h('div', { class: 'muted', text: '@' + f.user.username + (f.state === 'incoming' ? ' sent you a request' : f.state === 'outgoing' ? ' request sent' : '') })), act));
    }
    return wrap;
  }
  async function messageUser(id, fav) {
    const r = await api('POST', '/api/dms', { user: id });
    if (!S.dms.some((c) => c.id === r.channel.id)) S.dms.unshift(r.channel);
    await openChannel(r.channel.id, fav ? { fav: true } : undefined);
  }

  // ---------- messages ----------
  function renderMessages(stick) {
    const box = $('#msgs');
    if (!box) return;
    hideTip(true);
    const list = S.msgs[S.cur.channel] || [];
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    box.textContent = '';
    const f = chanById(S.cur.channel);
    const sid = f && f.server ? f.server.id : null;
    if (S.more && S.more[S.cur.channel] === false || !list.length) box.append(h('div', { style: 'padding:18px 16px 4px' }, h('h3', { style: 'margin:0', text: f && f.server ? 'Welcome to #' + f.ch.name + '!' : 'This is the start of your conversation' }), h('div', { class: 'muted', text: 'Say something nice. Messages understand Keydown, like **bold**, *italic* and `code`!' })));
    let prev = null;
    for (const m of list) {
      const first = !prev || prev.author.id !== m.author.id || m.created - prev.created > 7 * 60000 || m.reply || prev.kind !== m.kind || new Date(prev.created).toDateString() !== new Date(m.created).toDateString();
      if (S.newFrom && m.id > S.newFrom && m.author.id !== S.me.id && !box.querySelector('.newdiv') && (!prev || prev.id <= S.newFrom)) box.append(h('div', { class: 'newdiv' }, h('span', { text: 'NEW' })));
      box.append(messageRow(m, first, sid));
      prev = m;
    }
    if (stick || near) {
      const pin = () => { if (!box._hold) box.scrollTop = box.scrollHeight; };
      pin(); requestAnimationFrame(() => { pin(); requestAnimationFrame(pin); });
      box._pinUntil = Date.now() + 900;
    }
  }
  function messageRow(m, first, sid) {
    if (m.kind === 'system') return h('div', { class: 'm sysm' }, '→ ', m.content);
    const mine = m.author.id === S.me.id;
    const mentionsMe = m.mentions.users.includes(S.me.id) || m.mentions.everyone || (sid && srv(sid) && m.mentions.roles.some((r) => srv(sid).my.role_ids.includes(r)));
    const wrap = h('div', { 'data-mid': m.id });
    if (m.reply) {
      const r = m.reply;
      wrap.append(h('div', { class: 'rep', onclick: () => jumpTo(r.id) }, ico('reply'), r.deleted ? h('i', { text: 'The original message was deleted' }) : [h('b', { text: r.author.display }), ' ', h('span', { text: plain(r.content) })]));
      wrap.className = 'rep-wrap';
    }
    const color = sid ? roleColor(sid, m.author.id) : '';
    const body = h('div', { class: 'body' });
    if (first) body.append(h('div', { class: 'hd' }, styleName(h('b', { text: nameOf(m.author, sid), onclick: (e) => window.PHS.profile(m.author.id, e.currentTarget, sid) }), sid ? topStyled(sid, m.author.id) : null, m.author.color), sid ? roleIconEl(topIcon(sid, m.author.id)) : null, tagEl(m.author.tag), m.author.bot ? h('span', { class: 'botTag', text: 'BOT' }) : null, h('time', { text: dateStr(m.created), title: new Date(m.created).toLocaleString() }), m.pinned ? h('span', { class: 'muted pinmark', title: 'Pinned' }, ico('pin')) : null));
    const tx = h('div', { class: 'tx' });
    if (S.edit === m.id) body.append(editBox(m));
    else {
      // an invite link is drawn as a card (server picture, name, a Join button); words around it stay as text
      const invCodes = [];
      const media = [];
      let shown = String(m.content || '').replace(/https?:\/\/[^\s]*\/invite\/([a-fA-F0-9]{8})\b/g, (all, c) => { if (!invCodes.includes(c.toLowerCase())) invCodes.push(c.toLowerCase()); return ''; });
      // stickers and GIFs travel as [sticker:ID] / [gif:ID] and are drawn as pictures
      shown = shown.replace(/\[(sticker|gif):(\d+)\]/g, (all, k, id) => { if (media.length < 4) media.push([k, Number(id)]); return ''; }).trim();
      if (m.poll && window.PHPoll) { /* the poll card already shows the question as its title */ }
      else if (shown || (!invCodes.length && !media.length)) {
        renderContent(tx, invCodes.length || media.length ? shown : m.content);
        if (m.edited) tx.append(h('span', { class: 'ed', text: ' (edited)' }));
        body.append(tx);
      }
      media.forEach(([k, id]) => body.append(h('img', { class: 'chat-' + k, src: blobUrl(id), alt: k, loading: 'lazy' })));
      invCodes.slice(0, 3).forEach((c) => body.append(inviteCard(c)));
    }
    if (m.files.length) {
      const fl = h('div', { class: 'files' });
      for (const f of m.files) {
        if (/^image\//.test(f.mime)) fl.append(h('img', { src: blobUrl(f.id), alt: f.name, loading: 'lazy', title: 'Click to open the picture viewer', onclick: () => (window.PHVW ? window.PHVW.open(f) : window.open(blobUrl(f.id), '_blank', 'noopener')) }));
        else if (/^audio\//.test(f.mime) && window.PHP) fl.append(window.PHP.audio(f));
        else if (/^video\//.test(f.mime) && window.PHP) fl.append(window.PHP.video(f));
        else if (radiiKind(f.name)) {
          const k = radiiKind(f.name);
          fl.append(h('div', { class: 'file radii-file' }, ico('clip'), h('span', { class: 'rf-name' }, h('b', { text: f.name }), h('span', { class: 'muted', text: k[1] + ' file · ' + fmtSize(f.size) })),
            /\.kd$/i.test(f.name) ? h('button', { class: 'btn sm', type: 'button', text: 'View', title: 'Read it here', onclick: () => window.PHS.kdViewer(f) }) : null,
            h('button', { class: 'btn sm rf-open', type: 'button', text: 'Open…', onclick: () => window.PHS.radiiOpen(f) }),
            h('a', { class: 'btn sm', href: blobUrl(f.id), download: f.name, text: 'Download' })));
        } else if (window.PHVW && window.PHVW.isText(f)) fl.append(h('div', { class: 'file' }, ico('clip'), h('span', { class: 'rf-name' }, h('b', { text: f.name }), h('span', { class: 'muted', text: fmtSize(f.size) })), h('button', { class: 'btn sm', type: 'button', text: 'View', onclick: () => window.PHVW.open(f) }), h('a', { class: 'btn sm', href: blobUrl(f.id), download: f.name, text: 'Download' })));
        else fl.append(h('a', { class: 'file', href: blobUrl(f.id), download: f.name }, ico('clip'), h('span', { text: f.name }), h('span', { class: 'muted', text: ' ' + fmtSize(f.size) })));
      }
      body.append(fl);
    }
    if (m.poll) body.append(pollCard(m));
    const thr = (S.cur.server && (srv(S.cur.server) || { channels: [] }).channels.find((c) => c.starter_id === m.id)) || null;
    if (thr) body.append(h('button', { class: 'threadchip', onclick: () => openChannel(thr.id) }, ico('forum'), h('b', { text: thr.name }), h('span', { class: 'muted', text: 'Open thread' })));
    if (m.reactions.length) {
      const rx = h('div', { class: 'rx' });
      for (const r of m.reactions) rx.append(h('button', { class: r.me ? 'me' : '', 'data-emoji': r.emoji, 'aria-label': (r.users && r.users.length ? r.users.map((u) => u.display).join(', ') + (r.count > r.users.length ? ' and ' + (r.count - r.users.length) + ' more' : '') : r.count + ' reacted') + '. Click to ' + (r.me ? 'take your reaction back' : 'add yours'), onclick: guard(() => react(m, r.emoji, !r.me)), onpointerenter: (e) => e.pointerType === 'mouse' && reactionTip(e.currentTarget, m, r), onpointerleave: hideTip, onfocus: (e) => reactionTip(e.currentTarget, m, r), onblur: hideTip }, emojiNode(r.emoji), h('span', { text: r.count })));
      body.append(rx);
    }
    const tools = h('div', { class: 'tools' }, ib('smile', 'Add reaction', (e) => window.PHS.picker(e.currentTarget, (em) => react(m, em, true).catch((x) => toast(x.message, true)))), ib('reply', 'Reply', () => setReply(m)), m.author.id !== S.me.id && m.kind !== 'system' ? ib('r_flag', 'Report message', () => window.PHM && window.PHM.report('message', m.id, { dm: !sid, server_id: sid })) : null);
    const f = chanById(m.channel_id);
    const st = f && f.server;
    if (st && !thr && f.ch.type !== 'thread' && f.ch.type !== 'voice' && m.kind !== 'system') tools.append(ib('forum', 'Create thread', () => window.PHS.threadDialog(m)));
    tools.append(ib('star', 'Add to Favorites', (e) => window.PHF && window.PHF.pick(e, 'message', m.id)));
    if (mine || hasSM(1024)) tools.append(ib('edit', !mine ? 'Edit (site power)' : 'Edit', () => { S.edit = m.id; renderMessages(); const t = $('#editarea'); if (t) t.focus(); }));
    if (!st || myPerm(st, P.MANAGE_MESSAGES)) tools.append(ib('pin', m.pinned ? 'Unpin' : 'Pin', guard(() => api(m.pinned ? 'DELETE' : 'PUT', '/api/messages/' + m.id + '/pin'))));
    if (mine || (st && myPerm(st, P.MANAGE_MESSAGES))) tools.append(ib('trash', 'Delete (hold Shift to skip the question)', (e) => deleteMessage(m, e)));
    const fresh = !S.seenMsg.has(m.id);
    S.seenMsg.add(m.id);
    const justSent = S.sentFx.delete(m.id);   // the server just confirmed this one: it plays the "sent" animation instead of the pop-in
    const editAge = m._editFx ? Date.now() - m._editFx : 1e9;   // the glow carries on from where it was if the chat is redrawn meanwhile
    const row = h('div', { class: 'm' + (editAge < 1300 ? ' edit-pop' : '') + (first ? ' first' : '') + (mentionsMe && !mine ? ' me-ment' : '') + (m.pending ? ' sending' + (fresh ? ' pop-send' : '') : '') + (justSent ? ' sent' : '') + (!m.pending && !justSent && fresh && S.seenReady ? ' pop-in' : '') }, first ? avatar(m.author, '') : h('div', { class: 'gut', text: timeStr(m.created) }), body, tools);
    if (editAge < 1300) row.style.setProperty('--ef', -editAge + 'ms');
    if (m.splash) {
      const [se, sc] = m.splash.split(':');
      row.classList.add('sp', 'sp-' + se);
      row.style.setProperty('--sp', colorOf(sc));
      row.prepend(spFx(se));
      if (fresh && (m.pending || (S.seenReady && !mine))) {
        row.classList.add('sp-in');
        sfx('splash');
        requestAnimationFrame(() => splashBurst(row, colorOf(sc), se));
      }
    }
    row.addEventListener('click', (e) => {
      if (!matchMedia('(hover: none)').matches || m.pending) return;
      if (e.target.closest('a, button, img, video, audio, input, textarea, .rx, .men, .men-link, .file, .mp, .tools')) return;
      const was = row.classList.contains('tools-open');
      document.querySelectorAll('.m.tools-open').forEach((x) => x.classList.remove('tools-open'));
      if (!was) row.classList.add('tools-open');
    });
    row.addEventListener('contextmenu', (e) => {
      if (e.target.closest('a,img,input,textarea')) return;
      e.preventDefault();
      menu([
        { label: 'Reply', run: () => setReply(m) },
        m.author.id !== S.me.id && m.kind !== 'system' ? { label: 'Report message', red: true, run: () => window.PHM && window.PHM.report('message', m.id, { dm: !sid, server_id: sid }) } : null,
        { label: 'Copy text', run: () => navigator.clipboard.writeText(m.content).then(() => toast('Copied!')) },
        { label: 'Copy message link', run: () => navigator.clipboard.writeText(location.origin + '/#/m/' + m.channel_id + '/' + m.id).then(() => toast('Link copied!')) },
        { label: 'Add to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, 'message', m.id) },
        st && !thr && f.ch.type !== 'thread' ? { label: 'Create thread', run: () => window.PHS.threadDialog(m) } : null,
        mine ? { label: 'Edit message', run: () => { S.edit = m.id; renderMessages(); } } : null,
        !st || myPerm(st, P.MANAGE_MESSAGES) ? { label: m.pinned ? 'Unpin message' : 'Pin message', run: guard(() => api(m.pinned ? 'DELETE' : 'PUT', '/api/messages/' + m.id + '/pin')) } : null,
        mine || (st && myPerm(st, P.MANAGE_MESSAGES)) ? '-' : null,
        mine || (st && myPerm(st, P.MANAGE_MESSAGES)) ? { label: 'Delete message', red: true, run: () => deleteMessage(m, null) } : null,
      ], null, { x: e.clientX, y: e.clientY });
    });
    if (m.pending) {
      // not on the server yet: no tools or menu, and a "sending" marker next to the name
      tools.remove();
      row.addEventListener('contextmenu', (e) => e.preventDefault());
      const t = row.querySelector('time');
      if (t) t.replaceWith(h('span', { class: 'sendtag', text: 'Sending' }, h('i'), h('i'), h('i')));
      else body.append(h('span', { class: 'sendtag', text: 'Sending' }, h('i'), h('i'), h('i')));
    }
    wrap.append(row);
    return wrap;
  }
  function jumpTo(id) {
    const el = document.querySelector('[data-mid="' + id + '"]');
    if (!el) return toast('That message is further back. Scroll up to load more!');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const row = el.querySelector('.m');
    if (row) { row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1800); }
  }
  function pollCard(m) {
    if (window.PHPoll) return window.PHPoll.card(m, renderMessages);
    const p = m.poll;
    const ended = p.ends && p.ends < Date.now();
    const card = h('div', { class: 'poll' }, h('div', { class: 'pq', text: p.question }), h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:6px', text: (p.multi ? 'Select one or more' : 'Select one') + (ended ? ' · Poll ended' : p.ends ? ' · Ends ' + dateStr(p.ends) : '') }));
    for (const o of p.options) {
      const pct = p.total ? Math.round((o.count / p.total) * 100) : 0;
      card.append(h('button', { class: 'popt' + (o.me ? ' me' : ''), disabled: ended, onclick: guard(() => api('PUT', '/api/polls/' + m.id + '/vote', { idx: o.idx }).then((r) => { m.poll = r.message.poll; renderMessages(); })) }, h('i', { class: 'pbar', style: 'width:' + pct + '%' }), h('span', { class: 'plabel' }, o.me ? ico('check') : null, o.label), h('span', { class: 'pn', text: o.count + ' · ' + pct + '%' })));
    }
    card.append(h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px', text: p.total + ' vote' + (p.total === 1 ? '' : 's') }));
    return card;
  }
  const plain = (t) => t.replace(/\s+/g, ' ').replace(/<@&(\d+)>/g, '@role').replace(/<@(\d+)>/g, (x, id) => '@' + ((((S.members[S.cur.server] || []).find((m) => m.id === Number(id))) || {}).display || 'user')).replace(/<:([a-zA-Z0-9_]+):\d+>/g, ':$1:');
  const fmtSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B');
  function editBox(m) {
    const ta = h('textarea', { id: 'editarea', rows: 2, maxlength: 20000 });
    ta.value = m.content;
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(Math.max(80, ta.scrollHeight), Math.round(innerHeight * 0.45)) + 'px'; };
    // saving does not wait for the server: the message changes on screen at once (with the edit animation and sound), and it only goes back if the server says no
    const save = () => {
      const text = ta.value.trim();
      if (text === m.content) { S.edit = null; return renderMessages(); }
      if (!text) return toast('A message cannot be empty: delete it instead!', true);
      const prev = { content: m.content, edited: m.edited };
      m.content = text;
      m.edited = Date.now();
      m._editFx = Date.now();
      S.edit = null;
      renderMessages();
      sfx('edit');
      api('PATCH', '/api/messages/' + m.id, { content: text }).catch((e) => { m.content = prev.content; m.edited = prev.edited; renderMessages(); toast(e.message || 'That edit could not be saved!', true); });
    };
    const cancel = () => { S.edit = null; renderMessages(); };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); }
      if (e.key === 'Escape') { S.edit = null; renderMessages(); }
    });
    // the box is ready to type in as soon as it opens (every way of starting an edit, including the right-click menu)
    setTimeout(() => { if (ta.isConnected) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); grow(); } }, 0);
    return h('div', {}, ta, h('div', { style: 'display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap' }, h('button', { class: 'btn pri sm', type: 'button', text: 'Save', onclick: save }), h('button', { class: 'btn sm', type: 'button', text: 'Cancel', onclick: cancel }), h('span', { class: 'muted ed-hint', style: 'font-size:12px', text: 'Enter to save, Shift+Enter for a new line, Esc to cancel' })));
  }
  function emojiNode(e, big) {
    const c = /^c:(\d+)$/.exec(e);
    if (c) {
      const em = emojiById(Number(c[1]));
      return em ? h('img', { class: 'emo' + (big ? ' big' : ''), src: blobUrl(em.blob_id), alt: ':' + em.name + ':', title: ':' + em.name + ':' }) : h('span', { text: '❔' });
    }
    return h('span', { text: e });
  }
  // ---------- the reaction tooltip: shows at once, pops in, and lists who reacted ----------
  let tipEl = null, tipOff = 0;
  function hideTip(now) {
    if (!tipEl) return;
    const el = tipEl;
    tipEl = null;
    clearTimeout(tipOff);
    if (now === true) { el.remove(); return; }
    el.classList.add('out');
    setTimeout(() => el.remove(), 130);
  }
  function reactionTip(anchor, m, r) {
    hideTip(true);
    const users = (r.users || []).slice().sort((a, b) => (b.id === S.me.id) - (a.id === S.me.id));
    const emoName = /^c:(\d+)$/.test(r.emoji) ? ((emojiById(Number(r.emoji.slice(2))) || {}).name || 'emoji') : '';
    const rows = users.map((u, i) => h('div', { class: 'rtip-row', style: '--i:' + i }, avatar(u, 'sm'), h('span', { class: 'rtip-name', style: u.color && /^#[0-9a-f]{6}$/i.test(u.color) ? 'color:' + u.color : '', text: u.display + (u.id === S.me.id ? ' (you)' : '') })));
    const more = r.count - users.length;
    const tip = h('div', { class: 'rtip', role: 'tooltip' },
      h('div', { class: 'rtip-head' }, h('span', { class: 'rtip-emo' }, emojiNode(r.emoji)), h('span', { class: 'rtip-title' }, h('b', { text: r.count + (r.count === 1 ? ' reaction' : ' reactions') }), emoName ? h('small', { text: ':' + emoName + ':' }) : null)),
      rows.length ? h('div', { class: 'rtip-list' }, ...rows) : h('div', { class: 'rtip-none muted', text: 'Loading who reacted…' }),
      more > 0 && rows.length ? h('div', { class: 'rtip-more', text: '+' + more + ' more' }) : null,
      h('i', { class: 'rtip-arrow' }));
    document.body.append(tip);
    tipEl = tip;
    // above the reaction (or below when there is no room), the arrow points at its middle
    const a = anchor.getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
    let x = a.left + a.width / 2 - w / 2;
    x = Math.max(8, Math.min(innerWidth - w - 8, x));
    const above = a.top - hh - 10 > 8;
    tip.style.left = x + 'px';
    tip.style.top = (above ? a.top - hh - 10 : a.bottom + 10) + 'px';
    tip.classList.add(above ? 'up' : 'down');
    tip.style.setProperty('--ax', a.left + a.width / 2 - x + 'px');
    tip.style.transformOrigin = (a.left + a.width / 2 - x) + 'px ' + (above ? '100%' : '0');
    // a message we only know a few reactors of (older data): ask the server for the full list
    if (!rows.length && r.count) {
      api('GET', '/api/messages/' + m.id + '/reactions/' + encodeURIComponent(r.emoji)).then((res) => { r.users = res.users.slice(0, 10); if (tipEl === tip) reactionTip(anchor, m, r); }).catch(() => {});
    }
    const gone = () => { if (!anchor.isConnected) hideTip(true); else tipOff = setTimeout(gone, 400); };
    tipOff = setTimeout(gone, 400);
  }
  async function react(m, emoji, on) {
    await api(on ? 'PUT' : 'DELETE', '/api/messages/' + m.id + '/reactions/' + encodeURIComponent(emoji));
  }
  // Keydown text, then people, roles, @everyone and custom emojis turned into little chips and pictures
  // Reply (and cancelling a reply) rebuilds the chat box, which scrolled to the newest message: it would look like you replied to the last message. Keep the place you were reading instead.
  function setReply(m) {
    const old = $('#msgs');
    const top = old ? old.scrollTop : 0;
    S.reply = m;
    renderMain();
    const nb = $('#msgs');
    if (nb) { nb._hold = true; nb._pinUntil = 0; nb.scrollTop = top; setTimeout(() => { nb._hold = false; }, 400); }
    const c = $('#cin');
    if (c) c.focus({ preventScroll: true });
  }
  // ---------- invite cards ----------
  S.invCache = S.invCache || {};
  function inviteCard(code) {
    const card = h('div', { class: 'invc' });
    const draw = (info) => {
      card.textContent = '';
      if (!info) { card.append(h('div', { class: 'invc-ic' }, ico('users')), h('div', { class: 'invc-tx' }, h('b', { text: 'Invite' }), h('div', { class: 'muted', text: 'This invite has expired or is not valid anymore.' }))); return; }
      const mine = srv(info.id);
      card.append(h('div', { class: 'invc-ic', style: info.color ? 'background:' + info.color : '' }, info.icon ? h('img', { src: blobUrl(info.icon), alt: '' }) : h('span', { text: info.name.slice(0, 2).toUpperCase() })),
        h('div', { class: 'invc-tx' }, h('small', { text: 'You are invited to join a server' }), h('b', { text: info.name }), h('div', { class: 'muted', text: info.members + ' member' + (info.members === 1 ? '' : 's') + (info.description ? ' · ' + info.description.slice(0, 60) : '') })),
        mine ? h('button', { class: 'btn sm', text: 'Open', onclick: () => openServer(mine.id) }) : h('button', { class: 'btn pri sm', text: 'Join', onclick: guard(async () => { await joinInvite(code); }) }));
    };
    card.append(h('div', { class: 'muted', style: 'padding:12px', text: 'Loading invite...' }));
    const have = S.invCache[code];
    if (have !== undefined) draw(have);
    else api('GET', '/api/invites/' + code).then((r) => { S.invCache[code] = r.server; draw(r.server); }).catch(() => { S.invCache[code] = null; draw(null); });
    return card;
  }
  async function renderContent(el, text) {
    el.textContent = text;
    el.dataset.raw = text;
    if (!window.KdLite) return;
    const only = /^(\s*<:[a-zA-Z0-9_]{2,32}:\d+>\s*)+$/.test(text);
    try {
      const out = await window.KdLite.render(text);
      if (el.dataset.raw !== text) return;
      decorate(out, only);
      const edTag = el.querySelector(':scope > .ed');   // the "(edited)" mark is added before the words finish drawing: keep it
      el.textContent = '';
      el.append(out);
      if (edTag) el.append(edTag);
      if (el.isConnected) { const box = $('#msgs'); if (box && box.dataset.stick) box.scrollTop = box.scrollHeight; }
    } catch (e) {
      decorateText(el, only);
    }
  }
  // a pasted web address becomes a link (a new tab; never inside code or another link)
  const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;
  function linkify(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) {
      if (n.parentElement && n.parentElement.closest('a,code,pre,button')) continue;
      const s = n.nodeValue;
      URL_RE.lastIndex = 0;
      if (!URL_RE.test(s)) continue;
      URL_RE.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m;
      while ((m = URL_RE.exec(s))) {
        let u = m[0];
        const tail = /[.,;:!?)\]]+$/.exec(u);   // sentence punctuation after the address is not part of it
        if (tail) u = u.slice(0, u.length - tail[0].length);
        if (u.length < 9) continue;
        frag.append(s.slice(last, m.index));
        frag.append(h('a', { href: u, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'autolink', text: u }));
        last = m.index + u.length;
        URL_RE.lastIndex = last;
      }
      frag.append(s.slice(last));
      n.replaceWith(frag);
    }
  }
  function decorate(root, big) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) {
      if (n.parentElement && n.parentElement.closest('code,pre')) continue;
      swap(n, big);
    }
    linkify(root);
    embedMedia(root);
  }
  // pictures and clips from KLIPY, GIPHY and Tenor are shown under the message (through Phosphor's own server, see /api/embed)
  const EMBED_URL = /^https:\/\/(?:[a-z0-9-]+\.)*(?:klipy\.com|giphy\.com|tenor\.com)\/[^\s]*\.(gif|webp|png|jpe?g|mp4|webm)(?:\?[^\s]*)?$/i;
  function embedMedia(root) {
    if (root.querySelector(':scope > .embed-gif')) return;
    let n = 0;
    for (const a of root.querySelectorAll('a[href]')) {
      if (n >= 3 || !EMBED_URL.test(a.href)) continue;
      n++;
      const ext = EMBED_URL.exec(a.href)[1].toLowerCase();
      const src = '/api/embed?u=' + encodeURIComponent(a.href);
      const box = h('div', { class: 'embed-gif' });
      if (ext === 'mp4' || ext === 'webm') box.append(h('video', { src, autoplay: '', loop: '', muted: '', playsinline: '', preload: 'metadata', 'aria-label': 'Clip' }));
      else box.append(h('img', { src, alt: 'Picture', loading: 'lazy', onerror: (e) => e.target.closest('.embed-gif').remove() }));
      const v = box.querySelector('video');
      if (v) { v.muted = true; v.onerror = () => box.remove(); }
      root.append(box);
    }
  }
  // ---------- mentions and custom emojis in profile text (a bio, a status) ----------
  // typed as :name: and @username, kept as <:name:id> and <@id> (the same as in messages), drawn as emojis and mention chips
  const knownUser = (id) => {
    if (S.me && S.me.id === id) return S.me;
    for (const list of Object.values(S.members)) { const m = list.find((x) => x.id === id); if (m) return m; }
    for (const f of S.friends) if (f.user.id === id) return f.user;
    for (const c of S.dms) for (const m of c.members || []) if (m.id === id) return m;
    return null;
  };
  const knownByName = (name) => {
    const lc = name.toLowerCase();
    if (S.me && S.me.username.toLowerCase() === lc) return S.me;
    for (const list of Object.values(S.members)) { const m = list.find((x) => x.username.toLowerCase() === lc); if (m) return m; }
    for (const f of S.friends) if (f.user.username.toLowerCase() === lc) return f.user;
    for (const c of S.dms) for (const m of c.members || []) if (m.username && m.username.toLowerCase() === lc) return m;
    return null;
  };
  // Keydown in short profile text: statuses, bios and names are drawn with the same safe Keydown engine as messages
  const KD_HINT = /[#*_~`\[{=+!%^|$@\\]/;
  function unwrapInline(out) {
    const kids = [...out.childNodes]; const blocks = kids.filter((n) => n.nodeType === 1 && /^(P|DIV)$/.test(n.tagName));
    if (blocks.length === 1 && kids.length === 1) return [...blocks[0].childNodes];
    return kids.length ? kids : [document.createTextNode(out.textContent)];
  }
  function kdInline(el, text) {
    const t = text == null ? (el.dataset.rawn || el.textContent) : String(text);
    if (!window.KdLite || !t || t.length > 600 || !KD_HINT.test(t) || /^\s*(<:[a-zA-Z0-9_]{2,32}:\d+>\s*)+$/.test(t)) return;
    el.dataset.rawn = t;
    window.KdLite.render(t).then((out) => { if (el.dataset.rawn !== t || !el.isConnected && !el.dataset.kdn) { /* still fine to fill detached elements */ } if (el.dataset.rawn !== t) return; decorate(out, false); el.textContent = ''; el.append(...unwrapInline(out)); el.dataset.kdn = '1'; }).catch(() => {});
  }
  function richText(text, block) {
    const span = h('span', { class: 'rich' });
    span.textContent = String(text || '');
    decorate(span, false);
    if (block) { if (window.KdLite && KD_HINT.test(span.textContent)) renderContent(span, String(text || '')); } else kdInline(span, String(text || ''));
    return span;
  }
  // names in messages, the member list and profile cards: Keydown works there too
  function kdNames(root) {
    (root || document).querySelectorAll('.hd > b, .mtx .nm, .pop.prof h3, .vp .nm, .rep b').forEach((el) => { if (el.dataset.kdn || el.dataset.rawn) return; kdInline(el); });
  }
  let kdnQueued = false;
  new MutationObserver(() => { if (kdnQueued) return; kdnQueued = true; setTimeout(() => { kdnQueued = false; kdNames(); }, 120); }).observe(document.body, { childList: true, subtree: true });
  function profileToTokens(text) {
    return String(text || '')
      .replace(/(^|[^<\w]):([a-zA-Z0-9_+-]{2,32}):/g, (m0, pre, name) => {
        const e = S.emojis.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (e) return pre + '<:' + e.name + ':' + e.id + '>';
        const u = (window.PH_EMOJI_NAMES || {})[name.toLowerCase()];
        return u ? pre + u : m0;
      })
      .replace(/(^|[^<\w@])@([a-zA-Z0-9_.-]{2,32})\b/g, (m0, pre, name) => { const u = knownByName(name); return u ? pre + '<@' + u.id + '>' : m0; });
  }
  function tokensToText(text) {
    return String(text || '').replace(/<:([a-zA-Z0-9_]{2,32}):\d+>/g, ':$1:').replace(/<@(\d+)>/g, (m0, id) => { const u = knownUser(Number(id)); return u ? '@' + u.username : m0; });
  }
  function decorateText(el, big) {
    if (el.firstChild && el.firstChild.nodeType === 3) swap(el.firstChild, big);
    linkify(el);
  }
  const TOKEN = /<@(\d+)>|<@&(\d+)>|<:([a-zA-Z0-9_]{2,32}):(\d+)>|(^|\s)@(everyone|here)\b/g;
  function swap(node, big) {
    const s = node.nodeValue;
    // inside Keydown formatting (a chip, bold, a link, a heading ...) a mention is not a chip: it is a plain link that takes the color of the words around it
    const pe = node.parentElement;
    const fmt = !!pe && !['DIV', 'P', 'LI', 'TD', 'TH'].includes(pe.tagName) && !pe.classList.contains('kd-out');
    const inLink = fmt && !!pe.closest('a');   // a link cannot hold another link
    TOKEN.lastIndex = 0;
    if (!TOKEN.test(s)) return;
    TOKEN.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    while ((m = TOKEN.exec(s))) {
      frag.append(s.slice(last, m.index));
      if (m[1]) {
        const id = Number(m[1]);
        const sid = S.cur.server;
        const mem = (S.members[sid] || []).find((x) => x.id === id);
        const name = id === S.me.id ? S.me.display : mem ? mem.nick || mem.display : (knownUser(id) || { display: 'user' }).display;
        if (fmt) frag.append(h(inLink ? 'span' : 'a', inLink ? { class: 'men-link', text: '@' + name } : { class: 'men-link', href: '#', text: '@' + name, onclick: (e) => { e.preventDefault(); window.PHS.profile(id, e.currentTarget, sid); } }));
        else {
          // the chip takes the look of the person's top role (color, gradient, glow ...)
          const top = topStyled(sid, id);
          const inner = styleName(h('span', { class: 'mn', text: '@' + name }), top);
          const chip = h('span', { class: 'men', onclick: (e) => window.PHS.profile(id, e.currentTarget, sid) }, inner);
          const col = top ? (top.style && top.style.c1) || top.color : '';
          if (col) chip.style.setProperty('--mc', col);
          frag.append(chip);
        }
      } else if (m[2]) {
        const role = (curServer() || { roles: [] }).roles.find((r) => r.id === Number(m[2]));
        if (fmt) frag.append(h(inLink ? 'span' : 'a', inLink ? { class: 'men-link', text: '@' + (role ? role.name : 'role') } : { class: 'men-link', href: '#', text: '@' + (role ? role.name : 'role'), onclick: (e) => e.preventDefault() }));
        else {
          const chip = h('span', { class: 'men' }, styleName(h('span', { class: 'mn', text: '@' + (role ? role.name : 'role') }), role));
          const col = role ? (role.style && role.style.c1) || role.color : '';
          if (col) chip.style.setProperty('--mc', col);
          frag.append(chip);
        }
      } else if (m[3]) {
        const em = emojiById(Number(m[4]));
        frag.append(em ? h('img', { class: 'emo' + (big ? ' big' : ''), src: blobUrl(em.blob_id), alt: ':' + m[3] + ':', title: ':' + m[3] + ':' }) : ':' + m[3] + ':');
      } else {
        frag.append(m[5], h('span', { class: fmt ? 'men-link' : 'men' }, fmt ? '@' + m[6] : h('span', { class: 'mn', text: '@' + m[6] })));
      }
      last = m.index + m[0].length;
    }
    frag.append(s.slice(last));
    if (fmt) {
      // one wrapper keeps the spaces next to the link (chips lay their children out as flex items, which trim edge spaces)
      const w = document.createElement('span');
      w.append(frag);
      node.replaceWith(w);
    } else node.replaceWith(frag);
  }
  function renderTyping() {
    const el = $('#typing');
    if (!el) return;
    const t = S.typing[S.cur.channel] || {};
    const now = Date.now();
    const names = Object.entries(t).filter(([id, v]) => v.until > now && Number(id) !== S.me.id).map(([, v]) => v.name);
    el.textContent = !names.length ? '' : names.length === 1 ? names[0] + ' is typing…' : names.length === 2 ? names.join(' and ') + ' are typing…' : 'Several people are typing…';
  }

  // ---------- slash commands ----------
  const COMMANDS = [['me', 'Say something in italics', '/me waves'], ['shrug', 'Add a shrug', '/shrug maybe'], ['tableflip', 'Flip a table', '/tableflip'], ['unflip', 'Put the table back', '/unflip'], ['poll', 'Start a poll', '/poll Pizza or pasta? | Pizza | Pasta'], ['nick', 'Change your nickname here', '/nick New Name'], ['status', 'Set your status text', '/status Out for lunch'], ['help', 'List the commands', '/help']];
  async function slash(text, ch, server) {
    const m = /^\/(\w+)\s*([\s\S]*)$/.exec(text);
    if (!m) return false;
    const cmd = m[1].toLowerCase();
    const rest = m[2].trim();
    if (cmd === 'me') return rest ? '*' + rest + '*' : true;
    if (cmd === 'shrug') return (rest ? rest + ' ' : '') + '¯\\\\_(ツ)_/¯';
    if (cmd === 'tableflip') return (rest ? rest + ' ' : '') + '(╯°□°)╯︵ ┻━┻';
    if (cmd === 'unflip') return (rest ? rest + ' ' : '') + '┬─┬ ノ( ゜-゜ノ)';
    if (cmd === 'help') { toast(COMMANDS.map((c) => '/' + c[0]).join('  ')); return true; }
    if (cmd === 'status') {
      // /status 30m Busy   (m, h, d or w; "never" keeps it) - without a time a status clears after 1 hour
      let txt = rest, mins = 60; const dm = /^(\d+)\s*(m|h|d|w)\s+(.*)$/i.exec(rest), nv = /^(never|forever)\s+(.*)$/i.exec(rest);
      if (dm) { mins = Number(dm[1]) * { m: 1, h: 60, d: 1440, w: 10080 }[dm[2].toLowerCase()]; txt = dm[3]; } else if (nv) { mins = 0; txt = nv[2]; }
      const r = await api('PATCH', '/api/me', { status_text: profileToTokens(txt), status_for: mins }); Object.assign(S.me, r.me); renderSide();
      toast(txt.trim() ? 'Status updated' + (mins ? ' (clears in ' + (mins >= 1440 ? Math.round(mins / 1440) + ' day' + (mins >= 2880 ? 's' : '') : mins >= 60 ? Math.round(mins / 60) + ' hour' + (mins >= 120 ? 's' : '') : mins + ' minutes') + ')' : ' (stays until you change it)') + '!' : 'Status cleared!'); return true; }
    if (cmd === 'nick') {
      if (!server) throw new Error('Nicknames belong to servers!');
      await api('PATCH', '/api/servers/' + server.id + '/members/' + S.me.id, { nick: rest });
      toast(rest ? 'Nickname changed!' : 'Nickname cleared!');
      return true;
    }
    if (cmd === 'poll') {
      const parts = rest.split('|').map((x) => x.trim()).filter(Boolean);
      if (parts.length < 3) throw new Error('Try: /poll Question | Answer one | Answer two');
      await api('POST', '/api/channels/' + ch.id + '/polls', { question: parts[0], options: parts.slice(1) });
      return true;
    }
    return false;
  }
  // ---------- the message box ----------
  let lastTyping = 0;
  function composer(ch, server, dmTitle) {
    const wrap = h('div', { class: 'comp' });
    const canSend = !server || (myPerm(server, P.SEND) && !(ch.type === 'announcement' && !myPerm(server, P.MANAGE_MESSAGES)) && !(ch.locked && !myPerm(server, P.MANAGE_MESSAGES)));
    if (S.reply) wrap.append(h('div', { class: 'rbar' }, h('span', { text: 'Replying to ' + S.reply.author.display + ': ' + S.reply.content.slice(0, 80) }), ib('x', 'Cancel reply', () => setReply(null))));
    if (!canSend) {
      wrap.append(h('div', { class: 'cbox', style: 'padding:12px;color:var(--dim)', text: ch.locked ? 'This channel is locked: only moderators can write in it right now.' : 'You do not have permission to send messages in this channel.' }));
      return wrap;
    }
    const pend = h('div', { class: 'pend' });
    const drawPend = () => {
      pend.textContent = '';
      if (S.splash) pend.append(h('span', { class: 'chip sp-chip' }, ico('r_splash'), spName(S.splash.e) + ' · ' + (S.splash.c[0] === '#' ? 'custom color' : S.splash.c), h('button', { class: 'ib', style: 'width:20px;height:20px', title: 'Remove the splash', onclick: () => { S.splash = null; drawPend(); } }, ico('x'))));
      for (const f of S.files) pend.append(h('span', { class: 'chip' }, f.name, f.local && window.PHE && window.PHE.canEdit(f.local) ? h('button', { class: 'ib', style: 'width:20px;height:20px', title: window.PHE.what(f.local) + ' before sending', 'aria-label': window.PHE.what(f.local), onclick: async () => { const nf = await window.PHE.edit(f.local); if (nf && nf !== f.local) replaceFile(f, nf); } }, ico(/^audio\//.test(f.local.type) ? 'r_cut' : 'r_crop')) : null, h('button', { class: 'ib', style: 'width:20px;height:20px', title: 'Remove', onclick: () => { S.files = S.files.filter((x) => x !== f); drawPend(); } }, ico('x'))));
    };
    S.drawPend = drawPend;
    drawPend();
    // More actions: share a file, make a poll, add a splash effect
    const plusBtn = ib('more', 'More: share a file, poll, splash effect', (e) => menu([
      { icon: 'clip', label: 'Share a file', run: () => up.click() },
      { icon: 'list', label: 'Create a poll', run: () => window.PHS.pollDialog(ch) },
      !server || myPerm(server, P.SPLASH) ? { icon: 'r_splash', label: 'Splash effects', run: () => splashPicker(plusBtn) } : null,
      hasSM(512) ? { icon: 'user', label: S.sendAs ? 'Sending as @' + S.sendAs + ' (change)' : 'Send as someone else (site power)', run: () => sendAsDialog(ch) } : null,
    ], e.currentTarget, (() => { const r = e.currentTarget.getBoundingClientRect(); return { x: r.left, y: r.top }; })()));
    plusBtn.classList.add('plus-btn');
    const ta = h('textarea', { id: 'cin', rows: 1, maxlength: 20000, placeholder: (server ? 'Message #' + ch.name : 'Message @' + dmTitle) + (hasSM(512) && S.sendAs ? ' (as @' + S.sendAs + ')' : ''), 'aria-label': 'Message' });
    ta.value = '';
    // syntax highlighting: a colored copy of the text sits behind the (see-through) box; it is repainted on every change, including ones made by code (emoji, autocomplete)
    const hl = h('div', { class: 'cin-hl', 'aria-hidden': 'true' });
    const cinWrap = h('div', { class: 'cin-wrap' }, hl, ta);
    let painted = null;
    let seen = false;
    let hlEmoji = null;   // set below: draws :custom: emojis as pictures inside the message box
    // a custom emoji is ONE character in the box (a private-use letter that the box draws as a picture), so it moves, selects and deletes like one character;
    // sending, drafts and copying turn it back into <:name:number>
    const pu = { byId: {}, tok: {}, n: 0 };
    const puChar = (c) => {
      if (pu.byId[c.id]) return pu.byId[c.id];
      const ch = String.fromCharCode(0xE000 + (pu.n++ % 6000));
      pu.byId[c.id] = ch; pu.tok[ch] = '<:' + c.name + ':' + c.id + '>';
      return ch;
    };
    const puOut = (t) => t.replace(/[\uE000-\uF7FF]/g, (ch) => pu.tok[ch] || '');
    const puIn = (t) => t.replace(/<:([a-zA-Z0-9_+-]{2,32}):(\d+)>/g, (m0, name, id) => { const e = emojiById(Number(id)); return e ? puChar(e) : m0; });
    const realText = () => puOut(ta.value);
    ta.value = puIn((S.drafts && S.drafts[ch.id]) || '');
    const paint = () => {
      if (!window.PHHL) return;
      if (ta.value !== painted) {
        painted = ta.value;
        const html = window.PHHL.html(painted);
        hl.innerHTML = hlEmoji ? hlEmoji(html) : html;
      }
      const cs = getComputedStyle(ta);
      hl.style.font = cs.font;
      hl.style.letterSpacing = cs.letterSpacing;
      hl.style.padding = cs.padding;
      hl.style.paddingRight = parseFloat(cs.paddingRight) + (ta.offsetWidth - ta.clientWidth) + 'px';
      hl.scrollTop = ta.scrollTop;
    };
    const copyReal = (e) => { const t = ta.value.slice(ta.selectionStart, ta.selectionEnd); if (/[\uE000-\uF7FF]/.test(t) && e.clipboardData) { e.clipboardData.setData('text/plain', puOut(t)); e.preventDefault(); if (e.type === 'cut') { ta.setRangeText('', ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } } };
    ta.addEventListener('copy', copyReal); ta.addEventListener('cut', copyReal);
    ta.addEventListener('paste', (e) => { const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (t && /<:[a-zA-Z0-9_+-]{2,32}:\d+>/.test(t)) { e.preventDefault(); ta.setRangeText(puIn(t), ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } });
    ta.addEventListener('input', paint);
    ta.addEventListener('scroll', () => { hl.scrollTop = ta.scrollTop; });
    const paintTimer = setInterval(() => {
      if (ta.isConnected) { seen = true; paint(); } else if (seen) clearInterval(paintTimer);
    }, 120);
    const sendBtn = ib('r_plane', 'Send', () => send());
    sendBtn.classList.add('send-btn');
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(Math.max(200, Math.round(innerHeight * 0.5)), ta.scrollHeight) + 'px'; };
    const send = guard(async () => {
      let text = realText().trim();
      if (!text && !S.files.length) return;
      text = expandEmoji(text);
      if (text.startsWith('/')) {
        const done = await slash(text, ch, server);
        if (done === true) { ta.value = ''; grow(); return; }
        if (typeof done === 'string') text = done;
      }
      const spl = S.splash && (!server || myPerm(server, P.SPLASH)) ? S.splash.e + ':' + S.splash.c : '';
      S.splash = null;
      if (S.drawPend) S.drawPend();
      const body = { content: text, files: S.files.map((f) => f.id), reply_to: S.reply ? S.reply.id : undefined, splash: spl || undefined, as_user: hasSM(512) && S.sendAs ? S.sendAs : undefined };
      ta.value = '';
      grow();
      if (S.drafts) delete S.drafts[ch.id];
      const was = { reply: S.reply, files: S.files };
      S.reply = null;
      S.files = [];
      // 1) the message pops up right away, a little dimmed and marked as sending
      const tempId = 'p' + Date.now() + Math.random().toString(36).slice(2, 6);
      const pending = {
        id: tempId, pending: true, channel_id: ch.id, kind: 'msg', splash: spl, content: text, created: Date.now(), edited: false, pinned: false,
        author: hasSM(512) && S.sendAs ? { id: 0, username: S.sendAs, display: S.sendAs, color: null, avatar: null, bot: false } : { id: S.me.id, username: S.me.username, display: S.me.display || S.me.username, color: S.me.color, avatar: S.me.avatar || null, tag: S.me.tag, bot: false },
        mentions: { users: [], roles: [], everyone: false }, files: S.files.map((f) => ({ id: f.id, name: f.name, mime: f.mime || '', size: f.size || 0 })), reactions: [], poll: null,
        reply: was.reply ? { id: was.reply.id, author: was.reply.author, content: was.reply.content, deleted: false } : null,
      };
      if (window.PH.sfx && !spl) window.PH.sfx('send');
      (S.msgs[ch.id] ||= []).push(pending);
      S.pendingCount = (S.pendingCount || 0) + 1;
      if (S.cur.channel === ch.id) { renderMain(); const c = $('#cin'); if (c) c.focus(); }   // also clears the reply bar and file chips
      try {
        // 2) the server confirms it: swap the real message in and play the "sent" animation
        const r = await api('POST', '/api/channels/' + ch.id + '/messages', body);
        if (!r || !r.message || r.message.id == null) {
          throw new Error('Message could not be confirmed. Check the chat before sending again.');
        }
        const list = S.msgs[ch.id];
        if (list) {
          const at = list.findIndex((m) => m.id === tempId);
          const dup = list.some((m) => m.id === r.message.id);   // the live connection can deliver it first
          markSent(r.message.id);
          if (at >= 0) { if (dup) list.splice(at, 1); else list.splice(at, 1, r.message); }
          else if (!dup) list.push(r.message);
        }
        const found = chanById(ch.id);
        if (found) found.ch.last_message = r.message.id;
        S.reads[ch.id] = { last_id: r.message.id, mentions: 0 };
        S.pendingCount = Math.max(0, (S.pendingCount || 1) - 1);
        if (S.cur.channel === ch.id) renderMessages(true);
        renderSide();
      } catch (e) {
        S.pendingCount = Math.max(0, (S.pendingCount || 1) - 1);
        const l2 = S.msgs[ch.id];
        if (l2) { const at = l2.findIndex((m) => m.id === tempId); if (at >= 0) l2.splice(at, 1); }
        // it did not go through: take the copy away, bring the words back and shake the message box
        S.reply = was.reply;
        S.files = was.files;
        if (S.cur.channel === ch.id) {
          renderMain();
          const c = $('#cin');
          if (c) { c.value = text; c.style.height = 'auto'; c.style.height = Math.min(Math.max(200, Math.round(innerHeight * 0.5)), c.scrollHeight) + 'px'; c.focus(); const box = c.closest('.comp'); if (box) box.classList.add('shake'); }
        }
        throw e;
      }
    });
    const ac = h('div', { class: 'ac hide' });
    let acItems = [];
    let acIdx = 0;
    let acRange = null;
    const closeAc = () => { ac.classList.add('hide'); acItems = []; };
    const pickAc = (it) => {
      if (!it || !acRange) return;
      if (it.custom) (ta._emojiIds ||= {})[it.custom.name.toLowerCase()] = it.custom.id;
      ta.setRangeText((it.custom ? puChar(it.custom) : it.insert) + ' ', acRange[0], acRange[1], 'end');
      closeAc();
      showEmojiPreview();
      ta.focus();
    };
    // :name: -> <:name:number> (custom emoji you have) or the emoji itself (usual shortcodes), outside code; the draft keeps showing :name:
    const customNamed = (name) => {
      const lc = name.toLowerCase();
      const picked = ta._emojiIds && ta._emojiIds[lc];
      return (picked && S.emojis.find((x) => x.id === picked)) || (server && S.emojis.find((x) => x.server_id === server.id && x.name.toLowerCase() === lc)) || S.emojis.find((x) => x.name.toLowerCase() === lc) || null;
    };
    const expandEmoji = (text) => text.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((seg, i) => (i % 2 ? seg : seg.replace(/(?<![<\w]):([a-zA-Z0-9_+-]{2,32}):/g, (m0, name) => {
      const c = customNamed(name);
      if (c) return '<:' + c.name + ':' + c.id + '>';
      const u = (window.PH_EMOJI_NAMES || {})[name.toLowerCase()];
      return u || m0;
    }))).join('');
    // the emojis show up IN the message box, right where you typed their names (the real text is still there, just hidden under the picture)
    hlEmoji = (html) => {
      html = html.replace(/[\uE000-\uF7FF]/g, (ch) => { const m0 = /<:[^:]+:(\d+)>/.exec(pu.tok[ch] || ''); const c = m0 && emojiById(Number(m0[1])); return c ? '<span class="emj-ov emj-one">' + ch + '<img src="' + blobUrl(c.blob_id) + '" alt=""></span>' : ch; });
      if (html.indexOf(':') < 0) return html;
      const stack = [];
      return html.split(/(<[^>]*>)/).map((p) => {
        if (p[0] === '<') {
          if (/^<span\b/i.test(p)) stack.push(/h-code/.test(p));
          else if (/^<\/span>/i.test(p)) stack.pop();
          return p;
        }
        if (stack.some(Boolean)) return p;
        return p.replace(/(?<![\w<&;]):([a-zA-Z0-9_+-]{2,32}):/g, (m0, name) => {
          const c = customNamed(name);
          return c ? '<span class="emj-ov">' + m0 + '<img src="' + blobUrl(c.blob_id) + '" alt=""></span>' : m0;
        });
      }).join('');
    };
    const pv = h('div', { class: 'emjpv hide' });
    const showEmojiPreview = () => { painted = null; paint(); };   // (no separate preview strip any more: the box itself shows the emojis)
    const updateAc = () => {
      const pos = ta.selectionStart;
      const before = ta.value.slice(0, pos);
      let m = /(?:^|\s)@([\w.-]{0,32})$/.exec(before);
      acItems = [];
      const cm = /^\/(\w*)$/.exec(before);
      if (cm) {
        acRange = [0, pos];
        for (const c of COMMANDS.filter((x) => x[0].startsWith(cm[1].toLowerCase()))) acItems.push({ label: '/' + c[0], sub: c[1], insert: '/' + c[0], node: ico('hash') });
        m = null;
      } else
      if (m) {
        const q = m[1].toLowerCase();
        const base = before.length - m[1].length - 1;
        acRange = [base, pos];
        if (server) {
          for (const mem of (S.members[server.id] || []).filter((x) => x.username.toLowerCase().startsWith(q) || (x.display || '').toLowerCase().startsWith(q) || (x.nick || '').toLowerCase().startsWith(q)).slice(0, 6)) acItems.push({ label: mem.nick || mem.display, sub: '@' + mem.username, insert: '<@' + mem.id + '>', node: avatar(mem, 'sm') });
          for (const r of server.roles.filter((x) => !x.is_default && (x.mentionable || myPerm(server, P.MENTION_EVERYONE)) && x.name.toLowerCase().startsWith(q)).slice(0, 3)) acItems.push({ label: r.name, sub: 'role', insert: '<@&' + r.id + '>', node: h('span', { class: 'swatch', style: 'background:' + (r.color || '#8fa8a0') }) });
          if (myPerm(server, P.MENTION_EVERYONE)) for (const w of ['everyone', 'here']) if (w.startsWith(q)) acItems.push({ label: '@' + w, sub: 'notify everyone', insert: '@' + w, node: ico('msg') });
        } else for (const mem of ch.members.filter((x) => x.id !== S.me.id && x.username.toLowerCase().startsWith(q)).slice(0, 5)) acItems.push({ label: mem.display, sub: '@' + mem.username, insert: '<@' + mem.id + '>', node: avatar(mem, 'sm') });
      } else if ((m = /(?:^|\s):([a-zA-Z0-9_+-]{2,32})$/.exec(before))) {
        const q = m[1].toLowerCase();
        acRange = [before.length - m[1].length - 1, pos];
        // your custom emojis show their picture and go in as :name: (the real <:name:number> is made when you send); the usual shortcodes show the emoji and drop it in
        for (const e of S.emojis.filter((x) => x.name.toLowerCase().includes(q)).sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || (server && b.server_id === server.id) - (server && a.server_id === server.id)).slice(0, 6)) acItems.push({ label: ':' + e.name + ':', sub: (srv(e.server_id) || {}).name || '', insert: ':' + e.name + ':', custom: e, node: h('img', { class: 'ac-emoji', src: blobUrl(e.blob_id), alt: e.name }) });
        for (const [name, ch2] of Object.entries(window.PH_EMOJI_NAMES || {}).filter(([n]) => n.startsWith(q)).slice(0, 8 - Math.min(acItems.length, 4))) acItems.push({ label: ':' + name + ':', sub: ch2, insert: ch2, node: h('span', { class: 'ac-uni', text: ch2 }) });
      } else if (false) {
        const q = '';
        acRange = [0, 0];
        for (const e of S.emojis.filter((x) => x.name.toLowerCase().includes(q)).slice(0, 8)) acItems.push({ label: ':' + e.name + ':', sub: (srv(e.server_id) || {}).name || '', insert: '<:' + e.name + ':' + e.id + '>', node: h('img', { class: 'emo', src: blobUrl(e.blob_id), alt: '' }) });
      }
      ac.textContent = '';
      if (!acItems.length) return closeAc();
      acIdx = 0;
      acItems.forEach((it, i) => ac.append(h('button', { type: 'button', class: i === 0 ? 'on' : '', onmousedown: (e) => { e.preventDefault(); pickAc(it); } }, it.node, h('b', { text: it.label }), h('span', { class: 'muted', text: it.sub }))));
      ac.classList.remove('hide');
    };
    ta.addEventListener('input', () => {
      grow();
      (S.drafts ||= {})[ch.id] = realText();
      // typing the closing colon of a usual shortcode (:smile:) turns it into the emoji right away
      const cm2 = /(^|[\s])(:([a-zA-Z0-9_+-]{2,32}):)$/.exec(ta.value.slice(0, ta.selectionStart));
      if (cm2 && !customNamed(cm2[3]) && (window.PH_EMOJI_NAMES || {})[cm2[3].toLowerCase()]) {
        const end = ta.selectionStart;
        ta.setRangeText((window.PH_EMOJI_NAMES)[cm2[3].toLowerCase()], end - cm2[2].length, end, 'end');
      }
      if (cm2) {
        const ce = customNamed(cm2[3]);
        if (ce) { const end = ta.selectionStart; ta.setRangeText(puChar(ce), end - cm2[2].length, end, 'end'); (S.drafts ||= {})[ch.id] = realText(); }
      }
      updateAc();
      showEmojiPreview();
      if (Date.now() - lastTyping > 4000 && ta.value) { lastTyping = Date.now(); api('POST', '/api/channels/' + ch.id + '/typing').catch(() => {}); }
    });
    ta.addEventListener('keydown', (e) => {
      if (acItems.length) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          acIdx = (acIdx + (e.key === 'ArrowDown' ? 1 : acItems.length - 1)) % acItems.length;
          [...ac.children].forEach((c, i) => c.classList.toggle('on', i === acIdx));
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return pickAc(acItems[acIdx]); }
        if (e.key === 'Escape') return closeAc();
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      if (e.key === 'ArrowUp' && !ta.value) {
        const mine = [...(S.msgs[ch.id] || [])].reverse().find((m) => m.author.id === S.me.id && m.kind === 'msg');
        if (mine) { S.edit = mine.id; renderMessages(); const t = $('#editarea'); if (t) t.focus(); }
      }
    });
    ta.addEventListener('paste', (e) => {
      const fl = [...(e.clipboardData ? e.clipboardData.files : [])];
      if (fl.length) { e.preventDefault(); fl.forEach(uploadFile); }
    });
    const up = h('input', { type: 'file', multiple: true, class: 'hide', onchange: (e) => { [...e.target.files].forEach(uploadFile); e.target.value = ''; } });
    async function uploadFile(file) {
      if (!(!server || myPerm(server, P.ATTACH))) return toast('You cannot attach files here!', true);
      if (S.files.length >= 6) return toast('Up to 6 files per message!', true);
      if (file.size > 8 * 1024 * 1024) return toast('Files can be up to 8 MB!', true);
      toast('Uploading ' + file.name + '…');
      try {
        const r = await api('POST', '/api/files?name=' + encodeURIComponent(file.name), undefined, { raw: file });
        r.local = file;   // kept so a picture, sound or video can still be cropped or cut before it is sent
        S.files.push(r);
        drawPend();
      } catch (e) {
        toast(e.message, true);
      }
    }
    // the edited version (crop / cut) is uploaded and takes the old one's place in the message
    async function replaceFile(old, file) {
      if (file.size > 8 * 1024 * 1024) return toast('Files can be up to 8 MB!', true);
      toast('Saving your edit…');
      try {
        const r = await api('POST', '/api/files?name=' + encodeURIComponent(file.name), undefined, { raw: file });
        r.local = file;
        const i = S.files.indexOf(old);
        if (i >= 0) S.files[i] = r; else S.files.push(r);
        drawPend();
      } catch (e) {
        toast(e.message, true);
      }
    }
    wrap.addEventListener('dragover', (e) => e.preventDefault());
    wrap.addEventListener('drop', (e) => { e.preventDefault(); [...e.dataTransfer.files].forEach(uploadFile); });
    wrap.append(ac, pv, pend, h('div', { class: 'cbox' }, plusBtn, up, cinWrap,
      ib('r_gif', 'GIFs', (e) => window.PHD && window.PHD.picker(e.currentTarget, ch, 'gif')),
      ib('r_sticker', 'Stickers', (e) => window.PHD && window.PHD.picker(e.currentTarget, ch, 'sticker')),
      ib('smile', 'Emoji', (e) => window.PHS.picker(e.currentTarget, (em) => { const isC = /^c:(\d+)$/.test(em); const cname = isC ? (emojiById(Number(em.slice(2))) || {}).name : ''; const ins = isC ? puChar(emojiById(Number(em.slice(2)))) : em; if (isC) (ta._emojiIds ||= {})[cname.toLowerCase()] = Number(em.slice(2)); ta.setRangeText(ins, ta.selectionStart, ta.selectionEnd, 'end'); ta.focus(); (S.drafts ||= {})[ch.id] = realText(); showEmojiPreview(); }, true)), sendBtn));
    setTimeout(() => { if (matchMedia('(pointer:fine)').matches) ta.focus(); grow(); }, 0);
    return wrap;
  }

  // ---------- side panels: pins and search ----------
  function togglePanel(kind) {
    S.panel = S.panel && S.panel.kind === kind ? null : { kind, data: null, q: '' };
    renderPanel();
    if (S.panel && kind === 'pins') loadPins();
  }
  async function loadPins() {
    try {
      const r = await api('GET', '/api/channels/' + S.cur.channel + '/pins');
      if (S.panel && S.panel.kind === 'pins') { S.panel.data = r.messages; renderPanel(); }
    } catch (e) {
      toast(e.message, true);
    }
  }
  function renderPanel() {
    const el = $('#panel');
    if (!el) return;
    el.textContent = '';
    if (!S.panel) return;
    const p = S.panel;
    const sp = h('div', { class: 'sidepanel' });
    sp.append(h('div', { class: 'sph' }, h('span', { text: p.kind === 'pins' ? 'Pinned messages' : 'Search' }), ib('x', 'Close', () => { S.panel = null; renderPanel(); })));
    const body = h('div', { class: 'spb' });
    if (p.kind === 'search') {
      const inp = h('input', { type: 'search', placeholder: 'Search this server…', value: p.q || '', 'aria-label': 'Search' });
      inp.addEventListener('keydown', async (e) => {
        if (e.key !== 'Enter') return;
        p.q = inp.value;
        const s = curServer();
        if (!s) return toast('Search works inside servers!', true);
        try {
          p.data = (await api('GET', '/api/servers/' + s.id + '/search?q=' + encodeURIComponent(inp.value))).messages;
          renderPanel();
        } catch (x) {
          toast(x.message, true);
        }
      });
      body.append(inp);
      setTimeout(() => !p.data && inp.focus(), 0);
    }
    if (p.data) {
      if (!p.data.length) body.append(h('div', { class: 'muted', style: 'padding:12px', text: p.kind === 'pins' ? 'Nothing is pinned yet!' : 'No messages found.' }));
      for (const m of p.data) {
        const f = chanById(m.channel_id);
        const row = messageRow(m, true, f && f.server ? f.server.id : null);
        row.querySelector('.tools') && row.querySelector('.tools').remove();
        if (p.kind === 'search' && f) row.querySelector('.hd').append(h('a', { href: '#', class: 'muted', text: '#' + f.ch.name, onclick: (e) => { e.preventDefault(); openChannel(m.channel_id); } }));
        body.append(row);
      }
    } else if (p.kind === 'pins') body.append(h('div', { class: 'muted', style: 'padding:12px', text: 'Loading…' }));
    sp.append(body);
    el.append(sp);
  }

  // ---------- members list ----------
  // phone layout: the member list is a full-screen panel (opened by the people button) with its own Close button
  function renderMembers() {
    renderMembersInner();
    const el = $('#mem');
    if (el && !el.querySelector(':scope > .mem-bar')) el.prepend(h('div', { class: 'mem-bar' }, h('b', { text: 'Members' }), ib('x', 'Close', () => el.classList.remove('phone-open'))));
  }
  function renderMembersInner() {
    const el = $('#mem');
    if (!el) return;
    const s = curServer();
    if (!s) {
      const f = chanById(S.cur.channel);
      if (!f || f.server || !f.ch.members) return;
      el.textContent = '';
      el.append(h('div', { class: 'cat', text: 'In this conversation — ' + f.ch.members.length }));
      for (const u of f.ch.members) {
        const st = u.id === S.me.id ? S.status[u.id] || 'online' : S.status[u.id] || 'offline';
        el.append(h('button', { class: 'mem' + (st === 'offline' ? ' off' : ''), onclick: (e) => window.PHS.profile(u.id, e.currentTarget, null), oncontextmenu: (e) => { e.preventDefault(); menu([{ label: 'Profile', run: () => window.PHS.profile(u.id, e.target.closest('.mem') || e.target, null) }, { label: 'Add ' + (u.display || u.username) + ' to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, 'user', u.id) }], null, { x: e.clientX, y: e.clientY }); } }, avatar(u, 'sm', st), h('span', { class: 'mtx' }, styleName(h('span', { class: 'nm', text: u.display || u.username }), null, u.color), u.status_text ? h('small', { class: 'mst' }, richText(u.status_text)) : null), u.bot ? h('span', { class: 'botTag', text: 'BOT' }) : null));
      }
      return;
    }
    el.textContent = '';
    const list = S.members[s.id];
    if (!list) return;
    const hoisted = s.roles.filter((r) => r.hoist && !r.is_default).sort((a, b) => b.position - a.position);
    const used = new Set();
    const groups = [];
    for (const r of hoisted) {
      const ms = list.filter((m) => !used.has(m.id) && m.role_ids.includes(r.id) && m.status !== 'offline');
      ms.forEach((m) => used.add(m.id));
      if (ms.length) groups.push([r.name + ' — ' + ms.length, ms]);
    }
    const on = list.filter((m) => !used.has(m.id) && m.status !== 'offline');
    const off = list.filter((m) => m.status === 'offline');
    if (on.length) groups.push(['Online — ' + on.length, on]);
    if (off.length) groups.push(['Offline — ' + off.length, off]);
    for (const [title, ms] of groups) {
      el.append(h('div', { class: 'cat', text: title }));
      for (const m of ms) el.append(h('button', { class: 'mem' + (m.status === 'offline' ? ' off' : ''), onclick: (e) => window.PHS.profile(m.id, e.currentTarget, s.id), oncontextmenu: (e) => { e.preventDefault(); if (myPerm(s, P.MANAGE_ROLES)) window.PHS.memberMenu(s, m, e); else menu([{ label: 'Profile', run: () => window.PHS.profile(m.id, e.target.closest('.mem') || e.target, s.id) }, { label: 'Add ' + (m.nick || m.display) + ' to Favorites…', run: () => window.PHF && window.PHF.pick({ clientX: e.clientX, clientY: e.clientY }, 'user', m.id) }], null, { x: e.clientX, y: e.clientY }); } }, avatar(m, 'sm', m.status), h('span', { class: 'mtx' }, styleName(h('span', { class: 'nm', text: m.nick || m.display }), topStyled(s.id, m.id), m.color), m.status_text ? h('small', { class: 'mst' }, richText(m.status_text)) : null), roleIconEl(topIcon(s.id, m.id)), tagEl(m.tag), m.bot ? h('span', { class: 'botTag', text: 'BOT' }) : null));
    }
  }

  // ---------- picker for emojis ----------
  const UNI = { Smileys: '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😛 😜 🤪 🤗 🤔 🤨 😐 😑 😶 🙄 😏 😴 😪 😭 😢 😤 😠 😡 🥺 😱 😳 🥳 😎 🤓 🤯 🥴 🤢 🤮 🤒 😷'.split(' '), Hands: '👍 👎 👌 ✌️ 🤞 🤟 🤘 👏 🙌 🙏 💪 👋 🤝 ☝️ 👀 🧠'.split(' '), Hearts: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💖 💯 ✨ 🔥 ⭐ 🌟 💥 🎉 🎊 🏆'.split(' '), Nature: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐸 🐵 🐔 🐧 🐦 🦉 🐢 🐍 🐙 🦋 🐝 🌱 🌲 🌸 🌻 🌈 ☀️ 🌙 ⚡ ❄️ 🌊'.split(' '), Food: '🍎 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍑 🥭 🍍 🥑 🌽 🥕 🍕 🍔 🍟 🌭 🌮 🍣 🍦 🍩 🍪 🎂 ☕ 🍵 🍺 🥤'.split(' '), Things: '⚽ 🏀 🎮 🎲 🎯 🎵 🎶 🎸 🎤 🎬 📷 💻 📱 💡 📚 ✏️ 📌 🔑 🔒 🚀 ✈️ 🚗 ⏰ 💰 🎁 ✅ ❌ ❓ ❗ ➕ ➖'.split(' ') };
  // ---------- the emoji picker: every Unicode emoji in groups, a search that knows their names, your recent ones, and your servers' own emojis ----------
  const REC_KEY = 'ph_recent_emoji_v1';
  const recentEmoji = () => { try { const a = JSON.parse(localStorage.getItem(REC_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const addRecent = (em) => { try { localStorage.setItem(REC_KEY, JSON.stringify([em, ...recentEmoji().filter((x) => x !== em)].slice(0, 28))); } catch (e) { /* private mode */ } };
  const GROUP_ICON = { 'Smileys & Emotion': '😀', 'People & Body': '👋', 'Animals & Nature': '🐻', 'Food & Drink': '🍔', 'Travel & Places': '✈️', Activities: '⚽', Objects: '💡', Symbols: '❤️', Flags: '🏳️' };
  function picker(anchor, onPick, keepOpen) {
    if (justShut(anchor)) return;
    closePop();
    const q = h('input', { type: 'search', placeholder: 'Search emojis…', 'aria-label': 'Search emojis' });
    const grid = h('div', { class: 'grid' });
    const nav = h('div', { class: 'pk-nav' });
    const DB = window.PH_EMOJI_DB || Object.entries(UNI).map(([n, l]) => [n, l.map((x) => [x, ''])]);
    const pickUni = (em) => { addRecent(em); onPick(em); if (!keepOpen) closePop(); };
    const btn = (em, name) => h('button', { title: name || undefined, 'aria-label': name || em, onclick: () => pickUni(em), text: em });
    const nameOf = new Map();
    // newer emoji (Unicode 14 on) are only shown when this device can draw them (otherwise they would be empty boxes)
    const can = (em, v) => !v || !window.PH_EMOJI_CAN || window.PH_EMOJI_CAN(em);
    for (const [, list] of DB) for (const [em, name, v] of list) if (can(em, v)) nameOf.set(em, name);
    const draw = () => {
      grid.textContent = '';
      const term = q.value.trim().toLowerCase().replace(/^:|:$/g, '');
      for (const s of S.servers) {
        const es = S.emojis.filter((e) => e.server_id === s.id && (!term || e.name.toLowerCase().includes(term)));
        if (!es.length) continue;
        grid.append(h('h6', { text: s.name }));
        const row = h('div', { class: 'row' });
        for (const e of es) row.append(h('button', { title: ':' + e.name + ':', onclick: () => { onPick('c:' + e.id); if (!keepOpen) closePop(); } }, h('img', { src: blobUrl(e.blob_id), alt: e.name })));
        grid.append(row);
      }
      if (term) {
        // by name ("holding back tears") or by shortcode (:smile:)
        const words = term.split(/\s+/);
        const hits = new Set();
        for (const [, list] of DB) for (const [em, name, v] of list) if (words.every((w) => name.includes(w)) && can(em, v)) hits.add(em);
        for (const [k, em] of Object.entries(window.PH_EMOJI_NAMES || {})) if (words.every((w) => k.includes(w)) && (nameOf.has(em) || !/\p{Extended_Pictographic}/u.test(em) || window.PH_EMOJI_CAN(em))) hits.add(em);
        grid.append(h('h6', { text: hits.size ? 'Results' : 'No emoji matches that!' }));
        const row = h('div', { class: 'row' });
        for (const em of [...hits].slice(0, 300)) row.append(btn(em, nameOf.get(em)));
        grid.append(row);
        return;
      }
      const rec = recentEmoji();
      if (rec.length) { grid.append(h('h6', { text: 'Recent' })); const row = h('div', { class: 'row' }); for (const em of rec) row.append(btn(em, nameOf.get(em))); grid.append(row); }
      for (const [name, list] of DB) {
        grid.append(h('h6', { 'data-g': name, text: name }));
        const row = h('div', { class: 'row' });
        for (const [em, nm, v] of list) if (can(em, v)) row.append(btn(em, nm));
        grid.append(row);
      }
    };
    for (const [name] of DB) nav.append(h('button', { type: 'button', class: 'pk-g', title: name, 'aria-label': name, text: GROUP_ICON[name] || '•', onclick: () => { q.value = ''; draw(); const t = grid.querySelector('[data-g="' + name.replace(/"/g, '') + '"]'); if (t) grid.scrollTop = t.offsetTop - grid.offsetTop; } }));
    q.addEventListener('input', draw);
    draw();
    const pop = h('div', { class: 'pop picker' }, q, nav, grid);
    place(pop, anchor);
    q.focus();
  }
  let popEl = null;
  // clicking the button that opened a popup closes it (the popup's outside-click already closed it on mouse down, so the click must not open it again)
  let shut = { anchor: null, t: 0 };
  const justShut = (anchor) => !!anchor && shut.anchor === anchor && Date.now() - shut.t < 450;
  function closePop() {
    if (popEl) popEl.remove();
    popEl = null;
  }
  function place(pop, anchor, at) {
    document.body.append(pop);
    popEl = pop;
    const r = at || anchor.getBoundingClientRect();
    const w = pop.offsetWidth;
    const hh = pop.offsetHeight;
    let x = at ? r.x : r.right - w;
    let y = at ? r.y : r.bottom + 6;
    if (x + w > innerWidth - 8) x = innerWidth - w - 8;
    if (x < 8) x = 8;
    if (y + hh > innerHeight - 8) y = Math.max(8, (at ? y : r.top - 6) - hh);
    pop.style.left = x + 'px';
    pop.style.top = y + 'px';
    setTimeout(() => document.addEventListener('mousedown', outside), 0);
    function outside(e) {
      // an older popup's listener must not close a newer one (a menu item that opens another popup leaves it behind)
      if (popEl !== pop) { document.removeEventListener('mousedown', outside); return; }
      if (!pop.contains(e.target)) {
        shut = { anchor: anchor && anchor.contains(e.target) ? anchor : null, t: Date.now() };
        closePop();
        document.removeEventListener('mousedown', outside);
      }
    }
  }
  function menu(items, anchor, at) {
    if (justShut(anchor)) return;
    closePop();
    const m = h('div', { class: 'pop menu' });
    for (const it of items) {
      if (!it) continue;
      if (it === '-') m.append(h('hr'));
      else m.append(h('button', { class: it.red ? 'red' : '', onclick: () => { closePop(); it.run(); } }, it.icon ? ico(it.icon) : null, it.label));
    }
    place(m, anchor, at);
  }

  // ---------- go ----------
  document.addEventListener('keydown', (e) => {
    if (!S.me) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); window.PHS.quickSwitch(); }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const s = curServer();
      const list = s ? s.channels.filter((c) => c.type !== 'voice') : S.dms;
      const i = list.findIndex((c) => c.id === S.cur.channel);
      const n = list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length];
      if (n) openChannel(n.id);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!S.me || !S.ws || S.ws.readyState !== 1) return;
    const chosen = S.settings.status || 'online';
    S.ws.send(JSON.stringify({ op: 'status', status: document.hidden && chosen === 'online' ? 'idle' : chosen }));   // only plain Online turns Idle when the tab is hidden
    if (!document.hidden && S.cur.channel) { ackChannel(S.cur.channel); renderSide(); }
  });
  window.PHA = { hasSM, tagEl, kdInline, renderRail, S, THEME_TR, chIco, showMain, dropMessages, rich: richText, profileToTokens, tokensToText, STATUS, STATUS_LIST, renderMembers, renderContent, openVoice, allThemes, THEME_MOTION, THEME_BUILTIN, getThemes, paintTheme, cleanTheme, themeCode, themeFromCode, THEME_PRESETS, THEME_FX, THEME_SPEEDS, radiiKind, siteBase, sfx, beep, scootPlay, styleName, topStyled, topIcon, roleIconEl, memberRoles, HOLO, jumpTo, ackChannel, unread, h, $, api, toast, guard, ico, ib, avatar, blobUrl, srv, curServer, chanById, myPerm, render, renderMain, renderSide, renderRail, openServer, openChannel, goHome, menu, closePop, place, picker, emojiById, applyBoot, applyTheme, messageUser, showAuth, start, joinInvite, loadMembers, nameOf, roleColor, isMuted, dateStr, timeStr, closeSocket, initials };
  (async () => {
    try {
      await start();
    } catch (e) {
      showAuth();
    }
  })();
  window.PHA.updateUser = updateUser;
})();
