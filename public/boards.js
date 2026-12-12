// Phosphor Forum and Gallery channels. A Forum is a list of posts (a title and some words, with replies); a Gallery is the same for pictures: a grid of
// pictures that each show a title and who posted them. A post is a thread under the channel, so opening one opens its chat (replies, reactions, edits...).
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico, ib, avatar, guard } = A;
  const { S } = window.PH;
  const SEND = 512, ATTACH = 1024, MAX_PIC = 5 * 1024 * 1024;
  const P = (window.PHV = window.PHV || {});
  P.r_forum = '<path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/>';
  P.r_gallery = '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><path d="m14 20 3-3.5 4 4.5"/><circle cx="17.5" cy="15.5" r="1"/>';
  P.r_tag = '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>';
  const state = { ch: null, q: '', timer: null, drop: null, tag: 0, tags: { tags: [], mod_only: false, can_manage: false, mod: false } };
  // a tag is a colored pill: its color tints the pill and the text is lightened or darkened so it stays readable
  const lum = (hex) => { const n = parseInt(String(hex).slice(1), 16) || 0, r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
  const tagStyle = (color) => '--tc:' + color + ';--tcx:color-mix(in srgb, ' + color + ' 50%, var(--text, #fff))';
  const tagChip = (t, extra) => h('span', Object.assign({ style: tagStyle(t.color), title: t.name + (t.filter_only ? ' (filter only: shown only when you filter by this tag)' : '') }, extra || {}, { class: ((extra && extra.class) || 'ptag') + (t.filter_only ? ' fo' : '') }), h('i', { class: 'ptag-dot' }), t.name);
  const canTag = (p) => state.tags.tags.length > 0 && (state.tags.mod || (!state.tags.mod_only && p.author.id === S.me.id));
  const SUGGESTED = [['Fixed', '#22c55e'], ['In progress', '#eab308'], ['Bug', '#ef4444'], ['Idea', '#3b82f6'], ['Planned', '#a855f7'], ['Question', '#f97316']];
  const SWATCHES = ['#22c55e', '#eab308', '#ef4444', '#3b82f6', '#a855f7', '#f97316', '#ec4899', '#14b8a6', '#94a3b8'];

  const ago = (t) => {
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago';
    return new Date(t).toLocaleDateString();
  };
  const plain = (t) => String(t || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const field = (label, input) => [h('label', { class: 'f', text: label }), input];

  function render(m, ch, server) {
    state.ch = ch.id;
    state.q = '';
    const gallery = ch.type === 'gallery';
    const shell = document.querySelector('.shell');
    const canPost = !server || A.myPerm(server, SEND);
    const search = h('input', { type: 'search', class: 'fg-search', placeholder: gallery ? 'Search the gallery' : 'Search posts', 'aria-label': 'Search', oninput: (e) => { state.q = e.target.value; clearTimeout(state.timer); state.timer = setTimeout(() => load(ch), 250); } });
    const top = h('div', { class: 'top' }, ib('back', 'Back', () => shell && shell.classList.remove('chat')), h('h2', {}, ico(gallery ? 'r_gallery' : 'r_forum'), ch.name));
    if (ch.topic) top.append(h('div', { class: 'topic', text: ch.topic })); else top.append(h('div', { class: 'sp' }));
    top.append(search, canPost ? h('button', { class: 'btn pri sm', type: 'button', onclick: () => postDialog(ch, server) }, ico('plus'), gallery ? 'Add a picture or audio' : 'New post') : null);
    // the same icons the other channels have in their top bar: Favorites, server events and the people panel (the Notebook button joins them by itself)
    top.append(...[ib('star', 'Add this channel to Favorites', (e) => window.PHF && window.PHF.pick(e, window.PHF.kindOfChannel(ch.id), ch.id)),
      server ? ib('calendar', 'Server events', () => window.PHS.eventsDialog(server)) : null,
      ib('users', server ? 'Members' : 'People in this conversation', () => { const mem = document.getElementById('mem'); if (!mem) return; if (matchMedia('(max-width: 860px)').matches) mem.classList.toggle('phone-open'); else mem.classList.toggle('hide'); A.renderMembers(); })].filter(Boolean));
    m.append(top, h('div', { class: 'fg-tagbar hide', id: 'fgtags' }));
    const body = h('div', { class: 'fgv ' + (gallery ? 'fg-gallery' : 'fg-forum'), id: 'fgv' }, h('div', { class: 'fg-empty muted', text: 'Loading...' }));
    if (gallery && canPost) {
      body.addEventListener('dragover', (e) => { if ([...(e.dataTransfer ? e.dataTransfer.types : [])].includes('Files')) { e.preventDefault(); body.classList.add('fg-drop'); } });
      body.addEventListener('dragleave', () => body.classList.remove('fg-drop'));
      body.addEventListener('drop', (e) => { body.classList.remove('fg-drop'); const f = e.dataTransfer && [...e.dataTransfer.files].find((x) => /^(image|audio)\//.test(x.type) || /\.(mp3|m4a|ogg|oga|wav|flac|weba|opus)$/i.test(x.name)); if (!f) return; e.preventDefault(); postDialog(ch, server, f); });
    }
    m.append(body);
    state.tag = 0; state.tags = { tags: [], mod_only: false, can_manage: false, mod: false };
    loadTags(ch).then(() => load(ch));
  }

  async function loadTags(ch) {
    try { state.tags = await api('GET', '/api/channels/' + ch.id + '/tags'); } catch (e) { state.tags = { tags: [], mod_only: false, can_manage: false, mod: false }; }
    if (state.tag && !state.tags.tags.some((t) => t.id === state.tag)) state.tag = 0;
    drawTagbar(ch);
  }
  // the filter bar: All, then one pill per tag; managers also get the button that edits the tags
  function drawTagbar(ch) {
    const bar = document.getElementById('fgtags'); if (!bar) return;
    bar.textContent = '';
    const T = state.tags;
    if (!T.tags.length && !T.can_manage) { bar.classList.add('hide'); return; }
    bar.classList.remove('hide');
    if (T.tags.length) {
      bar.append(h('button', { type: 'button', class: 'ptag all' + (state.tag ? '' : ' on'), onclick: () => { state.tag = 0; drawTagbar(ch); load(ch); } }, 'All'));
      for (const t of T.tags) bar.append(tagChip(t, { class: 'ptag btn' + (state.tag === t.id ? ' on' : ''), role: 'button', tabindex: '0', onclick: () => { state.tag = state.tag === t.id ? 0 : t.id; drawTagbar(ch); load(ch); } }));
    } else bar.append(h('span', { class: 'muted', text: 'No tags yet. Make some to sort your posts!' }));
    if (T.can_manage) bar.append(h('button', { type: 'button', class: 'btn sm fg-tagedit', onclick: () => tagManager(ch) }, ico('r_tag'), T.tags.length ? 'Edit tags' : 'Make tags'));
  }


  async function load(ch) {
    const body = document.getElementById('fgv');
    if (!body || state.ch !== ch.id) return;
    try {
      const qs = [state.q ? 'q=' + encodeURIComponent(state.q) : '', state.tag ? 'tag=' + state.tag : ''].filter(Boolean).join('&');
      const r = await api('GET', '/api/channels/' + ch.id + '/posts' + (qs ? '?' + qs : ''));
      if (state.ch !== ch.id || !document.getElementById('fgv')) return;
      const server = A.curServer();
      body.textContent = '';
      if (!r.posts.length) {
        body.append(h('div', { class: 'fg-empty muted' }, h('div', { class: 'fg-big' }, ico(ch.type === 'gallery' ? 'r_gallery' : 'r_forum')),
          h('div', { text: state.q || state.tag ? 'Nothing matches that!' : ch.type === 'gallery' ? 'Nothing here yet. Add the first picture or audio clip!' : 'No posts yet. Start the first one!' })));
        return;
      }
      const gallery = ch.type === 'gallery';
      const wrap = h('div', { class: gallery ? 'gpgrid' : 'fplist' });
      for (const p of r.posts) {
        const meta = h('div', { class: 'fp-meta' }, avatar(p.author, 'sm'), h('b', { text: p.author.display }), h('span', { class: 'muted', text: ' · ' + ago(p.last_at) }),
          h('span', { class: 'fp-n' + (p.replies ? '' : ' none'), title: p.replies + (p.replies === 1 ? ' reply' : ' replies') }, ico('r_forum'), String(p.replies)),
          canTag(p) ? h('span', { class: 'fp-tagbtn', role: 'button', tabindex: '0', title: 'Tag this post', onclick: (e) => { e.stopPropagation(); e.preventDefault(); tagPost(ch, p); }, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); tagPost(ch, p); } } }, ico('r_tag')) : null);
        const pills = p.tags && p.tags.length ? h('div', { class: 'fp-tags' }, ...p.tags.map((t) => tagChip(t))) : null;
        const open = () => A.openChannel(p.id);
        const thr = server && server.channels.find((c) => c.id === p.id), isNew = !!(thr && A.unread(thr) && !(A.isMuted && A.isMuted('channel', p.id)));   // posts with something you have not read yet are marked
        const menu = (e) => { const t = server && server.channels.find((c) => c.id === p.id); if (!t) return; e.preventDefault(); window.PHS.channelMenu(server, t, e); };
        if (gallery) {
          wrap.append(h('button', { class: 'gp' + (isNew ? ' unread' : ''), type: 'button', onclick: open, oncontextmenu: menu },
            isNew ? h('span', { class: 'p-new', text: 'New' }) : null,
            h('div', { class: 'gp-img' + (p.audio ? ' gp-aud' : '') }, p.cover ? h('img', { src: A.blobUrl(p.cover), alt: p.title, loading: 'lazy', draggable: 'false' }) : p.audio ? audioArt(p.title) : h('div', { class: 'gp-none', text: 'No picture' }), p.audio ? playButton(p) : null),
            h('div', { class: 'gp-title', text: p.title }), pills, meta));
        } else {
          wrap.append(h('button', { class: 'fp' + (isNew ? ' unread' : ''), type: 'button', onclick: open, oncontextmenu: menu },
            h('div', { class: 'fp-main' }, h('div', { class: 'fp-title' }, p.title, isNew ? h('span', { class: 'p-new', text: 'New' }) : null), pills, p.preview ? h('div', { class: 'fp-prev', text: plain(p.preview) }) : null, meta),
            p.cover ? h('img', { class: 'fp-cover', src: A.blobUrl(p.cover), alt: '', loading: 'lazy', draggable: 'false' }) : null));
        }
      }
      body.append(wrap);
    } catch (e) { body.textContent = ''; body.append(h('div', { class: 'fg-empty muted', text: e.message })); }
  }

  // audio in a gallery: a tile with some sound waves on it, and a play button that plays right in the gallery (only one clip plays at a time)
  const WAVE = [30, 55, 80, 45, 95, 60, 35, 75, 50, 90, 40, 65, 25, 70, 55, 85, 35, 60];
  const audioArt = () => h('div', { class: 'gp-wave', 'aria-hidden': 'true' }, h('span', { class: 'gp-note', text: '♪' }), h('div', { class: 'gp-bars' }, ...WAVE.map((v, i) => h('i', { style: `height:${v}%;animation-delay:${(i % 6) * 0.12}s` }))));
  let nowPlaying = null;
  const playButton = (p) => {
    const btn = h('span', { class: 'gp-play', role: 'button', tabindex: '0', 'aria-label': 'Play ' + p.title, title: 'Play the clip' });
    const set = (on) => { btn.textContent = on ? '▮▮' : '▶'; btn.closest && btn.closest('.gp') && btn.closest('.gp').classList.toggle('playing', on); };
    set(false);
    const toggle = (e) => {
      e.stopPropagation(); e.preventDefault();
      if (nowPlaying && nowPlaying.p === p.id) { nowPlaying.au.pause(); nowPlaying = null; set(false); return; }
      if (nowPlaying) { nowPlaying.au.pause(); nowPlaying.off(); }
      const au = new Audio(A.blobUrl(p.audio));
      au.addEventListener('ended', () => { if (nowPlaying && nowPlaying.au === au) nowPlaying = null; set(false); });
      au.addEventListener('error', () => { nowPlaying = null; set(false); toast('That clip could not be played!', true); });
      nowPlaying = { p: p.id, au, off: () => set(false) };
      au.play().then(() => set(true)).catch(() => { nowPlaying = null; set(false); });
    };
    btn.addEventListener('click', toggle);
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') toggle(e); });
    return btn;
  };
  // the dialog for a new post (a Gallery post needs a picture; a Forum post can have one too)
  function postDialog(ch, server, preset) {
    const gallery = ch.type === 'gallery';
    let file = preset || null, cover = null;
    const title = h('input', { type: 'text', maxlength: 100, placeholder: gallery ? 'Give it a title' : 'Post title' });
    const body = h('textarea', { rows: gallery ? 3 : 7, maxlength: 20000, placeholder: gallery ? 'Say something about it (optional)' : 'What do you want to talk about? Keydown works here too!' });
    const prev = h('div', { class: 'pd-prev' });
    const chosen = new Set(); const tagRow = h('div', { class: 'pd-tags' });
    const drawTagRow = () => { tagRow.textContent = ''; for (const t of state.tags.tags) tagRow.append(tagChip(t, { class: 'ptag btn' + (chosen.has(t.id) ? ' on' : ''), role: 'button', tabindex: '0', onclick: () => { if (chosen.has(t.id)) chosen.delete(t.id); else if (chosen.size < 5) chosen.add(t.id); drawTagRow(); } })); };
    const canPick = state.tags.tags.length > 0 && (state.tags.mod || !state.tags.mod_only); if (canPick) drawTagRow();
    const isAudio = (f) => !!f && (/^audio\//.test(f.type) || /\.(mp3|m4a|ogg|oga|wav|flac|weba|opus)$/i.test(f.name || ''));
    const showPrev = () => {
      prev.textContent = '';
      if (file && isAudio(file)) {
        prev.append(h('audio', { src: URL.createObjectURL(file), controls: true, style: 'width:100%' }), h('div', { class: 'muted', text: file.name }),
          cover ? h('img', { src: URL.createObjectURL(cover), alt: 'Cover picture', style: 'max-height:120px;border-radius:10px;margin-top:6px' }) : null,
          h('div', { class: 'row', style: 'gap:8px;margin-top:6px;flex-wrap:wrap' }, h('button', { class: 'btn sm', type: 'button', onclick: () => coverInp.click() }, ico('r_picture'), cover ? 'Change the cover' : 'Add a cover picture (optional)'), cover ? h('button', { class: 'btn sm', type: 'button', text: 'Remove the cover', onclick: () => { cover = null; showPrev(); } }) : null, h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: () => { file = null; cover = null; showPrev(); } })));
      } else if (file) prev.append(h('img', { src: URL.createObjectURL(file), alt: 'Your picture' }), h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: () => { file = null; showPrev(); } }));
    };
    const coverInp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: () => { const f = coverInp.files[0]; coverInp.value = ''; if (!f) return; if (f.size > MAX_PIC) return toast('Pictures can be up to 5 MB!', true); cover = f; showPrev(); } });
    const MAX_AUDIO = 8 * 1024 * 1024;
    const inp = h('input', { type: 'file', accept: gallery ? 'image/png,image/jpeg,image/gif,image/webp,audio/*,.mp3,.m4a,.ogg,.oga,.wav,.flac,.weba,.opus' : 'image/png,image/jpeg,image/gif,image/webp', class: 'hide', onchange: () => { const f = inp.files[0]; if (!f) return; if (isAudio(f) ? f.size > MAX_AUDIO : f.size > MAX_PIC) return toast(isAudio(f) ? 'Audio clips can be up to 8 MB!' : 'Pictures can be up to 5 MB!', true); file = f; cover = null; showPrev(); if (!title.value) title.value = f.name.replace(/\.[^.]+$/, '').slice(0, 100); } });
    showPrev();
    if (file && (isAudio(file) ? file.size > MAX_AUDIO : file.size > MAX_PIC)) { toast(isAudio(file) ? 'Audio clips can be up to 8 MB!' : 'Pictures can be up to 5 MB!', true); file = null; showPrev(); }
    if (file && !title.value) title.value = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
    const go = h('button', { class: 'btn pri', type: 'button', text: gallery ? 'Add to the gallery' : 'Post', onclick: guard(async () => {
      if (title.value.trim().length < 2) return toast('Give your post a title!', true);
      if (gallery && !file) return toast('Pick a picture or an audio clip first!', true);
      if (!gallery && !body.value.trim() && !file) return toast('Write something for your post!', true);
      let ids = [];
      if (file) { const up = await api('POST', '/api/files?name=' + encodeURIComponent(file.name || 'picture'), undefined, { raw: file }); ids = [up.id]; if (isAudio(file) && cover) { const up2 = await api('POST', '/api/files?name=' + encodeURIComponent(cover.name || 'cover'), undefined, { raw: cover }); ids.push(up2.id); } }
      const r = await api('POST', '/api/channels/' + ch.id + '/posts', { title: title.value, content: body.value, files: ids, tags: [...chosen] });
      dlg.close();
      const s = A.curServer();
      if (s && !s.channels.some((c) => c.id === r.channel.id)) s.channels.push(r.channel);
      A.openChannel(r.channel.id);
    }) });
    const dlg = window.PHS.modal(gallery ? 'Add a picture or audio' : 'New post', h('div', {}, ...field('Title', title), ...(gallery ? [h('label', { class: 'f', text: 'Picture or audio clip' }), prev, h('button', { class: 'btn sm', type: 'button', onclick: () => inp.click() }, ico('r_picture'), 'Choose a picture or audio'), inp, coverInp] : []), ...field(gallery ? 'Caption' : 'Post', body),
      ...(gallery ? [] : [h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn sm', type: 'button', onclick: () => inp.click() }, ico('r_picture'), 'Add a picture'), inp, prev)]),
      ...(canPick ? [h('label', { class: 'f', text: 'Tags' }), tagRow] : [])), go);
    title.focus();
  }

  // the tags of one post: pick any (up to five), then save
  function tagPost(ch, p) {
    const chosen = new Set((p.tags || []).map((t) => t.id)), row = h('div', { class: 'pd-tags big' });
    const draw = () => { row.textContent = ''; for (const t of state.tags.tags) row.append(tagChip(t, { class: 'ptag btn' + (chosen.has(t.id) ? ' on' : ''), role: 'button', tabindex: '0', onclick: () => { if (chosen.has(t.id)) chosen.delete(t.id); else if (chosen.size < 5) chosen.add(t.id); else toast('Five tags is the most on one post!', true); draw(); } })); };
    draw();
    const go = h('button', { class: 'btn pri', type: 'button', text: 'Save', onclick: guard(async () => { await api('PUT', '/api/posts/' + p.id + '/tags', { tags: [...chosen] }); dlg.close(); load(ch); }) });
    const dlg = window.PHS.modal('Tags for "' + (p.title.length > 40 ? p.title.slice(0, 38) + '...' : p.title) + '"', h('div', {}, h('p', { class: 'muted', text: 'Pick up to five tags.' }), row), go);
  }

  // the tag manager (people who can manage channels): names, colors, the order, and whether only moderators may tag
  function tagManager(ch) {
    const work = state.tags.tags.map((t) => ({ id: t.id, name: t.name, color: t.color, filter_only: !!t.filter_only })), list = h('div', { class: 'tm-list' });
    let modOnly = !!state.tags.mod_only;
    const draw = () => {
      list.textContent = '';
      work.forEach((t, i) => {
        const col = h('input', { type: 'color', value: t.color, class: 'tm-col', 'aria-label': 'Tag color', oninput: (e) => { t.color = e.target.value; prev.replaceWith((prev = tagChip(t))); } });
        const name = h('input', { type: 'text', maxlength: 24, value: t.name, placeholder: 'Tag name', oninput: (e) => { t.name = e.target.value; prev.replaceWith((prev = tagChip({ name: t.name || 'Tag', color: t.color }))); } });
        let prev = tagChip(t);
        const sw = h('div', { class: 'tm-sw' }, ...SWATCHES.map((c) => h('button', { type: 'button', class: 'tm-swb' + (c.toLowerCase() === String(t.color).toLowerCase() ? ' on' : ''), style: 'background:' + c, title: c, onclick: () => { t.color = c; draw(); } })));
        const fo = h('label', { class: 'tm-fo', title: 'Posts with this tag are left out of All and only show when this tag is the one you filter by' }, h('input', { type: 'checkbox', checked: !!t.filter_only, onchange: (e) => { t.filter_only = e.target.checked; prev.replaceWith((prev = tagChip(t))); } }), h('span', {}, h('b', { text: 'Filter only' }), h('small', { class: 'muted', text: ' Hidden from All, shown only when this tag is picked' })));
        list.append(h('div', { class: 'tm-row' }, h('div', { class: 'tm-top' }, col, name, prev, h('button', { class: 'btn sm', type: 'button', title: 'Move up', text: '↑', disabled: i === 0, onclick: () => { [work[i - 1], work[i]] = [work[i], work[i - 1]]; draw(); } }), h('button', { class: 'btn sm', type: 'button', title: 'Remove this tag', text: '×', onclick: () => { work.splice(i, 1); draw(); } })), sw, fo));
      });
      if (!work.length) list.append(h('p', { class: 'muted', text: 'No tags yet. Add your own, or start from the suggestions below!' }));
    };
    draw();
    const sug = h('div', { class: 'tm-sug' }, h('span', { class: 'muted', text: 'Suggestions: ' }), ...SUGGESTED.map(([n, c]) => tagChip({ name: n, color: c }, { class: 'ptag btn', role: 'button', tabindex: '0', onclick: () => { if (work.length >= 20) return toast('Twenty tags is the most!', true); if (!work.some((t) => t.name.toLowerCase() === n.toLowerCase())) { work.push({ name: n, color: c }); draw(); } } })));
    const mod = h('input', { type: 'checkbox', checked: modOnly, onchange: (e) => { modOnly = e.target.checked; } });
    const go = h('button', { class: 'btn pri', type: 'button', text: 'Save tags', onclick: guard(async () => { const r = await api('PUT', '/api/channels/' + ch.id + '/tags', { tags: work.filter((t) => t.name.trim()), mod_only: modOnly }); state.tags = r; dlg.close(); drawTagbar(ch); load(ch); toast('Tags saved!'); }) });
    const dlg = window.PHS.modal('Tags', h('div', {}, h('p', { class: 'muted', text: 'Give each tag a name and a color, like a green "Fixed" or a yellow "In progress".' }), list, h('button', { class: 'btn sm', type: 'button', onclick: () => { if (work.length >= 20) return toast('Twenty tags is the most!', true); work.push({ name: '', color: SWATCHES[work.length % SWATCHES.length] }); draw(); } }, ico('plus'), 'Add a tag'), sug,
      h('label', { class: 'tm-mod' }, mod, h('span', {}, h('b', { text: 'Only moderators can tag posts' }), h('small', { class: 'muted', text: 'People who can manage messages or channels. Off means authors can tag their own posts too.' })))), go);
  }

  // live: a new post, a reply or a removed post redraws the list
  function onEvent(t, d) {
    if (!state.ch || !document.getElementById('fgv')) return;
    const ch = A.chanById(state.ch);
    if (!ch) return;
    const own = (c) => c && c.parent_id === state.ch;
    const self = t === 'channel_update' && d.channel && d.channel.id === state.ch;
    const hit = self ? true : (t === 'channel_create' || t === 'channel_update') ? own(d.channel)
      : t === 'channel_delete' ? true
      : t === 'message_create' ? (A.chanById(d.channel_id) && own(A.chanById(d.channel_id).ch)) : false;
    if (hit) { clearTimeout(state.refresh); state.refresh = setTimeout(() => loadTags(ch.ch).then(() => load(ch.ch)), 300); }
  }
  window.PHB = { render, onEvent, postDialog };
})();
