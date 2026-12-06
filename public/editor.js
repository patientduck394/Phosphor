// Phosphor attachment editor: crop pictures and videos, cut sounds and videos, before sending (no outside website needed). All of it happens in your browser.
// Pictures: a canvas crop. Sounds: cut and saved as a WAV. Videos: crop and cut, re-recorded as WebM (it takes about as long as the clip itself).
(() => {
  'use strict';
  const A = window.PHA;
  const { h, toast, ico } = A;
  const P = (window.PHV = window.PHV || {});
  P.r_crop = '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>';
  P.r_cut = '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>';
  const MAX = 8 * 1024 * 1024;
  const fmt = (t) => { t = Math.max(0, t); return Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0'); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const base = (name) => String(name || 'file').replace(/\.[^.]+$/, '');
  const kindOf = (f) => (/^image\//.test(f.type) ? 'image' : /^audio\//.test(f.type) ? 'audio' : /^video\//.test(f.type) ? 'video' : /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name) ? 'image' : /\.(mp3|wav|ogg|m4a|flac|weba)$/i.test(f.name) ? 'audio' : /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name) ? 'video' : null);
  const canEdit = (f) => !!f && !!kindOf(f);
  const what = (f) => ({ image: 'Crop', audio: 'Cut', video: 'Crop and cut' })[kindOf(f)] || 'Edit';

  // ---------- the window ----------
  function shell(title, body, applyText) {
    let finish;
    const done = new Promise((r) => (finish = r));
    const msg = h('div', { class: 'ed-msg muted' });
    const apply = h('button', { class: 'btn pri', type: 'button', text: applyText || 'Use this' });
    const cancel = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
    const bg = h('div', { class: 'modal-bg ed-bg' }, h('div', { class: 'modal ed', role: 'dialog', 'aria-label': title }, h('div', { class: 'mh' }, h('h3', { text: title })), h('div', { class: 'ed-body' }, body), h('div', { class: 'mf' }, msg, cancel, apply)));
    const close = (v) => { document.removeEventListener('keydown', esc, true); bg.remove(); finish(v); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', esc, true);
    cancel.onclick = () => close(null);
    document.body.append(bg);
    return { bg, apply, msg, close, done, busy: (on, t) => { apply.disabled = cancel.disabled = false; apply.disabled = !!on; msg.textContent = t || ''; } };
  }

  // ---------- a crop box on top of a picture or a video (shared) ----------
  function cropBox(nw, nh, dw, dh) {
    const sc = dw / nw;
    const st = { x: 0, y: 0, w: nw, h: nh };
    let ratio = null;
    const el = h('div', { class: 'ed-crop' });
    const handles = {};
    for (const k of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { handles[k] = h('i', { class: 'ed-h ed-h-' + k, 'data-k': k }); el.append(handles[k]); }
    const info = h('span', { class: 'ed-dim muted' });
    const paint = () => {
      el.style.cssText = 'left:' + st.x * sc + 'px;top:' + st.y * sc + 'px;width:' + st.w * sc + 'px;height:' + st.h * sc + 'px';
      info.textContent = Math.round(st.w) + ' × ' + Math.round(st.h);
      for (const k of ['n', 'e', 's', 'w']) handles[k].style.display = ratio ? 'none' : '';
    };
    const MIN = 16;
    const setRatio = (r) => {
      ratio = r;
      if (r) {
        let w = Math.min(nw, nh * r), hh = w / r;
        if (hh > nh) { hh = nh; w = hh * r; }
        st.w = w; st.h = hh; st.x = (nw - w) / 2; st.y = (nh - hh) / 2;
      } else { st.x = 0; st.y = 0; st.w = nw; st.h = nh; }
      paint();
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const k = e.target.dataset.k || 'move';
      el.setPointerCapture(e.pointerId);
      const s0 = { ...st }, x0 = e.clientX, y0 = e.clientY;
      const mv = (ev) => {
        const dx = (ev.clientX - x0) / sc, dy = (ev.clientY - y0) / sc;
        if (k === 'move') { st.x = clamp(s0.x + dx, 0, nw - s0.w); st.y = clamp(s0.y + dy, 0, nh - s0.h); paint(); return; }
        let l = s0.x, t = s0.y, r = s0.x + s0.w, b = s0.y + s0.h;
        if (ratio) {
          // corners only: the picture keeps its shape, the opposite corner stays where it is
          const sx = k.includes('e') ? 1 : -1;
          let w = clamp(s0.w + sx * dx, MIN * ratio, nw);
          let hh = w / ratio;
          const ax = k.includes('e') ? l : r, ay = k.includes('s') ? t : b;
          const maxW = Math.min(k.includes('e') ? nw - ax : ax, (k.includes('s') ? nh - ay : ay) * ratio);
          w = Math.min(w, maxW); hh = w / ratio;
          st.w = w; st.h = hh; st.x = k.includes('e') ? ax : ax - w; st.y = k.includes('s') ? ay : ay - hh;
          paint(); return;
        }
        if (k.includes('w')) l = clamp(s0.x + dx, 0, r - MIN);
        if (k.includes('e')) r = clamp(r + dx, l + MIN, nw);
        if (k.includes('n')) t = clamp(s0.y + dy, 0, b - MIN);
        if (k.includes('s')) b = clamp(b + dy, t + MIN, nh);
        st.x = l; st.y = t; st.w = r - l; st.h = b - t; paint();
      };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
      el.addEventListener('pointermove', mv);
      el.addEventListener('pointerup', up);
    });
    paint();
    const bar = h('div', { class: 'ed-ratios' }, ...[['Free', null], ['1:1', 1], ['4:3', 4 / 3], ['16:9', 16 / 9], ['3:1', 3], ['3:4', 3 / 4], ['9:16', 9 / 16]].map(([l, r]) => h('button', { class: 'ed-chip' + (r === null ? ' on' : ''), type: 'button', text: l, onclick: (e) => { setRatio(r); bar.querySelectorAll('.ed-chip').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } })), info);
    return { el, bar, get: () => ({ ...st }), changed: () => st.x > 0.5 || st.y > 0.5 || st.w < nw - 0.5 || st.h < nh - 0.5 };
  }
  const fit = (nw, nh) => { const s = Math.min(Math.min(640, innerWidth - 90) / nw, Math.min(380, innerHeight - 330) / nh, 1); return [Math.round(nw * s), Math.round(nh * s)]; };

  // ---------- pictures ----------
  async function editImage(file, opts) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That picture cannot be opened!')); i.src = url; }).catch((e) => { toast(e.message, true); return null; });
    if (!img) return null;
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const [dw, dh] = fit(nw, nh);
    const crop = cropBox(nw, nh, dw, dh);
    img.style.cssText = 'display:block;width:' + dw + 'px;height:' + dh + 'px;user-select:none;-webkit-user-drag:none';
    const stage = h('div', { class: 'ed-stage', style: 'width:' + dw + 'px;height:' + dh + 'px' }, img, crop.el);
    if (opts && opts.ratio) { const lbl = opts.ratio === 3 ? '3:1' : ''; const chip = [...crop.bar.querySelectorAll('.ed-chip')].find((b) => b.textContent === lbl); if (chip) chip.click(); }
    const w = shell(opts && opts.title ? opts.title : 'Crop picture', h('div', { class: 'ed-wrap' }, stage, crop.bar, /gif$/i.test(file.type) ? h('div', { class: 'muted', style: 'font-size:12px', text: 'Cropping a GIF turns it into a still picture.' }) : null), 'Use this crop');
    w.apply.onclick = async () => {
      if (!crop.changed()) return w.close(file);
      const c = crop.get();
      const cv = document.createElement('canvas');
      cv.width = Math.round(c.w); cv.height = Math.round(c.h);
      cv.getContext('2d').drawImage(img, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
      const type = /^image\/(png|jpeg|webp)$/.test(file.type) ? file.type : 'image/png';
      const blob = await new Promise((r) => cv.toBlob(r, type, 0.92));
      if (!blob) { w.msg.textContent = 'Could not make the picture!'; return; }
      w.close(new File([blob], base(file.name) + '-crop.' + type.split('/')[1].replace('jpeg', 'jpg'), { type }));
    };
    const res = await w.done;
    URL.revokeObjectURL(url);
    return res;
  }

  // ---------- sounds ----------
  function wav(buf, a, b) {
    const sr0 = buf.sampleRate, ch0 = Math.min(2, buf.numberOfChannels);
    const from = Math.floor(a * sr0), len = Math.max(1, Math.floor((b - a) * sr0));
    return { from, len, sr0, ch0 };
  }
  const writeWav = (chs, sr) => {
    const frames = chs[0].length, n = chs.length, out = new DataView(new ArrayBuffer(44 + frames * n * 2));
    const s = (o, t) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
    s(0, 'RIFF'); out.setUint32(4, 36 + frames * n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, n, true); out.setUint32(24, sr, true); out.setUint32(28, sr * n * 2, true); out.setUint16(32, n * 2, true); out.setUint16(34, 16, true); s(36, 'data'); out.setUint32(40, frames * n * 2, true);
    let o = 44;
    for (let i = 0; i < frames; i++) for (let c = 0; c < n; c++) { const v = clamp(chs[c][i], -1, 1); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
    return new Blob([out], { type: 'audio/wav' });
  };
  async function cutAudio(buf, a, b) {
    let { from, len, sr0, ch0 } = wav(buf, a, b);
    let sr = sr0, n = ch0;
    // a long cut is made smaller (one channel, lower quality) so it fits the 8 MB limit
    if (44 + len * n * 2 > MAX * 0.95) { n = 1; sr = 22050; }
    if (sr === sr0 && n === ch0) {
      const chs = []; for (let c = 0; c < n; c++) chs.push(buf.getChannelData(c).subarray(from, from + len));
      return writeWav(chs, sr);
    }
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil((len / sr0) * sr)), sr);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(0, from / sr0, len / sr0);
    const r = await off.startRendering();
    return writeWav([r.getChannelData(0)], sr);
  }
  // keys while a cut editor is open: Space plays or pauses, I and O set where the cut starts and ends (at the playhead), arrows move the playhead (Shift = bigger steps)
  function keys(on) {
    const f = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return;   // typing in a box: leave the keys alone (a focused button is fine)
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'i' || k === 'o' || k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); e.stopPropagation(); on(k, e.shiftKey); }
    };
    document.addEventListener('keydown', f, true);
    return () => document.removeEventListener('keydown', f, true);
  }
  async function editAudio(file) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    let buf;
    try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } catch (e) { toast('This browser cannot read that sound to cut it!', true); ctx.close(); return null; }
    const dur = buf.duration;
    const W = Math.min(640, innerWidth - 90), H = 110, RULER = 22;
    const cv = h('canvas', { width: W * 2, height: H * 2, style: 'width:' + W + 'px;height:' + H + 'px;display:block' });
    const g = cv.getContext('2d');
    const peaks = []; const d0 = buf.getChannelData(0), step = Math.max(1, Math.floor(d0.length / W));
    for (let x = 0; x < W; x++) { let m = 0; for (let i = x * step; i < Math.min(d0.length, (x + 1) * step); i += Math.max(1, step >> 4)) m = Math.max(m, Math.abs(d0[i])); peaks.push(m); }
    const sel = { a: 0, b: dur };
    let head = 0;
    const phHead = h('i', { class: 'ed-ph-head', title: 'Drag the playhead' });
    const ph = h('div', { class: 'ed-ph' }, phHead);
    const aIn = h('input', { type: 'number', class: 'ed-num', min: 0, max: dur, step: 0.1, 'aria-label': 'Start (seconds)' });
    const bIn = h('input', { type: 'number', class: 'ed-num', min: 0, max: dur, step: 0.1, 'aria-label': 'End (seconds)' });
    const len = h('span', { class: 'muted' });
    const where = h('span', { class: 'ed-where' });
    const draw = () => {
      g.clearRect(0, 0, W * 2, H * 2);
      const xa = (sel.a / dur) * W * 2, xb = (sel.b / dur) * W * 2;
      g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(0, 0, W * 2, H * 2);
      g.fillStyle = 'rgba(255,155,61,.22)'; g.fillRect(xa, RULER * 2, xb - xa, H * 2);
      for (let x = 0; x < W; x++) { const hh = Math.max(2, peaks[x] * (H - RULER) * 1.7); const inside = x * 2 >= xa && x * 2 <= xb; g.fillStyle = inside ? '#ff9b3d' : 'rgba(255,255,255,.35)'; g.fillRect(x * 2, RULER + (H - RULER) - hh / 2, 1.6, hh); }
      g.fillStyle = '#fff'; g.fillRect(xa - 2, RULER * 2, 4, H * 2); g.fillRect(xb - 2, RULER * 2, 4, H * 2);
      // a ruler along the top: click or drag on it to move the playhead
      g.fillStyle = 'rgba(255,255,255,.09)'; g.fillRect(0, 0, W * 2, RULER * 2);
      g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '20px sans-serif';
      const stepT = dur > 120 ? 30 : dur > 40 ? 10 : dur > 12 ? 2 : 1;
      for (let t = 0; t <= dur; t += stepT) { const x = (t / dur) * W * 2; g.fillRect(x, 28, 2, 16); if (x < W * 2 - 60) g.fillText(Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'), x + 6, 30); }
      aIn.value = sel.a.toFixed(1); bIn.value = sel.b.toFixed(1); len.textContent = 'Length ' + fmt(sel.b - sel.a);
    };
    const place = () => { ph.style.left = (head / dur) * 100 + '%'; where.textContent = 'Playhead ' + fmt(head); };
    // ---- playing the cut from the playhead ----
    let node = null, raf = 0, startedAt = 0, startPos = 0;
    const playing = () => !!node;
    const stopPlay = () => {
      if (node) { head = clamp(startPos + (ctx.currentTime - startedAt), 0, dur); try { node.onended = null; node.stop(); } catch (e) { /* done */ } node = null; }
      cancelAnimationFrame(raf); play.textContent = '▶ Play'; place();
    };
    const tick = () => {
      head = startPos + (ctx.currentTime - startedAt);
      if (head >= sel.b - 0.01) { node = null; head = sel.a; play.textContent = '▶ Play'; place(); return; }
      place(); raf = requestAnimationFrame(tick);
    };
    const startPlay = () => {
      stopPlay(); ctx.resume();
      const from = head >= sel.a && head < sel.b - 0.05 ? head : sel.a;
      node = ctx.createBufferSource(); node.buffer = buf; node.connect(ctx.destination); node.start(0, from, sel.b - from);
      startPos = from; startedAt = ctx.currentTime; play.textContent = '❚❚ Pause'; tick();
    };
    const setHead = (t) => { const was = playing(); if (was) stopPlay(); head = clamp(t, 0, dur); place(); if (was) startPlay(); };
    const setA = () => { sel.a = Math.min(head, sel.b - 0.1); if (head >= sel.b) head = sel.a; draw(); place(); };
    const setB = () => { sel.b = Math.max(head, sel.a + 0.1); draw(); place(); };
    const tOf = (ev) => { const r = cv.getBoundingClientRect(); return clamp(((ev.clientX - r.left) / r.width) * dur, 0, dur); };
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      const y = e.clientY - cv.getBoundingClientRect().top;
      let mv;
      if (y < RULER) mv = (ev) => setHead(tOf(ev));   // the ruler moves the playhead
      else {
        const t0 = tOf(e), which = Math.abs(t0 - sel.a) <= Math.abs(t0 - sel.b) ? 'a' : 'b';
        mv = (ev) => { const t = tOf(ev); if (which === 'a') sel.a = Math.min(t, sel.b - 0.1); else sel.b = Math.max(t, sel.a + 0.1); stopPlay(); draw(); };
      }
      const up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); };
      mv(e); cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up);
    });
    phHead.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); phHead.setPointerCapture(e.pointerId);
      const mv = (ev) => setHead(tOf(ev));
      const up = () => { phHead.removeEventListener('pointermove', mv); phHead.removeEventListener('pointerup', up); };
      phHead.addEventListener('pointermove', mv); phHead.addEventListener('pointerup', up);
    });
    aIn.onchange = () => { sel.a = clamp(Number(aIn.value) || 0, 0, sel.b - 0.1); stopPlay(); draw(); };
    bIn.onchange = () => { sel.b = clamp(Number(bIn.value) || dur, sel.a + 0.1, dur); stopPlay(); draw(); };
    const play = h('button', { class: 'btn sm', type: 'button', text: '▶ Play', onclick: () => (playing() ? stopPlay() : startPlay()) });
    const setStart = h('button', { class: 'btn sm', type: 'button', title: 'Start the cut at the playhead (I)', text: '⟦ Start here', onclick: setA });
    const setEnd = h('button', { class: 'btn sm', type: 'button', title: 'End the cut at the playhead (O)', text: 'End here ⟧', onclick: setB });
    const reset = h('button', { class: 'btn sm', type: 'button', text: 'Reset', onclick: () => { stopPlay(); sel.a = 0; sel.b = dur; head = 0; draw(); place(); } });
    const tl = h('div', { class: 'ed-tl', style: 'width:' + W + 'px;height:' + H + 'px' }, cv, ph);
    draw(); place();
    const w = shell('Cut sound', h('div', { class: 'ed-wrap' }, tl, h('div', { class: 'ed-times' }, where, h('label', {}, 'Start ', aIn), h('label', {}, 'End ', bIn), len), h('div', { class: 'ed-row' }, play, setStart, setEnd, reset), h('div', { class: 'muted', style: 'font-size:12px', text: 'Drag the white bars to pick the part you keep, or move the playhead (drag along the top ruler) and press Start here or End here. Keys: Space plays, I and O set the start and end, arrows move the playhead. A cut sound is saved as a WAV file.' })), 'Use this cut');
    const off = keys((k, big) => { if (k === ' ') (playing() ? stopPlay() : startPlay()); else if (k === 'i') setA(); else if (k === 'o') setB(); else setHead(head + (k === 'arrowright' ? 1 : -1) * (big ? 1 : 0.1)); });
    w.apply.onclick = async () => {
      stopPlay();
      if (sel.a < 0.05 && sel.b > dur - 0.05) return w.close(file);
      w.busy(true, 'Cutting...');
      try {
        const blob = await cutAudio(buf, sel.a, sel.b);
        if (blob.size > MAX) { w.busy(false, 'That cut is still over 8 MB: pick a shorter part!'); return; }
        w.close(new File([blob], base(file.name) + '-cut.wav', { type: 'audio/wav' }));
      } catch (e) { w.busy(false, 'Could not cut that sound!'); }
    };
    const res = await w.done;
    off(); stopPlay(); ctx.close();
    return res;
  }

  // ---------- videos ----------
  async function editVideo(file) {
    const url = URL.createObjectURL(file);
    const v = h('video', { src: url, preload: 'auto', playsinline: '', muted: false, class: 'ed-video' });
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(); }).catch(() => { toast('That video cannot be opened!', true); });
    if (!v.videoWidth) { URL.revokeObjectURL(url); return null; }
    // webm files from recorders can report no length until they are played to the end
    if (!isFinite(v.duration)) { v.currentTime = 1e7; await new Promise((r) => (v.onseeked = r)); v.currentTime = 0; await new Promise((r) => (v.onseeked = r)); }
    const dur = v.duration, nw = v.videoWidth, nh = v.videoHeight;
    const [dw, dh] = fit(nw, nh);
    v.style.cssText = 'display:block;width:' + dw + 'px;height:' + dh + 'px;background:#000';
    const crop = cropBox(nw, nh, dw, dh);
    const stage = h('div', { class: 'ed-stage', style: 'width:' + dw + 'px;height:' + dh + 'px' }, v, crop.el);
    const sel = { a: 0, b: dur };
    const aIn = h('input', { type: 'number', class: 'ed-num', min: 0, max: dur, step: 0.1, 'aria-label': 'Start (seconds)' });
    const bIn = h('input', { type: 'number', class: 'ed-num', min: 0, max: dur, step: 0.1, 'aria-label': 'End (seconds)' });
    const len = h('span', { class: 'muted' });
    const where = h('span', { class: 'ed-where' });
    // the timeline: the part you keep is lit, the playhead is the line you can drag (or click anywhere on the bar)
    const TW = Math.min(640, innerWidth - 90);
    const keep = h('div', { class: 'ed-keep' });
    const phHead = h('i', { class: 'ed-ph-head', title: 'Drag the playhead' });
    const ph = h('div', { class: 'ed-ph' }, phHead);
    const bar = h('div', { class: 'ed-tl ed-tl-v', style: 'width:' + TW + 'px', title: 'Click or drag to move the playhead' }, keep, ph);
    const paintBar = () => { keep.style.left = (sel.a / dur) * 100 + '%'; keep.style.width = ((sel.b - sel.a) / dur) * 100 + '%'; ph.style.left = (v.currentTime / dur) * 100 + '%'; where.textContent = 'Playhead ' + fmt(v.currentTime); };
    const sync = () => { aIn.value = sel.a.toFixed(1); bIn.value = sel.b.toFixed(1); len.textContent = 'Length ' + fmt(sel.b - sel.a); paintBar(); };
    let raf = 0;
    const loop = () => { paintBar(); if (!v.paused) raf = requestAnimationFrame(loop); };
    const seek = (t) => { v.currentTime = clamp(t, 0, dur); paintBar(); };
    const tOf = (ev) => { const r = bar.getBoundingClientRect(); return clamp(((ev.clientX - r.left) / r.width) * dur, 0, dur); };
    const drag = (el) => el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
      const mv = (ev) => seek(tOf(ev));
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
      mv(e); el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    drag(bar); drag(phHead);
    aIn.onchange = () => { sel.a = clamp(Number(aIn.value) || 0, 0, sel.b - 0.1); v.pause(); seek(sel.a); sync(); };
    bIn.onchange = () => { sel.b = clamp(Number(bIn.value) || dur, sel.a + 0.1, dur); v.pause(); seek(sel.b); sync(); };
    const setA = () => { sel.a = Math.min(v.currentTime, sel.b - 0.1); sync(); };
    const setB = () => { sel.b = Math.max(v.currentTime, sel.a + 0.1); sync(); };
    v.addEventListener('timeupdate', () => { if (!v.paused && v.currentTime >= sel.b) { v.pause(); seek(sel.b); } paintBar(); });
    v.addEventListener('seeked', paintBar);
    const toggle = () => { if (!v.paused) return v.pause(); if (v.currentTime < sel.a || v.currentTime >= sel.b - 0.05) v.currentTime = sel.a; v.play(); };
    const play = h('button', { class: 'btn sm', type: 'button', text: '▶ Play', onclick: toggle });
    v.addEventListener('play', () => { play.textContent = '❚❚ Pause'; loop(); }); v.addEventListener('pause', () => { play.textContent = '▶ Play'; cancelAnimationFrame(raf); paintBar(); });
    const setStart = h('button', { class: 'btn sm', type: 'button', title: 'Start the cut at the playhead (I)', text: '⟦ Start here', onclick: setA });
    const setEnd = h('button', { class: 'btn sm', type: 'button', title: 'End the cut at the playhead (O)', text: 'End here ⟧', onclick: setB });
    const reset = h('button', { class: 'btn sm', type: 'button', text: 'Reset', onclick: () => { v.pause(); sel.a = 0; sel.b = dur; seek(0); sync(); } });
    sync();
    const w = shell('Crop and cut video', h('div', { class: 'ed-wrap' }, stage, crop.bar, bar, h('div', { class: 'ed-times' }, where, h('label', {}, 'Start ', aIn), h('label', {}, 'End ', bIn), len), h('div', { class: 'ed-row' }, play, setStart, setEnd, reset), h('div', { class: 'ed-prog hide' }, h('i')), h('div', { class: 'muted', style: 'font-size:12px', text: 'Move the playhead along the bar, then press Start here or End here. Keys: Space plays, I and O set the start and end, arrows step the playhead. The edited video is recorded again in this browser, so it takes about as long as the clip, and it is saved as a WebM file.' })), 'Use this video');
    const off = keys((k, big) => { if (k === ' ') toggle(); else if (k === 'i') setA(); else if (k === 'o') setB(); else { v.pause(); seek(v.currentTime + (k === 'arrowright' ? 1 : -1) * (big ? 1 : 0.1)); } });
    let cancelled = false;
    const prog = w.bg.querySelector('.ed-prog');
    w.apply.onclick = async () => {
      v.pause();
      if (!crop.changed() && sel.a < 0.05 && sel.b > dur - 0.05) return w.close(file);
      w.apply.disabled = true; prog.classList.remove('hide');
      try {
        const blob = await recordVideo(v, crop.get(), sel, (p) => { prog.firstChild.style.width = Math.round(p * 100) + '%'; w.msg.textContent = 'Making your video... ' + Math.round(p * 100) + '%'; }, () => cancelled);
        if (cancelled) return;
        if (blob.size > MAX) { w.apply.disabled = false; prog.classList.add('hide'); w.msg.textContent = 'The result is over 8 MB: cut a shorter part or crop it smaller!'; return; }
        w.close(new File([blob], base(file.name) + '-edit.webm', { type: 'video/webm' }));
      } catch (e) { w.apply.disabled = false; prog.classList.add('hide'); w.msg.textContent = e && e.message ? e.message : 'Could not make that video!'; }
    };
    w.bg.querySelector('.mf .btn:not(.pri)').addEventListener('click', () => { cancelled = true; v.pause(); });
    const res = await w.done;
    off(); cancelled = true; cancelAnimationFrame(raf); URL.revokeObjectURL(url);
    return res;
  }
  // play the chosen part into a canvas (cropped) and record it, with its sound
  async function recordVideo(v, c, sel, onProgress, stopped) {
    if (!window.MediaRecorder) throw new Error('This browser cannot make a new video!');
    const scale = Math.min(1, 1280 / c.w, 720 / c.h);
    const cw = Math.max(2, Math.round((c.w * scale) / 2) * 2), ch = Math.max(2, Math.round((c.h * scale) / 2) * 2);
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
    const g = cv.getContext('2d');
    const stream = cv.captureStream(30);
    let actx = null;
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const dest = actx.createMediaStreamDestination();
      actx.createMediaElementSource(v).connect(dest);   // not connected to the speakers: you hear nothing while it records
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      await actx.resume();
    } catch (e) { /* a video without sound is fine */ }
    const secs = sel.b - sel.a;
    const vbr = clamp(Math.floor((MAX * 0.85 * 8) / secs) - 96000, 150000, 3000000);
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: vbr, audioBitsPerSecond: 96000 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    v.muted = false; v.volume = 1;
    v.currentTime = sel.a;
    await new Promise((r) => { const f = () => { v.removeEventListener('seeked', f); r(); }; v.addEventListener('seeked', f); });
    const finished = new Promise((r) => (rec.onstop = r));
    rec.start(250);
    await v.play();
    await new Promise((ok) => {
      const tick = () => {
        if (stopped()) return ok();
        g.drawImage(v, c.x, c.y, c.w, c.h, 0, 0, cw, ch);
        onProgress(clamp((v.currentTime - sel.a) / secs, 0, 1));
        if (v.currentTime >= sel.b - 0.02 || v.ended) return ok();
        requestAnimationFrame(tick);
      };
      tick();
    });
    v.pause();
    if (rec.state !== 'inactive') rec.stop();
    await finished;
    stream.getTracks().forEach((t) => t.stop());
    if (actx) actx.close();
    return new Blob(chunks, { type: 'video/webm' });
  }

  // edit(file): opens the right editor and gives back the new file (or the same one if nothing changed), or null if cancelled
  function edit(file, opts) {
    const k = kindOf(file);
    if (k === 'image') return editImage(file, opts);
    if (k === 'audio') return editAudio(file);
    if (k === 'video') return editVideo(file);
    return Promise.resolve(null);
  }
  window.PHE = { edit, canEdit, what };
})();
