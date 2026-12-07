// Phosphor file viewer: click a picture in a chat and it opens here (zoom, pan, turn, flip through every picture of the channel, download).
// Text files (notes, code, json, csv...) open in a reader with Copy and Download. Everything stays inside the page.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, ico, ib, toast, blobUrl } = A;
  const { S } = window.PH;
  const TEXT_EXT = /\.(txt|md|markdown|json|csv|tsv|log|js|mjs|ts|py|rb|go|rs|java|c|h|cpp|cs|php|sh|bash|zsh|html|htm|css|scss|xml|yml|yaml|toml|ini|cfg|sql|kd|tk|svelte|vue|lua|kt|swift)$/i;
  const isText = (f) => (/^text\//.test(f.mime || '') || /^application\/(json|xml|javascript|x-sh)/.test(f.mime || '') || TEXT_EXT.test(f.name || '')) && (f.size || 0) <= 400 * 1024;
  const isImage = (f) => /^image\//.test(f.mime || '');
  const fmt = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  let cur = null;

  // every picture attached in the channel you are looking at, oldest first
  function channelImages() {
    const list = (S.msgs && S.msgs[S.cur.channel]) || [], out = [];
    for (const m of list) for (const f of m.files || []) if (isImage(f)) out.push({ id: f.id, name: f.name, size: f.size, mime: f.mime, who: m.author && (m.author.display || m.author.username), when: m.created });
    return out;
  }
  function open(file) {
    if (cur) cur.close();
    if (isImage(file)) openImage(file); else if (isText(file)) openText(file); else window.open(blobUrl(file.id), '_blank', 'noopener');
  }

  // ---------- pictures ----------
  function openImage(file) {
    let items = channelImages();
    let at = items.findIndex((x) => x.id === file.id);
    if (at < 0) { items = [{ id: file.id, name: file.name, size: file.size, mime: file.mime }]; at = 0; }
    const st = { z: 1, x: 0, y: 0, rot: 0, flip: 1, fit: true };
    const img = h('img', { class: 'pv-img', alt: '', draggable: 'false' });
    const stage = h('div', { class: 'pv-stage' }, img);
    const title = h('div', { class: 'pv-title' }), meta = h('div', { class: 'pv-meta dim' }), count = h('span', { class: 'pv-count' }), zoomTxt = h('span', { class: 'pv-zoom', text: '100%' });
    const strip = h('div', { class: 'pv-strip' });
    const apply = () => { img.style.transform = 'translate(' + st.x + 'px,' + st.y + 'px) rotate(' + st.rot + 'deg) scale(' + st.z * st.flip + ',' + st.z + ')'; zoomTxt.textContent = Math.round(st.z * 100) + '%'; stage.classList.toggle('pan', st.z > 1.001); };
    const reset = () => { st.z = 1; st.x = 0; st.y = 0; apply(); };
    const zoomTo = (z, cx, cy) => {
      z = Math.max(0.2, Math.min(12, z));
      if (cx != null) { const r = stage.getBoundingClientRect(), ox = cx - (r.left + r.width / 2), oy = cy - (r.top + r.height / 2); st.x = ox - (ox - st.x) * (z / st.z); st.y = oy - (oy - st.y) * (z / st.z); }
      st.z = z; if (z <= 1) { st.x = 0; st.y = 0; } apply();
    };
    function show(i) {
      at = (i + items.length) % items.length; const it = items[at];
      st.rot = 0; st.flip = 1; reset(); img.classList.add('loading'); img.onload = () => img.classList.remove('loading');
      img.src = blobUrl(it.id); title.textContent = it.name || 'Picture';
      meta.textContent = [it.size ? fmt(it.size) : '', it.who || '', it.when ? new Date(it.when).toLocaleString() : ''].filter(Boolean).join(' · ');
      count.textContent = items.length > 1 ? (at + 1) + ' / ' + items.length : '';
      [...strip.children].forEach((c, k) => { c.classList.toggle('on', k === at); if (k === at) c.scrollIntoView({ block: 'nearest', inline: 'center' }); });
      prev.hidden = next.hidden = items.length < 2;
    }
    const prev = h('button', { class: 'pv-nav l', type: 'button', 'aria-label': 'Previous picture', onclick: (e) => { e.stopPropagation(); show(at - 1); } }, ico('arrow-left'));
    const next = h('button', { class: 'pv-nav r', type: 'button', 'aria-label': 'Next picture', onclick: (e) => { e.stopPropagation(); show(at + 1); } }, ico('arrow-right'));
    items.forEach((it, k) => strip.append(h('button', { class: 'pv-th', type: 'button', title: it.name, onclick: (e) => { e.stopPropagation(); show(k); } }, h('img', { src: blobUrl(it.id), alt: '', loading: 'lazy' }))));
    strip.hidden = items.length < 2;
    const bar = h('div', { class: 'pv-bar' }, h('div', { class: 'pv-info' }, title, meta), h('span', { class: 'sp' }), count,
      ib('minus', 'Zoom out (-)', () => zoomTo(st.z / 1.25)), zoomTxt, ib('plus', 'Zoom in (+)', () => zoomTo(st.z * 1.25)), ib('maximize', 'Fit (0)', reset),
      ib('refresh-cw', 'Turn (R)', () => { st.rot = (st.rot + 90) % 360; apply(); }), ib('repeat', 'Flip (F)', () => { st.flip *= -1; apply(); }),
      ib('copy', 'Copy the picture', async () => { try { const b = await (await fetch(blobUrl(items[at].id), { credentials: 'same-origin' })).blob(); await navigator.clipboard.write([new ClipboardItem({ [b.type]: b })]); toast('Copied the picture!'); } catch (e) { toast('Could not copy it here!', true); } }),
      h('a', { class: 'ib', title: 'Download', 'aria-label': 'Download', href: '#', onclick: (e) => { const a = e.currentTarget; a.href = blobUrl(items[at].id); a.download = items[at].name || 'picture'; setTimeout(() => { a.href = '#'; }, 100); } }, ico('download')),
      h('a', { class: 'ib', title: 'Open the original in a new tab', 'aria-label': 'Open the original', href: '#', onclick: (e) => { e.preventDefault(); window.open(blobUrl(items[at].id), '_blank', 'noopener'); } }, ico('expand')),
      ib('x', 'Close (Esc)', () => close()));
    const root = h('div', { class: 'pv', role: 'dialog', 'aria-label': 'Picture viewer' }, bar, stage, prev, next, strip);
    document.body.append(root);
    requestAnimationFrame(() => root.classList.add('in'));
    // wheel and pinch zoom around the pointer, drag to move a zoomed picture, double click to zoom in and out
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomTo(st.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY); }, { passive: false });
    stage.addEventListener('dblclick', (e) => { if (st.z > 1.05) reset(); else zoomTo(2.5, e.clientX, e.clientY); });
    let drag = null;
    stage.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, sx: st.x, sy: st.y, moved: false }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; if (st.z > 1.001) { st.x = drag.sx + dx; st.y = drag.sy + dy; apply(); } });
    stage.addEventListener('pointerup', (e) => { const d = drag; drag = null; if (d && !d.moved && e.target === stage) close(); });
    const key = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowLeft') show(at - 1); else if (e.key === 'ArrowRight') show(at + 1);
      else if (e.key === '+' || e.key === '=') zoomTo(st.z * 1.25); else if (e.key === '-') zoomTo(st.z / 1.25); else if (e.key === '0') reset();
      else if (e.key === 'r' || e.key === 'R') { st.rot = (st.rot + 90) % 360; apply(); } else if (e.key === 'f' || e.key === 'F') { st.flip *= -1; apply(); }
    };
    document.addEventListener('keydown', key, true);
    function close() { document.removeEventListener('keydown', key, true); root.classList.remove('in'); setTimeout(() => root.remove(), 160); if (cur && cur.root === root) cur = null; }
    cur = { close, root };
    show(at);
  }

  // ---------- text files ----------
  async function openText(file) {
    const pre = h('pre', { class: 'pv-text' }, 'Loading…');
    let body = '';
    const root = h('div', { class: 'pv', role: 'dialog', 'aria-label': 'File viewer' },
      h('div', { class: 'pv-bar' }, h('div', { class: 'pv-info' }, h('div', { class: 'pv-title', text: file.name }), h('div', { class: 'pv-meta dim', text: fmt(file.size || 0) })), h('span', { class: 'sp' }),
        ib('copy', 'Copy all', () => { try { navigator.clipboard.writeText(body); toast('Copied the file!'); } catch (e) { toast('Could not copy!', true); } }),
        h('a', { class: 'ib', title: 'Download', 'aria-label': 'Download', href: blobUrl(file.id), download: file.name }, ico('download')), ib('x', 'Close (Esc)', () => close())),
      h('div', { class: 'pv-textwrap', onclick: (e) => { if (e.target === e.currentTarget) close(); } }, pre));
    document.body.append(root); requestAnimationFrame(() => root.classList.add('in'));
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', key, true);
    function close() { document.removeEventListener('keydown', key, true); root.classList.remove('in'); setTimeout(() => root.remove(), 160); if (cur && cur.root === root) cur = null; }
    cur = { close, root };
    try {
      const r = await fetch(blobUrl(file.id), { credentials: 'same-origin' }); body = await r.text();
      const lines = body.split('\n'); pre.textContent = '';
      pre.append(h('code', { class: 'pv-nums', text: lines.map((_, i) => i + 1).join('\n') }), h('code', { class: 'pv-code', text: body }));
    } catch (e) { pre.textContent = 'Could not open that file!'; }
  }
  window.PHVW = { open, isText, isImage };
})();
