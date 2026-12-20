// Phosphor Role Picker: a button at the top of a server's channel list (not a channel). People answer questions and the answers give them roles.
// Managers set it up with "Edit questions", and can turn the button off for their server. Roles with admin or management powers are never offered.
(() => {
  'use strict';
  const A = window.PHA;
  const { h, api, toast, ico } = A;
  const { S, P } = window.PH;
  const R = { cache: {}, loading: {} };
  const DANGER = P.ADMIN | P.MANAGE_SERVER | P.MANAGE_CHANNELS | P.MANAGE_ROLES | P.MANAGE_MESSAGES | P.KICK | P.BAN | P.MANAGE_EMOJIS;

  function load(sid, force) {
    if (R.loading[sid] || (R.cache[sid] && !force)) return Promise.resolve(R.cache[sid]);
    R.loading[sid] = true;
    return api('GET', '/api/servers/' + sid + '/picker').then((d) => { R.cache[sid] = d; return d; }).catch(() => { R.cache[sid] = { enabled: false, can_edit: false, questions: [] }; return R.cache[sid]; }).finally(() => { R.loading[sid] = false; });
  }
  // the button at the top of the channel list
  R.side = (list, s) => {
    const d = R.cache[s.id];
    if (!d) { if (!R.loading[s.id]) load(s.id).then(() => { if (S.cur.server === s.id) A.render(); }); return; }   // ask once, then draw again when the answer is here
    if (d.enabled && d.questions.length) {
      list.append(h('button', { class: 'ch rp-btn', title: 'Answer a few questions to pick your roles', onclick: () => R.open(s) }, h('span', { class: 'rp-ico' }, ico('users')), h('span', { class: 'nm', text: d.title || 'Pick your roles' })));
    } else if (d.can_edit) {
      list.append(h('button', { class: 'ch rp-btn' + (d.questions.length ? '' : ' rp-setup'), title: d.questions.length ? 'The role picker is turned off. Open the setup to turn it on.' : 'Let people pick their own roles', onclick: () => R.edit(s) }, h('span', { class: 'rp-ico' }, ico('plus')), h('span', { class: 'nm', text: d.questions.length ? 'Role picker (off)' : 'Set up a role picker' })));
    }
  };
  // the member's view
  R.open = async (s) => {
    const d = await load(s.id, true);
    if (!d.enabled || !d.questions.length) { toast('The role picker is not set up here yet!'); return; }
    const pick = {};
    d.questions.forEach((q) => { pick[q.id] = new Set(q.answers.filter((a) => a.chosen).map((a) => a.id)); });
    const body = h('div', { class: 'rp' });
    for (const q of d.questions) {
      const chips = h('div', { class: 'rp-chips' });
      const draw = () => {
        chips.textContent = '';
        for (const a of q.answers) {
          const on = pick[q.id].has(a.id);
          chips.append(h('button', { type: 'button', class: 'rp-chip' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', onclick: () => { if (on) pick[q.id].delete(a.id); else { if (!q.multi) pick[q.id].clear(); pick[q.id].add(a.id); } draw(); } },
            a.emoji ? h('span', { class: 'rp-em', text: a.emoji }) : null, h('span', { text: a.label }), h('i', { class: 'rp-dot', style: 'background:' + (a.role_color || 'var(--accent)'), title: a.role_name })));
        }
      };
      draw();
      body.append(h('div', { class: 'rp-q' }, h('h4', { text: q.title }), q.descr ? h('p', { class: 'muted', text: q.descr }) : null, h('small', { class: 'muted', text: q.multi ? 'Pick as many as you like' : 'Pick one' }), chips));
    }
    const save = h('button', { class: 'btn pri', type: 'button', text: 'Save my roles', onclick: async () => {
      save.disabled = true;
      try { for (const q of d.questions) { const before = q.answers.filter((a) => a.chosen).map((a) => a.id).sort().join(), now = [...pick[q.id]].sort().join(); if (before !== now) await api('POST', '/api/servers/' + s.id + '/picker/pick', { q: q.id, answers: [...pick[q.id]] }); } R.cache[s.id] = null; await load(s.id, true); toast('Your roles are saved!'); m.close(); } catch (x) { toast(x.message, true); save.disabled = false; }
    } });
    const foot = [save];
    if (d.can_edit) foot.unshift(h('button', { class: 'btn', type: 'button', text: 'Edit questions', onclick: () => { m.close(); R.edit(s); } }));
    const m = window.PHS.modal(d.title || 'Pick your roles', body, foot, 'rp-modal');
  };
  // the manager's setup
  R.edit = async (s) => {
    const d = JSON.parse(JSON.stringify(await load(s.id, true)));
    const roles = s.roles.filter((r) => !r.is_default && !(r.perms & DANGER));
    const st = { enabled: d.enabled !== false, title: d.title || '', questions: d.questions.map((q) => ({ title: q.title, descr: q.descr, multi: q.multi, answers: q.answers.map((a) => ({ label: a.label, emoji: a.emoji, role_id: a.role_id })) })) };
    const body = h('div', { class: 'rp-ed' });
    const draw = () => {
      body.textContent = '';
      body.append(h('label', { class: 'rp-row' }, h('input', { type: 'checkbox', checked: st.enabled, onchange: (e) => { st.enabled = e.target.checked; } }), h('span', { text: 'Show the role picker button at the top of this server' })));
      body.append(h('label', { class: 'f', text: 'Button name (optional)' }), h('input', { type: 'text', maxlength: 60, value: st.title, placeholder: 'Pick your roles', oninput: (e) => { st.title = e.target.value; } }));
      if (!roles.length) body.append(h('p', { class: 'muted', text: 'This server has no roles that can be given out yet. Make some in Server settings > Roles. Roles with admin or management powers can never be used here.' }));
      st.questions.forEach((q, qi) => {
        const box = h('div', { class: 'rp-qe' });
        box.append(h('div', { class: 'rp-row' }, h('input', { type: 'text', maxlength: 120, value: q.title, placeholder: 'The question, like "What do you play?"', oninput: (e) => { q.title = e.target.value; }, style: 'flex:1' }), h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: () => { st.questions.splice(qi, 1); draw(); } })));
        box.append(h('input', { type: 'text', maxlength: 300, value: q.descr || '', placeholder: 'A little more about it (optional)', oninput: (e) => { q.descr = e.target.value; } }));
        box.append(h('label', { class: 'rp-row' }, h('input', { type: 'checkbox', checked: q.multi, onchange: (e) => { q.multi = e.target.checked; } }), h('span', { text: 'People can pick more than one answer' })));
        q.answers.forEach((a, ai) => {
          const sel = h('select', { onchange: (e) => { a.role_id = Number(e.target.value); } }, h('option', { value: '', text: 'Role…' }), ...roles.map((r) => h('option', { value: r.id, text: r.name, selected: r.id === a.role_id })));
          box.append(h('div', { class: 'rp-row rp-ans' }, h('input', { type: 'text', maxlength: 16, value: a.emoji || '', placeholder: '😀', oninput: (e) => { a.emoji = e.target.value; }, style: 'width:54px' }), h('input', { type: 'text', maxlength: 60, value: a.label, placeholder: 'Answer', oninput: (e) => { a.label = e.target.value; }, style: 'flex:1' }), sel, h('button', { class: 'btn sm', type: 'button', title: 'Remove this answer', text: '×', onclick: () => { q.answers.splice(ai, 1); draw(); } })));
        });
        box.append(h('button', { class: 'btn sm', type: 'button', text: '+ Add an answer', onclick: () => { q.answers.push({ label: '', emoji: '', role_id: 0 }); draw(); } }));
        body.append(box);
      });
      body.append(h('button', { class: 'btn', type: 'button', text: '+ Add a question', onclick: () => { if (st.questions.length >= 12) { toast('Twelve questions is the most!'); return; } st.questions.push({ title: '', descr: '', multi: false, answers: [{ label: '', emoji: '', role_id: 0 }] }); draw(); } }));
    };
    draw();
    const save = h('button', { class: 'btn pri', type: 'button', text: 'Save', onclick: async () => {
      save.disabled = true;
      try { const out = await api('PUT', '/api/servers/' + s.id + '/picker', st); R.cache[s.id] = out; toast('Role picker saved!'); m.close(); A.render(); } catch (x) { toast(x.message, true); save.disabled = false; }
    } });
    const m = window.PHS.modal('Role picker setup', body, [save], 'rp-modal');
  };
  window.PHR = R;
  // keep it fresh when someone changes a server's roles or the picker
  document.addEventListener('ph-server-open', (e) => { if (e.detail) delete R.cache[e.detail]; });
})();
