// Phosphor voice channels: browsers talk to each other directly (WebRTC). The server only passes the hellos along.
(() => {
  'use strict';
  const A = window.PHA;
  const { api, toast } = A;
  const { S } = window.PH;
  const V = { ch: null, server: null, pcs: new Map(), pending: new Map(), local: null, muted: false, deaf: false, audios: new Map(), meters: new Map(), ice: [], timer: 0, ctx: null };
  V.videos = new Map(); V.vEls = new Map(); V.senders = new Map(); V.state = new Map(); V.screen = null;
  // cameras: your own (V.cam), who has theirs on (V.camEls: a <video> per person), and which incoming picture is a camera and which is a screen (V.kinds)
  V.cam = null; V.camSenders = new Map(); V.camEls = new Map(); V.cams = new Map(); V.kinds = new Map(); V.pendingV = new Map();
  S.voice = {}; // channelId -> [{ user, muted, deaf }]
  S.speaking = new Set();
  window.PHVC = V;

  const redraw = () => { A.renderSide(); if (window.PHVV) window.PHVV.refresh(); };
  function setStates(list) {
    S.voice = {};
    for (const v of list || []) (S.voice[v.channel_id] ||= []).push({ user: v.user, muted: v.muted, deaf: v.deaf });
  }
  function onState(d) {
    // a person is in one place at a time, so take them out of every other channel first
    const uid = d.user ? d.user.id : d.user_id;
    for (const k of Object.keys(S.voice)) if (Number(k) !== d.channel_id) S.voice[k] = S.voice[k].filter((x) => x.user.id !== uid);
    const arr = (S.voice[d.channel_id] ||= []);
    const i = arr.findIndex((x) => x.user.id === uid);
    if (d.left) {
      if (i >= 0) arr.splice(i, 1);
      if (V.ch === d.channel_id && uid !== S.me.id) drop(uid);
    } else if (i >= 0) {
      arr[i].muted = d.muted;
      arr[i].deaf = d.deaf;
    } else arr.push({ user: d.user, muted: d.muted, deaf: d.deaf });
    redraw();
  }

  function level(analyser, buf) {
    analyser.getByteTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      s += v * v;
    }
    return Math.sqrt(s / buf.length);
  }
  function meter(stream, uid) {
    try {
      V.ctx = V.ctx || new (window.AudioContext || window.webkitAudioContext)();
      const src = V.ctx.createMediaStreamSource(stream);
      const an = V.ctx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      V.meters.set(uid, { an, buf: new Uint8Array(an.fftSize) });
    } catch (e) {
      /* no meters, the call still works */
    }
    if (!V.timer) V.timer = setInterval(tick, 160);
  }
  function tick() {
    let changed = false;
    for (const [uid, m] of V.meters) {
      let on = level(m.an, m.buf) > 0.035;
      if (uid === S.me.id && V.muted) on = false;
      if (on !== S.speaking.has(uid)) {
        if (on) S.speaking.add(uid);
        else S.speaking.delete(uid);
        changed = true;
      }
    }
    if (changed) for (const e of document.querySelectorAll('[data-vu]')) e.classList.toggle('speaking', S.speaking.has(Number(e.dataset.vu)));
  }

  async function signal(to, data) {
    try {
      await api('POST', '/api/voice/signal', { to, data });
    } catch (e) {
      /* the other person may have just left */
    }
  }
  // ---------- one connection per person (audio, and a shared screen when someone has one) ----------
  const setState = (uid, st) => { if (V.state.get(uid) !== st) { V.state.set(uid, st); redraw(); } };
  function unlock() {
    try { if (V.ctx && V.ctx.state === 'suspended') V.ctx.resume(); } catch (e) { /* fine */ }
    for (const a of V.audios.values()) a.play().catch(() => {});
    for (const v of V.vEls.values()) v.play().catch(() => {});
    for (const v of V.camEls.values()) v.play().catch(() => {});
  }
  ['click', 'keydown', 'touchstart'].forEach((n) => document.addEventListener(n, unlock, true));
  function connect(uid, initiator) {
    if (V.pcs.has(uid)) return V.pcs.get(uid);
    const pc = new RTCPeerConnection({ iceServers: V.ice });
    pc._polite = S.me.id > uid;   // if both sides offer at once, the polite one steps back
    pc._making = false;
    pc._ready = false;            // set when the call is up: from then on, adding or removing a track renegotiates by itself
    V.pcs.set(uid, pc);
    setState(uid, 'connecting');
    for (const t of V.local.getTracks()) pc.addTrack(t, V.local);
    pc.onicecandidate = (e) => e.candidate && signal(uid, { type: 'ice', candidate: e.candidate });
    pc.ontrack = (e) => {
      if (e.track.kind === 'video') { placeVideo(uid, e.streams[0] || new MediaStream([e.track]), e.track); return; }
      let a = V.audios.get(uid);
      if (!a) {
        a = new Audio();
        a.autoplay = true;
        V.audios.set(uid, a);
      }
      a.srcObject = e.streams[0];
      a.muted = V.deaf;
      a.play().catch(() => { if (!V.blockedToast) { V.blockedToast = true; toast('Click anywhere on the page to start the sound!'); } });
      meter(e.streams[0], uid);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        pc._ready = true;
        setState(uid, 'connected');
        if (V.screen && !V.senders.get(uid)) addScreenTo(uid, pc);
        if (V.cam && !V.camSenders.get(uid)) addCamTo(uid, pc);
      } else if (pc.connectionState === 'disconnected') {
        setState(uid, 'connecting');
        setTimeout(() => { if (V.pcs.get(uid) === pc && pc.connectionState === 'disconnected' && pc.restartIce) pc.restartIce(); }, 3000);
      } else if (pc.connectionState === 'failed') {
        setState(uid, 'failed');
        toast('Could not connect the call to someone (their network may be blocking it)!', true);
      }
    };
    pc.onnegotiationneeded = async () => {
      if (!pc._ready) return;
      try {
        pc._making = true;
        await pc.setLocalDescription();
        signal(uid, { type: 'offer', sdp: pc.localDescription.sdp });
      } catch (e) { /* the other person may have just left */ } finally { pc._making = false; }
    };
    if (initiator) {
      pc.createOffer().then((o) => pc.setLocalDescription(o).then(() => signal(uid, { type: 'offer', sdp: pc.localDescription.sdp })));
    }
    return pc;
  }
  async function onSignal(d) {
    if (!V.ch) return;
    const { from, data } = d;
    if (data && data.type === 'vkind') {   // "this picture is a camera / a screen": it can arrive before or after the picture itself
      const key = from + ':' + data.id;
      V.kinds.set(key, data.kind === 'camera' ? 'camera' : 'screen');
      const p = V.pendingV.get(key);
      if (p) { V.pendingV.delete(key); placeVideo(...p); }
      return;
    }
    let pc = V.pcs.get(from);
    if (data.type === 'offer') {
      if (pc && pc._ready) {
        // the call is already up: this is a change (a screen was shared or stopped), so it is answered on the same connection
        const collision = pc._making || pc.signalingState !== 'stable';
        if (collision && !pc._polite) return;
        if (collision) await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      } else {
        if (pc) {
          pc.close();
          V.pcs.delete(from);
        }
        pc = connect(from, false);
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      }
      for (const c of V.pending.get(from) || []) await pc.addIceCandidate(c).catch(() => {});
      V.pending.delete(from);
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      signal(from, { type: 'answer', sdp: pc.localDescription.sdp });
    } else if (data.type === 'answer' && pc) {
      await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp }).catch(() => {});
      for (const c of V.pending.get(from) || []) await pc.addIceCandidate(c).catch(() => {});
      V.pending.delete(from);
    } else if (data.type === 'ice') {
      if (pc && pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else (V.pending.get(from) || V.pending.set(from, []).get(from)).push(data.candidate);
    }
  }

  // ---------- sharing your screen ----------
  // a picture came in: work out whether it is somebody's camera or their shared screen (they tell us in a small note; without one it is a screen)
  function placeVideo(uid, stream, track) {
    const key = uid + ':' + stream.id;
    const kind = V.kinds.get(key);
    if (kind === 'camera') return showCam(uid, stream, track);
    if (kind === 'screen') return showScreen(uid, stream, track);
    V.pendingV.set(key, [uid, stream, track]);
    setTimeout(() => { const p = V.pendingV.get(key); if (p) { V.pendingV.delete(key); showScreen(...p); } }, 900);
  }
  function showCam(uid, stream, track) {
    let v = V.camEls.get(uid);
    if (!v) {
      v = document.createElement('video');
      v.autoplay = true;
      v.playsInline = true;
      v.muted = true;   // the voice comes through the call's sound, this is only the picture
      V.camEls.set(uid, v);
    }
    v.srcObject = stream;
    v.play().catch(() => {});
    V.cams.set(uid, stream);
    const check = () => setTimeout(() => {
      const live = stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
      if (!live && V.cams.get(uid) === stream && uid !== S.me.id) { V.cams.delete(uid); V.camEls.delete(uid); redraw(); }
    }, 600);
    track.onended = check;
    track.onmute = check;
    track.onunmute = () => { if (!V.camEls.has(uid)) showCam(uid, stream, track); };
    stream.onremovetrack = check;
    redraw();
  }
  function showScreen(uid, stream, track) {
    let v = V.vEls.get(uid);
    if (!v) {
      v = document.createElement('video');
      v.autoplay = true;
      v.playsInline = true;
      v.muted = true;   // a shared screen is only a picture here: the call's sound comes through the voices
      V.vEls.set(uid, v);
    }
    v.srcObject = stream;
    v.play().catch(() => {});
    V.videos.set(uid, stream);
    const check = () => setTimeout(() => {
      const live = stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted);
      if (!live && V.videos.get(uid) === stream && uid !== S.me.id) { V.videos.delete(uid); V.vEls.delete(uid); redraw(); }
    }, 600);
    track.onended = check;
    track.onmute = check;
    track.onunmute = () => { if (!V.vEls.has(uid)) showScreen(uid, stream, track); };
    stream.onremovetrack = check;
    redraw();
  }
  function addScreenTo(uid, pc) {
    const t = V.screen && V.screen.getVideoTracks()[0];
    if (!t) return;
    signal(uid, { type: 'vkind', id: V.screen.id, kind: 'screen' });
    try { V.senders.set(uid, pc.addTrack(t, V.screen)); } catch (e) { /* already added */ }
  }
  function addCamTo(uid, pc) {
    const t = V.cam && V.cam.getVideoTracks()[0];
    if (!t) return;
    signal(uid, { type: 'vkind', id: V.cam.id, kind: 'camera' });
    try { V.camSenders.set(uid, pc.addTrack(t, V.cam)); } catch (e) { /* already added */ }
  }
  // ---------- your camera ----------
  async function camera() {
    if (!V.ch) return toast('Join the voice channel first!', true);
    if (V.cam) return stopCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('This browser cannot use a camera here!', true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }, audio: false });
    } catch (e) {
      return toast(e && e.name === 'NotFoundError' ? 'No camera found!' : 'Phosphor needs permission to use your camera!', true);
    }
    V.cam = stream;
    const t = stream.getVideoTracks()[0];
    t.onended = () => stopCamera();
    for (const [uid, pc] of V.pcs) if (pc._ready) addCamTo(uid, pc);
    showCam(S.me.id, stream, t);
    A.sfx('join');
  }
  function stopCamera() {
    if (!V.cam) return;
    for (const [uid, sender] of V.camSenders) { const pc = V.pcs.get(uid); try { if (pc) pc.removeTrack(sender); } catch (e) { /* gone */ } }
    V.camSenders.clear();
    V.cam.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    V.cam = null;
    V.cams.delete(S.me.id);
    V.camEls.delete(S.me.id);
    A.sfx('leave');
    redraw();
  }
  async function share() {
    if (!V.ch) return toast('Join the voice channel first!', true);
    if (V.screen) return stopShare();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return toast('This browser cannot share the screen!', true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
    } catch (e) {
      if (e && e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast('Could not start sharing the screen!', true);
      return;
    }
    V.screen = stream;
    const t = stream.getVideoTracks()[0];
    t.onended = () => stopShare();   // the browser's own "Stop sharing" button
    for (const [uid, pc] of V.pcs) if (pc._ready) addScreenTo(uid, pc);
    showScreen(S.me.id, stream, t);
    A.sfx('join');
  }
  function stopShare() {
    if (!V.screen) return;
    for (const [uid, sender] of V.senders) { const pc = V.pcs.get(uid); try { if (pc) pc.removeTrack(sender); } catch (e) { /* gone */ } }
    V.senders.clear();
    V.screen.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    V.screen = null;
    V.videos.delete(S.me.id);
    V.vEls.delete(S.me.id);
    A.sfx('leave');
    redraw();
  }
  function drop(uid) {
    const pc = V.pcs.get(uid);
    if (pc) pc.close();
    V.pcs.delete(uid);
    const a = V.audios.get(uid);
    if (a) {
      a.srcObject = null;
      V.audios.delete(uid);
    }
    V.meters.delete(uid);
    S.speaking.delete(uid);
    V.senders.delete(uid);
    V.camSenders.delete(uid);
    V.state.delete(uid);
    if (V.vEls.has(uid) && uid !== S.me.id) { V.vEls.delete(uid); V.videos.delete(uid); }
    if (V.camEls.has(uid) && uid !== S.me.id) { V.camEls.delete(uid); V.cams.delete(uid); }
    for (const k of [...V.kinds.keys()]) if (k.startsWith(uid + ':')) V.kinds.delete(k);
  }

  async function join(chId) {
    if (V.ch === chId) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('This browser cannot use a microphone here!', true);
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      return toast('Phosphor needs permission to use your microphone to join voice!', true);
    }
    await leave(true);
    try {
      const r = await api('POST', '/api/voice/' + chId + '/join');
      V.ch = chId;
      V.local = stream;
      V.ice = r.ice;
      V.muted = false;
      V.deaf = false;
      meter(stream, S.me.id);
      unlock();
      A.sfx('join');
      for (const p of r.participants) connect(p.user.id, true);
      const f = A.chanById(chId);
      V.server = f && f.server ? f.server.id : null;
      redraw();
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      toast(e.message, true);
    }
  }
  async function leave(quiet) {
    const was = V.ch;
    stopShare();
    stopCamera();
    if (was && !quiet) A.sfx('leave');
    for (const uid of [...V.pcs.keys()]) drop(uid);
    if (V.local) V.local.getTracks().forEach((t) => t.stop());
    V.meters.delete(S.me.id);
    S.speaking.delete(S.me.id);
    V.local = null;
    V.ch = null;
    if (was) {
      for (const k of Object.keys(S.voice)) S.voice[k] = S.voice[k].filter((x) => x.user.id !== S.me.id);
      if (!quiet) api('POST', '/api/voice/leave').catch(() => {});
    }
    if (!quiet) redraw();
  }
  function pushState() {
    api('PATCH', '/api/voice/state', { muted: V.muted || V.deaf, deaf: V.deaf }).catch(() => {});
  }
  function setMute(on) {
    V.muted = on === undefined ? !V.muted : on;
    if (!V.muted && V.deaf) V.deaf = false, applyDeaf();
    if (V.local) V.local.getAudioTracks().forEach((t) => (t.enabled = !V.muted && !V.deaf));
    pushState();
    redraw();
  }
  function applyDeaf() {
    for (const a of V.audios.values()) a.muted = V.deaf;
  }
  function setDeaf() {
    V.deaf = !V.deaf;
    applyDeaf();
    if (V.local) V.local.getAudioTracks().forEach((t) => (t.enabled = !V.muted && !V.deaf));
    pushState();
    redraw();
  }

  Object.assign(V, { join, leave, setMute, setDeaf, onState, onSignal, setStates, share, stopShare, camera, stopCamera, unlock });
  window.addEventListener('beforeunload', () => {
    if (V.ch) navigator.sendBeacon && navigator.sendBeacon('/api/voice/leave');
  });
})();
