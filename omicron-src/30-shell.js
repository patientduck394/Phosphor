/* Omicron editor, part 6: the shell behaviour. Panel layout (resize, hide, one saved layout per workspace), Design / Logic switching, the menus, the live preview, Test mode, files and samples. */
// ---------- panel layout: each workspace remembers its own widths and which panels are open ----------
const LAYOUT_DEFAULT = { design: { tw: 292, rw: 330, to: true, ro: true }, logic: { tw: 330, rw: 300, to: true, ro: true } };
let LAYOUT = clone(LAYOUT_DEFAULT);
try { const s = JSON.parse(localStorage.getItem('omicron_layout_v2') || 'null'); if (s) ['design', 'logic'].forEach((k) => { if (s[k]) LAYOUT[k] = Object.assign({}, LAYOUT_DEFAULT[k], s[k]); }); } catch (e) { }
const saveLayout = () => { try { localStorage.setItem('omicron_layout_v2', JSON.stringify(LAYOUT)); } catch (e) { } };
function applyLayout() {
  const L = LAYOUT[mode], m = $('main');
  m.style.setProperty('--tw', L.to ? L.tw + 'px' : '0px'); m.style.setProperty('--rw', L.ro ? L.rw + 'px' : '0px');
  m.classList.toggle('no-tool', !L.to); m.classList.toggle('no-right', !L.ro);
  afterResize();
}
function afterResize() { if (mode === 'design') requestAnimationFrame(applyZoom); }
function dragSplit(id, key, openKey, sign, min, max) {
  const sp = $(id);
  sp.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const L = LAYOUT[mode], start = e.clientX, w0 = L[openKey] ? L[key] : 0; sp.setPointerCapture(e.pointerId); sp.classList.add('drag');
    const mv = (ev) => { const w = w0 + (ev.clientX - start) * sign; if (w < 110) { L[openKey] = false; } else { L[openKey] = true; L[key] = Math.max(min, Math.min(max, w)); } applyLayout(); };
    const up = () => { sp.classList.remove('drag'); sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); saveLayout(); };
    sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up);
  });
  sp.addEventListener('dblclick', () => { const L = LAYOUT[mode]; L[openKey] = !L[openKey]; if (L[openKey] && L[key] < min) L[key] = min; applyLayout(); saveLayout(); });
}
dragSplit('sp1', 'tw', 'to', 1, 210, 520); dragSplit('sp2', 'rw', 'ro', -1, 250, 560);
function togglePanel(k) { const L = LAYOUT[mode]; L[k] = !L[k]; applyLayout(); saveLayout(); }

// ---------- Design / Logic: the same shell, different contents. Nothing is reloaded, the project stays as it is ----------
function setMode(m) {
  if (m === mode) return; mode = m; app.dataset.mode = m;
  $('wsDesign').hidden = m !== 'design'; $('wsLogic').hidden = m !== 'logic';
  [...$('modes').children].forEach((b) => b.classList.toggle('on', b.dataset.m === m));
  $('q').value = ''; applyLayout(); drawCats(); drawToolbox(); drawPane();
  if (m === 'design') { drawDesign(); applyZoom(); } else { drawScript(); drawMini(); }
  try { localStorage.setItem('omicron_mode', m); } catch (e) { }
}
$('modes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); });

function renderAll() { drawCats(); drawToolbox(); drawPane(); if (mode === 'design') { drawDesign(); applyZoom(); } else { drawScript(); drawMini(); } }
function changed(full) { store(); snap(); stopMini(true); if (mode === 'design') drawDesign(); drawPane(); if (full !== false) { drawToolbox(); if (mode === 'logic') drawScript(); } drawMini(); }
$('pname').addEventListener('input', (e) => { proj.name = e.target.value; store(); });

// ---------- the live preview in Logic, and Test mode ----------
let mini = null, miniOpen = true, test = null;
const MW = 360;
function drawMini() {
  if (mode !== 'logic' || !proj) return; if (mini) return;
  const s = $('mscreen'); s.style.transform = 'scale(' + MW / DW + ')'; OmiRT(clone(proj), s, { design: true, say: () => { }, error: () => { } });
}
function startMini() {
  stopMini(true); const s = $('mscreen'); $('mini').classList.add('open'); if (!miniOpen) toggleMini();
  mini = OmiRT(clone(proj), s, { say: (m) => miniSay(m), error: (e) => miniSay('Oops: ' + e.message), stopped: () => stopMini() });
  $('mflag').classList.add('on'); $('mst').textContent = 'Running';
}
function stopMini(quiet) { if (mini) { mini.stop(); mini = null; } $('mflag').classList.remove('on'); $('mst').textContent = 'Not running'; if (!quiet) drawMini(); }
function miniSay(m) { const t = $('mtoast'); t.textContent = m; t.classList.add('on'); clearTimeout(miniSay.t); miniSay.t = setTimeout(() => t.classList.remove('on'), 2500); }
function toggleMini() { miniOpen = !miniOpen; $('mini').classList.toggle('shut', !miniOpen); $('mtog').innerHTML = ic(miniOpen ? 'chevD' : 'chevU'); }
$('mflag').addEventListener('click', startMini); $('mstop').addEventListener('click', () => stopMini()); $('mtog').addEventListener('click', toggleMini);

/* Test mode: the app fills the whole window and adapts to its size, like it will when it is really used. */
function openTest() {
  closeTest(); stopMini(true); $('testmode').hidden = false; const root = $('troot'); root.textContent = '';
  test = { rt: OmiRT(clone(proj), root, { say: (m) => say(m), error: (e) => say('Oops: ' + e.message), stopped: () => say('The app stopped') }) };
  const rep = () => { $('tsize').textContent = root.clientWidth + ' × ' + root.clientHeight + ' px'; }; rep();
  if (window.ResizeObserver) { test.ro = new ResizeObserver(rep); test.ro.observe(root); }
  const sc = proj.nodes[0]; root.style.background = (sc.props && sc.props.bg) || '#fff';
}
function closeTest() { if (!test) return; test.rt.stop(); if (test.ro) test.ro.disconnect(); test = null; $('troot').textContent = ''; $('testmode').hidden = true; }
$('test').addEventListener('click', () => { if (test) closeTest(); else openTest(); }); $('tstop').addEventListener('click', closeTest);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && test) { closeTest(); return; }
  if (!app.contains(e.target) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || test) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); goHist(e.shiftKey ? 1 : -1); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); goHist(1); }
});
$('undo').addEventListener('click', () => goHist(-1)); $('redo').addEventListener('click', () => goHist(1));

// ---------- the look: Poolside (default) or Twilight ----------
function setTheme(k) { if (k === 'dark') app.dataset.theme = 'dark'; else delete app.dataset.theme; try { localStorage.setItem('omicron_look', k); } catch (e) { /* private window */ } }
try { if (localStorage.getItem('omicron_look') === 'dark') app.dataset.theme = 'dark'; } catch (e) { /* private window */ }

// ---------- menus ----------
let openMenu = null;
const closeMenu = () => { if (openMenu) { openMenu.remove(); openMenu = null; } };
document.addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target) && !e.target.closest('[aria-haspopup]') && !e.target.closest('#viewbtn,#helpbtn')) closeMenu(); }, true);
function showMenu(btn, items, cls) {
  const was = openMenu && openMenu.__btn === btn; closeMenu(); if (was) return;
  const m = el('div', 'menu ' + (cls || '')); m.__btn = btn;
  items.forEach((it) => {
    if (it === '-') { m.appendChild(el('hr')); return; }
    if (it.head) { m.appendChild(el('div', 'mh2', esc(it.head))); return; }
    if (it.text) { m.appendChild(el('div', 'mtext', it.text)); return; }
    const b = el('button', it.on ? 'chk' : '', (it.on != null ? '<i>' + (it.on ? '✓' : '') + '</i>' : '') + esc(it.label)); b.type = 'button'; b.addEventListener('click', () => { closeMenu(); it.run(); }); m.appendChild(b);
  });
  app.appendChild(m); const r = btn.getBoundingClientRect(); m.style.top = r.bottom + 8 + 'px'; m.style.left = Math.max(8, Math.min(r.left, innerWidth - 270)) + 'px'; openMenu = m;
}
$('filebtn').addEventListener('click', () => showMenu($('filebtn'), [
  { label: 'New project', run: newProject }, { label: 'Open project...', run: () => $('file').click() }, { label: 'Save project (download file)', run: saveFile }, { label: 'Download as a web page (HTML)', run: () => exportHtml(false) }, { label: 'Download as a web page with Suave inside (bigger)', run: () => exportHtml(true) }, '-', { head: 'Samples' }
].concat(Object.keys(SAMPLES).map((k) => ({ label: k, run: () => { load(SAMPLES[k]()); store(); } })))));
$('viewbtn').addEventListener('click', () => showMenu($('viewbtn'), [
  { head: 'Layout (' + (mode === 'design' ? 'Design' : 'Logic') + ')' },
  { label: 'Toolbox', on: LAYOUT[mode].to, run: () => togglePanel('to') }, { label: 'Explorer and Properties', on: LAYOUT[mode].ro, run: () => togglePanel('ro') },
  { label: 'Restore the default layout', run: () => { LAYOUT[mode] = clone(LAYOUT_DEFAULT[mode]); applyLayout(); saveLayout(); } }, '-',
  { head: 'Canvas' }, { label: 'Snap to guides', on: snapOn, run: () => { snapOn = !snapOn; applyZoom(); } }, { label: 'Fit canvas to window', run: () => { view.fit = true; if (mode === 'design') applyZoom(); } }, '-',
  { head: 'Look' }, { label: 'Poolside (light, like Vida)', on: app.dataset.theme !== 'dark', run: () => setTheme('pool') }, { label: 'Twilight (dark)', on: app.dataset.theme === 'dark', run: () => setTheme('dark') }
]));
$('helpbtn').addEventListener('click', () => showMenu($('helpbtn'), [
  { head: 'Design' }, { text: 'Click an object to select it. Drag it to move it, drag the squares to resize it. Arrow keys nudge it, Delete removes it.' },
  { text: 'Space + drag (or middle mouse) pans. Ctrl + scroll zooms.' }, { text: 'Position and Size are <b>Scale %</b> (a share of the parent) plus <b>Offset px</b>.' }, '-',
  { head: 'Logic' }, { text: 'Pick a category on the left, drag blocks into the middle. Click a stack to run it in the Preview.' }, '-',
  { head: 'Test' }, { text: 'Test fills the window with your app. Resize the window to see it adapt. Esc closes it.' }
], 'wide'));

// ---------- files ----------
function dl(blob, name) { const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
function newProject() { if (confirm('Start a new app? The one you have now stays saved only if you save it to a file.')) { blank(); hist = []; histI = -1; snap(); store(); $('pname').value = proj.name; renderAll(); } }
function saveFile() { dl(new Blob([JSON.stringify(proj, null, 1)], { type: 'application/json' }), (proj.name || 'app').replace(/[^\w -]+/g, '') + '.omiapp.json'); }
$('new').addEventListener('click', newProject); $('save').addEventListener('click', saveFile); $('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { try { const o = JSON.parse(r.result); if (!o.nodes || !o.nodes.length) throw 0; load(o); store(); } catch (x) { say('That file is not an app from the builder.'); } }; r.readAsText(f); e.target.value = ''; });
async function exportHtml(inlineSuave) {
  const usesSuave = proj.nodes.some((n) => n.type === 'suave') || JSON.stringify(proj.nodes.map((n) => n.script || [])).indexOf('"t":"suave') >= 0;
  let sv = '';
  if (usesSuave) {
    if (inlineSuave) { try { const r = await fetch(window.OMI_SUAVE_URL || 'suave.js'); if (!r.ok) throw 0; sv = '<script>' + (await r.text()).replace(/<\/script/gi, '<\\/script') + '<\/script>'; } catch (e) { say('Could not get Suave to put inside the file. Check your connection and try again.'); return; } }
    else sv = '<script>window.OMI_SUAVE_URL="https://radii-office.com/omicron/apps/suave.js";<\/script>';
  }
  // the app's own styles: every rule about .rt-* parts (text box styles, frame styles, input styles that start with :is(...), HTML elements), but nothing about the editor itself
  const ours = (r) => { const t = r.cssText; if (r.cssRules && !r.selectorText) return /\.rt-/.test(t) && !/#screen|#mscreen|\.sp-pv|\.omi|#mstage/.test(t) && !(r.cssRules.length && Array.from(r.cssRules).some((x) => x.selectorText && !/\.rt-/.test(x.selectorText))); return /\.rt-/.test(r.selectorText || '') && !/#screen|#mscreen|\.sp-pv|\.omi|#mstage/.test(r.selectorText); };
  const css = Array.from(document.styleSheets).map((sh) => { try { return Array.from(sh.cssRules).filter(ours).map((r) => r.cssText).join('\n'); } catch (e) { return ''; } }).join('\n');
  // the same ground rules the editor's preview stands on, so every box, font and input measures exactly the same in the downloaded page
  const base = '*,*::before,*::after{box-sizing:border-box}:where(#app,#app *){font-family:"DM Sans",system-ui,sans-serif}:where(#app) :is(button,input,select,textarea){font:inherit;color:inherit}:where(#app) button{cursor:pointer}[hidden]{display:none!important}';
  const kd = proj.nodes.some((n) => n.type === 'label' && n.props.kd) ? '<script>window.__KeydownNoAuto=true;window.KD_ENGINE_URL="https://radii-office.com/Keydown.js?v=20261402d";<\/script><script src="https://radii-office.com/docs/kd-dark.js?v=20261402c"><\/script>' : '';
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(proj.name) + '</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>' + base + 'html,body{margin:0;height:100%;font:500 16px "DM Sans",system-ui,sans-serif;color:#14161f}#app{height:100%;overflow:auto;position:relative}' + css + '</style></head><body><div id="app"></div>' + kd + sv + '<script>window.__KeydownNoAuto=true;const PROJECT = ' + JSON.stringify(proj).replace(/</g, '\\u003c') + ';\n' + window.OmiRT.toString() + '\nconst root = document.getElementById("app"); RT(PROJECT, root, {}); const s = root.querySelector(".rt-box"); if (s) { s.style.background = PROJECT.nodes[0].props.bg || "#fff"; }<\/script></body></html>';
  dl(new Blob([html], { type: 'text/html' }), (proj.name || 'app').replace(/[^\w -]+/g, '') + '.html');
}

// ---------- samples: little apps that show the nodes talking to each other (the old ones flow like before; the last one uses Scale + Offset and modifiers) ----------
const SZ = (xo, yo, w, h) => ({ pos: { xs: 0, xo: xo, ys: 0, yo: yo }, dim: { xs: 0, xo: w, ys: 0, yo: h }, anchor: { x: 0, y: 0 } });
const S = (id, type, name, parent, props, script) => ({ id: id, type: type, name: name, parent: parent, props: Object.assign(clone(TYPES[type].props), props || {}), script: script || [] });
const hat = (t, o) => Object.assign({ t: t }, o);
const SAMPLES = {
  'Counter': () => ({ name: 'Counter', vars: {}, watch: {}, nodes: [S('n1', 'screen', 'Screen', null, { justify: 'center' }), S('n2', 'label', 'Count', 'n1', { text: '0', size: 72 }), S('n3', 'box', 'Row', 'n1', { dir: 'row', gap: 12 }),
    S('n4', 'button', 'Plus', 'n3', { text: '+1' }, [{ x: 20, y: 20, blocks: [hat('when', { node: 'this', event: 'clicked' }), { t: 'change', node: 'n2', prop: 'text', v: { lit: 1 } }] }]),
    S('n5', 'button', 'Reset', 'n3', { text: 'Reset', bg: '#7b859d' }, [{ x: 20, y: 20, blocks: [hat('when', { node: 'this', event: 'clicked' }), { t: 'set', node: 'n2', prop: 'text', v: { lit: 0 } }] }])] }),
  'Greeter': () => ({ name: 'Greeter', vars: {}, watch: {}, nodes: [S('n1', 'screen', 'Screen', null, { justify: 'center' }), S('n2', 'picture', 'Wave', 'n1', { emoji: '👋' }), S('n3', 'input', 'Name', 'n1', { placeholder: 'Your name' }), S('n4', 'button', 'Go', 'n1', { text: 'Say hello' }, [{ x: 20, y: 20, blocks: [hat('when', { node: 'this', event: 'clicked' }), { t: 'set', node: 'n5', prop: 'text', v: { t: 'join', a: { lit: '**Hello,** ' }, b: { t: 'get', node: 'n3', prop: 'value' } } }, { t: 'emit', name: 'greeted', v: { lit: '' } }] }]), S('n5', 'label', 'Greeting', 'n1', { text: '', kd: true }, [{ x: 20, y: 20, blocks: [hat('recv', { name: 'greeted' }), { t: 'beep', v: { lit: 660 } }] }])] }),
  // a web page made of real HTML elements, with a Suave script that fills it in
  'HTML page + Suave': () => ({ name: 'HTML page', vars: { visits: 0 }, watch: {}, nodes: [
    S('n1', 'screen', 'Screen', null, { free: true, bg: '#ffffff' }),
    S('n2', 'heading', 'Title', 'n1', Object.assign({ text: 'My web page', level: '1', color: '#0c4a6e' }, SZ(40, 24, 640, 60))),
    S('n3', 'paragraph', 'Intro', 'n1', Object.assign({ text: 'This page is made of real HTML elements: a heading, a paragraph, a list, a table and a dropdown.', size: 18 }, SZ(40, 96, 640, 60))),
    S('n4', 'list', 'Things', 'n1', Object.assign({ items: 'Nodes\nBlocks\nHTML\nSuave', ordered: true, size: 18 }, SZ(40, 170, 240, 130))),
    S('n5', 'table', 'Scores', 'n1', Object.assign({ data: 'Name,Score\nAda,10\nGrace,12\nLinus,9', size: 16 }, SZ(320, 170, 360, 130))),
    S('n6', 'select', 'Color', 'n1', Object.assign({ options: 'Red\nGreen\nBlue', value: 'Green' }, SZ(40, 320, 220, 40))),
    S('n7', 'paragraph', 'Pick', 'n1', Object.assign({ text: 'Pick a color above.', size: 18, color: '#0b6bcb' }, SZ(320, 322, 360, 36)), [{ x: 20, y: 20, blocks: [{ t: 'when', node: 'n6', event: 'changed' }, { t: 'set', node: 'this', prop: 'text', v: { t: 'join', a: { lit: 'You picked ' }, b: { t: 'sig' } } }] }]),
    S('n8', 'suave', 'Brain', 'n1', { code: '// Suave runs when the page starts and can change any node by its name.\nnode_set("Title", "text", "Hello from Suave!")\nnode_set("Intro", "text", "There are {4 * 5} reasons to love {\"web pages\".upper()}.")' })
  ] }),
  // Suave functions called from blocks
  'Suave calculator': () => ({ name: 'Suave calculator', vars: { answer: '' }, watch: { answer: true }, nodes: [
    S('n1', 'screen', 'Screen', null, { justify: 'center', bg: '#f1f5f9', gap: 14 }),
    S('n2', 'heading', 'Title', 'n1', { text: 'Suave calculator', level: '2', color: '#0f172a', align: 'center' }),
    S('n3', 'input', 'Number', 'n1', { value: '12', placeholder: 'A number' }),
    S('n4', 'button', 'Square', 'n1', { text: 'Square it', bg: '#14b8a6' }, [{ x: 20, y: 20, blocks: [{ t: 'when', node: 'this', event: 'clicked' }, { t: 'set', node: 'n5', prop: 'text', v: { t: 'suavecall', fn: 'square', a: { t: 'get', node: 'n3', prop: 'value' } } }] }]),
    S('n5', 'label', 'Result', 'n1', { text: '...', color: '#0f172a', size: 34 }),
    S('n6', 'suave', 'Maths', 'n1', { code: 'fn square(n) { n * n }' })
  ] }),
  'Traffic light': () => ({ name: 'Traffic light', vars: { step: 0 }, watch: { step: true }, nodes: [S('n1', 'screen', 'Screen', null, { justify: 'center', bg: '#14161f' }), S('n2', 'label', 'Light', 'n1', { text: 'STOP', size: 54, color: '#ef4444' }), S('n3', 'timer', 'Clock', 'n1', { interval: 1500, running: true }, [{ x: 20, y: 20, blocks: [hat('when', { node: 'this', event: 'tick' }), { t: 'chgvar', name: 'step', v: { lit: 1 } }, { t: 'if', cond: { t: 'cmp', op: '>', a: { t: 'var', name: 'step' }, b: { lit: 2 } }, body: [{ t: 'setvar', name: 'step', v: { lit: 0 } }], els: [] }, { t: 'emit', name: 'light', v: { t: 'var', name: 'step' } }] }]),
    S('n4', 'label', 'Message', 'n1', { text: '', color: '#cbd5e1', size: 18 }, [{ x: 20, y: 20, blocks: [hat('recv', { name: 'light' }), { t: 'if', cond: { t: 'cmp', op: '=', a: { t: 'sig' }, b: { lit: 0 } }, body: [{ t: 'set', node: 'n2', prop: 'text', v: { lit: 'STOP' } }, { t: 'set', node: 'n2', prop: 'color', v: { lit: '#ef4444' } }], els: [{ t: 'if', cond: { t: 'cmp', op: '=', a: { t: 'sig' }, b: { lit: 1 } }, body: [{ t: 'set', node: 'n2', prop: 'text', v: { lit: 'READY' } }, { t: 'set', node: 'n2', prop: 'color', v: { lit: '#f59e0b' } }], els: [{ t: 'set', node: 'n2', prop: 'text', v: { lit: 'GO' } }, { t: 'set', node: 'n2', prop: 'color', v: { lit: '#10b981' } }] }] }, { t: 'set', node: 'this', prop: 'text', v: { t: 'join', a: { lit: 'step ' }, b: { t: 'sig' } } }] }])] }),
  'Free layout': () => {
    const g = (xs, xo, ys, yo, w, h, ax, ay) => ({ pos: { xs: xs, xo: xo, ys: ys, yo: yo }, dim: { xs: 0, xo: w, ys: 0, yo: h }, anchor: { x: ax == null ? 0.5 : ax, y: ay == null ? 0.5 : ay } });
    return { name: 'Free layout', vars: {}, watch: {}, nodes: [
      S('n1', 'screen', 'Screen', null, { free: true, bg: '#1b2140' }),
      S('n2', 'label', 'Title', 'n1', Object.assign({ text: 'Scale + Offset', size: 44, color: '#ffffff' }, g(0.5, 0, 0, 70, 560, 70))),
      S('n3', 'box', 'Card', 'n1', Object.assign({ free: true, bg: '#2f3b63', radius: 16 }, g(0.5, 0, 0.55, 0, 520, 300))),
      S('n4', 'label', 'Note', 'n3', Object.assign({ text: 'Centered with 50% + 0px', size: 22, color: '#dfe3f0' }, g(0.5, 0, 0, 56, 440, 40))),
      S('n5', 'button', 'Left', 'n3', Object.assign({ text: 'Left' }, g(0, 90, 1, -60, 140, 52))),
      S('n6', 'button', 'Right', 'n3', Object.assign({ text: 'Right', bg: '#7b859d' }, g(1, -90, 1, -60, 140, 52))),
      S('n7', 'maspect', 'AspectRatio', 'n3', { ratio: 1.73 })
    ] };
  }
};

// ---------- start ----------
window.OmiBuilder = { project: () => proj, load: load, blank: blank, SAMPLES: SAMPLES, register: register, registerCategory: registerCategory, setMode: setMode, test: openTest, closeTest: closeTest, select: (id) => select(id), run: startMini, stop: stopMini, layout: () => LAYOUT };
let saved = null; try { saved = JSON.parse(localStorage.getItem('omicron_app_v1') || 'null'); } catch (e) { }
let m0 = 'design'; try { m0 = localStorage.getItem('omicron_mode') === 'logic' ? 'logic' : 'design'; } catch (e) { }
if (saved && saved.nodes && saved.nodes.length) load(saved); else load(SAMPLES.Counter());
applyLayout(); if (m0 === 'logic') setMode('logic');
