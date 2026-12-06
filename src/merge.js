// Overshare's merge: two people edit the same text at once, and both sets of changes are kept (a three-way merge by lines).
// It runs in the Worker (to merge what people send) and in the browser (to merge what comes back while you type).
// merge(base, theirs, mine): `base` is the text both started from, `theirs` is what the server holds now, `mine` is the text being saved.
// Changes in different places are all kept. If both changed the same lines, `mine` wins for those lines (the server keeps a history, so nothing is lost).

function diffHunks(a, b) {
  // each hunk replaces a[s..e) with rep
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const A = a.slice(p, a.length - q), B = b.slice(p, b.length - q);
  if (!A.length && !B.length) return [];
  if (!A.length || !B.length || A.length * B.length > 1500000) return [{ s: p, e: a.length - q, rep: B }];
  const n = A.length, m = B.length, w = m + 1;
  const L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = A[i] === B[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  const out = [];
  let i = 0, j = 0, cur = null;
  const close = () => { if (cur) { out.push(cur); cur = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { close(); i++; j++; continue; }
    if (!cur) cur = { s: p + i, e: p + i, rep: [] };
    if (j < m && (i >= n || L[i * w + j + 1] >= L[(i + 1) * w + j])) { cur.rep.push(B[j]); j++; }
    else { cur.e = p + i + 1; i++; }
  }
  close();
  return out;
}

// the three-way merge on arrays (lines first; inside a clash it runs again on the characters of those lines)
function mergeArr(a, A, B, deep) {
  let hs = diffHunks(a, A).map((h) => ({ ...h, w: 0 }));
  const hc = diffHunks(a, B).map((h) => ({ ...h, w: 1 }));
  // both sides added the same thing in the same spot (or one added what the other started): keep it once
  const prefix = (x, y) => x.length <= y.length && x.every((v, i) => v === y[i]);
  hs = hs.filter((x) => !hc.some((y) => x.s === y.s && x.e === y.e && x.e === x.s && prefix(x.rep, y.rep)));
  for (const x of hs) { const y = hc.find((z) => z.s === x.s && z.e === x.e && z.e === z.s && x.e === x.s && prefix(z.rep, x.rep) && z.rep.length < x.rep.length); if (y) y.rep = []; }
  const all = hs.concat(hc).sort((x, y) => x.s - y.s || x.e - y.e || x.w - y.w);
  const clusters = [];
  for (const h of all) {
    const c = clusters[clusters.length - 1];
    if (c && h.s < c.end) { c.hunks.push(h); c.end = Math.max(c.end, h.e); }
    else clusters.push({ s: h.s, end: h.e, hunks: [h] });
  }
  const out = [];
  let pos = 0;
  const apply = (c, hunks) => {
    const o = [];
    let p = c.s;
    for (const h of hunks) { for (; p < h.s; p++) o.push(a[p]); o.push(...h.rep); p = Math.max(p, h.e); }
    for (; p < c.end; p++) o.push(a[p]);
    return o;
  };
  for (const c of clusters) {
    for (; pos < c.s; pos++) out.push(a[pos]);
    const mixed = c.hunks.some((h) => h.w === 0) && c.hunks.some((h) => h.w === 1);
    if (!mixed) out.push(...apply(c, c.hunks));
    else if (deep === 0) {
      // both changed these lines: try again letter by letter, so two people typing in the same line both keep their words
      const j = (arr) => arr.join('\n');
      const T = j(apply(c, c.hunks.filter((h) => h.w === 0))), M = j(apply(c, c.hunks.filter((h) => h.w === 1)));
      const region = j(a.slice(c.s, c.end));
      if (T.length + M.length + region.length > 6000) out.push(...apply(c, c.hunks.filter((h) => h.w === 1)));
      else out.push(...mergeArr([...region], [...T], [...M], 1).join('').split('\n'));
    } else out.push(...apply(c, c.hunks.filter((h) => h.w === 1)));
    pos = Math.max(pos, c.end);
  }
  for (; pos < a.length; pos++) out.push(a[pos]);
  return out;
}

// for JSON files (.tk, .zr ...): line by line only, never letter by letter, so the result stays valid JSON
export function mergeStrict(base, theirs, mine) {
  if (theirs === mine) return mine;
  if (base === theirs) return mine;
  if (base === mine) return theirs;
  return mergeArr(base.split('\n'), theirs.split('\n'), mine.split('\n'), 1).join('\n');
}

export function merge(base, theirs, mine) {
  if (theirs === mine) return mine;
  if (base === theirs) return mine;
  if (base === mine) return theirs;
  return mergeArr(base.split('\n'), theirs.split('\n'), mine.split('\n'), 0).join('\n');
}

// where the caret should go after the text under it changed from `oldText` to `newText`
export function moveCaret(oldText, newText, caret) {
  let p = 0;
  while (p < oldText.length && p < newText.length && oldText[p] === newText[p]) p++;
  if (caret <= p) return caret;
  let q = 0;
  while (q < oldText.length - p && q < newText.length - p && oldText[oldText.length - 1 - q] === newText[newText.length - 1 - q]) q++;
  if (caret >= oldText.length - q) return newText.length - (oldText.length - caret);
  return Math.min(newText.length - q, Math.max(p, caret));
}
