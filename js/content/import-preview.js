/**
 * Nuevo (rama folio-ideas): the import preview.
 *
 * Shows how a Markdown document will split into groups and items BEFORE
 * anything is written. The reader picks which heading level is a group and
 * which an item; every change re-runs splitMarkdownTree() and redraws. Only the
 * Create button touches the world, through mergeImportTree(), which adds and
 * never deletes, then saves once.
 *
 * Opened from the ⋯ menu (Import Markdown…), owner only. The source text and
 * file name live in this closure, so the view is not a link target: reloading
 * it lands back on the world, which is the right answer for a half-done import.
 */
// opts.fromWord  the text came from a .docx (js/core/docx.js): the preview says so.
function openImportPreview(md, fileName, opts) {
  if (!isOwner()) return;
  if (!_leaveView()) return;
  State.currentView = IMPORT_VIEW;
  State.currentItem = null;
  _chrome();
  buildSidebar();
  renderImportPreview(md, fileName, opts);
  Url.sync();
}

// Not a slug slugify() can produce, so it can never shadow a real group.
const IMPORT_VIEW = ':import';

function renderImportPreview(md, fileName, opts) {
  const fromWord = !!(opts && opts.fromWord);   // Nuevo (rama folio-ideas)
  const content = UI.get('main-content');
  content.innerHTML = '';

  // Embedded pictures never reach the world (see stripEmbeddedImages): the
  // whole preview, and what Create adds, works on the text without them.
  const stripped = stripEmbeddedImages(md);
  md = stripped.md;

  const counts = markdownHeadingCounts(md);
  const levels = suggestImportLevels(counts);
  const baseName = (fileName || 'Imported').replace(/\.[^.]+$/, '') || 'Imported';

  const levelLabel = n => '#'.repeat(n) + '  (' + (counts[n] || 0) + ')';

  const groupSel = UI.make('select').class('field-input').execute(sel => {
    sel.appendChild(new Option('None - all items in one group', '0'));
    for (let n = 1; n <= 6; n++) sel.appendChild(new Option(levelLabel(n), String(n)));
    sel.value = String(levels.groupLevel);
  });
  const itemSel = UI.make('select').class('field-input').execute(sel => {
    for (let n = 1; n <= 6; n++) sel.appendChild(new Option(levelLabel(n), String(n)));
    sel.value = String(levels.itemLevel);
  });
  const unnamedInput = UI.make('input').class('field-input').value(baseName)
    .attrs({ placeholder: 'Group name…' });
  const homeToggle = UI.make('input').ofType('checkbox');

  const createBtn = UI.make('button').class('btn-primary').text('Create');
  const msg   = UI.make('p').class('import-msg');
  const tree  = UI.make('div').class('import-tree');
  const preBox = UI.make('div').class('import-preamble');

  let current = null;   // the split that Create would add

  function draw() {
    const g = +groupSel.getElement().value, i = +itemSel.getElement().value;
    msg.getElement().textContent = '';
    tree.getElement().innerHTML = '';
    preBox.getElement().innerHTML = '';
    createBtn.getElement().disabled = true;

    if (g && i <= g) {
      msg.getElement().textContent = 'The item level has to be deeper than the group level.';
      current = null;
      return;
    }
    current = splitMarkdownTree(md, { groupLevel: g, itemLevel: i });

    // Preamble: shown, never added unless ticked.
    if (current.preamble) {
      preBox.withChilds(
        UI.make('label').class('switch-row').withChilds(homeToggle,
          UI.make('span').text('Add the text before the first heading to the end of Home')),
        UI.make('pre').class('import-snippet').text(_importSnippet(current.preamble, 400))
      );
    }

    const unnamed = unnamedInput.getElement().value.trim() || baseName;
    let nGroups = 0, nNew = 0, nItems = 0;
    current.groups.forEach(tg => {
      if (!tg.items.length && !tg.intro) return;
      const name = tg.name || unnamed;
      const existing = (State.data.groups || []).find(x =>
        (x.type === 'list' || x.type === 'graph') &&
        ((x.name || '').toLowerCase() === name.toLowerCase() || x.slug === slugify(name)));
      nGroups++; if (!existing) nNew++; nItems += tg.items.length;

      const head = UI.make('div').class('import-group-head').withChilds(
        UI.make('span').class('import-group-name').text(name),
        UI.make('span').class('import-badge', existing ? 'import-badge--add' : 'import-badge--new')
          .text(existing ? 'adds to existing group' : 'new group'),
        UI.make('span').class('import-count').text(tg.items.length + ' item' + (tg.items.length === 1 ? '' : 's'))
      );
      const box = UI.make('div').class('import-group').withChilds(head);
      if (tg.intro) box.withChilds(UI.make('p').class('import-intro').text(_importSnippet(tg.intro, 160)));
      const list = UI.make('ul').class('import-items');
      tg.items.forEach(it => list.withChilds(
        UI.make('li').withChilds(
          UI.make('span').class('import-item-name').text(it.name || 'Untitled'),
          UI.make('span').class('import-item-snip').text(_importSnippet(it.content, 90))
        )
      ));
      box.withChilds(list);
      tree.withChilds(box);
    });

    if (!nItems && !nGroups) {
      msg.getElement().textContent = 'No items at these levels. Try another heading level.';
      return;
    }
    msg.getElement().textContent =
      `${nGroups} group${nGroups === 1 ? '' : 's'} (${nNew} new), ${nItems} item${nItems === 1 ? '' : 's'}. Nothing in the world is deleted.`;
    createBtn.getElement().textContent = `Create ${nItems} item${nItems === 1 ? '' : 's'}`;
    createBtn.getElement().disabled = false;
  }

  function create() {
    if (!current) return;
    const res = mergeImportTree(State.data, current, {
      unnamedGroup: unnamedInput.getElement().value.trim() || baseName,
      preambleToHome: homeToggle.getElement().checked,
    });
    saveData();
    buildSidebar();
    window.Url?.toast?.(`Imported ${res.items} item${res.items === 1 ? '' : 's'}`, 3000);
    const first = res.created[0] || res.extended[0];
    navigate(first || 'home');
  }

  groupSel.on('change', draw);
  itemSel.on('change', draw);
  unnamedInput.on('input', draw);
  createBtn.on('click', create);

  const wrap = UI.make('div').class('detail-view', 'import-view').withChilds(
    UI.make('div').class('detail-bar').withChilds(
      UI.make('button').class('btn-secondary').innerHTML(Icons.label('back', 'Back')).on('click', () => navigate('home')),
      createBtn
    ),
    UI.make('h1').class('detail-title').text('Import ' + (fileName || 'Markdown')),
    UI.make('div').class('import-levels').withChilds(
      UI.make('div').class('field-group').withChilds(UI.make('label').text('Group heading'), groupSel),
      UI.make('div').class('field-group').withChilds(UI.make('label').text('Item heading'), itemSel),
      UI.make('div').class('field-group').withChilds(UI.make('label').text('Group for items with no group heading'), unnamedInput)
    ),
    msg,
    // Nuevo (rama folio-ideas): a reminder of what Word lost on the way.
    fromWord ? UI.make('p').class('import-warn').text(
      'Converted from Word: fonts, colours, alignment, headers and footers were not kept. ' +
      'Page and column breaks became \\page and \\column; a one-cell table became a quote.'
    ) : UI.make('span'),
    stripped.count ? UI.make('p').class('import-warn').text(
      `${stripped.count} embedded image${stripped.count === 1 ? '' : 's'} (${_importSize(stripped.bytes)}) will be left out ` +
      'to keep the world light. Each one is marked "[image omitted: …]" so you can add it back as a link.'
    ) : UI.make('span'),
    preBox,
    tree
  );
  content.appendChild(wrap.getElement());
  draw();
}

function _importSize(bytes) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB'
       : bytes >= 1024    ? Math.round(bytes / 1024) + ' KB'
       : bytes + ' B';
}

// One line of a block of Markdown, for the preview: markers stripped, cut short.
function _importSnippet(text, max) {
  const s = String(text || '').replace(/^#{1,6}\s+/gm, '').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
