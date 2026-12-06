// Phosphor reaction animations: the chip pops, the number rolls, your own reaction bursts into little emoji, big counts glow gold.
// Everything respects "reduce motion" and the animation speed setting (--dm).
(() => {
  'use strict';
  const { S } = window.PH;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || getComputedStyle(document.documentElement).getPropertyValue('--dm').trim() === '0';
  const speed = () => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dm')); return isFinite(v) && v > 0 ? v : 1; };
  const find = (mid, emoji) => { const row = document.querySelector('[data-mid="' + mid + '"] .rx'); if (!row) return null; return [...row.querySelectorAll('button')].find((b) => b.dataset.emoji === emoji) || null; };
  const glyph = (btn) => { const g = btn.firstElementChild; return g ? g.cloneNode(true) : document.createTextNode(btn.dataset.emoji || '⭐'); };
  const MILESTONES = [5, 10, 25, 50, 100];

  function layer(btn, big) {
    const r = btn.getBoundingClientRect(), box = document.createElement('div');
    box.className = 'rx-fx'; box.style.cssText = 'position:fixed;left:' + (r.left + r.width / 2) + 'px;top:' + (r.top + r.height / 2) + 'px;width:0;height:0;pointer-events:none;z-index:9999';
    document.body.append(box); setTimeout(() => box.remove(), (big ? 1700 : 1300) * speed());
    return box;
  }
  function particle(box, btn, dx, dy, spin, scale, dur, delay) {
    const p = document.createElement('span'); p.className = 'rx-p'; p.append(glyph(btn)); box.append(p);
    p.animate([{ transform: 'translate(-50%,-50%) scale(.2) rotate(0deg)', opacity: 0 }, { transform: 'translate(calc(-50% + ' + dx * 0.55 + 'px),calc(-50% + ' + dy * 0.55 + 'px)) scale(' + scale + ') rotate(' + spin * 0.5 + 'deg)', opacity: 1, offset: 0.35 }, { transform: 'translate(calc(-50% + ' + dx + 'px),calc(-50% + ' + (dy + 26) + 'px)) scale(' + scale * 0.5 + ') rotate(' + spin + 'deg)', opacity: 0 }], { duration: dur * speed(), delay: delay * speed(), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'both' });
  }
  function ring(box, color) {
    const r = document.createElement('span'); r.className = 'rx-ring'; r.style.borderColor = color; box.append(r);
    r.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: .9 }, { transform: 'translate(-50%,-50%) scale(2.6)', opacity: 0 }], { duration: 620 * speed(), easing: 'ease-out', fill: 'both' });
  }
  // a bigger copy of the emoji floats up and sways, like a balloon
  function balloon(box, btn) {
    const p = document.createElement('span'); p.className = 'rx-p rx-big'; p.append(glyph(btn)); box.append(p);
    const sway = 14 + Math.random() * 10, dir = Math.random() < .5 ? -1 : 1;
    p.animate([{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: 'translate(calc(-50% + ' + dir * sway + 'px),calc(-50% - 34px)) scale(1.9)', opacity: 1, offset: .25 }, { transform: 'translate(calc(-50% - ' + dir * sway + 'px),calc(-50% - 78px)) scale(2.1)', opacity: 1, offset: .6 }, { transform: 'translate(calc(-50% + ' + dir * sway * .4 + 'px),calc(-50% - 118px)) scale(1.4)', opacity: 0 }], { duration: 1500 * speed(), easing: 'ease-out', fill: 'both' });
  }
  function react(mid, emoji, kind, mine, count) {
    if (calm()) return;
    requestAnimationFrame(() => {
      const btn = find(mid, emoji);
      if (!btn) return;
      const span = btn.querySelector('span:last-child');
      if (kind === 'reaction_remove') { btn.classList.add('rx-dip'); setTimeout(() => btn.classList.remove('rx-dip'), 400 * speed()); if (span) span.classList.add('rx-roll-down'); return; }
      btn.classList.add(count === 1 ? 'rx-new' : 'rx-pop'); setTimeout(() => btn.classList.remove('rx-new', 'rx-pop'), 700 * speed());
      if (span) { span.classList.add('rx-roll'); setTimeout(() => span.classList.remove('rx-roll'), 500 * speed()); }
      const hype = MILESTONES.includes(count);
      if (hype) { btn.classList.add('rx-hype'); setTimeout(() => btn.classList.remove('rx-hype'), 1600 * speed()); }
      if (!mine && !hype) { const box = layer(btn); ring(box, 'rgba(255,255,255,.5)'); return; }
      const box = layer(btn, true), n = hype ? 14 : 8;
      ring(box, hype ? '#fbbf24' : 'var(--accent, #ff9b3d)');
      for (let i = 0; i < n; i++) { const a = (Math.PI * 2 * i) / n + Math.random() * .5, d = 34 + Math.random() * (hype ? 70 : 46); particle(box, btn, Math.cos(a) * d, Math.sin(a) * d - 26, (Math.random() - .5) * 360, .55 + Math.random() * .55, 900 + Math.random() * 500, Math.random() * 90); }
      if (mine) balloon(box, btn);
    });
  }
  window.PHX = { react };
})();
