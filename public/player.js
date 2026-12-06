// Phosphor media player: audio and video files in chat get a real player (play, seek, speed, volume, picture-in-picture, full screen).
// Audio plays through ONE shared player, so it keeps going when you change channel, and a small mini player (play/pause, seek, close) follows you around.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, ico, blobUrl, toast } = A;
  const P = (window.PHV = window.PHV || {});
  P.r_play = '<path d="M7.5 4.8v14.4l11.7-7.2z" fill="currentColor" stroke="none"/>';
  P.r_pause = '<rect x="6.2" y="4.8" width="4.2" height="14.4" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.6" y="4.8" width="4.2" height="14.4" rx="1.3" fill="currentColor" stroke="none"/>';
  P.r_vol = '<path d="M4 9.2v5.6h3.6L12.5 19V5L7.6 9.2z"/><path d="M15.8 9.2a4.2 4.2 0 0 1 0 5.6M18.4 6.6a8 8 0 0 1 0 10.8"/>';
  P.r_volx = '<path d="M4 9.2v5.6h3.6L12.5 19V5L7.6 9.2z"/><path d="m16.5 9.5 4.5 5M21 9.5l-4.5 5"/>';
  P.r_pip = '<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="12" y="11" width="6.5" height="5" rx="1.2" fill="currentColor" stroke="none"/>';
  P.r_full = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  P.r_music = '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>';

  const VOL_KEY = 'phosphor_media_vol_v1';
  const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
  let vol = (() => { try { const v = Number(localStorage.getItem(VOL_KEY)); return v >= 0 && v <= 1 && localStorage.getItem(VOL_KEY) !== null ? v : 0.8; } catch (e) { return 0.8; } })();
  let rate = 1;
  const fmt = (t) => (isFinite(t) && t > 0 ? Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') : '0:00');
  const fmtSize = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
  const stop = (e) => e.stopPropagation();

  // ---------- the shared audio engine ----------
  const eng = { el: new Audio(), cur: null, subs: new Set() };
  eng.el.preload = 'metadata';
  eng.el.volume = vol;
  const tell = () => eng.subs.forEach((f) => f());
  ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'volumechange', 'ratechange', 'emptied'].forEach((n) => eng.el.addEventListener(n, tell));
  eng.el.addEventListener('error', () => { if (eng.cur) toast('Could not play that file!', true); });
  const videos = new Set();
  let curVideo = null;
  const pauseVideo = () => { if (curVideo && !curVideo.paused) curVideo.pause(); };
  const setVol = (v) => { vol = Math.max(0, Math.min(1, v)); eng.el.volume = vol; eng.el.muted = false; videos.forEach((e) => { if (e.isConnected) { e.volume = vol; e.muted = false; } }); try { localStorage.setItem(VOL_KEY, String(vol)); } catch (e) { /* fine */ } tell(); };
  const setRate = (r) => { rate = r; eng.el.playbackRate = r; tell(); };
  function playAudio(file) {
    pauseVideo();
    if (!eng.cur || eng.cur.id !== file.id) { eng.cur = file; eng.el.src = blobUrl(file.id); eng.el.playbackRate = rate; }
    eng.el.play().catch(() => toast('Could not play that file!', true));
    mini();
  }
  const isMine = (file) => !!eng.cur && eng.cur.id === file.id;
  const playing = () => !eng.el.paused && !eng.el.ended;
  const closeAudio = () => { eng.el.pause(); eng.el.removeAttribute('src'); eng.el.load(); eng.cur = null; tell(); };

  // a card can come and go with the chat: it is dropped from the update list once it has left the page
  const live = (node, paint) => { const f = () => { if (node.isConnected) node._seen = true; else if (node._seen) { eng.subs.delete(f); return; } paint(); }; eng.subs.add(f); f(); };
  const rangeFill = (r) => r.style.setProperty('--fill', (Number(r.value) / Number(r.max || 100)) * 100 + '%');

  // ---------- an audio file ----------
  function audio(file) {
    const btn = h('button', { class: 'mp-play', type: 'button', 'aria-label': 'Play' }, ico('r_play'));
    const seek = h('input', { type: 'range', class: 'mp-seek', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Seek' });
    const time = h('span', { class: 'mp-time', text: '0:00' });
    const speed = h('button', { class: 'mp-chip', type: 'button', title: 'Playback speed', text: '1×' });
    const vb = h('button', { class: 'mp-ib', type: 'button', title: 'Mute' }, ico('r_vol'));
    const vr = h('input', { type: 'range', class: 'mp-vol', min: 0, max: 100, value: vol * 100, 'aria-label': 'Volume' });
    const dl = h('a', { class: 'mp-ib', href: blobUrl(file.id), download: file.name, title: 'Download' }, ico('clip'));
    const card = h('div', { class: 'mp mp-audio', tabindex: '0', role: 'group', 'aria-label': 'Audio: ' + file.name },
      h('div', { class: 'mp-art' }, ico('r_music')),
      h('div', { class: 'mp-main' }, h('div', { class: 'mp-title', text: file.name }),
        h('div', { class: 'mp-row' }, btn, seek, time),
        h('div', { class: 'mp-row mp-small' }, speed, vb, vr, h('span', { class: 'sp' }), h('span', { class: 'muted', text: fmtSize(file.size) }), dl)));
    let seeking = false;
    const toggle = () => { if (isMine(file) && playing()) eng.el.pause(); else if (isMine(file)) { pauseVideo(); eng.el.play().catch(() => {}); mini(); } else playAudio(file); };
    btn.onclick = toggle;
    seek.oninput = () => { seeking = true; rangeFill(seek); };
    seek.onchange = () => { seeking = false; if (isMine(file) && isFinite(eng.el.duration)) eng.el.currentTime = (seek.value / 1000) * eng.el.duration; };
    speed.onclick = () => setRate(SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length]);
    vr.oninput = () => setVol(vr.value / 100);
    vb.onclick = () => { eng.el.muted = !eng.el.muted; tell(); };
    card.addEventListener('keydown', (e) => {
      if (e.target !== card) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
      else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && isMine(file)) { e.preventDefault(); eng.el.currentTime = Math.max(0, eng.el.currentTime + (e.key === 'ArrowRight' ? 5 : -5)); }
    });
    live(card, () => {
      const mine = isMine(file), pl = mine && playing();
      btn.replaceChildren(ico(pl ? 'r_pause' : 'r_play'));
      btn.setAttribute('aria-label', pl ? 'Pause' : 'Play');
      card.classList.toggle('playing', pl);
      const dur = mine && isFinite(eng.el.duration) ? eng.el.duration : 0;
      if (!seeking) seek.value = dur ? (eng.el.currentTime / dur) * 1000 : 0;
      rangeFill(seek);
      time.textContent = mine ? fmt(eng.el.currentTime) + ' / ' + fmt(dur) : '0:00';
      speed.textContent = rate + '×';
      vr.value = eng.el.muted ? 0 : vol * 100;
      rangeFill(vr);
      vb.replaceChildren(ico(eng.el.muted || vol === 0 ? 'r_volx' : 'r_vol'));
    });
    return card;
  }

  // ---------- a video file ----------
  function video(file) {
    const v = h('video', { class: 'mp-v', preload: 'metadata', playsinline: '', src: blobUrl(file.id) + '#t=0.1', 'aria-label': 'Video: ' + file.name });
    v.volume = vol;
    videos.add(v);
    const btn = h('button', { class: 'mp-ib', type: 'button', 'aria-label': 'Play' }, ico('r_play'));
    const big = h('button', { class: 'mp-big', type: 'button', 'aria-label': 'Play video' }, ico('r_play'));
    const seek = h('input', { type: 'range', class: 'mp-seek', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Seek' });
    const time = h('span', { class: 'mp-time', text: '0:00' });
    const speed = h('button', { class: 'mp-chip', type: 'button', title: 'Playback speed', text: '1×' });
    const vb = h('button', { class: 'mp-ib', type: 'button', title: 'Mute' }, ico('r_vol'));
    const vr = h('input', { type: 'range', class: 'mp-vol', min: 0, max: 100, value: vol * 100, 'aria-label': 'Volume' });
    const pip = document.pictureInPictureEnabled ? h('button', { class: 'mp-ib', type: 'button', title: 'Picture in picture' }, ico('r_pip')) : null;
    const fs = h('button', { class: 'mp-ib', type: 'button', title: 'Full screen' }, ico('r_full'));
    const bar = h('div', { class: 'mp-bar' }, h('div', { class: 'mp-row' }, btn, seek, time), h('div', { class: 'mp-row mp-small' }, speed, vb, vr, h('span', { class: 'sp' }), pip, h('a', { class: 'mp-ib', href: blobUrl(file.id), download: file.name, title: 'Download' }, ico('clip')), fs));
    const card = h('div', { class: 'mp mp-video paused', tabindex: '0', role: 'group', 'aria-label': 'Video: ' + file.name }, v, big, bar);
    const toggle = () => { if (v.paused) v.play().catch(() => toast('Could not play that video!', true)); else v.pause(); };
    let seeking = false, idle = 0;
    const wake = () => { card.classList.remove('idle'); clearTimeout(idle); if (!v.paused) idle = setTimeout(() => card.classList.add('idle'), 2200); };
    const paint = () => {
      const dur = isFinite(v.duration) ? v.duration : 0;
      btn.replaceChildren(ico(v.paused ? 'r_play' : 'r_pause'));
      btn.setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
      card.classList.toggle('paused', v.paused);
      if (!seeking) seek.value = dur ? (v.currentTime / dur) * 1000 : 0;
      rangeFill(seek);
      time.textContent = fmt(v.currentTime) + ' / ' + fmt(dur);
      speed.textContent = v.playbackRate + '×';
      vr.value = v.muted ? 0 : v.volume * 100;
      rangeFill(vr);
      vb.replaceChildren(ico(v.muted || v.volume === 0 ? 'r_volx' : 'r_vol'));
    };
    ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'volumechange', 'ratechange'].forEach((n) => v.addEventListener(n, paint));
    v.addEventListener('play', () => { if (curVideo && curVideo !== v) curVideo.pause(); curVideo = v; if (playing()) eng.el.pause(); wake(); });
    v.addEventListener('pause', wake);
    v.addEventListener('volumechange', () => { if (v.isConnected && !v.muted && Math.abs(v.volume - vol) > 0.001) setVol(v.volume); });
    v.addEventListener('error', () => toast('Could not play that video!', true));
    v.onclick = toggle; big.onclick = toggle; btn.onclick = toggle;
    seek.oninput = () => { seeking = true; rangeFill(seek); };
    seek.onchange = () => { seeking = false; if (isFinite(v.duration)) v.currentTime = (seek.value / 1000) * v.duration; };
    speed.onclick = () => { v.playbackRate = SPEEDS[(SPEEDS.indexOf(v.playbackRate) + 1) % SPEEDS.length]; };
    vr.oninput = () => { v.muted = false; setVol(vr.value / 100); };
    vb.onclick = () => { v.muted = !v.muted; };
    if (pip) pip.onclick = () => { (document.pictureInPictureElement === v ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => toast('Picture in picture is not available here!', true)); };
    fs.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else (card.requestFullscreen ? card.requestFullscreen() : v.requestFullscreen && v.requestFullscreen()).catch(() => {}); };
    card.addEventListener('mousemove', wake);
    card.addEventListener('keydown', (e) => {
      if (e.target !== card) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); wake(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); v.currentTime = Math.max(0, v.currentTime + (e.key === 'ArrowRight' ? 5 : -5)); }
      else if (e.key === 'f') fs.onclick();
    });
    card.addEventListener('click', stop);
    paint();
    return card;
  }

  // ---------- the mini player: follows you from channel to channel while audio plays ----------
  let miniEl = null;
  function mini() {
    if (miniEl && miniEl.isConnected) return;
    const btn = h('button', { class: 'mp-play sm', type: 'button', 'aria-label': 'Play' }, ico('r_play'));
    const title = h('div', { class: 'mp-title', text: '' });
    const time = h('span', { class: 'mp-time', text: '0:00' });
    const seek = h('input', { type: 'range', class: 'mp-seek', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Seek' });
    const x = h('button', { class: 'mp-ib', type: 'button', title: 'Close the player', 'aria-label': 'Close the player', onclick: () => { closeAudio(); el.remove(); miniEl = null; } }, ico('x'));
    const el = h('div', { class: 'mp-mini', role: 'group', 'aria-label': 'Now playing' }, h('div', { class: 'mp-row' }, h('span', { class: 'mp-art sm' }, ico('r_music')), title, x), h('div', { class: 'mp-row' }, btn, seek, time));
    let seeking = false;
    btn.onclick = () => { if (playing()) eng.el.pause(); else { pauseVideo(); eng.el.play().catch(() => {}); } };
    seek.oninput = () => { seeking = true; rangeFill(seek); };
    seek.onchange = () => { seeking = false; if (isFinite(eng.el.duration)) eng.el.currentTime = (seek.value / 1000) * eng.el.duration; };
    miniEl = el;
    document.body.append(el);
    live(el, () => {
      if (!eng.cur) { el.remove(); miniEl = null; return; }
      title.textContent = eng.cur.name;
      btn.replaceChildren(ico(playing() ? 'r_pause' : 'r_play'));
      const dur = isFinite(eng.el.duration) ? eng.el.duration : 0;
      if (!seeking) seek.value = dur ? (eng.el.currentTime / dur) * 1000 : 0;
      rangeFill(seek);
      time.textContent = fmt(eng.el.currentTime) + ' / ' + fmt(dur);
    });
  }

  window.PHP = { audio, video, mini };
})();
