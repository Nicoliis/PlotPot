/**
 * Nuevo (rama folio-ideas): the Book view — a group's items read as pages.
 *
 * The third way to show the same data, beside Cards and Expanded (items.js).
 * Nothing here is stored: the book is assembled from the group every time it
 * is shown, which is the whole idea — the world stays a set of small pieces,
 * and the book is one way of looking at them.
 *
 * Two halves, kept apart so the first can be tested without a page:
 *   bookSections / bookMarkdown  pure: group → its sections → one text.
 *   groupBookEl                  DOM: sections → sheets on screen, and in
 *                                edit mode the panel that edits one section.
 *
 * Page and column breaks are the hidden commands of js/core/markdown.js
 * (`\page`, `\column`, `\columnsN`): hidden in every other view, acted on here.
 */

/* ── Pure: assemble ────────────────────────────────────────────── */

// The book's sections, in the order the caller gives. The first is the group
// itself (its name as the title, its intro as the text); then every item, its
// name as the heading. `key` is what the sheets use to say where a block came
// from, so a click on the page can find the text to edit.
function bookSections(group, entries) {
  const out = [{ key: 'intro', label: 'Introduction', item: null,
                 head: '# ' + _bookHeadingText(group.name || 'Untitled'),
                 body: group.intro || '' }];
  entries.forEach(({ item }, i) => out.push({
    key: 'i' + i, label: item.name || 'Untitled', item,
    head: '## ' + _bookHeadingText(item.name || 'Untitled'),
    body: item.content || '',
  }));
  return out;
}

// One section's markdown: its heading, then its text (if any).
function _bookSectionMd(sec, body) {
  const t = String(body || '').trim();
  return t ? sec.head + '\n\n' + t : sec.head;
}

// The group as one markdown text: title, intro, then every item.
function bookMarkdown(group, entries) {
  return bookSections(group, entries).map(s => _bookSectionMd(s, s.body)).join('\n\n') + '\n';
}

// A heading is one line: a name with a line break would end it early.
function _bookHeadingText(s) {
  return String(s).replace(/\s*\n\s*/g, ' ').trim();
}

/* ── DOM: the sheets ───────────────────────────────────────────── */

// Every sheet has the same fixed size (CSS .book-page, Letter like Folio).
const BOOK_PAGE_W = 816;

// How long typing pauses before the book is laid out again.
const BOOK_REPAINT_MS = 250;

// Nuevo (rama folio-ideas): how long the move handle waits before going to
// another block the mouse passes over, so it can be reached.
const BOOK_HANDLE_WAIT_MS = 400;

function groupBookEl(group, entries) {
  const view = UI.make('div').class('book-view').getElement();
  const sections = bookSections(group, entries);
  const footer = group.name || '';   // editable footer text comes later
  const drafts = {};                 // section key → text being edited, not saved

  const sheetsBox = document.createElement('div');
  sheetsBox.className = 'book-sheets';
  const col = document.createElement('div');
  col.className = 'book-col';
  col.appendChild(sheetsBox);

  let ed = null;                     // the section open in the panel, if any
  let handle = null;                 // Nuevo (rama folio-ideas): moves blocks (edit mode)
  const shown = {};                  // section key → the text the sheets show now
  const make = () => _bookSheets(sections.map(s => ({
    src: s.key, head: s.head, body: shown[s.key] = s.key in drafts ? drafts[s.key] : s.body,
  })), { footer });
  // How many blocks a section has on the sheets, the hidden commands counted
  // (they take a number, though nothing shows for them).
  const blockCount = key => (markdownBlocks(shown[key] || '') || []).length;
  const paint = () => _bookFill(sheetsBox, make, () => {
    _bookMarkSrc(sheetsBox, 'book-src--active', ed && ed.key);
    const c = handle && handle.current();      // the blocks are new: find its block again
    if (c) handle.follow(c.key, c.i);
  });

  if (!State.editMode) {
    view.appendChild(col);
    paint();
    if (!entries.length)
      view.appendChild(UI.make('p').class('book-note').text('Nothing here yet.').getElement());
    _bookFitWidth(col);
    return view;
  }

  /* ── Edit mode: click a section, edit it in the panel beside the book ── */
  view.classList.add('book-view--edit');
  view.appendChild(UI.make('p').class('book-note')
    .text('Click a section of the book to edit it.').getElement());
  const panel = document.createElement('aside');
  panel.className = 'book-editor hidden';
  const body = document.createElement('div');
  body.className = 'book-body';
  body.append(col, panel);
  view.appendChild(body);

  let timer = null;
  const repaintSoon = () => { clearTimeout(timer); timer = setTimeout(paint, BOOK_REPAINT_MS); };

  // Leaving the panel: asks first when there is something to lose.
  const close = () => {
    if (!ed) return true;
    if (ed.dirty() && !confirm('Discard your changes to "' + ed.sec.label + '"?')) return false;
    delete drafts[ed.key];
    ed = null;
    clearTimeout(timer);
    panel.replaceChildren();
    panel.classList.add('hidden');
    paint();
    return true;
  };

  const open = key => {
    if (ed && ed.key === key) { ed.live.focus(); return; }
    if (!close()) return;
    const sec = sections.find(s => s.key === key);
    if (!sec) return;

    const save = UI.make('button').class('btn-primary', 'btn-sm', 'hidden')
      .attrs({ type: 'button' }).innerHTML(Icons.label('check', 'Save')).getElement();
    const shut = UI.make('button').class('btn-secondary', 'btn-sm')
      .attrs({ type: 'button' }).text('Close').getElement();
    const live = makeLiveEditor(sec.body, v => {
      drafts[key] = v;
      save.classList.toggle('hidden', v === sec.body);
      repaintSoon();
    }, { className: 'book-editor-live', placeholder: 'Write in Markdown…', imgStyles: true,
         onImageSelect: ref => imgForm.edit(ref) });   // Nuevo (rama folio-ideas): change it

    const insert = _bookInsertMenu(name => {
      const r = bookInsertCommand(live.getMarkdown(), live.getSelection().b, name);
      live.applyMarkdown(r.md, r.caret);
    }, () => imgForm.toggle(live.getSelection().b), md => {
      const r = bookInsertCard(live.getMarkdown(), live.getSelection().b, md);
      live.applyMarkdown(r.md, r.caret);
    });
    // Nuevo (rama folio-ideas): put an image by its web address.
    const imgForm = _bookImageForm((line, at) => {
      live.focus();
      const r = bookInsertLine(live.getMarkdown(), at, line);
      live.applyMarkdown(r.md, r.caret);
    }, (ref, parts) => {
      live.focus();
      if (!live.replaceImage(ref, parts.hrefRaw, parts.alt))
        window.Url?.toast?.('That image moved while you were editing it. Click it again.', 4000);
    });
    // Same write as Expanded: only the text and its date; the name, the
    // parents and the order are edited on the item's own page.
    save.addEventListener('click', () => {
      const v = live.getMarkdown();
      if (sec.item) { sec.item.content = v; sec.item.updatedAt = nowISO(); }
      else group.intro = v;
      sec.body = v;
      delete drafts[key];
      saveData();
      save.classList.add('hidden');
      paint();
    });
    shut.addEventListener('click', close);

    const title = document.createElement('h3');
    title.className = 'book-editor-title';
    title.textContent = sec.label;
    const bar = document.createElement('div');
    bar.className = 'book-editor-bar';
    bar.append(title, save, shut);
    panel.replaceChildren(bar, insert, imgForm.element, live.element);
    panel.classList.remove('hidden');

    ed = { key, sec, live, dirty: () => key in drafts && drafts[key] !== sec.body };
    _bookMarkSrc(sheetsBox, 'book-src--active', key);
    live.focus();
  };

  // Nuevo (rama folio-ideas): moving a block. It is done in the editor's text,
  // like typing: it shows as an unsaved change, Save keeps it, Close drops it,
  // and the editor can undo it. The book is laid out again at once, and the
  // handle follows the block to its new place.
  const move = (key, from, to) => {
    if (!ed || ed.key !== key) open(key);
    if (!ed || ed.key !== key) return;                 // another section kept its changes
    const md = ed.live.getMarkdown();
    const blocks = markdownBlocks(md);
    // The book is a moment behind the typing; if it doesn't show this text's
    // blocks yet, catch it up instead of moving the wrong one.
    if (!blocks || blocks.length !== blockCount(key)) {
      if (md !== (key in drafts ? drafts[key] : ed.sec.body)) drafts[key] = md;
      clearTimeout(timer);
      paint();
      return;
    }
    const r = bookMoveBlock(md, blocks, from, to);
    if (!r) return;
    ed.live.applyMarkdown(r.md, r.caret);              // → onChange: the draft, Save shown
    clearTimeout(timer);
    paint();
    handle.follow(key, r.index);
  };
  handle = _bookMoveHandle(col, sheetsBox, move);

  // A block knows its section (data-src); hovering lights the whole section.
  sheetsBox.addEventListener('mouseover', e => {
    if (handle.dragging()) return;
    const b = e.target.closest && e.target.closest('.book-text [data-src]');
    _bookMarkSrc(sheetsBox, 'book-src--hover', b && b.dataset.src);
    if (b && b.dataset.blk != null) handle.hover(b);
  });
  sheetsBox.addEventListener('mouseleave', () => _bookMarkSrc(sheetsBox, 'book-src--hover', null));
  sheetsBox.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.book-text [data-src]');
    if (!b) return;
    if (e.target.closest('a')) e.preventDefault();   // editing, not following refs
    const key = b.dataset.src, i = b.dataset.blk;
    open(key);
    if (i != null) handle.follow(key, +i);           // a tap shows it too (no hover on a phone)
  });

  registerDraft(() => !!ed && ed.dirty());
  paint();
  _bookFitWidth(col);
  return view;
}

// The Insert buttons: one per hidden command of the dictionary (markdown.js),
// so a new command shows up here by itself. Each shows the command as it will
// be written, and its description on hover. They live in the panel, never on
// the sheet, so using them can't move the text you are looking at.
//   onPick(name)  called with the command's name.
//   onImage()     the Image button (no button without it).
//   onCard(md)    the box buttons: the notes, then the stat blocks (PP_NOTE_TEMPLATES
//                 and PP_CARD_TEMPLATES in markdown.js; none without it).
function _bookInsertMenu(onPick, onImage, onCard) {
  const box = document.createElement('div');
  box.className = 'book-insert';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Insert a book command');
  const label = document.createElement('span');
  label.className = 'book-insert-label';
  label.textContent = 'Insert';
  box.appendChild(label);
  Object.entries(MD_HIDDEN_COMMANDS).forEach(([name, desc]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'book-insert-btn';
    b.dataset.cmd = name;
    b.textContent = '\\' + name;
    b.title = desc.replace(/\s*\(book view\)\s*$/, '');
    // Keep the caret in the editor: a click that took the focus would leave
    // the insertion point to guesswork.
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => onPick && onPick(name));
    box.appendChild(b);
  });
  if (onImage) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'book-insert-btn book-insert-img';
    b.textContent = 'Image…';
    b.title = 'An image from a web address';
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => onImage());
    box.appendChild(b);
  }
  // Nuevo (rama fichas-monstruo)
  const boxes = [
    ...Object.entries(PP_NOTE_TEMPLATES).map(([name, n]) => [name, n.hint, ppNoteMd(n)]),
    ...Object.entries(PP_CARD_TEMPLATES).map(([name, c]) => [name, c.hint, c.md]),
  ];
  if (onCard) boxes.forEach(([name, hint, md]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'book-insert-btn book-insert-card';
    b.textContent = name;
    b.title = hint;
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => onCard(md));
    box.appendChild(b);
  });
  return box;
}

// Nuevo (rama folio-ideas): the small form behind the Image button. Only a
// web address: the image is linked, never stored in the world. Two modes:
//   toggle(at)  a new image, put after the caret's line → onAdd(line, at)
//   edit(ref)   the image just clicked in the editor, its address and
//               description filled in → onChange(ref, parts)
// → { element, toggle, edit }
function _bookImageForm(onAdd, onChange) {
  const form = document.createElement('form');
  form.className = 'book-img-form hidden';
  const url = document.createElement('input');
  url.type = 'url';
  url.placeholder = 'Image address (https://…)';
  url.setAttribute('aria-label', 'Image address');
  const alt = document.createElement('input');
  alt.type = 'text';
  alt.placeholder = 'Description (optional)';
  alt.setAttribute('aria-label', 'Image description');
  const add = UI.make('button').class('btn-primary', 'btn-sm').attrs({ type: 'submit' }).text('Add').getElement();
  const cancel = UI.make('button').class('btn-secondary', 'btn-sm').attrs({ type: 'button' }).text('Cancel').getElement();
  const msg = document.createElement('p');
  msg.className = 'book-img-msg';
  const row = document.createElement('div');
  row.className = 'book-img-row';
  row.append(add, cancel);
  form.append(url, alt, row, msg);

  let at = 0;
  let ref = null;                 // the image being changed; null = a new one
  const hide = () => { form.classList.add('hidden'); msg.textContent = ''; ref = null; };
  const show = (mode, u, a) => {
    url.value = u; alt.value = a; msg.textContent = '';
    add.textContent = mode;
    form.classList.remove('hidden');
  };
  form.addEventListener('submit', e => {
    e.preventDefault();
    const parts = bookImageParts(url.value, alt.value);
    if (!parts) {
      msg.textContent = 'Paste a web address that starts with https:// — images are linked, not stored in PlotPot.';
      url.focus();
      return;
    }
    const r = ref;
    hide();
    if (r) onChange(r, parts);
    else onAdd('![' + parts.alt + '](' + parts.hrefRaw + ')', at);
  });
  cancel.addEventListener('click', hide);
  form.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); hide(); } });

  return {
    element: form,
    toggle(caret) {
      if (!form.classList.contains('hidden') && !ref) { hide(); return; }
      ref = null; at = caret;
      show('Add', '', '');
      url.focus();
    },
    // No focus here: the image stays selected in the editor, so its size bar
    // and Delete keep working until you click into the form.
    edit(r) {
      ref = r;
      show('Change', r.href, r.alt);
    },
  };
}

// A web address (and an optional description) → the two halves of
// `![alt](hrefRaw)`, or null when the address is not one. Only http(s): a
// data: URL would put the whole image inside the world, which is what we
// keep out (see import-md.js). Pure, for the test.
function bookImageParts(url, alt) {
  const u = String(url || '').trim();
  if (!/^https?:\/\/[^\s<>]+$/i.test(u)) return null;
  // `[`, `]` and `|` would end the description early or read as a width.
  const a = String(alt || '').replace(/\s+/g, ' ').trim().replace(/[[\]|\\]/g, '');
  return { alt: a, hrefRaw: /[()]/.test(u) ? '<' + u + '>' : u };
}

// The same as one line of markdown, or '' when the address is not one.
function bookImageMarkdown(url, alt) {
  const p = bookImageParts(url, alt);
  return p ? '![' + p.alt + '](' + p.hrefRaw + ')' : '';
}

// Put `line` on a line of its own after the line the caret is on, with a
// blank line on each side so it is a block of its own. Pure, for the test.
// → { md, caret } with the caret just after the line.
function bookInsertLine(md, at, line) {
  const s = String(md || '');
  let end = s.indexOf('\n', Math.max(0, Math.min(at, s.length)));
  if (end === -1) end = s.length;
  const before = s.slice(0, end).replace(/\s+$/, '');
  const after = s.slice(end).replace(/^\s+/, '');
  const head = before ? before + '\n\n' + line : line;
  return { md: head + (after ? '\n\n' + after : '\n'), caret: head.length };
}

// The same, for a hidden command: `\name`.
function bookInsertCommand(md, at, name) {
  return bookInsertLine(md, at, '\\' + name);
}

// Nuevo (rama fichas-monstruo): the same, for a note or stat block. With the caret
// inside a box it goes after that box, not in the middle of it.
function bookInsertCard(md, at, card) {
  const s = String(md || '');
  const b = (markdownBlocks(s) || []).find(k => at >= k.start && at <= k.end);
  const inBox = b && _mdlClassify(s.slice(b.start, b.end)).block === 'box';
  return bookInsertLine(s, inBox ? b.end : at, card);
}

// Nuevo (rama folio-ideas): move one block of a text to another place in it.
// `blocks` are markdownBlocks(md) (markdown.js); block `from` goes into gap
// `to` — gap k is just before block k, gap n after the last one. Only the
// blocks change places: what is between them (blank lines, link definitions)
// stays where it was, and a gap that was a single line break becomes a blank
// line so two blocks never run into one paragraph. Pure, for the test.
//   → { md, caret, index } (caret at the start of the moved block, index its
//     new number), or null when it would not move.
function bookMoveBlock(md, blocks, from, to) {
  const s = String(md || '');
  const n = blocks ? blocks.length : 0;
  if (!(from >= 0 && from < n && to >= 0 && to <= n) || to === from || to === from + 1) return null;
  const texts = blocks.map(b => s.slice(b.start, b.end));
  const gaps = [s.slice(0, blocks[0].start)];
  for (let i = 1; i < n; i++) {
    const g = s.slice(blocks[i - 1].end, blocks[i].start);
    gaps.push(/\n[ \t]*\n/.test(g) ? g : '\n\n');
  }
  gaps.push(s.slice(blocks[n - 1].end));
  const order = texts.map((_, i) => i);
  order.splice(from, 1);
  const index = to > from ? to - 1 : to;
  order.splice(index, 0, from);
  let out = gaps[0], caret = 0;
  order.forEach((k, i) => {
    if (i) out += gaps[i];
    if (k === from) caret = out.length;
    out += texts[k];
  });
  return { md: out + gaps[n], caret, index };
}

// Nuevo (rama folio-ideas): the handle that moves a block of the book — ↑ and
// ↓ swap it with its neighbour, and the grip between them drags it to any
// place in the same section (a line shows where it will land). It sits in
// the page margin beside the block, outside the sheets, so it never takes a
// place in the layout. Pointer events, so a finger drags it too.
//   onMove(key, from, to)   move block `from` of section `key` into gap `to`
//                           (gaps as in bookMoveBlock).
function _bookMoveHandle(col, sheetsBox, onMove) {
  const el = document.createElement('div');
  el.className = 'book-move hidden';
  const mk = (tag, cls, txt, tip) => {
    const b = document.createElement(tag);
    b.className = cls;
    b.textContent = txt;
    b.title = tip;
    if (tag === 'button') b.type = 'button';
    return b;
  };
  const up = mk('button', 'book-move-btn', '↑', 'Move up');
  const grip = mk('span', 'book-move-grip', '⠿', 'Drag to move');
  const down = mk('button', 'book-move-btn', '↓', 'Move down');
  el.append(up, grip, down);
  const line = document.createElement('div');
  line.className = 'book-drop-line hidden';
  col.append(el, line);

  let cur = null;        // { key, i } the block the handle is beside
  let drag = null;       // { key, from, gap } while dragging
  let wait = null;       // a pending move to another block (hover)

  const blockOf = (key, i) => sheetsBox.querySelector('[data-src="' + key + '"][data-blk="' + i + '"]');
  // The numbers of the section's blocks that show on the sheets. A hidden
  // command (`\page`, `\columns2`…) has a number but nothing to see, so the
  // arrows step over it to the next block you can see — and the block crosses
  // the command too, which is how text goes into or out of a run of columns.
  const seen = key => [...new Set([...sheetsBox.querySelectorAll('[data-src="' + key + '"][data-blk]')]
    .map(b => +b.dataset.blk))].sort((a, b) => a - b);
  const above = c => seen(c.key).filter(j => j < c.i).pop();
  const below = c => seen(c.key).find(j => j > c.i);
  const hide = () => { clearTimeout(wait); cur = null; el.classList.add('hidden'); };
  const show = block => {
    clearTimeout(wait);
    if (!block || block.dataset.blk == null) { if (!drag) hide(); return; }
    cur = { key: block.dataset.src, i: +block.dataset.blk };
    const c = col.getBoundingClientRect(), r = block.getBoundingClientRect();
    el.classList.remove('hidden');
    el.style.left = Math.max(0, r.left - c.left - el.offsetWidth - 6) + 'px';
    el.style.top = (r.top - c.top) + 'px';
    up.disabled = above(cur) == null;
    down.disabled = below(cur) == null;
  };
  const follow = (key, i) => show(key != null ? blockOf(key, i) : null);

  // The mouse on its way to the handle may cross another block (in columns
  // the handle sits over the column beside), so moving to another block waits
  // a moment, and reaching the handle in that moment keeps it where it was.
  const hover = block => {
    clearTimeout(wait);
    if (!cur || el.classList.contains('hidden')) { show(block); return; }
    if (block.dataset.src === cur.key && +block.dataset.blk === cur.i) { show(block); return; }
    wait = setTimeout(() => show(block), BOOK_HANDLE_WAIT_MS);
  };
  el.addEventListener('mouseenter', () => clearTimeout(wait));
  // The book shrinks or grows with the room it has (the panel opening, the
  // window): put the handle back beside its block.
  if (typeof ResizeObserver === 'function')
    new ResizeObserver(() => { if (cur && !drag) follow(cur.key, cur.i); }).observe(col);

  [up, down].forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));
  up.addEventListener('click', () => {
    const j = cur && above(cur);
    if (j != null) onMove(cur.key, cur.i, j);
  });
  down.addEventListener('click', () => {
    const j = cur && below(cur);
    if (j != null) onMove(cur.key, cur.i, j + 1);
  });

  // Dragging: the gap under the pointer, before or after the block it is on
  // (by which half). The section's heading means "first". Other sections
  // don't take it: moving between items is a later step.
  const gapAt = (x, y) => {
    const t = document.elementFromPoint(x, y);
    const b = t && t.closest && t.closest('.book-text [data-src]');
    if (!b || b.dataset.src !== cur.key) return null;
    const r = b.getBoundingClientRect();
    if (b.dataset.blk == null) return { gap: seen(cur.key)[0] ?? 0, r, y: r.bottom };   // just before the first block you see
    const after = y > r.top + r.height / 2;
    return { gap: +b.dataset.blk + (after ? 1 : 0), r, y: after ? r.bottom : r.top };
  };
  const endDrag = commit => {
    if (!drag) return;
    const d = drag;
    drag = null;
    line.classList.add('hidden');
    sheetsBox.querySelectorAll('.book-dragging').forEach(b => b.classList.remove('book-dragging'));
    if (commit && d.gap != null) onMove(d.key, d.from, d.gap);
  };
  grip.addEventListener('pointerdown', e => {
    if (!cur) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    drag = { key: cur.key, from: cur.i, gap: null };
    const b = blockOf(cur.key, cur.i);
    if (b) b.classList.add('book-dragging');
  });
  grip.addEventListener('pointermove', e => {
    if (!drag) return;
    // Near the top or bottom of the screen, scroll so a far page can be reached.
    if (e.clientY < 40) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 40) window.scrollBy(0, 14);
    const g = gapAt(e.clientX, e.clientY);
    if (!g) return;
    drag.gap = g.gap;
    const c = col.getBoundingClientRect();
    line.classList.remove('hidden');
    line.style.left = (g.r.left - c.left) + 'px';
    line.style.width = g.r.width + 'px';
    line.style.top = (g.y - c.top - 1) + 'px';
  });
  grip.addEventListener('pointerup', () => endDrag(true));
  grip.addEventListener('pointercancel', () => endDrag(false));
  grip.addEventListener('keydown', e => { if (e.key === 'Escape') endDrag(false); });

  col.addEventListener('mouseleave', () => { if (!drag) hide(); });
  return { show, hover, hide, follow, current: () => cur, dragging: () => !!drag };
}

// Put `cls` on every block of section `key` (and take it off the rest).
function _bookMarkSrc(box, cls, key) {
  box.querySelectorAll('.' + cls).forEach(el => el.classList.remove(cls));
  if (key) box.querySelectorAll('[data-src="' + key + '"]').forEach(el => el.classList.add(cls));
}

// Lay the book out into `box`. An image whose size is not known yet would
// be measured as nothing and later push the text off its sheet, so when one
// finishes loading the whole book is laid out again (the browser has it
// cached by then, so the second pass measures it right and adds no listener).
//   make   () → sheets;   after  called after every layout.
function _bookFill(box, make, after) {
  box.replaceChildren(...make());
  if (after) after();
  let again = null;
  box.querySelectorAll('img').forEach(img => {
    if (img.complete) return;
    img.addEventListener('load', () => {
      clearTimeout(again);
      again = setTimeout(() => { if (box.isConnected) _bookFill(box, make, after); }, 50);
    }, { once: true });
  });
}

// How many columns the book starts with, until a `\columnsN` says otherwise.
const BOOK_DEFAULT_COLS = 2;

// `\columns1` … `\columns3` → 1 … 3; anything else → 0.
function _bookColsOf(block) {
  const m = block.classList && block.classList.contains('md-cmd-mark')
    && /^columns([1-3])$/.exec(block.dataset.cmd || '');
  return m ? Number(m[1]) : 0;
}

// Markdown parts → the blocks of the book, each tagged with the section it
// came from (data-src). A part is { md, src } or just a markdown string.
// Nuevo (rama folio-ideas): or { head, body, src } — a section given as its
// heading and its text; then every block of the text also says which block
// of it it is (data-blk, as numbered by markdownBlocks), so it can be moved.
function _bookBlocks(parts) {
  const out = [];
  const add = (html, src, blk) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    bindRefLinks(tmp);
    [...tmp.children].forEach(b => {
      if (src) b.dataset.src = src;
      if (blk != null) b.dataset.blk = String(blk);
      out.push(b);
    });
  };
  parts.forEach(p => {
    if (typeof p === 'string') { add(renderMarkdown(p, { commands: 'mark' }), ''); return; }
    if (p.body == null) { add(renderMarkdown(p.md, { commands: 'mark' }), p.src); return; }
    add(renderMarkdown(p.head, { commands: 'mark' }), p.src);
    const blocks = markdownBlocks(p.body, { commands: 'mark' });
    if (blocks) blocks.forEach((b, i) => add(b.html, p.src, i));
    else if (String(p.body).trim()) add(renderMarkdown(p.body, { commands: 'mark' }), p.src);
  });
  return out;
}

// Markdown parts → fixed-size sheets. Blocks go in one at a time; when one
// makes the sheet overflow, it moves whole to a new sheet — a paragraph is
// never split. A heading left last on a sheet goes along with the block it
// introduces. A single block bigger than a whole sheet stays where it is and
// the sheet is marked, since there's nowhere to put it — except a box, which
// may then run on into the next column. Measured off-screen,
// because sizes only exist for elements in the document.
//
// `\page` starts a new sheet; one on a sheet still empty does nothing, so
// there are never blank sheets. Only a top-level `\page` counts: one inside a
// code fence is code.
//
// Columns: a sheet is a stack of SEGMENTS, each with its own column count.
// `\columnsN` starts a new segment right where it stands — in the middle of a
// sheet too — and the count carries on, across sheets, until the next one.
// Every segment balances its columns, so the stack's height is simply the sum
// of the segments' and "does it fit" is one height check. `\column` with one
// column has no next column to go to, so it starts a new sheet (like Folio).
//   opts.footer  text for every sheet's footer, beside the page number.
function _bookSheets(parts, opts) {
  const host = document.createElement('div');
  host.className = 'book-measure';
  document.body.appendChild(host);

  const sheets = [];
  let cols = BOOK_DEFAULT_COLS;
  let text = null;      // the current sheet's .book-text
  let seg = null;       // its last segment, where blocks go

  const newSeg = () => {
    seg = document.createElement('div');
    seg.className = 'book-seg';
    seg.dataset.cols = String(cols);
    seg.style.columnCount = String(cols);
    text.appendChild(seg);
  };
  const newSheet = () => {
    const sheet = document.createElement('section');
    sheet.className = 'book-page';
    text = document.createElement('div');
    text.className = 'preview-only book-text';
    sheet.appendChild(text);
    host.appendChild(sheet);
    sheets.push(sheet);
    newSeg();
  };
  const overflows = () => text.scrollHeight > text.clientHeight + 1
    || [...text.children].some(s => s.scrollWidth > s.clientWidth + 1);
  const blockCount = () => [...text.children].reduce((k, s) => k + s.children.length, 0);
  const dropEmptySegs = () => [...text.children].forEach(s => { if (!s.children.length && text.children.length > 1) s.remove(); });
  const breakSheet = () => { if (blockCount()) { dropEmptySegs(); newSheet(); } };

  // Nuevo (rama fichas-monstruo): a box too tall for one column may be cut
  // between columns, if that makes it fit.
  const splits = b => {
    if (!b.classList.contains('pp-box')) return false;
    b.classList.add('pp-box--split');
    if (!overflows()) return true;
    b.classList.remove('pp-box--split');
    return false;
  };

  try {
    newSheet();
    _bookBlocks(parts).forEach(block => {
      const cmd = block.classList.contains('md-cmd-mark') ? block.dataset.cmd : '';
      if (cmd === 'page') { breakSheet(); return; }
      const n = _bookColsOf(block);
      if (n) {                                   // `\columnsN`: switch here
        cols = n;
        if (seg.children.length) newSeg();
        else { seg.dataset.cols = String(n); seg.style.columnCount = String(n); }
        return;
      }
      if (cols === 1 && cmd === 'column') { breakSheet(); return; }   // nowhere to go but a new sheet
      seg.appendChild(block);
      if (!overflows()) return;
      if (blockCount() === 1) { if (!splits(block)) text.parentNode.classList.add('book-page--over'); return; }
      // Only titles above it: cut the box rather than leave them alone on a sheet.
      const above = [...text.querySelectorAll(':scope > .book-seg > *')].filter(b => b !== block);
      if (above.every(b => /^H[1-6]$/.test(b.tagName) || b.classList.contains('pp-wide')) && splits(block)) return;
      const carry = [block];
      const prev = block.previousElementSibling;
      if (prev && /^H[1-6]$/.test(prev.tagName) && blockCount() > 2) carry.unshift(prev);
      carry.forEach(b => b.remove());
      dropEmptySegs();
      newSheet();
      carry.forEach(b => seg.appendChild(b));
      if (overflows() && !splits(block)) text.parentNode.classList.add('book-page--over');
    });
    dropEmptySegs();
    if (sheets.length > 1 && !blockCount()) sheets.pop();   // a `\page` at the very end
  } finally {
    host.remove();
  }
  // The footer sits in the bottom margin, outside .book-text, so adding it
  // after the layout can't change what fits. Numbers alternate sides like a
  // printed book: odd pages on the right, even ones on the left.
  const footer = (opts && opts.footer) || '';
  sheets.forEach((s, n) => {
    s.setAttribute('aria-label', 'Page ' + (n + 1));
    s.classList.add((n + 1) % 2 ? 'book-page--odd' : 'book-page--even');
    const foot = document.createElement('footer');
    foot.className = 'book-foot';
    const title = document.createElement('span');
    title.className = 'book-foot-title';
    title.textContent = footer;
    const num = document.createElement('span');
    num.className = 'book-foot-num';
    num.textContent = String(n + 1);
    foot.append(title, num);
    s.appendChild(foot);
  });
  return sheets;
}

// Sheets keep their real size, so the layout above holds on any screen; when
// the column is narrower than a sheet, the whole book is shrunk to fit.
function _bookFitWidth(col) {
  const fit = () => {
    const w = col.clientWidth;
    if (!w) return;
    col.style.setProperty('--book-zoom', Math.min(1, w / BOOK_PAGE_W).toFixed(4));
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(col);
}
