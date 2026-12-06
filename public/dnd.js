// Drag and drop ordering: channels (also between categories, and whole categories) in the sidebar, and roles in Server settings.
(() => {
  'use strict';
  const A = window.PHA;
  const { api, toast } = A;
  const { S } = window.PH;
  const line = () => { let l = document.getElementById('dnd-line'); if (!l) { l = document.createElement('div'); l.id = 'dnd-line'; document.body.append(l); } return l; };
  const hideLine = () => { const l = document.getElementById('dnd-line'); if (l) l.remove(); document.querySelectorAll('.dnd-over').forEach((e) => e.classList.remove('dnd-over')); };
  const showLine = (el, before) => { const r = el.getBoundingClientRect(); const l = line(); l.style.cssText = 'left:' + r.left + 'px;width:' + r.width + 'px;top:' + (before ? r.top - 1 : r.bottom - 1) + 'px'; };

  // ---------- channels ----------
  function channels(list, s) {
    let drag = null;   // { kind: 'ch' | 'cat', id | name }
    const rows = [...list.querySelectorAll('[data-cid]')];
    const heads = [...list.querySelectorAll('[data-cat]')];
    const model = () => {
      const cats = [];
      for (const c of s.channels) {
        if (c.type === 'thread') continue;
        const name = c.category || 'Channels';
        let g = cats.find((x) => x.name === name);
        if (!g) cats.push((g = { name, ids: [] }));
        g.ids.push(c.id);
      }
      return cats;
    };
    const start = (e, d) => { drag = d; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(d.id || d.name)); } catch (x) { /* fine */ } setTimeout(() => e.target.classList && e.target.classList.add('dnd-drag'), 0); };
    const end = () => { drag = null; hideLine(); list.querySelectorAll('.dnd-drag').forEach((e) => e.classList.remove('dnd-drag')); };
    rows.forEach((el) => { el.draggable = true; el.addEventListener('dragstart', (e) => start(e, { kind: 'ch', id: Number(el.dataset.cid) })); el.addEventListener('dragend', end); });
    heads.forEach((el) => { el.draggable = true; el.addEventListener('dragstart', (e) => { if (e.target.closest('button')) { e.preventDefault(); return; } start(e, { kind: 'cat', name: el.dataset.cat }); }); el.addEventListener('dragend', end); });
    // where would a drop go? { cat, index } for a channel, { catIndex } for a category
    const target = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const row = el && el.closest && el.closest('[data-cid]');
      const head = el && el.closest && el.closest('[data-cat]');
      if (drag.kind === 'ch') {
        if (row && row.parentNode === list) { const r = row.getBoundingClientRect(); return { row, before: e.clientY < r.top + r.height / 2, cid: Number(row.dataset.cid) }; }
        if (head) return { head, before: false, cat: head.dataset.cat };
      } else {
        const anchor = head || (row && heads.slice().reverse().find((h) => h.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING));
        if (anchor && anchor.dataset.cat !== drag.name) { const r = anchor.getBoundingClientRect(); return { head: anchor, before: e.clientY < r.top + r.height / 2 || !head, cat: anchor.dataset.cat }; }
      }
      return null;
    };
    list.addEventListener('dragover', (e) => {
      if (!drag) return;
      const t = target(e);
      if (!t) { hideLine(); return; }
      e.preventDefault();
      showLine(t.row || t.head, t.before);
    });
    list.addEventListener('drop', async (e) => {
      if (!drag) return;
      e.preventDefault();
      const t = target(e);
      const d = drag;
      end();
      if (!t) return;
      const cats = model();
      if (d.kind === 'ch') {
        const from = cats.find((g) => g.ids.includes(d.id));
        from.ids.splice(from.ids.indexOf(d.id), 1);
        let to, at;
        if (t.cid) { to = cats.find((g) => g.ids.includes(t.cid)); at = to.ids.indexOf(t.cid) + (t.before ? 0 : 1); } else { to = cats.find((g) => g.name === t.cat); at = 0; }
        if (t.cid === d.id) return;
        to.ids.splice(at, 0, d.id);
      } else {
        const gi = cats.findIndex((g) => g.name === d.name);
        const [g] = cats.splice(gi, 1);
        let ti = cats.findIndex((x) => x.name === t.cat);
        if (!t.before) ti++;
        cats.splice(ti, 0, g);
      }
      const out = [];
      cats.forEach((g) => g.ids.forEach((id) => out.push({ id, category: g.name === 'Channels' && !s.channels.find((c) => c.id === id).category ? '' : g.name })));
      // show it at once, then save
      out.forEach((o, i) => { const c = s.channels.find((x) => x.id === o.id); if (c) { c.category = o.category; c.position = i; } });
      s.channels.sort((a, b) => a.position - b.position || a.id - b.id);
      A.renderSide();
      try { await api('PUT', '/api/servers/' + s.id + '/channels/order', { channels: out }); } catch (er) { toast(er.message, true); }
    });
  }

  // ---------- roles: a vertical list, the top is the strongest role ----------
  function roles(container, s, canMove, onSaved) {
    const rows = [...container.querySelectorAll('[data-rid]')];
    let drag = null;
    rows.forEach((el) => {
      const id = Number(el.dataset.rid);
      if (!canMove(id)) return;
      el.draggable = true;
      el.addEventListener('dragstart', (e) => { drag = id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(id)); } catch (x) { /* fine */ } setTimeout(() => el.classList.add('dnd-drag'), 0); });
      el.addEventListener('dragend', () => { drag = null; hideLine(); el.classList.remove('dnd-drag'); });
    });
    const over = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY); const row = el && el.closest && el.closest('[data-rid]'); return row && container.contains(row) ? row : null; };
    container.addEventListener('dragover', (e) => {
      if (drag == null) return;
      const row = over(e);
      if (!row) { hideLine(); return; }
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      // nothing goes above a role you cannot move, nor below Everyone
      const tid = Number(row.dataset.rid);
      const trole = s.roles.find((x) => x.id === tid);
      if (trole && trole.is_default && before === false) { hideLine(); return; }
      e.preventDefault();
      showLine(row, before);
    });
    container.addEventListener('drop', async (e) => {
      if (drag == null) return;
      e.preventDefault();
      const row = over(e);
      const id = drag;
      drag = null;
      hideLine();
      if (!row) return;
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      const order = s.roles.filter((x) => !x.is_default).sort((a, b) => b.position - a.position).map((x) => x.id);
      const tid = Number(row.dataset.rid);
      if (tid === id) return;
      order.splice(order.indexOf(id), 1);
      const tr = s.roles.find((x) => x.id === tid);
      let at = tr && tr.is_default ? order.length : order.indexOf(tid) + (before ? 0 : 1);
      order.splice(at, 0, id);
      order.forEach((rid, i) => { const ro = s.roles.find((x) => x.id === rid); if (ro) ro.position = order.length - i; });
      s.roles.sort((a, b) => b.position - a.position);
      if (onSaved) onSaved();
      try { await api('PUT', '/api/servers/' + s.id + '/roles/order', { ids: order }); } catch (er) { toast(er.message, true); }
    });
  }
  window.PHDND = { channels, roles };
})();
