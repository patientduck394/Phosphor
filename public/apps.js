// Phosphor Apps: make bots in BotScript (a Python-like language), test them, and add them to servers. Uncopyright.
// PHAPP.manager() is "My apps". PHAPP.serverApps(server) is the Apps window of one server. Both are opened from the menus.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast } = A;
  const { S, P } = window.PH;

  // ---------- syntax highlighting (own tokenizer, no outside code) ----------
  const KW = new Set('def return if elif else while for in break continue pass and or not is lambda try except finally raise global'.split(' '));
  const FUNCS = new Set(('send reply edit delete react unreact pin unpin mention timeout untimeout kick ban warn store_get store_set store_remove store_keys store_add random randint choice shuffle now today timestamp log tr cmd on ' +
    'new_design load_design my_design save_design send_design print len range str int float bool list dict sum min max abs round sorted reversed enumerate zip map filter any all type isinstance').split(' '));
  const GLOBALS = new Set(['last_message', 'bot', 'server', 'channel', 'msg']);
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const sp = (c, s) => '<span class="ap-' + c + '">' + esc(s) + '</span>';
  const TOKENS = /(#[^\n]*)|("""[\s\S]*?"""|[fFrR]{0,2}"(?:\\.|[^"\\\n])*"|[fFrR]{0,2}'(?:\\.|[^'\\\n])*')|(@[A-Za-z_]\w*)|(\b\d[\d_]*\.?\d*\b)|([A-Za-z_]\w*)|([\s\S])/g;
  function highlight(code) {
    let out = '', m, prev = '';
    TOKENS.lastIndex = 0;
    while ((m = TOKENS.exec(code))) {
      if (m[1] !== undefined) { out += '<span class="ap-c">' + esc(m[1]).replace(/(@\w+)/g, '<span class="ap-meta">$1</span>') + '</span>'; continue; }
      if (m[2] !== undefined) { out += /^[fF]/.test(m[2]) ? '<span class="ap-s">' + esc(m[2]).replace(/(\{[^{}\n]*\})/g, '</span><span class="ap-i">$1</span><span class="ap-s">') + '</span>' : sp('s', m[2]); prev = ''; continue; }
      if (m[3] !== undefined) { out += sp('d', m[3]); prev = ''; continue; }
      if (m[4] !== undefined) { out += sp('n', m[4]); prev = ''; continue; }
      if (m[5] !== undefined) {
        const w = m[5], rest = code.slice(TOKENS.lastIndex).match(/^\s*(.)/);
        if (KW.has(w)) { out += sp('k', w); prev = w; continue; }
        if (w === 'True' || w === 'False' || w === 'None') { out += sp('b', w); prev = ''; continue; }
        if (prev === 'def') { out += sp('f', w); prev = ''; continue; }
        if (GLOBALS.has(w)) { out += sp('g', w); prev = ''; continue; }
        if (FUNCS.has(w)) { out += sp('bi', w); prev = ''; continue; }
        if (rest && rest[1] === '(') { out += sp('fc', w); prev = ''; continue; }
        out += esc(w); prev = ''; continue;
      }
      out += esc(m[6]); if (/\S/.test(m[6])) prev = '';
    }
    return out;
  }

  const MONO = '"JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace';
const STYLE = `
/* Phosphor forces DM Sans on everything with !important, so the code font needs a rule that is more specific than that one */
html body .ap-ed,html body .ap-ed *,html body .ap-gut,html body .ap-act,html body .ap-act *,html body .ap-log,html body .ap-log *,html body .ap-doc code{font-family:${MONO}!important;font-variant-ligatures:normal}
.ap-modal{width:min(1040px,100%);height:min(780px,92vh)}
.ap-modal .mb{padding:0;display:flex;min-height:0;flex:1}
.ap{display:grid;grid-template-columns:230px 1fr;width:100%;min-height:0}
.ap-side{border-right:1px solid var(--line);padding:12px;display:flex;flex-direction:column;gap:8px;overflow:auto;background:color-mix(in srgb,var(--bg2) 55%,transparent)}
.ap-side h5{margin:6px 4px 2px;font-size:11px;letter-spacing:.09em;text-transform:uppercase;color:var(--dim)}
.ap-item{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;border:1px solid transparent;background:transparent;color:var(--text);text-align:left;cursor:pointer;transition:.15s}
.ap-item:hover{background:var(--hover)}
.ap-item.on{background:color-mix(in srgb,var(--accent) 18%,transparent);border-color:color-mix(in srgb,var(--accent) 45%,transparent)}
.ap-badge{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;font-weight:800;font-size:13px;color:#fff;flex:none;text-shadow:0 1px 2px rgba(0,0,0,.3)}
.ap-item b{display:block;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-item small{display:block;color:var(--dim);font-size:11.5px}
.ap-main{padding:16px 18px 20px;overflow:auto;display:flex;flex-direction:column;gap:14px;min-width:0}
.ap-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.ap-row>.grow{flex:1;min-width:140px}
.ap-lab{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);margin:0 0 4px}
.ap-in{width:100%;box-sizing:border-box;padding:9px 11px;border-radius:10px;border:1px solid var(--line);background:var(--input,var(--bg2));color:var(--text);font:inherit}
.ap-in:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent)}
.ap-ed{position:relative;border-radius:14px;border:1px solid var(--line);background:#0b1217;overflow:hidden;min-height:300px}
.ap-ed:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent)}
.ap-ed pre,.ap-ed textarea{margin:0;border:0;padding:14px 14px 14px 54px;font:12.5px/1.6 ${MONO};tab-size:4;white-space:pre;width:100%;box-sizing:border-box;min-height:300px;letter-spacing:0}
.ap-ed pre{position:absolute;inset:0;overflow:hidden;pointer-events:none;color:#d8e6ec}
.ap-ed textarea{position:relative;display:block;background:transparent!important;color:transparent!important;-webkit-text-fill-color:transparent;caret-color:#fff;resize:none;outline:none!important;box-shadow:none!important;border:0!important;border-radius:0!important;overflow:auto;height:340px}
.ap-ed textarea::selection{background:rgba(0,229,255,.28);color:transparent}
.ap-gut{position:absolute;left:0;top:0;bottom:0;width:40px;padding:14px 8px 14px 0;box-sizing:border-box;text-align:right;color:#6f8791;opacity:.7;font:12.5px/1.6 ${MONO};background:#08100f12;background:rgba(0,0,0,.25);border-right:1px solid rgba(255,255,255,.07);overflow:hidden;white-space:pre;pointer-events:none;user-select:none}
.ap-c{color:#6f8c96;font-style:italic}.ap-meta{color:#ffb454;font-style:normal;font-weight:600}.ap-s{color:#9be29f}.ap-i{color:#e6a6f5}.ap-n{color:#ffb26b}.ap-k{color:#d99cf7;font-weight:600}.ap-b{color:#ffb26b;font-weight:600}.ap-f{color:#7cc4ff;font-weight:700}.ap-fc{color:#7cc4ff}.ap-bi{color:#5fe0ef}.ap-g{color:#ff9b3d;font-weight:600}.ap-d{color:#e6a6f5;font-weight:600}
.ap-pic{width:76px;height:76px;border-radius:50%;overflow:hidden;flex:none;display:grid;place-items:center;font-weight:800;font-size:26px;color:#fff;border:3px solid var(--line)}.ap-pic img{width:100%;height:100%;object-fit:cover}
.ap-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--line);background:var(--bg3);color:var(--dim);cursor:pointer;user-select:none}
.ap-chip.on{background:color-mix(in srgb,var(--accent) 22%,transparent);border-color:var(--accent);color:var(--text)}
.ap-chip.lic{background:rgba(52,211,153,.15);border-color:transparent;color:#34d399;cursor:default}
.ap-card{padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:color-mix(in srgb,var(--bg2) 60%,transparent);display:flex;flex-direction:column;gap:8px}
.ap-card h4{margin:0;font-size:13px}
.ap-act{display:flex;gap:8px;align-items:flex-start;padding:6px 10px;border-radius:9px;background:var(--bg3);font:12px/1.5 ${MONO};word-break:break-word}
.ap-act i{font-style:normal;color:var(--cy);font-weight:700;flex:none;min-width:58px}
.ap-err{color:#ff7a7a}.ap-ok{color:#34d399}
.ap-log{font:12px/1.5 ${MONO};color:var(--dim);display:flex;gap:8px}.ap-log.error{color:#ff8a8a}
.ap-empty{text-align:center;color:var(--dim);padding:26px 10px;border:1.5px dashed var(--line);border-radius:14px}
.ap-doc{font-size:12.5px;color:var(--dim);line-height:1.6}.ap-doc code{font-family:${MONO};color:var(--text);background:var(--bg3);padding:1px 6px;border-radius:6px}
.ap-doc dt{margin-top:8px;color:var(--text)}.ap-doc dd{margin:0 0 0 14px}
.ap-sw{position:relative;width:40px;height:23px;flex:none;display:inline-block}.ap-sw input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer;z-index:1}.ap-sw i{position:absolute;inset:0;border-radius:999px;background:var(--bg3);border:1px solid var(--line);transition:.18s}.ap-sw i::after{content:"";position:absolute;left:2px;top:2px;width:17px;height:17px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.35);transition:.18s}.ap-sw input:checked+i{background:var(--accent);border-color:var(--accent)}.ap-sw input:checked+i::after{transform:translateX(17px)}
@media (max-width:760px){.ap{grid-template-columns:1fr}.ap-side{border-right:0;border-bottom:1px solid var(--line);max-height:170px}}
`;
  const injectStyle = () => {
    if (!document.getElementById('ap-font')) { const l = document.createElement('link'); l.id = 'ap-font'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap'; document.head.append(l); }   // JetBrains Mono comes from Google Fonts
    if (document.getElementById('ap-css')) return; const s = document.createElement('style'); s.id = 'ap-css'; s.textContent = STYLE; document.head.append(s); };

  const HUES = [[217, 262], [168, 205], [338, 12], [28, 48], [262, 312], [142, 175], [195, 228], [8, 345]];
  const badge = (name) => {
    let n = 0; for (const c of String(name)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    const [a, b] = HUES[n % HUES.length], w = String(name).split(/\s+/).filter(Boolean);
    const ini = ((w[0] || '?')[0] + (w[1] ? w[1][0] : (w[0] || '')[1] || '')).toUpperCase();
    return h('div', { class: 'ap-badge', text: ini, style: `background:linear-gradient(135deg,hsl(${a} 80% 58%),hsl(${b} 78% 50%))` });
  };
  const POWERS = [['send', 'Send messages'], ['react', 'React'], ['moderate', 'Moderate'], ['designs', 'Share Pally designs']];
  const POWER_TIP = { send: 'Post messages and edit its own', react: 'Add reactions', moderate: 'Delete messages, pin, time out, warn, kick and ban, using the power of whoever installed it', designs: 'Post designs made in Pally (needs Send too)' };
  const flip = (checked, on) => { const i = h('input', { type: 'checkbox', onchange: () => on(i.checked) }); i.checked = !!checked; return h('label', { class: 'ap-sw' }, i, h('i')); };

  // ---------- the code editor ----------
  function editor(initial, onChange) {
    const pre = h('pre', { 'aria-hidden': 'true' }), gut = h('div', { class: 'ap-gut', 'aria-hidden': 'true' }), ta = h('textarea', { spellcheck: 'false', wrap: 'off', 'aria-label': 'BotScript code' });
    ta.value = initial;
    // Phosphor styles every textarea with !important, so the see-through look is set on the element itself
    for (const [k, v] of [['background', 'transparent'], ['border', '0'], ['box-shadow', 'none'], ['outline', 'none'], ['border-radius', '0'], ['color', 'transparent']]) ta.style.setProperty(k, v, 'important');
    const sync = () => {
      pre.innerHTML = highlight(ta.value) + '\n';
      const n = Math.max(ta.value.split('\n').length, 16);
      gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
      pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop;
    };
    ta.addEventListener('input', () => { sync(); onChange && onChange(); });
    ta.addEventListener('scroll', () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gut.scrollTop = ta.scrollTop; });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const s = ta.selectionStart, t = ta.selectionEnd;
        ta.value = ta.value.slice(0, s) + '    ' + ta.value.slice(t); ta.selectionStart = ta.selectionEnd = s + 4; sync(); onChange && onChange();
      } else if (e.key === 'Enter') {   // keep the indentation of the line above (and one more after a colon)
        const s = ta.selectionStart, line = ta.value.slice(0, s).split('\n').pop(), ind = /^\s*/.exec(line)[0] + (/:\s*$/.test(line) ? '    ' : '');
        if (ind) { e.preventDefault(); ta.value = ta.value.slice(0, s) + '\n' + ind + ta.value.slice(ta.selectionEnd); ta.selectionStart = ta.selectionEnd = s + 1 + ind.length; sync(); onChange && onChange(); }
      }
    });
    const el = h('div', { class: 'ap-ed' }, pre, gut, ta);
    sync();
    return { el, get: () => ta.value, set: (v) => { ta.value = v; sync(); } };
  }

  const REFERENCE = () => h('div', { class: 'ap-doc' },
    h('p', { html: 'New to this? <a href="https://radii-office.com/docs.html#/botscript-guide" target="_blank" rel="noopener">Read the step by step guide</a>!' }),
    h('p', { html: 'A <b>BotScript</b> app reacts to things that happen in the server. It is written in a Python-like language. Start the script with <code># @license = Unlicense</code> if you want to share it!' }),
    h('dl', { html: `
<dt><code>@tr("hello")</code> then <code>def f(msg):</code></dt><dd>A trigger: runs when a message contains the words. <code>mode="starts"</code>, <code>"ends"</code>, <code>"exact"</code> or <code>"word"</code>, and <code>channel="general"</code>, and a list of words works too.</dd>
<dt><code>@cmd("roll")</code></dt><dd>Runs for <code>!roll 20</code>. <code>msg.args</code> is the list of words after it and <code>msg.rest</code> is the whole rest.</dd>
<dt><code>@on("join")</code> <code>@on("reaction")</code> <code>@on("message")</code></dt><dd>Someone joined, someone reacted, or any message at all.</dd>
<dt><code>msg</code></dt><dd><code>id</code>, <code>content</code>, <code>author</code>, <code>author_name</code>, <code>author_id</code>, <code>channel</code>, <code>mentions</code>, <code>match</code>.</dd>
<dt><code>send(text)</code> <code>reply(text)</code> <code>edit(id, text)</code> <code>delete(id)</code></dt><dd><code>send</code> returns a message id. <code>last_message</code> is the list of the newest messages in the channel, newest first: <code>last_message[0]</code> is the latest and <code>last_message[1]</code> the one before it (each has <code>id</code>, <code>content</code>, <code>author</code>, <code>is_bot</code> and <code>mine</code>). A message the app sends is added at the front right away, and <code>last_message</code> can be used wherever an id goes. Pass <code>channel="name"</code> to send somewhere else.</dd>
<dt><code>react("🎉", id)</code> <code>unreact</code> <code>pin</code> <code>unpin</code></dt><dd>The id is optional and then means the message that set the app off. Use <code>last_message</code> (or <code>last_message[1]</code>) for another recent message.</dd>
<dt><code>timeout(user, seconds, reason)</code> <code>untimeout</code> <code>kick</code> <code>ban</code> <code>warn</code></dt><dd>Moderation. Needs the Moderate power, and works with the power of whoever installed the app. It never touches the owner, other apps, or people ranked above the installer.</dd>
<dt><code>store_get(key, default)</code> <code>store_set</code> <code>store_add</code> <code>store_remove</code> <code>store_keys</code></dt><dd>What the app remembers in each server.</dd>
<dt><code>new_design(w, h, color)</code> <code>load_design(link)</code> <code>my_design(name)</code></dt><dd>Pally designs. <code>load_design</code> makes a private copy of the design behind a Pally view link (write the link in the script, or send it in the message), so you never change the original.</dd>
<dt><code>d.add_text(text, x, y, w, size, color=..)</code> <code>d.add_shape(kind, x, y, w, h, fill)</code> <code>d.elements()</code> <code>d.find(id_or_name)</code> <code>d.edit(id, fill=..)</code> <code>d.set_text(id, text)</code> <code>d.remove(id)</code> <code>d.background(color)</code></dt><dd>Work on the app's own copy of a design.</dd>
<dt><code>send_design(d, text="...")</code> <code>save_design(d, "name")</code></dt><dd><code>send_design</code> posts the design as a <b>PNG picture</b> (drawn by Pally, so it looks just like it does in Pally). Add <code>mode="link"</code> (or use <code>send_design_link(d)</code>) to post a permanent Pally view link instead, or <code>mode="both"</code> for the picture and the link. <code>save_design</code> keeps the design for later in the app's own Pally.</dd>
<dt><code>set_name(text)</code> <code>set_bio(text)</code> <code>set_status(text)</code> <code>set_color("#ff9b3d")</code> <code>set_avatar(design)</code> <code>remove_avatar()</code> <code>set_profile(name=..., bio=...)</code></dt><dd>Change the app's own profile in every server it is in. <code>set_avatar</code> draws a design (a square one looks best) as the profile picture. At most 12 profile changes per hour.</dd>
<dt><code>randint(a, b)</code> <code>choice(list)</code> <code>shuffle(list)</code> <code>now()</code> <code>today()</code> <code>timestamp()</code> <code>log(text)</code></dt><dd>Helpers. <code>log</code> shows in the app's log.</dd>` }),
    h('p', { html: 'An app can do up to ' + 25 + ' things per event and never answers other apps. A script that runs too long is stopped.' }));

  // ---------- My apps ----------
  async function manager() {
    injectStyle();
    const body = h('div', { class: 'ap' });
    const m = window.PHS.modal('Apps', body, null, 'ap-modal');
    const side = h('div', { class: 'ap-side' }), main = h('div', { class: 'ap-main' });
    body.append(side, main);
    let list = [], template = '', cur = null;
    const load = async (select) => {
      const d = await api('GET', '/api/bots');
      list = d.bots; template = d.template;
      drawSide();
      if (select) await open(select); else if (cur && list.some((b) => b.id === cur)) await open(cur); else if (list.length) await open(list[0].id); else drawEmpty();
    };
    const drawSide = () => {
      side.textContent = '';
      side.append(h('button', { class: 'btn pri', type: 'button', text: 'New app', onclick: create }));
      side.append(h('button', { class: 'btn', type: 'button', text: 'Browse public apps', onclick: () => browse(null) }));
      side.append(h('a', { class: 'btn', href: 'https://radii-office.com/docs.html#/botscript-guide', target: '_blank', rel: 'noopener', text: 'Read the guide' }));
      side.append(h('h5', { text: 'My apps' }));
      for (const b of list) side.append(h('button', { class: 'ap-item' + (cur === b.id ? ' on' : ''), type: 'button', onclick: () => open(b.id) }, badge(b.name), h('span', {}, h('b', { text: b.name }), h('small', { text: (b.enabled ? 'On' : 'Off') + ' · ' + b.installs + ' server' + (b.installs === 1 ? '' : 's') }))));
      if (!list.length) side.append(h('div', { class: 'ap-doc', text: 'No apps yet. Press New app!' }));
    };
    const drawEmpty = () => { main.textContent = ''; main.append(h('div', { class: 'ap-empty' }, h('b', { text: 'Make your first app!' }), h('p', { text: 'Apps are bots written in BotScript. They answer messages, react, moderate and even make Pally designs.' }), h('button', { class: 'btn pri', type: 'button', text: 'New app', onclick: create }))); main.append(REFERENCE()); };
    const create = async () => {
      try {
        const d = await api('POST', '/api/bots', { code: template });
        if (!d || !d.bot || d.bot.id == null) throw new Error('App creation could not be confirmed. Refresh My Apps before trying again.');
        toast('App made!'); await load(d.bot.id);
      } catch (e) { toast(e.message || 'That did not work!', true); }
    };
    const open = async (id) => {
      cur = id; drawSide();
      let d; try { d = await api('GET', '/api/bots/' + id); } catch (e) { toast(e.message || 'That did not work!', true); return; }
      draw(d);
    };
    const draw = (d) => {
      const b = d.bot; main.textContent = '';
      const name = h('input', { class: 'ap-in', value: b.name, maxlength: 32 }), desc = h('input', { class: 'ap-in', value: b.description, maxlength: 200, placeholder: 'What does it do?' });
      let enabled = b.enabled, pub = b.public;
      const ed = editor(b.code, () => { stat.textContent = 'Unsaved changes'; });
      const stat = h('span', { class: 'ap-doc', text: '' });
      const save = async () => {
        try { await api('PUT', '/api/bots/' + b.id, { name: name.value, description: desc.value, code: ed.get(), enabled, public: pub }); stat.textContent = 'Saved!'; toast('Saved!'); await load(b.id); } catch (e) { stat.textContent = e.message || 'That did not work!'; stat.className = 'ap-doc ap-err'; toast(e.message || 'That did not work!', true); }
      };
      main.append(h('div', { class: 'ap-row' }, badge(b.name), h('div', { class: 'grow' }, h('div', { class: 'ap-lab', text: 'Name' }), name), h('div', { class: 'grow' }, h('div', { class: 'ap-lab', text: 'About' }), desc)));
      main.append(h('div', { class: 'ap-row' },
        h('span', { class: 'ap-row' }, flip(enabled, (v) => { enabled = v; }), h('span', { text: 'Turned on' })),
        h('span', { class: 'ap-row', title: 'Anyone can find it and add it to a server they manage' }, flip(pub, (v) => { pub = v; }), h('span', { text: 'Public' })),
        b.license ? h('span', { class: 'ap-chip lic', text: b.license }) : h('span', { class: 'ap-chip', text: 'No license line yet', title: 'Add # @license = Unlicense at the top' }),
        h('span', { class: 'grow' }), stat,
        h('button', { class: 'btn pri', type: 'button', text: 'Save', onclick: save })));
      // the profile of the app (it shows in every server the app is in)
      const prof = d.profile || {};
      let pic; // undefined = leave it, null = take it off, text = a new picture
      const picBox = h('div', { class: 'ap-pic' });
      const drawPic = () => {
        picBox.textContent = ''; picBox.style.background = '';
        if (pic) picBox.append(h('img', { src: pic, alt: '' }));
        else if (pic === undefined && prof.avatar) picBox.append(h('img', { src: '/api/blob/' + prof.avatar, alt: '' }));
        else { picBox.style.background = color.value; picBox.textContent = (name.value || '?').slice(0, 2).toUpperCase(); }
      };
      const color = h('input', { type: 'color', value: prof.color || '#2dd4bf', 'data-nodirty': '1', style: 'width:54px;height:38px;padding:2px;border-radius:10px;border:1px solid var(--line);background:transparent', oninput: () => drawPic() });
      const file = h('input', { type: 'file', accept: 'image/*', style: 'display:none', 'data-nodirty': '1', onchange: () => {
        const f = file.files[0]; file.value = ''; if (!f) return;
        const img = new Image(), url = URL.createObjectURL(f);
        img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), k = Math.max(256 / img.width, 256 / img.height); x.drawImage(img, (256 - img.width * k) / 2, (256 - img.height * k) / 2, img.width * k, img.height * k); URL.revokeObjectURL(url); pic = c.toDataURL('image/png'); drawPic(); };
        img.onerror = () => toast('I could not read that picture!', true); img.src = url;
      } });
      const bio = h('textarea', { class: 'ap-in', rows: 2, maxlength: 300, placeholder: 'A short bio people see on its profile', 'data-nodirty': '1', text: prof.bio || '' });
      const stat2 = h('input', { class: 'ap-in', maxlength: 100, placeholder: 'Status, like "Rolling dice"', value: prof.status_text || '', 'data-nodirty': '1' });
      const saveProf = async () => { try { const body = { name: name.value, bio: bio.value, status: stat2.value, color: color.value }; if (pic !== undefined) body.avatar = pic; await api('PUT', '/api/bots/' + b.id + '/profile', body); toast('Profile saved!'); await load(b.id); } catch (e) { toast(e.message || 'That did not work!', true); } };
      drawPic(); name.addEventListener('input', () => { if (pic === undefined && !prof.avatar) drawPic(); });
      main.append(h('div', { class: 'ap-card' }, h('h4', { text: 'Profile' }), h('div', { class: 'ap-row' }, picBox, h('div', { class: 'ap-row' }, h('button', { class: 'btn', type: 'button', text: 'Upload a picture', onclick: () => file.click() }), file, h('button', { class: 'btn', type: 'button', text: 'Remove picture', onclick: () => { pic = null; drawPic(); } }), h('span', { class: 'ap-doc', text: 'Color' }), color)),
        h('div', { class: 'ap-lab', text: 'Bio' }), bio, h('div', { class: 'ap-lab', text: 'Status' }), stat2,
        h('div', { class: 'ap-row' }, h('button', { class: 'btn pri', type: 'button', text: 'Save profile', onclick: saveProf }), h('span', { class: 'ap-doc', text: 'The name above is part of the profile. A script can change all of this too: set_name, set_bio, set_status, set_color and set_avatar!' }))));
      main.append(h('div', {}, h('div', { class: 'ap-lab', text: 'Script (BotScript)' }), ed.el));
      // test run
      const res = h('div', { class: 'ap-card', style: 'display:none' });
      const kind = h('select', { class: 'ap-in', 'data-nodirty': '1', style: 'width:auto' }, h('option', { value: 'message', text: 'A message says' }), h('option', { value: 'join', text: 'Someone joins' }), h('option', { value: 'reaction', text: 'Someone reacts with' }));
      const sample = h('input', { class: 'ap-in', 'data-nodirty': '1', value: 'hello', style: 'flex:1;min-width:120px' });
      const run = async () => {
        res.style.display = ''; res.textContent = 'Running…';
        try {
          const r = await api('POST', '/api/bots/' + b.id + '/test', { code: ed.get(), type: kind.value, text: sample.value });
          res.textContent = '';
          res.append(h('h4', { text: r.error ? 'It stopped with a problem' : 'It would do ' + r.actions.length + ' thing' + (r.actions.length === 1 ? '' : 's') }));
          if (r.error) res.append(h('div', { class: 'ap-act ap-err', text: r.error }));
          for (const a of r.actions) res.append(h('div', { class: 'ap-act' }, h('i', { text: a.k }), h('span', { text: [a.text || a.emoji || a.user || a.note || '', a.target ? '(message ' + a.target + ')' : '', a.reason ? '(' + a.reason + ')' : '', a.seconds ? a.seconds + ' s' : ''].filter(Boolean).join(' ') })));
          for (const l of r.logs) res.append(h('div', { class: 'ap-log' }, h('span', { text: 'log' }), h('span', { text: l })));
          if (!r.error && !r.actions.length) res.append(h('div', { class: 'ap-doc', text: 'Nothing matched, so the app did nothing. Try other words!' }));
          res.append(h('div', { class: 'ap-doc', text: 'This was only a test. Nothing was sent or changed.' }));
        } catch (e) { res.textContent = e.message || 'That did not work!'; }
      };
      main.append(h('div', { class: 'ap-card' }, h('h4', { text: 'Try it out' }), h('div', { class: 'ap-row' }, kind, sample, h('button', { class: 'btn', type: 'button', text: 'Run a test', onclick: run })), res));
      // installs
      const inst = h('div', { class: 'ap-card' }, h('h4', { text: 'In these servers' }));
      for (const i of d.installs) inst.append(h('div', { class: 'ap-row' }, h('b', { class: 'grow', text: i.name }), ...i.perms.split(',').filter(Boolean).map((p) => h('span', { class: 'ap-chip on', text: p })), h('button', { class: 'btn', type: 'button', text: 'Remove', onclick: async () => { try { await api('DELETE', '/api/bots/' + b.id + '/install/' + i.server_id); toast('Removed!'); await load(b.id); } catch (e) { toast(e.message || 'That did not work!', true); } } })));
      if (!d.installs.length) inst.append(h('div', { class: 'ap-doc', text: 'Not in any server yet.' }));
      const mine = S.servers.filter((s) => A.myPerm(s, P.MANAGE_SERVER) && !d.installs.some((i) => i.server_id === s.id));
      if (mine.length) {
        const sel = h('select', { class: 'ap-in', 'data-nodirty': '1', style: 'width:auto;flex:1' }, ...mine.map((s) => h('option', { value: s.id, text: s.name })));
        const perms = new Set(['send', 'react']);
        const chips = POWERS.map(([k, lab]) => { const c = h('span', { class: 'ap-chip' + (perms.has(k) ? ' on' : ''), title: POWER_TIP[k], text: lab, onclick: () => { if (perms.has(k)) perms.delete(k); else perms.add(k); c.classList.toggle('on'); } }); return c; });
        inst.append(h('div', { class: 'ap-row' }, sel, h('button', { class: 'btn pri', type: 'button', text: 'Add to this server', onclick: async () => { try { await api('POST', '/api/bots/' + b.id + '/install', { server_id: Number(sel.value), perms: [...perms] }); toast('Added!'); await load(b.id); } catch (e) { toast(e.message || 'That did not work!', true); } } })), h('div', { class: 'ap-row' }, ...chips));
      }
      main.append(inst);
      // saved designs
      if (d.designs.length) {
        const dc = h('div', { class: 'ap-card' }, h('h4', { text: 'Designs it keeps in its own Pally' }));
        for (const ds of d.designs) dc.append(h('div', { class: 'ap-row' }, h('b', { class: 'grow', text: ds.name }), h('span', { class: 'ap-doc', text: Math.round(ds.size / 1024) + ' KB' }),
          h('button', { class: 'btn', type: 'button', text: 'Get a link', onclick: async () => { try { const r = await api('GET', '/api/bots/' + b.id + '/designs/' + encodeURIComponent(ds.name) + '/link'); (navigator.clipboard ? navigator.clipboard.writeText(r.link) : Promise.reject()).then(() => toast('Link copied! It stays for good.'), () => prompt('Copy this link:', r.link)); } catch (e) { toast(e.message || 'That did not work!', true); } } }),
          h('button', { class: 'btn', type: 'button', text: 'Delete', onclick: async () => { await api('DELETE', '/api/bots/' + b.id + '/designs/' + encodeURIComponent(ds.name)); await load(b.id); } })));
        main.append(dc);
      }
      // log
      const lg = h('div', { class: 'ap-card' }, h('h4', { text: 'What happened lately' }));
      for (const l of d.logs) lg.append(h('div', { class: 'ap-log ' + l.kind }, h('span', { text: new Date(l.ts).toLocaleTimeString() }), h('span', { text: l.text })));
      if (!d.logs.length) lg.append(h('div', { class: 'ap-doc', text: 'Nothing yet.' }));
      main.append(lg);
      const det = h('details', { class: 'ap-card' }, h('summary', { text: 'BotScript reference' }), REFERENCE());
      main.append(det);
      main.append(h('div', { class: 'ap-row' }, h('button', { class: 'btn dng', type: 'button', text: 'Delete this app', onclick: async () => { if (!confirm('Delete ' + b.name + '? It leaves every server.')) return; await api('DELETE', '/api/bots/' + b.id); cur = null; toast('Deleted!'); await load(); } })));
    };
    try { await load(); } catch (e) { main.append(h('div', { class: 'ap-empty', text: e.message || 'Apps did not load!' })); }
    return m;
  }

  // ---------- the apps of one server ----------
  async function serverApps(s) {
    injectStyle();
    const body = h('div', { class: 'ap-main', style: 'padding:16px 18px' });
    const m = window.PHS.modal('Apps in ' + s.name, body, null, '');
    const draw = async () => {
      let d; try { d = await api('GET', '/api/servers/' + s.id + '/bots'); } catch (e) { body.textContent = e.message || 'That did not load!'; return; }
      body.textContent = '';
      if (!d.apps.length) body.append(h('div', { class: 'ap-empty', text: 'No apps in this server yet.' }));
      for (const a of d.apps) {
        const on = new Set(a.perms.split(',').filter(Boolean));
        const card = h('div', { class: 'ap-card' }, h('div', { class: 'ap-row' }, badge(a.name), h('div', { class: 'grow' }, h('b', { text: a.name }), h('div', { class: 'ap-doc', text: (a.description || 'No description') + ' · by ' + (a.owner || 'someone') }))));
        const chips = h('div', { class: 'ap-row' });
        for (const [k, lab] of POWERS) {
          const c = h('span', { class: 'ap-chip' + (on.has(k) ? ' on' : ''), title: POWER_TIP[k], text: lab, onclick: async () => {
            if (!d.can_manage) return;
            const next = new Set(on); if (next.has(k)) next.delete(k); else next.add(k);
            try { await api('PUT', '/api/bots/' + a.id + '/install/' + s.id, { perms: [...next] }); on.clear(); next.forEach((x) => on.add(x)); c.classList.toggle('on'); } catch (e) { toast(e.message || 'That did not work!', true); }
          } });
          chips.append(c);
        }
        card.append(chips);
        if (d.can_manage || a.owner === (S.me.display || S.me.username)) card.append(h('div', { class: 'ap-row' }, h('button', { class: 'btn dng', type: 'button', text: 'Remove from server', onclick: async () => { try { await api('DELETE', '/api/bots/' + a.id + '/install/' + s.id); toast('Removed!'); draw(); } catch (e) { toast(e.message || 'That did not work!', true); } } })));
        body.append(card);
      }
      if (d.can_manage) body.append(h('div', { class: 'ap-row' }, h('button', { class: 'btn pri', type: 'button', text: 'Add an app…', onclick: () => browse(s, draw) }), h('button', { class: 'btn', type: 'button', text: 'My apps (make one)', onclick: () => { m.close && m.close(); manager(); } })));
    };
    draw();
    return m;
  }

  // ---------- public apps ----------
  async function browse(server, done) {
    injectStyle();
    const body = h('div', { class: 'ap-main', style: 'padding:16px 18px' });
    const m = window.PHS.modal('Public apps', body, null, '');
    const q = h('input', { class: 'ap-in', 'data-nodirty': '1', placeholder: 'Search apps…' });
    const list = h('div', { class: 'ap-main', style: 'padding:0' });
    const target = h('select', { class: 'ap-in', 'data-nodirty': '1', style: 'width:auto' }, ...S.servers.filter((x) => A.myPerm(x, P.MANAGE_SERVER)).map((x) => h('option', { value: x.id, text: x.name })));
    if (server) target.value = String(server.id);
    const go = async () => {
      let d; try { d = await api('GET', '/api/bots/public?q=' + encodeURIComponent(q.value)); } catch (e) { list.textContent = e.message; return; }
      list.textContent = '';
      if (!d.apps.length) list.append(h('div', { class: 'ap-empty', text: 'No public apps found.' }));
      for (const a of d.apps) list.append(h('div', { class: 'ap-card' }, h('div', { class: 'ap-row' }, badge(a.name), h('div', { class: 'grow' }, h('b', { text: a.name }), h('div', { class: 'ap-doc', text: (a.description || 'No description') + ' · by ' + (a.owner || 'someone') + ' · in ' + a.installs + ' server' + (a.installs === 1 ? '' : 's') })),
        target.options.length ? h('button', { class: 'btn pri', type: 'button', text: 'Add', onclick: async () => { try { await api('POST', '/api/bots/' + a.id + '/install', { server_id: Number(target.value), perms: ['send', 'react'] }); toast('Added with Send and React. Change its powers in the server Apps window!'); m.close && m.close(); done && done(); } catch (e) { toast(e.message || 'That did not work!', true); } } }) : null)));
    };
    q.addEventListener('input', () => { clearTimeout(q._t); q._t = setTimeout(go, 250); });
    body.append(h('div', { class: 'ap-row' }, q, target.options.length ? h('span', { class: 'ap-doc', text: 'Add to' }) : null, target.options.length ? target : null), list);
    go();
    return m;
  }

  window.PHAPP = { manager, serverApps, browse, highlight };
})();
