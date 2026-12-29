/* ── Index structure editor (order + nesting + visibility) ────── */

const IDX_INDENT      = 22;   // px each nesting level moves a row to the right
// Dragging tolerances: how close counts, not the size of anything on screen
// (rows and window are measured live).
const IDX_SCROLL_EDGE = 48;   // px from the top/bottom of the view where it starts scrolling
const IDX_DROP_TAIL   = 60;   // px under the last row that still mean "last, top level"

function renderIndexEditor() {
  const content = UI.get('main-content');
  content.innerHTML = '';

  const menuCount = (State.data.groups || []).filter(g => g.type === 'menu').length;

  const wrap = UI.make('div').class('detail-view');
  wrap.withChilds(
    UI.make('div').class('detail-bar').withChilds(
      UI.make('button').class('btn-secondary').innerHTML(Icons.label('back', 'Back')).on('click', () => navigate('home')),
      UI.make('button').class('btn-primary').innerHTML(Icons.label('plus', 'New menu folder')).on('click', _addMenuFolder)
    ),
    UI.make('h1').class('detail-title').text('Edit index'),
    UI.make('p').class('item-meta').text(menuCount
      ? 'Drag ⠿ to reorder or drop a group inside a menu, and set what readers can see.'
      : 'Create a menu folder first — then use each row’s “Inside” dropdown to nest groups under it.')
  );

  const list = UI.make('div').class('index-editor');
  const rows = flattenGroupTree();
  const drag = _idxDragger(list.getElement());
  if (!rows.length)
    list.withChilds(UI.make('p').style({ color: 'var(--text-muted)' }).text('No groups yet.'));

  rows.forEach(({ group, depth }) => {
    const siblings = groupChildren(group.parentId || null);
    const pos = siblings.indexOf(group);

    const row = UI.make('div').class('index-row').style({ marginLeft: (depth * IDX_INDENT) + 'px' });

    const icon = UI.make('span').class('ic', 'index-type').innerHTML(Icons.get(groupTypeIcon(group)));
    const label = UI.make('span').class('index-name').text(group.name);
    if (group.isPublic === false) label.withChilds(UI.make('span').class('index-private').text('private'));

    // Parent picker: "Top level" + every menu that isn't this node or a descendant.
    const blocked = new Set(groupDescendantSlugs(group.slug));
    const parentSel = UI.make('select').class('idx-parent').attrs({ title: 'Move inside a menu' }).execute(sel => {
      sel.appendChild(new Option('Top level', ''));
      (State.data.groups || []).filter(g => g.type === 'menu' && !blocked.has(g.slug))
        .forEach(m => sel.appendChild(new Option('in: ' + m.name, m.slug)));
      sel.value = group.parentId || '';
      if (sel.options.length <= 1) sel.disabled = true;   // no menus to move into yet
    }).on('change', e => { _reparent(group, e.target.value || null); renderIndexEditor(); });

    const open = UI.make('button').class('idx-btn').innerHTML(Icons.label('settings', '')).attrs({ title: 'Settings' })
      .on('click', () => openGroupSettings(group.slug));

    const actions = UI.make('div').class('index-actions').withChilds(
      _idxBtn('↑', 'Move up',   pos > 0,                   () => { _swapSiblings(group, -1); renderIndexEditor(); }),
      _idxBtn('↓', 'Move down', pos < siblings.length - 1, () => { _swapSiblings(group, 1);  renderIndexEditor(); }),
      parentSel,
      _idxBtn(group.isPublic === false ? 'Show' : 'Hide', 'Toggle public', true, () => {
        group.isPublic = group.isPublic === false; saveData(); buildSidebar(); renderIndexEditor();
      }),
      open
    );

    const grip = UI.make('span').class('idx-grip').text('⠿').attrs({ title: 'Drag to move' });
    row.withChilds(UI.make('span').class('index-label').withChilds(grip, icon, label), actions);
    drag.add(group, depth, row.getElement(), grip.getElement());
    list.withChilds(row);
  });

  wrap.withChilds(list);
  content.appendChild(wrap.getElement());
}

function _idxBtn(glyph, title, enabled, onClick) {
  const b = UI.make('button').class('idx-btn').attrs({ title, type: 'button' }).text(glyph);
  if (!enabled) b.attrs({ disabled: 'disabled' });
  else b.on('click', onClick);
  return b;
}

// Quick-create a menu folder from the index editor (the only node type that can
// hold other groups), so nesting is reachable without leaving the screen.
function _addMenuFolder() {
  const name = (prompt('Name for the new menu folder:') || '').trim();
  if (!name) return;
  const slug = slugify(name);
  if (getGroup(slug)) { alert('"' + name + '" already exists.'); return; }
  State.data.groups.push({ name, slug, type: 'menu', isPublic: true });
  saveData(); buildSidebar(); renderIndexEditor();
}

// Swap a node with its previous/next sibling inside data.groups (dir = -1 | +1).
function _swapSiblings(group, dir) {
  const siblings = groupChildren(group.parentId || null);
  const pos = siblings.indexOf(group);
  const other = siblings[pos + dir];
  if (!other) return;
  const arr = State.data.groups;
  const a = arr.indexOf(group), b = arr.indexOf(other);
  [arr[a], arr[b]] = [arr[b], arr[a]];
  saveData(); buildSidebar();
}

/* ── Dragging rows — Nuevo (rama editar-indice) ─────────────────
   Each row's ⠿ drags it. Between two rows it lands there; on the middle of a
   menu it goes inside, last. Pointer events, so it works under a finger too. */

// Where `moving` lands when dropped on `target`. zone: 'before' | 'after' | 'inside'.
// → { parentId, before } (before = slug of the sibling it goes ahead of, null =
// last), or null where it can't go: itself or anything inside it.
function indexDropPlace(moving, target, zone) {
  if (groupDescendantSlugs(moving.slug).includes(target.slug)) return null;
  const others = parent => groupChildren(parent).filter(g => g !== moving);
  if (zone === 'inside') return target.type === 'menu' ? { parentId: target.slug, before: null } : null;
  const parentId = target.parentId || null;
  if (zone === 'before') return { parentId, before: target.slug };
  // Right under a menu that has children is the spot before its first child.
  const kids = others(target.slug);
  if (kids.length) return { parentId: target.slug, before: kids[0].slug };
  const sibs = others(parentId);
  return { parentId, before: sibs[sibs.indexOf(target) + 1]?.slug || null };
}

// Put `moving` at a place from indexDropPlace. False when it was already there.
function indexMoveTo(moving, place) {
  const sibs = groupChildren(moving.parentId || null);
  const next = sibs[sibs.indexOf(moving) + 1]?.slug || null;
  if ((moving.parentId || null) === place.parentId && next === place.before) return false;
  const arr = State.data.groups;
  arr.splice(arr.indexOf(moving), 1);
  moving.parentId = place.parentId;
  const at = place.before ? arr.findIndex(g => g.slug === place.before) : -1;
  arr.splice(at === -1 ? arr.length : at, 0, moving);
  return true;
}

function _idxDragger(list) {
  const rows = [];       // { group, depth, el } in display order
  const line = document.createElement('div');
  line.className = 'idx-drop-line';
  let drag = null;       // { moving, place, x, y, raf }

  // Spot under the pointer → { place, into: row | null, y, depth }, or null.
  const spotAt = (x, y) => {
    const box = list.getBoundingClientRect();
    if (x < box.left - 40 || x > box.right + 40) return null;
    const half = (parseFloat(getComputedStyle(list).rowGap) || 0) / 2;   // middle of the gap between rows
    const last = rows[rows.length - 1].el.getBoundingClientRect();
    if (y > last.bottom + half)
      return y > last.bottom + IDX_DROP_TAIL ? null
        : { place: { parentId: null, before: null }, into: null, y: last.bottom + half, depth: 0 };
    let row = null, r = null, best = 12;      // nearest row, so the gaps between rows count
    rows.forEach(it => {
      const b = it.el.getBoundingClientRect();
      const d = Math.max(b.top - y, y - b.bottom, 0);
      if (d < best) { best = d; row = it; r = b; }
    });
    if (!row) return null;
    const f = (y - r.top) / r.height;
    const zone = row.group.type === 'menu' && f > 0.25 && f < 0.75 ? 'inside' : f < 0.5 ? 'before' : 'after';
    const place = indexDropPlace(drag.moving, row.group, zone);
    if (!place) return null;
    return {
      place, into: zone === 'inside' ? row : null,
      y: zone === 'before' ? r.top - half : r.bottom + half,
      depth: row.depth + (place.parentId === row.group.slug ? 1 : 0),
    };
  };

  const aim = () => {
    const s = spotAt(drag.x, drag.y);
    drag.place = s && s.place;
    rows.forEach(it => it.el.classList.toggle('idx-drop-into', !!s && s.into === it));
    if (!s || s.into) { line.remove(); return; }
    line.style.top = (s.y - list.getBoundingClientRect().top - 1) + 'px';
    line.style.left = (s.depth * IDX_INDENT) + 'px';
    list.appendChild(line);
  };

  // Runs while dragging: near the top or bottom, scroll even if the pointer is still.
  const tick = () => {
    if (!drag) return;
    const top = Math.max(0, UI.get('main-content').getBoundingClientRect().top);
    const dy = drag.y < top + IDX_SCROLL_EDGE ? -10 : drag.y > window.innerHeight - IDX_SCROLL_EDGE ? 10 : 0;
    if (dy && drag.moved) { UI.get('main-content').scrollBy(0, dy); window.scrollBy(0, dy); aim(); }
    drag.raf = requestAnimationFrame(tick);
  };

  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); end(false); } };

  const end = commit => {
    if (!drag) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    window.removeEventListener('keydown', onKey, true);
    line.remove();
    rows.forEach(it => it.el.classList.remove('idx-dragging', 'idx-drop-into'));
    if (!commit || !d.place || !indexMoveTo(d.moving, d.place)) return;
    saveData(); buildSidebar(); renderIndexEditor();
  };

  const add = (group, depth, el, grip) => {
    rows.push({ group, depth, el });
    grip.addEventListener('pointerdown', e => {
      if (drag || e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      drag = { moving: group, place: null, moved: false, x: e.clientX, y: e.clientY };
      const own = new Set(groupDescendantSlugs(group.slug));
      rows.forEach(it => it.el.classList.toggle('idx-dragging', own.has(it.group.slug)));
      window.addEventListener('keydown', onKey, true);
      drag.raf = requestAnimationFrame(tick);
    });
    grip.addEventListener('pointermove', e => {
      if (!drag || drag.moving !== group) return;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved = true;
      aim();
    });
    grip.addEventListener('pointerup', () => end(true));
    grip.addEventListener('pointercancel', () => end(false));
    grip.addEventListener('lostpointercapture', () => end(false));
  };
  return { add };
}

// Move a node into a menu (or back to top level) and drop it at the bottom of
// its new siblings; the user can fine-tune order with the up/down arrows.
function _reparent(group, newParentId) {
  group.parentId = newParentId || null;
  const arr = State.data.groups;
  arr.splice(arr.indexOf(group), 1);
  arr.push(group);
  saveData(); buildSidebar();
}

