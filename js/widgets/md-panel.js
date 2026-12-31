/**
 * Markdown panel.
 *   Edit mode → toolbar (formatting + a Code/Split/Preview view toggle) over a
 *     body holding the textarea and a live preview; the toggle picks which are
 *     shown (data-mode on .md-panel; CSS does the layout).
 *   View mode → rendered HTML only.
 * onChange(val) is called whenever the text changes (typing or toolbar).
 */
function makeMdPanel(content, onChange) {
  if (!State.editMode || typeof onChange !== 'function') {
    const div = document.createElement('div');
    div.className = 'preview-only';
    div.innerHTML = renderMarkdown(content);
    bindRefLinks(div);
    return div;
  }

  const panel   = UI.make('div').class('md-panel').getElement();
  const ta      = UI.make('textarea').class('md-textarea').value(content).getElement();
  const preview = UI.make('div').class('md-preview', 'preview-only').getElement();

  // Re-render the live preview from the current textarea value. Refs are styled
  // but inert here so a stray click can't navigate away and lose unsaved edits.
  const renderPreview = () => {
    preview.innerHTML = renderMarkdown(ta.value);
    preview.querySelectorAll('.ref-link').forEach(a => a.addEventListener('click', e => e.preventDefault()));
  };

  const fire = () => { onChange(ta.value); if (panel.dataset.mode !== 'code') renderPreview(); };
  ta.addEventListener('input', fire);

  // Live pane (js/widgets/md-live.js). It does NOT own the text — the textarea
  // does. The pane is seeded on entering Live and read back on leaving, so
  // switching modes mid-edit is lossless and code/split/preview are untouched.
  const live = makeLiveEditor(content, v => { ta.value = v; fire(); }, { className: 'md-live' });

  // Code / Live / Split / Preview segmented toggle.
  const seg = UI.make('div').class('md-view-seg');
  const segBtns = [];
  const setMode = m => {
    if (panel.dataset.mode === 'live' && m !== 'live') ta.value = live.getMarkdown();
    panel.dataset.mode = m;
    segBtns.forEach(b => b.classList.toggle('active', b.dataset.mode === m));
    if (m === 'live') { live.setMarkdown(ta.value); return; }
    if (m !== 'code') renderPreview();
  };
  [['code', 'Code'], ['live', 'Live'], ['split', 'Split'], ['preview', 'Preview']].forEach(([m, label]) => {
    const b = UI.make('button').class('md-view-btn').attrs({ type: 'button', 'data-mode': m, title: label + ' view' })
      .text(label).on('click', () => setMode(m)).getElement();
    segBtns.push(b);
    seg.getElement().appendChild(b);
  });

  // Every _md* helper reads and writes the TEXTAREA. In Live mode the textarea
  // is not the visible surface and still holds whatever the text was when Live
  // was entered, so a toolbar insertion landed on a stale value — and was then
  // thrown away wholesale by setMode's `ta.value = live.getMarkdown()` on the
  // way out. Pull the live pane's text and caret in first, run the action
  // against them, then push the result back.
  const runTool = fn => {
    if (panel.dataset.mode !== 'live') { fn(); return; }
    ta.value = live.getMarkdown();
    const s = live.getSelection();
    ta.setSelectionRange(s.a, s.b);
    fn();                                 // helpers leave the caret where they put it
    live.focus();                         // focus BEFORE applying: focusing later
    live.applyMarkdown(ta.value, ta.selectionStart);   // collapses a set selection
  };

  const toolbar = _mdToolbar(ta, fire, runTool).getElement();
  toolbar.querySelector('.md-toolbar').appendChild(seg.getElement());   // sits right via margin-left:auto

  const body = UI.make('div').class('md-body').getElement();
  body.appendChild(ta);
  body.appendChild(live.element);
  body.appendChild(preview);

  panel.appendChild(toolbar);
  panel.appendChild(body);
  setMode('code');                                                       // preserves the original default
  return panel;
}

/* ── Text-editing helpers (operate on the textarea selection) ── */

function _mdHeading(ta, level, fire) {
  const v = ta.value, s = ta.selectionStart;
  const ls = v.lastIndexOf('\n', s - 1) + 1;
  let le = v.indexOf('\n', s); if (le === -1) le = v.length;
  const line = v.slice(ls, le).replace(/^#{1,6}\s*/, '');
  const prefix = '#'.repeat(level) + ' ';
  ta.value = v.slice(0, ls) + prefix + line + v.slice(le);
  const pos = ls + prefix.length + line.length;
  ta.focus(); ta.setSelectionRange(pos, pos); fire();
}

function _mdLinePrefix(ta, prefix, fire) {
  const v = ta.value, s = ta.selectionStart;
  const ls = v.lastIndexOf('\n', s - 1) + 1;
  ta.value = v.slice(0, ls) + prefix + v.slice(ls);
  const pos = s + prefix.length;
  ta.focus(); ta.setSelectionRange(pos, pos); fire();
}

function _mdWrap(ta, before, after, placeholder, fire) {
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e) || placeholder;
  ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
  ta.focus();
  ta.setSelectionRange(s + before.length, s + before.length + sel.length);
  fire();
}

function _mdInsert(ta, text, fire) {
  const s = ta.selectionStart;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(ta.selectionEnd);
  const pos = s + text.length;
  ta.focus(); ta.setSelectionRange(pos, pos); fire();
}

// Nuevo (rama fichas-monstruo): wrap the selection (or a placeholder) in a
// `:::kind Title` box. The box gets lines of its own, and the body is left
// selected so typing replaces the placeholder.
function _mdBox(ta, kind, title, placeholder, fire) {
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
  const body = v.slice(s, e) || placeholder;
  const before = (s === 0 || v[s - 1] === '\n') ? '' : '\n';
  const after  = (e === v.length || v[e] === '\n') ? '' : '\n';
  const open = `${before}:::${kind} ${title}\n`;
  ta.value = v.slice(0, s) + open + body + '\n:::' + after + v.slice(e);
  ta.focus();
  ta.setSelectionRange(s + open.length, s + open.length + body.length);
  fire();
}

// A ready-made stat block after the caret's line, its name left selected.
function _mdCard(ta, card, fire) {
  const r = bookInsertCard(ta.value, ta.selectionEnd, card.md);
  const at = r.md.indexOf('## Name', r.caret - card.md.length) + 3;
  ta.value = r.md;
  ta.focus(); ta.setSelectionRange(at, at + 4); fire();
}

// Insert an inline reference, always in #display:reference# form so the display
// text is independent of the entry's name. The display part is left selected so
// the writer can immediately type their own wording.
function _mdInsertRef(ta, key, fire, displayDefault) {
  const s = ta.selectionStart, e = ta.selectionEnd;
  const display = ta.value.slice(s, e).trim() || displayDefault || key;
  const token = `#${display}:${key}#`;
  ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
  ta.focus();
  const dispStart = s + 1;                       // just after the opening '#'
  ta.setSelectionRange(dispStart, dispStart + display.length);
  fire();
}

// Reference targets: every item (key = its name) plus every group/menu
// (key = its slug, so it resolves independently of its display name).
function _mdRefItems() {
  const out = [];
  (State.data?.groups || []).forEach(g => {
    out.push({ name: g.name, key: g.slug, group: 'Section', isGroup: true });
    (g.items || []).forEach(it => { if (it.name) out.push({ name: it.name, key: it.name, group: g.name }); });
  });
  return out;
}

/* ── Toolbar ── */

function _mdToolbar(ta, fire, runTool) {
  // Read-mode and older callers pass no runTool; then an action is just itself.
  const run = runTool || (fn => fn());

  const btn = (label, title, onClick, extraClass) =>
    UI.make('button').class('md-tool', extraClass || '').attrs({ type: 'button', title })
      .text(label).on('click', e => { e.preventDefault(); run(onClick); });

  const sep = () => UI.make('span').class('md-sep');

  // Reference picker (inline panel, toggled by the Reference button)
  const refPop = UI.make('div').class('md-ref-pop', 'hidden');
  const search = UI.make('input').class('md-ref-search').attrs({ placeholder: 'Search entries…' });
  const refList = UI.make('div').class('md-ref-list');
  refPop.withChilds(search, refList);

  const pop = refPop.getElement();
  const searchEl = search.getElement();
  function closeRef() { pop.classList.add('hidden'); document.removeEventListener('click', onDocClick); }
  function onDocClick(e) { if (!pop.contains(e.target) && e.target !== refBtnEl) closeRef(); }
  function openRef() {
    pop.classList.remove('hidden');
    searchEl.value = '';
    _fillRefPop(refPop, ta, fire, searchEl, closeRef, run);
    searchEl.focus();                                  // focus the search on open
    setTimeout(() => document.addEventListener('click', onDocClick), 0); // close on outside click
  }
  search.on('input', () => _fillRefPop(refPop, ta, fire, searchEl, closeRef, run));

  const refBtn = UI.make('button').class('md-tool').attrs({ type: 'button', title: 'Insert a link to another entry' })
    .text('Reference').on('click', e => {
      e.preventDefault(); e.stopPropagation();
      pop.classList.contains('hidden') ? openRef() : closeRef();
    });
  const refBtnEl = refBtn.getElement();

  const bar = UI.make('div').class('md-toolbar').withChilds(
    btn('H1', 'Heading 1', () => _mdHeading(ta, 1, fire)),
    btn('H2', 'Heading 2', () => _mdHeading(ta, 2, fire)),
    btn('H3', 'Heading 3', () => _mdHeading(ta, 3, fire)),
    btn('H4', 'Heading 4', () => _mdHeading(ta, 4, fire)),
    sep(),
    btn('B', 'Bold', () => _mdWrap(ta, '**', '**', 'bold', fire), 'md-tool--b'),
    btn('I', 'Italic', () => _mdWrap(ta, '*', '*', 'italic', fire), 'md-tool--i'),
    btn('Code', 'Inline code', () => _mdWrap(ta, '`', '`', 'code', fire)),
    btn('Link', 'Link', () => _mdWrap(ta, '[', '](https://)', 'text', fire)),
    sep(),
    btn('Quote', 'Quote', () => _mdLinePrefix(ta, '> ', fire)),
    btn('List', 'Bullet list', () => _mdLinePrefix(ta, '- ', fire)),
    btn('Rule', 'Horizontal rule', () => _mdInsert(ta, '\n\n---\n\n', fire)),
    sep(),
    ...Object.entries(PP_NOTE_TEMPLATES).map(([label, n]) => btn(label, n.hint, () => _mdBox(ta, n.kind, n.title, n.text, fire))),
    ...Object.entries(PP_CARD_TEMPLATES).map(([label, card]) => btn(label, card.hint, () => _mdCard(ta, card, fire))),
    sep(),
    refBtn
  );

  return UI.make('div').class('md-toolbar-wrap').withChilds(bar, refPop);
}

function _fillRefPop(refPop, ta, fire, searchEl, close, run = fn => fn()) {
  const list = refPop.getElement().querySelector('.md-ref-list');
  const q = (searchEl.value || '').toLowerCase();
  const items = _mdRefItems().filter(it => it.name.toLowerCase().includes(q));
  list.innerHTML = '';
  if (!items.length) {
    list.appendChild(UI.make('div').class('md-ref-empty').text('No entries found.').getElement());
    return;
  }
  items.slice(0, 50).forEach(it => {
    list.appendChild(
      UI.make('div').class('md-ref-item')
        .withChilds(UI.make('span').text(it.name), UI.make('span').class('md-ref-group').text(it.group))
        .on('click', () => { run(() => _mdInsertRef(ta, it.key, fire, it.name)); close(); })
        .getElement()
    );
  });
}
