// Syntax highlighting for the message box: colors Keydown marks while you type, like Writeout's Source mode.
// It only ever COLORS text (never bold or bigger), so the colored copy lines up letter for letter with the real box on top of it.
(() => {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sp = (c, t) => '<span class="' + c + '">' + esc(t) + '</span>';
  // the same chip color letters Keydown uses (#R#words# is red, #C#words# is cyan ...)
  const CHIP_HEX = { R: '#ef4444', O: '#f97316', Y: '#eab308', G: '#22c55e', L: '#84cc16', T: '#14b8a6', C: '#06b6d4', B: '#3b82f6', I: '#6366f1', P: '#a855f7', K: '#ec4899', M: '#d946ef', W: '#94a3b8', F: '#94a3b8', D: '#64748b' };
  const BADGE_HEX = { blue: '#2563eb', sky: '#0ea5e9', teal: '#0d9488', green: '#16a34a', lime: '#84cc16', yellow: '#eab308', orange: '#f97316', red: '#dc2626', pink: '#ec4899', purple: '#9333ea', indigo: '#4f46e5', gray: '#64748b' };
  // every Keydown chip family (the group order matters: some parts refer back to an earlier group)
  const CHIP = new RegExp([
    '!{1,3}[^A-Z\\s]{0,2}([A-Z]{1,2})#[^#\\n]+#',
    '\\+\\+([A-Z]{1,2})[!~%:^+?]?[^+\\n]+?\\+\\+',
    '#([A-Z]{1,2})#[^#\\n]+#(?:\\[\\[|[#_~=\\]\\[>-])?',
    '=([A-Z]{1,2})=[^=\\n]+=(?:[A-Z]{1,2}=)?',
    '\\^\\^([A-Z]{1,2})\\^[^^\\n]+\\^\\^',
    '%([A-Z]{1,2})%[^%\\n]+%',
    '\\{badge\\b[^{}\\n]*\\}',
    '#([%^+:;&@?])([A-Z]{1,2})\\7(?:\\$[^$\\n]*\\$|(?!\\7)[^\\n])+\\7',
    '#\\/([A-Z]{1,2})([\\/=~+^%!?#.\\-*@&$|<>_()\\[\\]{}"1-4])(?:(?!\\10)[^\\n])+\\10',
    '(?<![\\w:/])(==|~~|\\/\\/|;;|!!|\\?\\?|,,|__|%%)([A-Z]{1,2})[^A-Za-z0-9\\s](?:(?!\\11)[^\\n])+\\11',
    '\\(\\(([A-Z]{1,2})[^A-Za-z0-9\\s](?:(?!\\)\\))[^\\n])+\\)\\)',
    '%\\d{1,2}%([A-Za-z]+)%[^%\\n]+%##',
    '=\\+([A-Z]{1,2})\\+=[^\\n]+?=\\+[A-Z]{1,2}\\+=',
    '~[A-Z][A-Z0-9-]*~[^~\\n]+~(?:[A-Z][A-Z0-9-]*~)?',
    '#[A-Z]{1,2}(?:\\.[a-z]+)?\\((?:[^()\\n]|\\([^()\\n]*\\))+\\)',
    // the Poolside and Unique styles @plripple-1@text@, and every #<mark>C<mark>text<mark> family (these come last so the groups above keep their numbers)
    '@[a-z][a-z0-9]*-\\d+@(?:(?!@)[^\\n])+@',
    '#(?<gm>[^\\sA-Za-z0-9#]{1,2})[A-Z]{1,2}\\k<gm>(?:(?!\\k<gm>)[^\\n])+\\k<gm>'
  ].join('|'), 'g');
  const OPEN = /^(?:!{1,2}[#^~=+%:;?/-]?[A-Z]{1,2}#|\+\+[A-Z]{1,2}[!~%:^+?]?|#[A-Z]{1,2}#|#[A-Z]{1,2}(?:\.[a-z]+)?\(|=[A-Z]{1,2}=|\^\^[A-Z]{1,2}\^|%[A-Z]{1,2}%|#[%^+:;][A-Z]{1,2}[%^+:;]|\{badge\b ?)/;
  const CLOSE = /(?:\+\+|\^\^|#(?:\[\[|[#_~=\][>-])|[#=%}:;+^)])$/;
  const GEN_OPEN = /^(?:[^A-Za-z0-9\s]+(?:\d{1,2}[^A-Za-z0-9\s]+)?[A-Z]{1,2}[^A-Za-z0-9\s]?|~[A-Z][A-Z0-9-]*~)/;
  const GEN_CLOSE = /(?:[^A-Za-z0-9\s]+(?:[A-Z]{1,2}[^A-Za-z0-9\s]*)?|~[A-Z][A-Z0-9-]*~)$/;
  // the inline marks outside chips: code, mentions and emojis, bold, underline, strike, italic, links
  const INLINE = /(`[^`\n]+`)|(<@&?\d+>|<:[a-zA-Z0-9_]{2,32}:\d+>|(?<![\w])@(?:everyone|here)\b)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\n]+\))|(https?:\/\/[^\s<>)]+)|(\{\/?[a-z][\w-]*\})|(\[(?:[A-Z]{1,2}|#[0-9a-fA-F]{3,8})\](?=__|~_|-_))/g;
  function inline(t) {
    let out = '', last = 0, m;
    INLINE.lastIndex = 0;
    while ((m = INLINE.exec(t))) {
      out += esc(t.slice(last, m.index));
      const s = m[0];
      if (m[1]) out += sp('h-code', s);
      else if (m[2]) out += sp('h-men', s);
      else if (m[3]) out += sp('h-x', '**') + '<span class="h-b">' + esc(s.slice(2, -2)) + '</span>' + sp('h-x', '**');
      else if (m[4]) out += sp('h-x', '__') + '<span class="h-u">' + esc(s.slice(2, -2)) + '</span>' + sp('h-x', '__');
      else if (m[5]) out += sp('h-x', '~~') + '<span class="h-s">' + esc(s.slice(2, -2)) + '</span>' + sp('h-x', '~~');
      else if (m[6]) out += sp('h-x', '*') + '<span class="h-i">' + esc(s.slice(1, -1)) + '</span>' + sp('h-x', '*');
      else if (m[7]) { const k = s.indexOf(']('); out += sp('h-x', '[') + sp('h-l', s.slice(1, k)) + sp('h-x', s.slice(k)); }
      else if (m[9] || m[10]) out += sp('h-x', s);
      else out += sp('h-l', s);
      last = m.index + s.length;
    }
    return out + esc(t.slice(last));
  }
  // chips whose opener and closer are told apart by their shape (written so a new family needs no change here)
  const SHAPE_OPEN = /^(?:#(?<m>[^\sA-Za-z0-9#]{1,2})[A-Z]{1,2}\k<m>|(?<at>@[a-z][a-z0-9]*-\d+@)|(?<pc>%\d{1,2}%[A-Za-z]+%))/;
  function shapeParts(c) {
    const o = SHAPE_OPEN.exec(c); if (!o) return null;
    const g = o.groups;
    return { op: o[0], cl: g.m || (g.at ? '@' : g.pc ? '%##' : '') };
  }
  function chip(c) {
    const isBadge = /^\{badge/.test(c);
    let hex = '';
    if (isBadge) {
      const w = (/\|\s*([a-z]+|#[0-9a-f]{3,6})\s*(?=\||\})/i.exec(c) || [])[1] || '';
      hex = BADGE_HEX[w.toLowerCase()] || (/^#/.test(w) ? w : '');
    } else hex = CHIP_HEX[(/^[^A-Za-z]*([A-Z])/.exec(c) || [])[1]] || '';
    const sh = shapeParts(c);
    const o = sh ? sh.op : (OPEN.exec(c) || GEN_OPEN.exec(c) || [''])[0];
    const rest = c.slice(o.length);
    const cl = sh ? sh.cl : (CLOSE.exec(rest) || GEN_CLOSE.exec(rest) || [''])[0];
    const mid = rest.slice(0, rest.length - cl.length);
    return '<span class="h-chip"' + (hex ? ' style="--chipc:' + hex + '"' : '') + '>' + sp('o', o) + '<span class="t">' + inline(mid) + '</span>' + sp('o', cl) + '</span>';
  }
  function withChips(line) {
    let out = '', last = 0, m;
    CHIP.lastIndex = 0;
    while ((m = CHIP.exec(line))) {
      out += inline(line.slice(last, m.index)) + chip(m[0]);
      last = m.index + m[0].length;
      if (m[0].length === 0) CHIP.lastIndex++;
    }
    return out + inline(line.slice(last));
  }
  function html(text) {
    let fence = false;
    const lines = String(text).split('\n').map((line) => {
      let m;
      if (/^\s*```/.test(line)) { fence = !fence; return sp('h-code', line); }
      if (fence) return sp('h-code', line);
      if ((m = /^(\s*)(#{1,6}|#=)(\s+)(.*)$/.exec(line))) return esc(m[1]) + sp('h-h', m[2] + m[3]) + '<span class="h-h">' + withChips(m[4]) + '</span>';
      if ((m = /^(\s*)(!>|\?>|>>|%>|\*>|\+>|->|=>|~>|\$>|#>|\^>|@>|&>|>)(\s+)(.*)$/.exec(line))) return esc(m[1]) + sp('h-q', m[2]) + esc(m[3]) + withChips(m[4]);
      if ((m = /^(\s*)(-#)(\s+)(.*)$/.exec(line))) return esc(m[1]) + sp('h-q', m[2]) + esc(m[3]) + '<span class="h-q">' + withChips(m[4]) + '</span>';
      if ((m = /^(\s*)([*+\-.~=])(\s+)(.*)$/.exec(line))) return esc(m[1]) + sp('h-q', m[2]) + esc(m[3]) + withChips(m[4]);
      return withChips(line);
    });
    return lines.join('\n') + '\u200b';
  }
  window.PHHL = { html };
})();
