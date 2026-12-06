/* Omicron editor, part 1: helpers, icons, the registry of component and modifier types, and the project itself.
   A project is { name, vars, watch, nodes: [ { id, type, name, parent, props, script: [ { x, y, blocks: [] } ] } ] }.
   Components (frames, labels, buttons...) show up in the app. Modifiers (ListLayout, Padding...) are nodes too, but they only change the object they sit inside. */
// Suave (for SuaveScript nodes and the Suave blocks) is loaded on demand from next to this file when it is served as a plain script
try { if (!window.OMI_SUAVE_URL && document.currentScript && document.currentScript.src) window.OMI_SUAVE_URL = document.currentScript.src.replace(/[^\/]*$/, 'suave.js'); } catch (e) { /* inline bundle: the runtime falls back to the Radii Office address */ }
const app = document.getElementById('app');
const $ = (id) => document.getElementById(id);
const el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h != null) e.innerHTML = h; return e; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const DW = 1280, DH = 720;            // the design canvas: always 16:9, whatever size the editor panels are

// ---------- icons (all drawn with strokes, one family) ----------
const ICONS = {
  undo: '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>', redo: '<path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  zoomin: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M11 8.5v5M8.5 11h5"/>', zoomout: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8.5 11h5"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>', folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>', download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>', chevD: '<path d="m6 9 6 6 6-6"/>', chevL: '<path d="m15 6-6 6 6 6"/>', chevU: '<path d="m6 15 6-6 6 6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  magnet: '<path d="M6 3v8a6 6 0 0 0 12 0V3h-4v8a2 2 0 0 1-4 0V3zM6 7h4M14 7h4"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  design: '<rect x="3" y="4" width="18" height="12" rx="2.5"/><path d="M9 20h6M12 16v4"/>', logic: '<rect x="4" y="3" width="10" height="5" rx="1.5"/><rect x="8" y="10" width="12" height="5" rx="1.5"/><rect x="4" y="17" width="9" height="4" rx="1.5"/>',
  explorer: '<circle cx="12" cy="5.5" r="2.5"/><circle cx="6" cy="17" r="2.5"/><circle cx="18" cy="17" r="2.5"/><path d="M12 8v3M12 11H6v3.5M12 11h6v3.5"/>', props: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  frame: '<rect x="4" y="5" width="16" height="14" rx="2.5"/>', label: '<path d="M5 6h14M12 6v13M9 19h6"/>', button: '<rect x="3" y="8" width="18" height="9" rx="4.5"/><path d="M9 12.5h6"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4 4 3 3-2 4 3"/>', input: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M8 10v4"/>',
  checkbox: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/>', slider: '<path d="M3 12h18"/><circle cx="14" cy="12" r="3"/>',
  timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4.5l3 1.5M9.5 3h5"/>', scroll: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M17 8v6"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>',
  mlist: '<path d="M4 6h16M4 12h16M4 18h16"/>', mgrid: '<rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="4" width="7" height="7" rx="1.2"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/>',
  mpad: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><rect x="8" y="8" width="8" height="8" rx="1"/>', maspect: '<path d="M3 7h18v10H3z"/><path d="M7 11v2h2M17 13v-2h-2"/>',
  msize: '<path d="M4 5v14M20 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3"/>', mpos: '<circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
  cUI: '<rect x="3.5" y="3.5" width="7.5" height="9" rx="1.5"/><rect x="13" y="3.5" width="7.5" height="5" rx="1.5"/><rect x="13" y="11" width="7.5" height="9.5" rx="1.5"/><rect x="3.5" y="15" width="7.5" height="5.5" rx="1.5"/>',
  cLayout: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 10h17M10 10v10"/>', cMedia: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="m10 9.5 5 2.5-5 2.5z"/>',
  cInput: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7.5 10v4M11 12h6"/>', cUtility: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  cModifiers: '<path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>',
  cNavigation: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>', cGame: '<rect x="3" y="8" width="18" height="9" rx="4.5"/><path d="M8 10.5v4M6 12.5h4M16 12h.01M18 13.5h.01"/>',
  cExtensions: '<path d="M9 4h4v3a2 2 0 1 1 0 4h-4v3a2 2 0 1 0 0 4H5V4z"/><path d="M13 11h6v9h-6"/>',
  Events: '<path d="M13 3 5 13h6l-1 8 8-10h-6z"/>', Control: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5"/>',
  Nodes: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>', Signals: '<path d="M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0M12 12v8"/>',
  Variables: '<path d="M7 5c-2 3-2 11 0 14M17 5c2 3 2 11 0 14M10 9l4 6M14 9l-4 6"/>', Operators: '<path d="M8 5v8M4 9h8M14 8h6M4 19h16"/>', Output: '<path d="M4 5h16v11H9l-5 4z"/>',
  Sensing: '<path d="M5 3l14 8-6 2-3 6z"/>', Lists: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', panelL: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>', panelR: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  reset: '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4"/>',
  hammer: '<path d="M5 19.5 12.8 11.7"/><path d="M21.3 9.8 17.8 13.3 10.7 6.2 14.2 2.7Z"/>',
  cHTML: '<path d="m8 8-5 4 5 4M16 8l5 4-5 4M14 5l-4 14"/>', Suave: '<path d="M16.5 7c-1-2.5-9-2.5-9 1.2 0 3.8 9 1.8 9 5.6 0 3.7-8 3.7-9 1"/>', cSuave: '<path d="M16.5 7c-1-2.5-9-2.5-9 1.2 0 3.8 9 1.8 9 5.6 0 3.7-8 3.7-9 1"/>',
  heading: '<path d="M5 5v14M5 12h10M15 5v14"/>', paragraph: '<path d="M4 6h16M4 10h16M4 14h16M4 18h9"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', table: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M9 5v14"/>',
  code: '<path d="m8 8-5 4 5 4M16 8l5 4-5 4M14 5l-4 14"/>', embed: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18"/>', audio: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>',
  progress: '<rect x="3" y="9" width="18" height="6" rx="3"/><path d="M6 12h6"/>', select: '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="m14 11 2 2 2-2"/>', radio: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  divider: '<path d="M4 12h16"/>', textarea: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6"/>', html: '<path d="M7 4 4 20M17 4l3 16M10 9h6M9 15h7"/>'
};
const ic = (n) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || '') + '</svg>';

// ---------- the registry: categories and types (extensions add to these with OmiBuilder.register) ----------
const TYPES = {}, SCHEMA = {};
const DESIGN_CATS = [
  { id: 'UI', name: 'UI', icon: 'cUI' }, { id: 'Layout', name: 'Layout', icon: 'cLayout' }, { id: 'Media', name: 'Media', icon: 'cMedia' }, { id: 'Input', name: 'Input', icon: 'cInput' },
  { id: 'HTML', name: 'HTML', icon: 'cHTML' }, { id: 'Navigation', name: 'Navigation', icon: 'cNavigation' }, { id: 'Game', name: 'Game', icon: 'cGame' }, { id: 'Utility', name: 'Utility', icon: 'cUtility' },
  { id: 'Modifiers', name: 'Modifiers', icon: 'cModifiers', neutral: true }, { id: 'Extensions', name: 'Extensions', icon: 'cExtensions' }
];
/* def: { name, cat, group, kind: 'component' | 'modifier', icon, tip, props, fresh (props only for new ones), events, container, geo: { w, h, always }, hidden, attach: 'container' | 'geo' (modifiers), schema } */
function register(id, def) { TYPES[id] = def; SCHEMA[id] = def.schema || []; if (def.icon && !ICONS[def.icon]) ICONS[def.icon] = ICONS.frame; return def; }
function registerCategory(c) { if (!DESIGN_CATS.some((x) => x.id === c.id)) DESIGN_CATS.push(c); if (c.icon && !ICONS[c.icon]) ICONS[c.icon] = ICONS.cExtensions; }
const designCats = () => DESIGN_CATS.filter((c) => Object.keys(TYPES).some((k) => !TYPES[k].hidden && TYPES[k].cat === c.id));
const isMod = (n) => !!(n && TYPES[n.type] && TYPES[n.type].kind === 'modifier');
const isCont = (n) => !!(n && TYPES[n.type] && TYPES[n.type].container);
const isGeo = (n) => !!(n && TYPES[n.type] && TYPES[n.type].geo);

/* Looks for text boxes and frames: pick one, and the accent color tints it. The ids are CSS class names in the runtime (.rt-ls-<id> and .rt-fs-<id>), so exported apps carry them. [id, name, previewOnDark] */
const LABEL_STYLES = [['', 'Plain'], ['heading', 'Heading'], ['caption', 'Caption'], ['marker', 'Highlighter'], ['badge', 'Badge'], ['pillline', 'Pill outline'], ['underline', 'Underline'], ['gradient', 'Gradient text'], ['shadow', 'Soft shadow'], ['neon', 'Neon', 1], ['outline', 'Outline text'], ['retro', 'Retro shadow'], ['emboss', 'Letterpress'], ['sticker', 'Sticker'], ['note', 'Sticky note'], ['quote', 'Quote'], ['code', 'Code', 1], ['glass', 'Glass', 1], ['ribbon', 'Ribbon'], ['gel', 'Gel pill']];
const FRAME_STYLES = [['', 'Plain'], ['card', 'Card'], ['glass', 'Glass', 1], ['outline', 'Outline'], ['dashed', 'Dashed'], ['soft', 'Soft tint'], ['gradient', 'Gradient'], ['gel', 'Gel'], ['neumorph', 'Raised'], ['inset', 'Pressed'], ['pop', 'Pop shadow'], ['banner', 'Banner'], ['stripes', 'Stripes'], ['dots', 'Dots'], ['grid', 'Grid paper'], ['neon', 'Neon', 1], ['paper', 'Lined paper'], ['stack', 'Card stack'], ['bubble', 'Speech bubble'], ['glow', 'Glow', 1], ['ticket', 'Ticket']];
// Looks for the fields people type in (Input, Text area, Dropdown): the id is a CSS class in the runtime (.rt-is-<id>), so exported apps keep it. [id, name]
const INPUT_STYLES = [['', 'Plain'], ['concrete', 'Concrete'], ['glass', 'Water glass'], ['pill', 'Pill'], ['underline', 'Underline'], ['outline', 'Outline'], ['soft', 'Soft tint'], ['inset', 'Pressed'], ['lane', 'Lane rope'], ['float', 'Float'], ['neon', 'Neon', 1], ['retro', 'Retro']];
const ISTYLE = ['istyle', 'Style', 'stylepick', 'Appearance', { styles: 'input' }], ACCENT_I = ['accent', 'Accent color', 'color', 'Appearance', { show: (p) => !!p.istyle }];
const LSTYLE = ['lstyle', 'Style', 'stylepick', 'Appearance', { styles: 'label' }], FSTYLE = ['fstyle', 'Style', 'stylepick', 'Appearance', { styles: 'frame' }];
const ACCENT_L = ['accent', 'Accent color', 'color', 'Appearance', { show: (p) => !!p.lstyle }], ACCENT_F = ['accent', 'Accent color', 'color', 'Appearance', { show: (p) => !!p.fstyle }];
const SIDES = [['dir', 'Direction', ['column', 'row'], 'Layout'], ['gap', 'Gap', 'num', 'Layout'], ['padding', 'Padding', 'num', 'Layout'], ['align', 'Align items', ['center', 'start', 'end', 'stretch'], 'Layout'], ['justify', 'Justify', ['start', 'center', 'end', 'between'], 'Layout']];
const stackOnly = { show: (p, n) => arrangeOf(n.id) === 'stack' };
const sideRows = () => SIDES.map((s) => s.concat([stackOnly]));
const OPACITY = ['opacity', 'Opacity', 'num', 'Appearance', { min: 0, max: 1, step: 0.1, def: 1 }];
const VISIBLE = ['visible', 'Visible', 'bool', 'Behavior'];

register('screen', { name: 'Screen', cat: 'UI', kind: 'component', icon: 'screen', hidden: true, container: true, tip: 'The whole app', props: { bg: '#ffffff', dir: 'column', gap: 12, padding: 18, align: 'center', justify: 'start' }, events: [],
  schema: [['bg', 'Background', 'color', 'Appearance'], ['free', 'Arrange children', 'arrange', 'Layout']].concat(sideRows()) });
register('box', { name: 'Frame', cat: 'UI', group: 'Basic', kind: 'component', icon: 'frame', container: true, tip: 'A box that holds other objects', geo: { w: 260, h: 160, always: true },
  props: { dir: 'column', gap: 10, padding: 8, bg: '', radius: 0, align: 'center', justify: 'start', visible: true }, fresh: { free: true, bg: '#2f3b63', radius: 10 }, events: [],
  schema: [FSTYLE, ACCENT_F, ['bg', 'Background', 'color', 'Appearance', { show: (p) => !p.fstyle }], ['radius', 'Corner radius', 'num', 'Appearance', { min: 0 }], OPACITY, ['free', 'Arrange children', 'arrange', 'Layout']].concat(sideRows(), [VISIBLE]) });
register('label', { name: 'Label', cat: 'UI', group: 'Basic', kind: 'component', icon: 'label', tip: 'Text on the screen', geo: { w: 240, h: 44 },
  props: { text: 'Hello!', size: 22, color: '#14161f', bold: true, align: 'center', kd: false, visible: true }, fresh: { color: '#ffffff', valign: 'middle' }, events: [],
  schema: [['text', 'Text', 'area', 'Appearance'], LSTYLE, ACCENT_L, ['kd', 'Keydown', 'bool', 'Appearance'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], ['bold', 'Bold', 'bool', 'Appearance'], ['align', 'Text align', ['left', 'center', 'right', 'justify'], 'Appearance'], ['valign', 'Vertical align', ['top', 'middle', 'bottom'], 'Appearance'], OPACITY, VISIBLE] });
register('button', { name: 'Button', cat: 'UI', group: 'Basic', kind: 'component', icon: 'button', tip: 'Something to press', geo: { w: 160, h: 52 },
  props: { text: 'Press me', bg: '#4c97ff', color: '#ffffff', radius: 12, size: 16, enabled: true, visible: true }, events: [['clicked', 'is clicked']],
  schema: [['text', 'Text', 'text', 'Appearance'], ['bg', 'Background', 'color', 'Appearance'], ['color', 'Text color', 'color', 'Appearance'], ['radius', 'Corner radius', 'num', 'Appearance', { min: 0 }], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], OPACITY, ['enabled', 'Interactable', 'bool', 'Behavior'], VISIBLE] });
register('picture', { name: 'Image', cat: 'Media', group: 'Pictures', kind: 'component', icon: 'image', tip: 'An emoji or a picture from a web address', geo: { w: 128, h: 128, always: true },
  props: { emoji: '🌈', src: '', size: 72, visible: true }, events: [],
  schema: [['emoji', 'Emoji', 'text', 'Appearance'], ['src', 'Picture address', 'text', 'Appearance'], ['size', 'Emoji size', 'num', 'Appearance', { min: 1 }], OPACITY, VISIBLE] });
register('scroll', { name: 'ScrollingFrame', cat: 'Layout', group: 'Containers', kind: 'component', icon: 'scroll', container: true, tip: 'A frame that scrolls when its contents are bigger', geo: { w: 280, h: 220, always: true },
  props: { dir: 'column', gap: 8, padding: 8, bg: '', radius: 0, align: 'stretch', justify: 'start', visible: true }, fresh: { bg: '#2f3b63', radius: 10 }, events: [],
  schema: [FSTYLE, ACCENT_F, ['bg', 'Background', 'color', 'Appearance', { show: (p) => !p.fstyle }], ['radius', 'Corner radius', 'num', 'Appearance', { min: 0 }], OPACITY, ['free', 'Arrange children', 'arrange', 'Layout']].concat(sideRows(), [VISIBLE]) });
register('input', { name: 'Input', cat: 'Input', group: 'Basic', kind: 'component', icon: 'input', tip: 'A box people type in', geo: { w: 260, h: 44 }, props: { value: '', placeholder: 'Type here...', type: 'text', visible: true }, events: [['changed', 'changes'], ['submitted', 'is submitted (Enter)']],
  schema: [ISTYLE, ACCENT_I, ['value', 'Text', 'text', 'Appearance'], ['placeholder', 'Hint', 'text', 'Appearance'], ['type', 'Kind of text', ['text', 'password', 'number', 'email', 'search', 'url'], 'Behavior'], OPACITY, VISIBLE] });
register('checkbox', { name: 'Checkbox', cat: 'Input', group: 'Basic', kind: 'component', icon: 'checkbox', tip: 'A box to tick', geo: { w: 180, h: 32 }, props: { text: 'Tick me', checked: false, visible: true }, events: [['toggled', 'is toggled']],
  schema: [['text', 'Text', 'text', 'Appearance'], OPACITY, ['checked', 'Ticked', 'bool', 'Behavior'], VISIBLE] });
register('slider', { name: 'Slider', cat: 'Input', group: 'Basic', kind: 'component', icon: 'slider', tip: 'Slide to pick a number', geo: { w: 240, h: 28 }, props: { value: 50, min: 0, max: 100, visible: true }, events: [['changed', 'changes']],
  schema: [['value', 'Value', 'num', 'Behavior'], ['min', 'Min', 'num', 'Behavior'], ['max', 'Max', 'num', 'Behavior'], OPACITY, VISIBLE] });
register('timer', { name: 'Timer', cat: 'Utility', group: 'Basic', kind: 'component', icon: 'timer', tip: 'Ticks again and again (not shown in the app)', props: { interval: 1000, running: false, repeat: true }, events: [['tick', 'ticks']],
  schema: [['interval', 'Every (ms)', 'num', 'Behavior', { min: 20 }], ['running', 'Running', 'bool', 'Behavior'], ['repeat', 'Repeat', 'bool', 'Behavior']] });
// ---- real HTML elements: headings, paragraphs, links, lists, tables, pictures, forms, media and embeds (exported apps keep the real tags) ----
const TXT_ALIGN = ['align', 'Text align', ['left', 'center', 'right', 'justify'], 'Appearance'];
register('heading', { name: 'Heading', cat: 'HTML', group: 'Text', kind: 'component', icon: 'heading', tip: 'A real <h1> to <h6> heading', geo: { w: 420, h: 56 }, props: { text: 'A heading', level: '1', color: '#14161f', align: 'left', visible: true }, events: [['clicked', 'is clicked']],
  schema: [['text', 'Text', 'text', 'Appearance'], ['level', 'Level (h1 to h6)', ['1', '2', '3', '4', '5', '6'], 'Appearance'], ['color', 'Text color', 'color', 'Appearance'], TXT_ALIGN, OPACITY, VISIBLE] });
register('paragraph', { name: 'Paragraph', cat: 'HTML', group: 'Text', kind: 'component', icon: 'paragraph', tip: 'A real <p> paragraph of text', geo: { w: 420, h: 90 }, props: { text: 'Some text for people to read.', size: 16, color: '#14161f', align: 'left', visible: true }, events: [['clicked', 'is clicked']],
  schema: [['text', 'Text', 'area', 'Appearance'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], TXT_ALIGN, OPACITY, VISIBLE] });
register('link', { name: 'Link', cat: 'HTML', group: 'Text', kind: 'component', icon: 'link', tip: 'A real <a> link to a web address', geo: { w: 240, h: 36 }, props: { text: 'Radii Office', href: 'https://radii-office.com', newtab: true, size: 16, color: '#0b6bcb', visible: true }, events: [['clicked', 'is clicked']],
  schema: [['text', 'Text', 'text', 'Appearance'], ['href', 'Web address', 'text', 'Behavior'], ['newtab', 'Open in a new tab', 'bool', 'Behavior'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], OPACITY, VISIBLE] });
register('list', { name: 'List', cat: 'HTML', group: 'Text', kind: 'component', icon: 'list', tip: 'A real <ul> or <ol> list: one item per line', geo: { w: 300, h: 130 }, props: { items: 'First item\nSecond item\nThird item', ordered: false, size: 16, color: '#14161f', visible: true }, events: [['clicked', 'is clicked']],
  schema: [['items', 'Items (one per line)', 'area', 'Appearance'], ['ordered', 'Numbered', 'bool', 'Appearance'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], OPACITY, VISIBLE] });
register('table', { name: 'Table', cat: 'HTML', group: 'Data', kind: 'component', icon: 'table', tip: 'A real <table> made from rows of comma separated values', geo: { w: 420, h: 150 }, props: { data: 'Name,Score\nAda,10\nGrace,12', header: true, striped: true, size: 15, color: '#14161f', visible: true }, events: [],
  schema: [['data', 'Data (CSV: one row per line)', 'area', 'Appearance'], ['header', 'First row is a header', 'bool', 'Appearance'], ['striped', 'Striped rows', 'bool', 'Appearance'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], OPACITY, VISIBLE] });
register('codeblock', { name: 'Code block', cat: 'HTML', group: 'Text', kind: 'component', icon: 'code', tip: 'A real <pre><code> block for code', geo: { w: 420, h: 120 }, props: { text: 'print("Hello from Suave!")', size: 14, color: '#e2e8f0', bg: '#0f172a', visible: true }, events: [],
  schema: [['text', 'Code', 'area', 'Appearance'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], ['bg', 'Background', 'color', 'Appearance'], OPACITY, VISIBLE] });
register('himage', { name: 'HTML Image', cat: 'HTML', group: 'Media', kind: 'component', icon: 'image', tip: 'A real <img> picture from a web address', geo: { w: 240, h: 160 }, props: { src: '', alt: 'A picture', fit: 'contain', radius: 0, visible: true }, events: [['clicked', 'is clicked']],
  schema: [['src', 'Picture address (https)', 'text', 'Appearance'], ['alt', 'Description (alt text)', 'text', 'Behavior'], ['fit', 'Fit', ['contain', 'cover', 'fill'], 'Appearance'], ['radius', 'Corner radius', 'num', 'Appearance', { min: 0 }], OPACITY, VISIBLE] });
register('video', { name: 'Video', cat: 'HTML', group: 'Media', kind: 'component', icon: 'cMedia', tip: 'A real <video> player (https address)', geo: { w: 360, h: 220 }, props: { src: '', controls: true, loop: false, muted: false, visible: true }, events: [],
  schema: [['src', 'Video address (https)', 'text', 'Appearance'], ['controls', 'Show controls', 'bool', 'Behavior'], ['loop', 'Loop', 'bool', 'Behavior'], ['muted', 'Muted', 'bool', 'Behavior'], OPACITY, VISIBLE] });
register('audio', { name: 'Audio', cat: 'HTML', group: 'Media', kind: 'component', icon: 'audio', tip: 'A real <audio> player (https address)', geo: { w: 320, h: 54 }, props: { src: '', controls: true, loop: false, visible: true }, events: [],
  schema: [['src', 'Sound address (https)', 'text', 'Appearance'], ['controls', 'Show controls', 'bool', 'Behavior'], ['loop', 'Loop', 'bool', 'Behavior'], OPACITY, VISIBLE] });
register('embed', { name: 'Embed', cat: 'HTML', group: 'Media', kind: 'component', icon: 'embed', tip: 'A real <iframe> that shows another web page (locked in a sandbox)', geo: { w: 420, h: 280 }, props: { src: '', title: 'Embedded page', visible: true }, events: [],
  schema: [['src', 'Page address (https)', 'text', 'Appearance'], ['title', 'Title', 'text', 'Behavior'], OPACITY, VISIBLE] });
register('htmlblock', { name: 'HTML block', cat: 'HTML', group: 'Text', kind: 'component', icon: 'html', tip: 'Your own HTML. Safe tags only (no scripts)', geo: { w: 420, h: 150 }, props: { html: '<p>Write <b>HTML</b> here. Safe tags only.</p>', color: '#14161f', size: 16, visible: true }, events: [],
  schema: [['html', 'HTML', 'area', 'Appearance'], ['size', 'Text size', 'num', 'Appearance', { min: 1 }], ['color', 'Text color', 'color', 'Appearance'], OPACITY, VISIBLE] });
register('divider', { name: 'Divider', cat: 'HTML', group: 'Text', kind: 'component', icon: 'divider', tip: 'A real <hr> line', geo: { w: 420, h: 12 }, props: { color: '#cbd5e1', visible: true }, events: [],
  schema: [['color', 'Color', 'color', 'Appearance'], OPACITY, VISIBLE] });
register('progress', { name: 'Progress', cat: 'HTML', group: 'Form', kind: 'component', icon: 'progress', tip: 'A real <progress> bar', geo: { w: 280, h: 24 }, props: { value: 40, max: 100, visible: true }, events: [],
  schema: [['value', 'Value', 'num', 'Behavior'], ['max', 'Max', 'num', 'Behavior'], OPACITY, VISIBLE] });
register('select', { name: 'Dropdown', cat: 'HTML', group: 'Form', kind: 'component', icon: 'select', tip: 'A real <select> menu: one choice per line (or label|value)', geo: { w: 240, h: 40 }, props: { options: 'Red\nGreen\nBlue', value: 'Red', visible: true }, events: [['changed', 'changes']],
  schema: [ISTYLE, ACCENT_I, ['options', 'Choices (one per line)', 'area', 'Appearance'], ['value', 'Chosen value', 'text', 'Behavior'], OPACITY, VISIBLE] });
register('textarea', { name: 'Text area', cat: 'HTML', group: 'Form', kind: 'component', icon: 'textarea', tip: 'A real <textarea> for longer text', geo: { w: 320, h: 110 }, props: { value: '', placeholder: 'Write here...', visible: true }, events: [['changed', 'changes']],
  schema: [ISTYLE, ACCENT_I, ['value', 'Text', 'area', 'Appearance'], ['placeholder', 'Hint', 'text', 'Appearance'], OPACITY, VISIBLE] });
register('radio', { name: 'Radio group', cat: 'HTML', group: 'Form', kind: 'component', icon: 'radio', tip: 'Real radio buttons: one choice per line', geo: { w: 240, h: 100 }, props: { options: 'Small\nMedium\nLarge', value: 'Medium', color: '#14161f', visible: true }, events: [['changed', 'changes']],
  schema: [['options', 'Choices (one per line)', 'area', 'Appearance'], ['value', 'Chosen value', 'text', 'Behavior'], ['color', 'Text color', 'color', 'Appearance'], OPACITY, VISIBLE] });
// ---- Suave: run a Suave script inside the app (it can read and change nodes, send signals and use variables) ----
register('suave', { name: 'SuaveScript', cat: 'Utility', group: 'Code', kind: 'component', icon: 'cSuave', tip: 'Suave code that runs when the app starts (not shown in the app)', props: { code: '// Suave runs when the app starts.\napp_say("Hello from Suave!")\n\nfn double(n) { n * 2 }' }, events: [],
  schema: [['code', 'Suave code', 'area', 'Code']] });
// modifiers: they never draw anything, they change the object they are inside
register('mlist', { name: 'ListLayout', cat: 'Modifiers', group: 'Arranging', kind: 'modifier', icon: 'mlist', attach: 'container', tip: 'Lines up the objects inside, in a row or a column', props: { dir: 'column', gap: 10, align: 'center', justify: 'start' },
  schema: [['dir', 'Direction', ['column', 'row'], 'Layout'], ['gap', 'Gap', 'num', 'Layout'], ['align', 'Align items', ['center', 'start', 'end', 'stretch'], 'Layout'], ['justify', 'Justify', ['start', 'center', 'end', 'between'], 'Layout']] });
register('mgrid', { name: 'GridLayout', cat: 'Modifiers', group: 'Arranging', kind: 'modifier', icon: 'mgrid', attach: 'container', tip: 'Puts the objects inside into equal columns', props: { columns: 3, gap: 10, align: 'stretch' },
  schema: [['columns', 'Columns', 'num', 'Layout', { min: 1 }], ['gap', 'Gap', 'num', 'Layout'], ['align', 'Align items', ['stretch', 'start', 'center', 'end'], 'Layout']] });
register('mpad', { name: 'Padding', cat: 'Modifiers', group: 'Spacing', kind: 'modifier', icon: 'mpad', attach: 'container', tip: 'Adds space inside the edges of the object', props: { top: 12, right: 12, bottom: 12, left: 12 },
  schema: [['top', 'Top', 'num', 'Layout'], ['right', 'Right', 'num', 'Layout'], ['bottom', 'Bottom', 'num', 'Layout'], ['left', 'Left', 'num', 'Layout']] });
register('maspect', { name: 'AspectRatio', cat: 'Modifiers', group: 'Limits', kind: 'modifier', icon: 'maspect', attach: 'geo', tip: 'Keeps width and height in proportion', props: { ratio: 1.78 },
  schema: [['ratio', 'Width / height', 'num', 'Layout', { min: 0.05, step: 0.1 }]] });
register('msize', { name: 'SizeConstraint', cat: 'Modifiers', group: 'Limits', kind: 'modifier', icon: 'msize', attach: 'geo', tip: 'Sets the smallest and largest size of the object', props: { minW: 0, minH: 0, maxW: 0, maxH: 0 },
  schema: [['minW', 'Min width', 'num', 'Layout', { min: 0 }], ['minH', 'Min height', 'num', 'Layout', { min: 0 }], ['maxW', 'Max width', 'num', 'Layout', { min: 0 }], ['maxH', 'Max height', 'num', 'Layout', { min: 0 }]] });
register('mpos', { name: 'PositionConstraint', cat: 'Modifiers', group: 'Limits', kind: 'modifier', icon: 'mpos', attach: 'geo', tip: 'Keeps the object between limits (leave empty for no limit)', props: { minX: '', maxX: '', minY: '', maxY: '' },
  schema: [['minX', 'Min X', 'opt', 'Layout'], ['maxX', 'Max X', 'opt', 'Layout'], ['minY', 'Min Y', 'opt', 'Layout'], ['maxY', 'Max Y', 'opt', 'Layout']] });
const METHODS = { timer: ['start', 'stop'], input: ['clear', 'focus'], button: ['click'] };

// ---------- the project ----------
let proj = null, sel = null, uidN = 1, mode = 'design', tab = 'explorer', hist = [], histI = -1, histLock = false;
const closed = new Set();             // explorer rows that are folded shut
const nodeOf = (id) => proj.nodes.find((n) => n.id === id);
const kidsOf = (id) => proj.nodes.filter((n) => n.parent === id);
const uniqueName = (base) => { let i = 1, n = base; while (proj.nodes.some((x) => x.name === n)) { i++; n = base + i; } return n; };
/* how the children of a container are placed: 'free' (Scale + Offset), 'stack' (the container's own row/column), 'list' or 'grid' (a modifier inside it decides) */
function arrangeOf(id) { const n = nodeOf(id); if (!n) return 'stack'; const ms = kidsOf(id).filter(isMod); if (ms.some((m) => m.type === 'mgrid')) return 'grid'; if (ms.some((m) => m.type === 'mlist')) return 'list'; return n.props.free === true ? 'free' : 'stack'; }
const own = () => { let n = nodeOf(sel); if (n && isMod(n)) n = nodeOf(n.parent); return (n || proj.nodes[0]).id; };      // the node whose script the Logic workspace shows
function addNode(type, parent, at) {
  const T = TYPES[type], n = { id: 'n' + (uidN++), type: type, name: uniqueName(T.name), parent: parent, props: Object.assign(clone(T.props), clone(T.fresh || {})), script: [] };
  if (T.geo && parent) {
    const free = arrangeOf(parent) === 'free', g = T.geo;
    if (free || g.always) n.props.dim = { xs: 0, xo: g.w, ys: 0, yo: g.h };
    if (free) { const k = kidsOf(parent).filter(isGeo).length % 8; n.props.anchor = { x: 0.5, y: 0.5 }; n.props.pos = at ? { xs: 0, xo: Math.round(at.x), ys: 0, yo: Math.round(at.y) } : { xs: 0.5, xo: k * 24, ys: 0.5, yo: k * 24 }; }
  }
  proj.nodes.push(n); sel = n.id; return n;
}
function blank() { uidN = 1; proj = { name: 'My app', vars: {}, watch: {}, nodes: [] }; const s = { id: 'n' + (uidN++), type: 'screen', name: 'Screen', parent: null, props: Object.assign(clone(TYPES.screen.props), { free: true }), script: [] }; proj.nodes.push(s); sel = s.id; return proj; }
function load(p) { proj = clone(p); proj.vars = proj.vars || {}; proj.watch = proj.watch || {}; uidN = 1 + Math.max(0, ...proj.nodes.map((n) => parseInt(n.id.slice(1), 10) || 0)); sel = proj.nodes[0].id; $('pname').value = proj.name || 'My app'; hist = []; histI = -1; snap(); renderAll(); }
const store = () => { try { localStorage.setItem('omicron_app_v1', JSON.stringify(proj)); } catch (e) { } };
function snap() { if (histLock) return; const j = JSON.stringify(proj); if (hist[histI] === j) return; hist = hist.slice(0, histI + 1); hist.push(j); if (hist.length > 80) hist.shift(); histI = hist.length - 1; undoState(); }
function undoState() { $('undo').disabled = histI <= 0; $('redo').disabled = histI >= hist.length - 1; }
function goHist(d) { const i = histI + d; if (i < 0 || i >= hist.length) return; histI = i; proj = JSON.parse(hist[i]); if (!nodeOf(sel)) sel = proj.nodes[0].id; store(); undoState(); renderAll(); }
let snapT = 0; const snapSoon = () => { clearTimeout(snapT); snapT = setTimeout(snap, 500); };
function delNode(id) { const gone = new Set([id]); let more = true; while (more) { more = false; proj.nodes.forEach((n) => { if (!gone.has(n.id) && gone.has(n.parent)) { gone.add(n.id); more = true; } }); } if (gone.has(proj.nodes[0].id)) return; const par = (nodeOf(id) || {}).parent; proj.nodes = proj.nodes.filter((n) => !gone.has(n.id)); if (gone.has(sel)) sel = par && nodeOf(par) ? par : proj.nodes[0].id; changed(); }
function moveNode(id, d) { const n = nodeOf(id); if (!n) return; const sibs = proj.nodes.filter((x) => x.parent === n.parent), i = sibs.indexOf(n), o = sibs[i + d]; if (!o) return; const a = proj.nodes.indexOf(n), b = proj.nodes.indexOf(o); proj.nodes[a] = o; proj.nodes[b] = n; changed(); }
function say(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => t.classList.remove('on'), 2600); }
