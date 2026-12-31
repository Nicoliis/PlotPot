/**
 * ?debug=selftest — assertions over the pure functions that the Phase 0
 * migrations and reference resolution stand on.
 *
 * Why this exists at all: there is no build step, no test runner and no CI, and
 * the commits after this one rewrite ids and edges inside worlds people have
 * already written. Running a migration over user content with no way to check
 * it is the actual risk here — the absence of CI is not. So this is the
 * smallest thing that answers "did that stay correct": one file, plain
 * functions, no framework, no dependency.
 *
 * It renders its report into the PAGE as well as the console, because the
 * device this most needs to run on is a phone, where there is no console to
 * read. Add ?debug=selftest to any URL.
 *
 * Adding a case: SelfTest.test('name', () => { ... }) at load time. Throwing
 * fails the case; returning anything passes. Cases run in registration order
 * and are isolated from each other — one throwing does not stop the rest.
 */
const SelfTest = (() => {
  const cases = [];
  const test = (name, fn) => cases.push({ name, fn });

  /* ── Assertions ───────────────────────────────────────────── */

  function ok(cond, msg) {
    if (!cond) throw new Error(msg || 'expected truthy, got falsy');
  }
  function eq(actual, expected, msg) {
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) throw new Error(`${msg || 'mismatch'}\n    expected: ${b}\n    actual:   ${a}`);
  }
  function has(haystack, needle, msg) {
    if (!String(haystack).includes(needle)) {
      throw new Error(`${msg || 'missing substring'}\n    wanted:   ${needle}\n    in:       ${haystack}`);
    }
  }
  function lacks(haystack, needle, msg) {
    if (String(haystack).includes(needle)) {
      throw new Error(`${msg || 'unexpected substring'}\n    unwanted: ${needle}\n    in:       ${haystack}`);
    }
  }

  // Swap the global world state for the duration of fn. State.data and
  // State.currentWorld are plain globals shared with the running app, so a case
  // that forgot to put them back would corrupt the session it is running in —
  // hence the finally.
  function withWorld(data, world, fn) {
    const d = State.data, w = State.currentWorld;
    State.data = data;
    State.currentWorld = world;
    try { return fn(); } finally { State.data = d; State.currentWorld = w; }
  }

  // A world whose owner is definitely not the viewer, so isOwner() is false and
  // the visibility rules actually apply. Signed out, isOwner() is false anyway.
  const NOT_YOU = { id: 'selftest-world', owner_id: '00000000-0000-0000-0000-00000000dead' };

  /* ── slugify ──────────────────────────────────────────────── */

  test('slugify: basic shape', () => {
    eq(slugify('Aria Vale'), 'aria-vale');
    eq(slugify('  Hello,  World!  '), 'hello-world');
    eq(slugify('Already-slugged'), 'already-slugged');
    eq(slugify('***'), '', 'punctuation-only collapses to empty');
  });

  // The property C6 (references by id) depends on: navigateToRef receives
  // slugify(key), so an id must survive slugify unchanged or every id-keyed ref
  // breaks the moment it round-trips.
  test('slugify: ids are fixed points', () => {
    for (let i = 0; i < 500; i++) {
      const id = generateId();
      eq(slugify(id), id, `id ${id} must survive slugify unchanged`);
    }
  });

  /* ── generateId ───────────────────────────────────────────── */

  test('generateId: base36, non-empty, bounded', () => {
    for (let i = 0; i < 500; i++) {
      const id = generateId();
      ok(/^[0-9a-z]+$/.test(id), `id ${JSON.stringify(id)} is not base36`);
      ok(id.length > 0 && id.length <= 8, `id ${JSON.stringify(id)} has length ${id.length}`);
    }
  });

  test('generateId: no collisions across 5000 draws', () => {
    const seen = new Set();
    const dupes = [];
    for (let i = 0; i < 5000; i++) {
      const id = generateId();
      if (seen.has(id)) dupes.push(id);
      seen.add(id);
    }
    eq(dupes, [], 'collisions found');
  });

  /* ── parseTags ────────────────────────────────────────────── */

  test('parseTags: trims, lowercases, dedupes, drops empties', () => {
    eq(parseTags('Magic, magic ,  ,SWORDS '), ['magic', 'swords']);
    eq(parseTags(''), []);
    eq(parseTags(null), []);
  });

  /* ── _escHtml — regression guard for the notifications XSS ── */

  test('_escHtml: escapes the four dangerous characters', () => {
    eq(_escHtml('<img src=x onerror=alert(1)>'),
       '&lt;img src=x onerror=alert(1)&gt;');
    eq(_escHtml('a & b'), 'a &amp; b');
    eq(_escHtml('say "hi"'), 'say &quot;hi&quot;');
    eq(_escHtml(null), '', 'null renders as empty, not "null"');
  });

  /* ── Markdown + the #ref# extension ───────────────────────── */

  test('markdown: #display:key# becomes a ref link', () => {
    const html = renderMarkdown('See #Aria:aria-vale# today.');
    has(html, 'class="ref-link"');
    has(html, 'data-ref="aria-vale"');
    has(html, '>Aria<');
  });

  test('markdown: an ATX heading is never a ref', () => {
    const html = renderMarkdown('# Heading');
    has(html, '<h1');
    lacks(html, 'ref-link', 'a heading must not be swallowed by the ref tokenizer');
  });

  test('markdown: a ref inside a code fence stays code', () => {
    const html = renderMarkdown('```\n#not:a-ref#\n```');
    lacks(html, 'ref-link', 'inline extensions must not fire inside fences');
  });

  test('markdown: ref display text is escaped, not interpolated', () => {
    const html = renderMarkdown('#<b>x</b>:k#');
    lacks(html, '<b>x</b>', 'display half must be escaped');
  });

  /* ── Image sizing: `![alt|400](url)` ──────────────────────── */

  test('imgSizeFromAlt: reads the size suffix, and only a real one', () => {
    eq(imgSizeFromAlt('Aria|400'),    { alt: 'Aria', w: 400, h: 0 });
    eq(imgSizeFromAlt('Map|600x400'), { alt: 'Map',  w: 600, h: 400 });
    eq(imgSizeFromAlt('Aria | 400 '), { alt: 'Aria', w: 400, h: 0 }, 'spaces around the pipe');
    // A pipe is legal in alt text. Only a pipe followed by digits is a size.
    eq(imgSizeFromAlt('a|b'),         { alt: 'a|b',  w: 0, h: 0 });
    eq(imgSizeFromAlt('a|b|300'),     { alt: 'a|b',  w: 300, h: 0 }, 'the LAST pipe wins');
    eq(imgSizeFromAlt(''),            { alt: '',     w: 0, h: 0 });
    eq(imgSizeFromAlt(null),          { alt: '',     w: 0, h: 0 });
  });

  test('imgSizeFromAlt/imgAltWithSize: round-trip', () => {
    for (const a of ['Aria|400', 'a|b', 'a|b|300', '', 'Map|600x400', 'plain']) {
      const p = imgSizeFromAlt(a);
      eq(imgAltWithSize(p.alt, p.w, p.h), a, `"${a}" must survive a round-trip`);
    }
    eq(imgAltWithSize('x', 0, 0), 'x', 'width 0 removes the suffix — that is "Auto"');
  });

  test('markdown: a sized image gets a width, an unsized one gets none', () => {
    has(renderMarkdown('![Aria|400](https://x/a.png)'), 'style="width:400px;height:auto"');
    has(renderMarkdown('![Aria|400](https://x/a.png)'), 'alt="Aria"', 'the size is not left in the alt');
    has(renderMarkdown('![Map|600x400](https://x/m.png)'), 'style="width:600px;height:400px"');
    lacks(renderMarkdown('![Aria](https://x/a.png)'), 'style=', 'no size in the source, no style');
  });

  // md-live.js finds the clicked <img> back in the source by this attribute,
  // so it has to spell the href the way the SOURCE does, not the way <img src>
  // ends up after cleaning.
  test('markdown: data-pp-src carries the source href', () => {
    has(renderMarkdown('![a|200](https://x/a.png?p=1&q=2)'), 'data-pp-src="https://x/a.png?p=1&amp;q=2"');
  });

  // marked v15 interpolates the alt into `alt="…"` unescaped, so this rendered
  // a live onerror handler into every reader's page before the renderer was
  // overridden. Worlds are public; the content is someone else's.
  test('markdown: image alt is escaped, not interpolated', () => {
    const html = renderMarkdown('![x" onerror="alert(1)](https://ok.png/a.png)');
    lacks(html, 'onerror="alert(1)"', 'a quote in the alt must not close the attribute');
    has(html, '&quot;');
  });

  test('markdown: an image src cannot carry script', () => {
    has(renderMarkdown('![a](javascript:alert(1))'), 'src=""');
    has(renderMarkdown('![a](data:text/html;base64,PHM+)'), 'src=""', 'only data:image is allowed');
    has(renderMarkdown('![a](data:image/png;base64,iVBOR)'), 'src="data:image/png;base64,iVBOR"');
  });

  // Nuevo (rama folio-ideas): comandos ocultos (MD_HIDDEN_COMMANDS).
  test('markdown: listed commands are hidden when reading', () => {
    const html = renderMarkdown('One\n\n\\page\n\nTwo\n\n\\column  \n\nThree');
    lacks(html, '\\page');
    lacks(html, '\\column', 'trailing spaces after the command are allowed');
    has(html, '<p>One</p>'); has(html, '<p>Two</p>'); has(html, '<p>Three</p>');
  });

  test('markdown: a command right under text still splits the paragraph', () => {
    const html = renderMarkdown('One\n\\page\nTwo');
    lacks(html, '\\page');
    has(html, '<p>One</p>'); has(html, '<p>Two</p>');
  });

  test('markdown: only whole-line, listed commands are hidden', () => {
    has(renderMarkdown('see \\page here'), '\\page', 'mid-line stays text');
    has(renderMarkdown('\\pages'), '\\pages', 'a longer word is not the command');
    has(renderMarkdown('\\chapter'), '\\chapter', 'an unlisted name stays text');
    has(renderMarkdown('```\n\\page\n```'), '\\page', 'inside a code fence it is code');
  });

  test('markdown: commands:"show" keeps them visible as a marker', () => {
    const html = renderMarkdown('\\page', { commands: 'show' });
    has(html, 'class="md-cmd"'); has(html, '\\page');
    lacks(renderMarkdown('\\page'), 'md-cmd', 'the option does not stick to later renders');
  });

  test('markdown: commands:"mark" leaves an empty marker for layouts', () => {
    has(renderMarkdown('\\column', { commands: 'mark' }), '<div class="md-cmd-mark" data-cmd="column"></div>');
  });

  // Nuevo (rama folio-ideas): vista libro (js/content/group/book.js).
  test('book: the group becomes one text, title, intro, items in order', () => {
    const g = { name: 'Gods', intro: 'The pantheon.', items: [] };
    const md = bookMarkdown(g, [
      { item: { name: 'Dakkuk', content: 'Grows.' } },
      { item: { name: 'Two\nlines', content: '' } },
    ]);
    eq(md, '# Gods\n\nThe pantheon.\n\n## Dakkuk\n\nGrows.\n\n## Two lines\n');
  });

  test('book: pages are cut at \\page, never inside code, empty ones dropped', () => {
    const texts = parts => _bookSheets(parts).map(s => s.querySelector('.book-text').textContent.trim()).join('|');
    eq(_bookSheets(['A\n\n\\page\n\nB']).length, 2);
    eq(texts(['\\page\n\nA\n\\page\n\\page\n\nB\n\\page\n']), 'A|B');
    eq(_bookSheets(['```\n\\page\n```']).length, 1, 'a fenced \\page is code');
    eq(_bookSheets(['A\n\n\\column\n\nB']).length, 1, '\\column does not cut pages');
    eq(_bookSheets(['']).length, 1, 'an empty book still has a page');
  });

  // Nuevo (rama folio-ideas): editar desde el libro.
  test('book: every block says which section it came from', () => {
    const g = { name: 'Gods', intro: 'The pantheon.', items: [] };
    const secs = bookSections(g, [{ item: { name: 'Dakkuk', content: 'Grows.\n\nMore.' } }]);
    eq(secs.map(s => s.key).join(','), 'intro,i0');
    const sheets = _bookSheets(secs.map(s => ({ src: s.key, md: _bookSectionMd(s, s.body) })));
    const srcs = [...sheets[0].querySelectorAll('.book-seg > *')].map(b => b.dataset.src).join(',');
    eq(srcs, 'intro,intro,i0,i0,i0', 'title + intro, then heading + 2 paragraphs');
  });

  test('book: Insert puts the command on a line of its own after the caret\'s line', () => {
    eq(bookInsertCommand('', 0, 'page'), { md: '\\page\n', caret: 5 });
    eq(bookInsertCommand('One\n\nTwo', 1, 'page').md, 'One\n\n\\page\n\nTwo');
    eq(bookInsertCommand('One\n\nTwo', 8, 'columns1').md, 'One\n\nTwo\n\n\\columns1\n');
    const r = bookInsertCommand('One', 3, 'column');
    eq(r.md.slice(0, r.caret), 'One\n\n\\column', 'caret right after the command');
    lacks(renderMarkdown(bookInsertCommand('One\n\nTwo', 1, 'page').md), 'page', 'it is a hidden command');
  });

  // Nuevo (rama folio-ideas): importar Word.
  test('word import: page and column breaks land on lines of their own', () => {
    const P = _DOCX_PG, C = _DOCX_COL;
    eq(docxPlaceBreaks('One\n\n' + P + '\n\nTwo'), 'One\n\n\\page\n\nTwo', 'a break of its own');
    eq(docxPlaceBreaks('First half' + P + 'second half'), 'First half\n\n\\page\n\nsecond half', 'cuts a plain paragraph');
    eq(docxPlaceBreaks('# Title' + P + '\n\nText'), '# Title\n\n\\page\n\nText', 'never inside a heading');
    eq(docxPlaceBreaks('- a' + C + '\n- b'), '- a\n\n\\column\n\n- b', 'after a list item');
    eq(docxPlaceBreaks('| a |\n|---|\n| b' + P + ' |\nAfter'), '| a |\n|---|\n| b |\n\n\\page\n\nAfter', 'after a table');
    eq(docxPlaceBreaks(P + 'Start\n\nEnd' + P), 'Start\n\nEnd\n', 'none at the very start or end');
    eq(docxPlaceBreaks('A\n\n' + C + '\n\n' + P + '\n\nB'), 'A\n\n\\page\n\nB', 'one break, the page one');
    eq(docxPlaceBreaks('A\n\n## ' + P + '\n\nB'), 'A\n\n\\page\n\nB', 'a heading holding only a break leaves no empty heading');
    eq(docxPlaceBreaks('A\n\n## **' + P + '**\n\nB'), 'A\n\n\\page\n\nB', 'not even a bold one');
    lacks(renderMarkdown(docxPlaceBreaks('A' + P + 'B')), 'page', 'and it stays hidden when read');
  });

  // Nuevo (rama folio-ideas): mover párrafos e imágenes en el libro.
  test('book: a text cuts into blocks that know where they are', () => {
    const md = 'One\nstill one\n\n![](https://x.com/a.png)\n\n- a\n- b\n\n\\page\n\n> quote';
    const b = markdownBlocks(md, { commands: 'mark' });
    eq(b.map(x => md.slice(x.start, x.end)),
       ['One\nstill one', '![](https://x.com/a.png)', '- a\n- b', '\\page', '> quote']);
    has(b[1].html, '<img');
    has(b[3].html, 'md-cmd-mark');
    eq(markdownBlocks(''), []);
    eq(markdownBlocks('\n\n\n'), []);
  });

  test('book: moving a block changes only the order of the blocks', () => {
    const md = 'A\n\nB\n\nC\n';
    const mv = (from, to) => { const r = bookMoveBlock(md, markdownBlocks(md), from, to); return r && r.md; };
    eq(mv(2, 0), 'C\n\nA\n\nB\n', 'last to first');
    eq(mv(0, 3), 'B\n\nC\n\nA\n', 'first to last');
    eq(mv(1, 0), 'B\n\nA\n\nC\n', 'up one');
    eq(mv(1, 3), 'A\n\nC\n\nB\n', 'down one');
    eq(mv(1, 1), null, 'its own place');
    eq(mv(1, 2), null, 'its own place, after it');
    eq(mv(5, 0), null);
    const r = bookMoveBlock(md, markdownBlocks(md), 2, 0);
    eq([r.caret, r.index], [0, 0]);
    // Two blocks only one line apart (a command under a line) get a blank line between.
    const t = 'Text\n\\page\nMore';
    eq(bookMoveBlock(t, markdownBlocks(t), 0, 3).md, '\\page\n\nMore\n\nText');
    // The image moves whole, its size and style with it.
    const im = 'Hi\n\n![Map|300](https://x.com/m.png "mirror")\n';
    eq(bookMoveBlock(im, markdownBlocks(im), 1, 0).md, '![Map|300](https://x.com/m.png "mirror")\n\nHi\n');
  });

  test('book: every block of an item says which block it is', () => {
    const sheets = _bookSheets([{ src: 'i0', head: '## X', body: 'A\n\n- l\n\nB' }], {});
    const els = [...sheets[0].querySelectorAll('[data-src]')];
    eq(els.map(e => e.tagName + (e.dataset.blk ?? '')), ['H2', 'P0', 'UL1', 'P2']);
  });

  // Nuevo (rama folio-ideas): poner una imagen por su dirección.
  test('book: an image goes in by its web address only', () => {
    eq(bookImageMarkdown('https://x.com/a.png', 'Map'), '![Map](https://x.com/a.png)');
    eq(bookImageMarkdown('  http://x.com/a.png  ', ''), '![](http://x.com/a.png)');
    eq(bookImageMarkdown('https://x.com/a_(1).png', ''), '![](<https://x.com/a_(1).png>)', 'parentheses are wrapped');
    eq(bookImageMarkdown('https://x.com/a.png', 'A [big] | map\nhere'), '![A big  map here](https://x.com/a.png)');
    eq(bookImageMarkdown('data:image/png;base64,AAAA', ''), '', 'never embedded');
    eq(bookImageMarkdown('javascript:alert(1)', ''), '');
    eq(bookImageMarkdown('x.com/a.png', ''), '', 'needs http(s)');
    eq(bookImageMarkdown('https://x.com/a b.png', ''), '', 'no spaces');
    eq(bookInsertLine('One\n\nTwo', 1, '![](https://x.com/a.png)').md, 'One\n\n![](https://x.com/a.png)\n\nTwo');
    has(renderMarkdown(bookImageMarkdown('https://x.com/a_(1).png', 'M')), 'src="https://x.com/a_(1).png"');
  });

  // Nuevo (rama folio-ideas): fondo transparente, guardado en el título de la imagen.
  test('image styles: words of the title become classes, never a tooltip', () => {
    eq(imgTitleStyles('transparent Old map'), { styles: ['transparent'], rest: 'Old map' });
    eq(imgTitleStyles('fundir').styles, ['transparent'], "Folio's word is read too");
    eq(imgTitleStyles(''), { styles: [], rest: '' });
    const html = renderMarkdown('![Map](m.png "transparent")');
    has(html, 'class="pp-img-transparent"');
    lacks(html, 'title=', 'the style word is not a tooltip');
    has(renderMarkdown('![Map](m.png "Old map transparent")'), 'title="Old map"');
    // Nuevo (rama folio-ideas): espejo.
    has(renderMarkdown('![Map](m.png "transparent mirror")'), 'class="pp-img-transparent pp-img-mirror"');
    eq(imgTitleWith('transparent', 'mirror', true), 'transparent mirror', 'styles add up');
    eq(imgTitleWith('transparent mirror', 'mirror', false), 'transparent', 'and come off one by one');
    eq(_MDL_IMG_STYLE_BUTTONS.map(b => b[0]).every(s => Object.values(IMG_STYLE_WORDS).includes(s)), true,
       'every button is a known style');
  });

  test('image styles: toggling rewrites only the title', () => {
    eq(imgTitleWith('', 'transparent', true), 'transparent');
    eq(imgTitleWith('Old map transparent', 'transparent', false), 'Old map');
    eq(imgTitleWith('fundir', 'transparent', false), '', 'the alias goes too');
    eq(imgTitleWith('transparent', 'transparent', true), 'transparent', 'never twice');
    eq(mdlImgSource('Map|300', '<a (1).png>', 'transparent'), '![Map|300](<a (1).png> "transparent")');
    eq(mdlImgSource('Map', 'm.png', ''), '![Map](m.png)');
    eq(mdlImgSource('Map', 'm.png', 'say "hi"'), "![Map](m.png 'say \"hi\"')");
    const sp = _mdlImgSpans('x ![A|200](m.png "Old map") y')[0];
    eq([sp.alt, sp.hrefRaw, sp.title], ['A|200', 'm.png', 'Old map']);
    eq(_mdlImgSpans('![A](<a (1).png> "transparent")')[0].hrefRaw, '<a (1).png>', 'the address as written');
  });

  // Nuevo (rama folio-ideas): cambiar la dirección de una imagen ya puesta.
  test('image: changing the address keeps its size and its style', () => {
    eq(bookImageParts('https://x.com/a_(1).png', ' A [map] '), { alt: 'A map', hrefRaw: '<https://x.com/a_(1).png>' });
    eq(bookImageParts('data:image/png;base64,AA', ''), null);
    const prev = State.editMode;
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
      State.editMode = true;
      let seen = '';
      const live = makeLiveEditor('A\n\n![Old|200](https://a.png "transparent")\n\nB', v => { seen = v; });
      host.appendChild(live.element);
      const i = _mdlSplitTexts(live.getMarkdown()).findIndex(t => t.includes('!['));
      ok(live.replaceImage({ i, href: 'https://a.png', n: 0 }, 'https://b.png', 'New'));
      eq(live.getMarkdown(), 'A\n\n![New|200](https://b.png "transparent")\n\nB');
      eq(seen, live.getMarkdown(), 'onChange saw it');
      eq(live.replaceImage({ i, href: 'https://gone.png', n: 0 }, 'https://c.png', ''), false, 'a stale ref changes nothing');
    } finally { State.editMode = prev; host.remove(); }
  });

  test('book: the Insert menu lists every hidden command', () => {
    const picked = [];
    const btns = [..._bookInsertMenu(n => picked.push(n)).querySelectorAll('button')];
    eq(btns.map(b => b.dataset.cmd), Object.keys(MD_HIDDEN_COMMANDS));
    eq(btns[0].textContent, '\\page', 'shows the command as it is written');
    btns[2].click();
    eq(picked, [Object.keys(MD_HIDDEN_COMMANDS)[2]]);
  });

  // Laid out for real (off-screen), so this one needs the stylesheet loaded.
  test('book: long text flows onto more sheets, a paragraph at a time', () => {
    const para = n => 'Paragraph ' + n + ' ' + 'word '.repeat(60).trim();
    const md = '## Heading\n\n' + Array.from({ length: 40 }, (_, n) => para(n)).join('\n\n');
    const sheets = _bookSheets([md]);
    if (sheets.length < 2) throw new Error('expected several sheets, got ' + sheets.length);
    const texts = sheets.map(s => s.querySelector('.book-text'));
    eq(texts.reduce((k, t) => k + t.querySelectorAll('p').length, 0), 40, 'no paragraph lost or split');
    sheets.forEach((s, n) => {
      if (s.classList.contains('book-page--over')) throw new Error('sheet ' + (n + 1) + ' overflows');
    });
    eq(texts[0].querySelector('.book-seg').firstElementChild.tagName, 'H2');
  });

  test('book: every sheet has a footer with the text and its page number', () => {
    const sheets = _bookSheets(['A\n\n\\page\n\nB\n\n\\page\n\nC'], { footer: 'Gods' });
    eq(sheets.map(s => s.querySelector('.book-foot-num').textContent).join(','), '1,2,3');
    eq(sheets.map(s => s.querySelector('.book-foot-title').textContent).join(','), 'Gods,Gods,Gods');
    eq(sheets.map(s => s.classList.contains('book-page--odd') ? 'odd' : 'even').join(','), 'odd,even,odd');
    eq(sheets[0].querySelector('.book-text .book-foot'), null, 'the footer is outside the text');
  });

  test('book: \\columnsN switches the column count right where it stands', () => {
    lacks(renderMarkdown('A\n\n\\columns1\n\nB'), 'columns1', 'hidden when reading');
    const sheets = _bookSheets(['A\n\n\\columns1\n\nB\n\n\\columns3\n\nC\n\n\\page\n\nD']);
    eq(sheets.length, 2);
    const segs = s => [...s.querySelectorAll('.book-seg')].map(g => g.dataset.cols + ':' + g.textContent.trim()).join(' ');
    eq(segs(sheets[0]), '2:A 1:B 3:C', 'starts at 2, then each command opens a new segment');
    eq(segs(sheets[1]), '3:D', 'the count carries on to the next sheet');
    eq(_bookSheets(['\\columns1\n\nA'])[0].querySelectorAll('.book-seg').length, 1, 'no empty segment before it');
  });

  test('book: \\column with one column starts a new sheet', () => {
    const sheets = _bookSheets(['\\columns1\n\nA\n\n\\column\n\nB']);
    eq(sheets.map(s => s.querySelector('.book-text').textContent.trim()).join('|'), 'A|B');
  });

  test('book: a heading is never left alone at the bottom of a sheet', () => {
    const long = 'word '.repeat(150).trim();
    const md = Array.from({ length: 12 }, (_, n) => '## Title ' + n + '\n\n' + long).join('\n\n');
    _bookSheets([md]).forEach((s, n) => {
      const last = s.querySelector('.book-text').lastElementChild.lastElementChild;   // last block of the last segment
      if (last && /^H\d$/.test(last.tagName)) throw new Error('sheet ' + (n + 1) + ' ends with a heading');
    });
  });

  // The resize writes into ONE image's alt and must leave every other character
  // of the block alone — including a second copy of the same image.
  test('_mdlImgSpans: locates each image, by href and ordinal', () => {
    const t = 'a ![one|100](u1.png) b ![two](u2.png) c ![three](u1.png)';
    const all = _mdlImgSpans(t);
    eq(all.length, 3);
    eq(all.map(s => s.href), ['u1.png', 'u2.png', 'u1.png']);
    eq(all.map(s => s.alt), ['one|100', 'two', 'three']);
    // Rewriting the second u1.png must not touch the first.
    const s2 = all.filter(s => s.href === 'u1.png')[1];
    eq(t.slice(0, s2.altStart) + 'three|250' + t.slice(s2.altEnd),
       'a ![one|100](u1.png) b ![two](u2.png) c ![three|250](u1.png)');
    // And the full span is what Backspace deletes.
    const s0 = all[0];
    eq(t.slice(0, s0.start) + t.slice(s0.end),
       'a  b ![two](u2.png) c ![three](u1.png)');
  });

  test('_mdlImgSpans: a link is not an image', () => {
    eq(_mdlImgSpans('[text](u.png) and ![img](v.png)').map(s => s.href), ['v.png']);
    eq(_mdlImgSpans('![a](<u v.png> "Cap")')[0].href, 'u v.png', 'angle-bracketed href, with a title');
  });

  /* ── Nuevo (rama folio-ideas): splitMarkdownTree ─────────── */

  const SAMPLE_DOC = [
    '# My World', 'A world of lighthouses.',
    '## Characters', 'People who matter.',
    '### Aria', 'Keeper of the light.', '#### Childhood', 'Born at sea.',
    '### Bren', 'A smuggler.',
    '## Places',
    '### The Lighthouse', 'Tall.',
  ].join('\n\n');

  test('import: ## groups, ### items, preamble and intro', () => {
    const r = splitMarkdownTree(SAMPLE_DOC, { groupLevel: 2, itemLevel: 3 });
    eq(r.preamble, '# My World\n\nA world of lighthouses.', 'text above the first group');
    eq(r.groups.map(g => g.name), ['Characters', 'Places']);
    eq(r.groups[0].intro, 'People who matter.');
    eq(r.groups[0].items.map(i => i.name), ['Aria', 'Bren']);
    eq(r.groups[1].intro, '', 'a group with no intro');
    eq(r.groups[1].items[0].content, 'Tall.');
  });

  test('import: deeper headings stay inside the item', () => {
    const aria = splitMarkdownTree(SAMPLE_DOC).groups[0].items[0];
    eq(aria.content, 'Keeper of the light.\n\n#### Childhood\n\nBorn at sea.');
  });

  test('import: other levels pick other cuts', () => {
    const r = splitMarkdownTree(SAMPLE_DOC, { groupLevel: 1, itemLevel: 2 });
    eq(r.groups.map(g => g.name), ['My World']);
    eq(r.groups[0].items.map(i => i.name), ['Characters', 'Places']);
    has(r.groups[0].items[0].content, '### Aria', 'a ### is text when ### is not a cut');
  });

  test('import: groupLevel 0 puts every item in one unnamed group', () => {
    const r = splitMarkdownTree(SAMPLE_DOC, { groupLevel: 0, itemLevel: 3 });
    eq(r.groups.length, 1);
    eq(r.groups[0].name, '', 'the caller picks the destination');
    eq(r.groups[0].items.map(i => i.name), ['Aria', 'Bren', 'The Lighthouse']);
    has(r.preamble, '## Characters', 'with no group cut, a ## before the first item is preamble');
    has(r.groups[0].items[1].content, '## Places', '…and one after an item is that item\'s text');
  });

  test('import: an item before any group heading gets an unnamed group', () => {
    const r = splitMarkdownTree('### Lost\n\nx\n\n## Real\n\n### Found', { groupLevel: 2, itemLevel: 3 });
    eq(r.groups.map(g => g.name), ['', 'Real']);
    eq(r.groups[0].items[0].name, 'Lost');
  });

  test('import: headings in code fences are not cuts; names are plain text', () => {
    const r = splitMarkdownTree('## G\n\n### **Aria** the *Bold*\n\n```\n### not a heading\n```');
    eq(r.groups[0].items.length, 1);
    eq(r.groups[0].items[0].name, 'Aria the Bold');
    has(r.groups[0].items[0].content, '### not a heading');
  });

  test('import: setext headings and CRLF line ends count', () => {
    const r = splitMarkdownTree('Group\r\n-----\r\n\r\n### Item\r\nBody', { groupLevel: 2, itemLevel: 3 });
    eq(r.groups[0].name, 'Group');
    eq(r.groups[0].items[0].content, 'Body');
  });

  test('import: no headings at all is all preamble', () => {
    const r = splitMarkdownTree('Just a paragraph.');
    eq(r, { preamble: 'Just a paragraph.', groups: [] });
    eq(splitMarkdownTree(''), { preamble: '', groups: [] });
  });

  test('import: item level must be deeper than group level', () => {
    let threw = false;
    try { splitMarkdownTree('x', { groupLevel: 3, itemLevel: 2 }); } catch { threw = true; }
    ok(threw, 'itemLevel <= groupLevel is refused');
  });

  test('import: markdownHeadingCounts', () => {
    eq(markdownHeadingCounts(SAMPLE_DOC), { 1: 1, 2: 2, 3: 3, 4: 1 });
  });

  test('import: suggestImportLevels', () => {
    eq(suggestImportLevels({ 1: 1, 2: 2, 3: 3, 4: 1 }), { groupLevel: 2, itemLevel: 3 }, 'a lone # is the title');
    eq(suggestImportLevels({ 1: 4, 2: 9 }), { groupLevel: 1, itemLevel: 2 }, 'several # are groups');
    eq(suggestImportLevels({ 2: 5 }), { groupLevel: 0, itemLevel: 2 }, 'one level: items, no groups');
    eq(suggestImportLevels({}), { groupLevel: 0, itemLevel: 1 });
  });

  test('import: embedded images are left out, linked ones stay', () => {
    const B64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    const r = stripEmbeddedImages(
      `A ![Map|420](${B64}) and ![](<${B64}> "t")\n\n![Web](https://x.io/a.png)\n\n<img alt="Pic" src="${B64}">`);
    eq(r.count, 3);
    eq(r.md, 'A [image omitted: Map] and [image omitted]\n\n![Web](https://x.io/a.png)\n\n[image omitted: Pic]');
    ok(r.bytes > 3 * B64.length, 'bytes counts what was removed');
    eq(stripEmbeddedImages('no pictures').count, 0);
  });

  const worldForMerge = () => ({
    home: { content: 'Home text' },
    groups: [
      { name: 'Characters', slug: 'characters', type: 'list', items: [{ id: 'x1', name: 'Old', content: 'kept' }] },
      { name: 'Places', slug: 'places', type: 'text', content: 'a text group' },
      { name: 'Beats', slug: 'beats', type: 'graph', items: [] },
    ],
  });

  test('merge: adds to a matching group, keeps what was there', () => {
    const data = worldForMerge();
    const res = mergeImportTree(data, splitMarkdownTree(SAMPLE_DOC), { now: 'T' });
    const chars = data.groups.find(g => g.slug === 'characters');
    eq(chars.items.map(i => i.name), ['Old', 'Aria', 'Bren'], 'appended after the existing item');
    eq(chars.items[0], { id: 'x1', name: 'Old', content: 'kept' }, 'existing item untouched');
    eq(chars.intro, 'People who matter.', 'an empty intro is filled');
    eq(res.extended, ['characters']);
    eq(res.items, 3);
    eq(chars.items[1].updatedAt, 'T');
    ok(chars.items[1].id && chars.items[1].id !== 'x1', 'a fresh id');
  });

  test('merge: a text group with the same name is not touched; a new one is made', () => {
    const data = worldForMerge();
    const res = mergeImportTree(data, splitMarkdownTree(SAMPLE_DOC));
    eq(data.groups.find(g => g.slug === 'places').content, 'a text group');
    eq(res.created, ['places-2']);
    const p2 = data.groups.find(g => g.slug === 'places-2');
    eq([p2.name, p2.type, p2.items.map(i => i.name)], ['Places', 'list', ['The Lighthouse']]);
  });

  test('merge: never overwrites an intro; graph items get parents', () => {
    const data = worldForMerge();
    data.groups[0].intro = 'Mine';
    mergeImportTree(data, splitMarkdownTree('## Characters\n\nTheirs\n\n### A\n\n## Beats\n\n### Start'));
    eq(data.groups[0].intro, 'Mine');
    eq(data.groups.find(g => g.slug === 'beats').items[0].parents, []);
  });

  test('merge: unnamed group uses the given name; preamble only on request', () => {
    const data = worldForMerge();
    const tree = splitMarkdownTree(SAMPLE_DOC, { groupLevel: 0, itemLevel: 3 });
    mergeImportTree(data, tree, { unnamedGroup: 'From Word' });
    eq(data.home.content, 'Home text', 'home untouched by default');
    const fw = data.groups.find(g => g.name === 'From Word');
    eq(fw.items.length, 3);
    mergeImportTree(data, { preamble: 'Intro', groups: [] }, { preambleToHome: true, now: 'T' });
    eq(data.home.content, 'Home text\n\nIntro');
    eq(data.home.updatedAt, 'T');
  });

  /* ── Boxes and stat blocks (rama fichas-monstruo) ─────────── */

  test('box: Folio and Homebrewery names map to one class each', () => {
    eq(['nota', 'Note', 'warning', 'ficha', 'monster', 'adversary', 'environment', 'otro', 'constructor'].map(ppBoxKind),
       ['nota', 'nota', 'aviso', 'ficha', 'ficha', 'adversary', 'environment', '', '']);
  });

  test('box: :::kind renders title and block body, text around stays out', () => {
    const html = renderMarkdown('before\n:::nota Read *me*\nSome **bold**\n\n- a\n- b\n:::\nafter');
    has(html, '<p>before</p>');
    has(html, '<div class="pp-box pp-box--nota"><div class="pp-box-title">Read <em>me</em></div>');
    has(html, '<strong>bold</strong>');
    has(html, '<li>a</li>');
    has(html, '<p>after</p>');
  });

  test('box: {{adversary, with a {{descriptive inside', () => {
    const html = renderMarkdown('{{adversary,\n## Khepri\n### Tier 1\n{{descriptive\n**HP:** 3\n___\nx\n}}\n\n#### Features\nend\n}}\n\nout');
    has(html, '<div class="pp-box pp-box--adversary pp-card"><h2>Khepri</h2>');
    has(html, '<div class="pp-box pp-box--descriptive"><p><strong>HP:</strong> 3</p>\n<hr>');
    has(html, '<p>end</p>\n</div>\n<p>out</p>', 'the inner }} does not close the outer box');
    lacks(html, '}}');
    lacks(html, '{{');
  });

  test('box: {{wide and unknown names keep only their content', () => {
    has(renderMarkdown('{{wide\n### T\n}}'), '<div class="pp-block pp-wide"><h3>T</h3>');
    has(renderMarkdown('{{mystery,color:red\nx\n}}'), '<div class="pp-block"><p>x</p>', 'no class from the text');
  });

  test('box: never closed, in code, or a {{token}} is not a box', () => {
    lacks(renderMarkdown('{{monster\nno close'), 'pp-');
    lacks(renderMarkdown(':::nota Open\nno close'), 'pp-');
    lacks(renderMarkdown('```\n{{monster\nx\n}}\n```'), 'pp-');
    lacks(renderMarkdown('# {{name}}\n\n{{name}}\n\nx'), 'pp-', 'the item template token');
    has(renderMarkdown('{{monster\n```\n}}\n```\nend\n}}'), '<p>end</p>\n</div>', 'a }} in code does not close it');
  });

  test('box: Homebrewery "term :: value" lines, only inside a box', () => {
    const html = renderMarkdown('{{monster\n**AC** :: 15\n**HP** :: 45\n:\nText\n}}');
    has(html, '<div><dt><strong>AC</strong></dt> <dd>15</dd></div><div><dt><strong>HP</strong></dt> <dd>45</dd></div></dl>');
    has(html, 'pp-gap');
    lacks(renderMarkdown('std :: vector'), '<dl');
  });

  test('box: the templates are whole boxes, one block in the live editor', () => {
    Object.values(PP_CARD_TEMPLATES).forEach(c => {
      const html = renderMarkdown(c.md);
      has(html, 'pp-card');
      lacks(html, '}}');
      eq(_mdlSplitTexts('a\n\n' + c.md + '\n\nb').length, 3);
      eq(_mdlClassify(c.md).block, 'box');
      eq((markdownBlocks('a\n\n' + c.md + '\n\nb') || []).length, 3, 'and one block to move in the book');
    });
  });

  test('box: the note buttons write whole boxes', () => {
    Object.values(PP_NOTE_TEMPLATES).forEach(n => {
      const md = ppNoteMd(n), html = renderMarkdown(md);
      has(html, 'pp-box--' + ppBoxKind(n.kind));
      has(html, n.text);
      lacks(html, ':::');
      eq(_mdlClassify(md).block, 'box');
    });
  });

  test('box: a new stat block never lands inside another box', () => {
    const md = 'a\n\n{{wide\n### T\n}}\n\nb';
    eq(bookInsertCard(md, 6, 'CARD').md, 'a\n\n{{wide\n### T\n}}\n\nCARD\n\nb');
    eq(bookInsertCard(md, 0, 'CARD').md, 'a\n\nCARD\n\n{{wide\n### T\n}}\n\nb');
  });

  test('box: headings inside a box do not cut an import into items', () => {
    const r = splitMarkdownTree('## G\n\n### Item\n\n{{adversary\n## Khepri\n### Tier 1\n}}', { groupLevel: 2, itemLevel: 3 });
    eq(r.groups.length, 1);
    eq(r.groups[0].items.length, 1);
    has(r.groups[0].items[0].content, '## Khepri');
  });

  test('box: in the book, one too tall for a column runs on into the next', () => {
    const tall = n => '{{monster\n' + Array(n).fill('A line of text.').join('\n\n') + '\n}}';
    const one = _bookSheets([tall(45)]);
    eq(one.length, 1);
    ok(one[0].querySelector('.pp-box--split'), 'cut between columns');
    ok(!one[0].classList.contains('book-page--over'), 'and it fits');
    eq(_bookSheets(['# Title\n\n## Name\n\n' + tall(28)]).length, 1, 'titles are not left alone on a sheet');
    ok(!_bookSheets([tall(5)])[0].querySelector('.pp-box--split'), 'a short one stays whole');
  });

  /* ── isGroupVisible — the gate C1 added to search ─────────── */

  const tree = () => ({
    home: { content: '' },
    groups: [
      { name: 'Public',      slug: 'public',   type: 'list', items: [] },
      { name: 'Secret',      slug: 'secret',   type: 'list', items: [], isPublic: false },
      { name: 'Hidden Menu', slug: 'hmenu',    type: 'menu', isPublic: false },
      { name: 'Under Menu',  slug: 'under',    type: 'list', items: [], parentId: 'hmenu' },
      { name: 'Legacy',      slug: 'legacy',   type: 'list', items: [] },   // no isPublic field
    ],
  });

  test('isGroupVisible: non-owner sees public, not private', () => {
    withWorld(tree(), NOT_YOU, () => {
      ok(isGroupVisible(getGroup('public')),  'a public group is visible');
      ok(!isGroupVisible(getGroup('secret')), 'isPublic:false must hide');
      ok(isGroupVisible(getGroup('legacy')),  'a missing isPublic means public (back-compat)');
    });
  });

  test('isGroupVisible: privacy is inherited through menus', () => {
    withWorld(tree(), NOT_YOU, () => {
      ok(!isGroupVisible(getGroup('under')),
         'a child of a private menu must be hidden even though it is not itself private');
    });
  });

  test('isGroupVisible: a parent cycle terminates', () => {
    const data = tree();
    // Not reachable through the UI, but a hand-edited import could produce it,
    // and an unguarded walk would hang the tab rather than fail a check.
    data.groups.push({ name: 'A', slug: 'a', type: 'menu', parentId: 'b' });
    data.groups.push({ name: 'B', slug: 'b', type: 'menu', parentId: 'a' });
    withWorld(data, NOT_YOU, () => {
      isGroupVisible(getGroup('a'));   // must return rather than loop
      ok(true, 'cycle walk terminated');
    });
  });

  /* ── Edit index: dragging a group ─────────────────────────── */

  // a, menu(m1, m2), z after the drop, read back as "slug<parent" in display order.
  const dropped = (moving, target, zone) => {
    const G = (slug, type, parentId) => ({ name: slug, slug, type, parentId });
    const data = { home: { content: '' }, groups: [
      G('a', 'list'), G('menu', 'menu'), G('m1', 'list', 'menu'), G('m2', 'list', 'menu'), G('z', 'list'),
    ] };
    return withWorld(data, NOT_YOU, () => {
      const place = indexDropPlace(getGroup(moving), getGroup(target), zone);
      if (!place) return 'no';
      if (!indexMoveTo(getGroup(moving), place)) return 'same';
      return flattenGroupTree().map(r => r.group.slug + (r.depth ? '<' + r.group.parentId : '')).join(' ');
    });
  };

  test('index drag: reorders at the same level', () => {
    eq(dropped('z', 'a', 'before'), 'z a menu m1<menu m2<menu');
    eq(dropped('a', 'z', 'after'), 'menu m1<menu m2<menu z a');
    eq(dropped('m2', 'm1', 'before'), 'a menu m2<menu m1<menu z');
  });

  test('index drag: into and out of a menu', () => {
    eq(dropped('a', 'menu', 'inside'), 'menu m1<menu m2<menu a<menu z');
    eq(dropped('z', 'menu', 'after'), 'a menu z<menu m1<menu m2<menu');
    eq(dropped('m1', 'z', 'before'), 'a menu m2<menu m1 z');
  });

  test('index drag: a menu carries its children, never into itself', () => {
    eq(dropped('menu', 'a', 'before'), 'menu m1<menu m2<menu a z');
    eq(dropped('menu', 'm1', 'after'), 'no');
    eq(dropped('menu', 'menu', 'inside'), 'no');
    eq(dropped('a', 'z', 'inside'), 'no', 'only menus hold groups');
  });

  test('index drag: dropping it where it was changes nothing', () => {
    eq(dropped('a', 'menu', 'before'), 'same');
    eq(dropped('m2', 'm1', 'after'), 'same');
    eq(dropped('m2', 'menu', 'inside'), 'same');
  });

  /* ── Unsaved-draft guard ──────────────────────────────────── */

  // registerDraft/draftIsDirty/confirmLeaveDraft are top-level bindings in
  // js/core/data.js, which classic scripts share, so they are reachable here.
  // Each case restores whatever guard was installed before it ran.
  test('draft guard: null and false predicates are clean', () => {
    const prev = _draftCheck;
    try {
      registerDraft(null);
      ok(!draftIsDirty(), 'no predicate means nothing to lose');
      registerDraft(() => false);
      ok(!draftIsDirty(), 'a false predicate is clean');
      ok(confirmLeaveDraft(), 'leaving a clean view must not prompt');
    } finally { registerDraft(prev); }
  });

  test('draft guard: a throwing predicate can never trap the user', () => {
    const prev = _draftCheck;
    try {
      registerDraft(() => { throw new Error('view was torn down'); });
      ok(!draftIsDirty(), 'a throw must read as clean, not as dirty');
      ok(confirmLeaveDraft(), 'and must not block navigation');
    } finally { registerDraft(prev); }
  });

  test('draft guard: dirty respects the answer', () => {
    const prev = _draftCheck, realConfirm = window.confirm;
    try {
      window.confirm = () => false;
      registerDraft(() => true);
      ok(!confirmLeaveDraft(), 'declining keeps you on the page');
      ok(draftIsDirty(), 'and leaves the guard armed');

      window.confirm = () => true;
      registerDraft(() => true);
      ok(confirmLeaveDraft(), 'accepting lets you leave');
      ok(!draftIsDirty(), 'and disarms the guard so it asks only once');
    } finally { window.confirm = realConfirm; registerDraft(prev); }
  });

  /* ── timeAgo ──────────────────────────────────────────────── */

  test('timeAgo: buckets', () => {
    const ago = s => timeAgo(new Date(Date.now() - s * 1000).toISOString());
    eq(ago(5), 'just now');
    eq(ago(120), '2m');
    eq(ago(7200), '2h');
    eq(ago(172800), '2d');
    eq(timeAgo(null), '');
  });

  /* ── Runner + on-page report ──────────────────────────────── */

  function run() {
    const results = cases.map(({ name, fn }) => {
      try { fn(); return { name, pass: true }; }
      catch (e) { return { name, pass: false, err: e && e.message ? e.message : String(e) }; }
    });
    const failed = results.filter(r => !r.pass);

    console.group(`SelfTest — ${results.length - failed.length}/${results.length} passed`);
    results.forEach(r => r.pass ? console.log('PASS', r.name)
                                : console.error('FAIL', r.name, '\n' + r.err));
    console.groupEnd();

    _report(results, failed);
    return { total: results.length, failed: failed.length, results };
  }

  // Rendered, not just logged: the device this most needs to run on is a phone,
  // where opening a console is not realistic.
  function _report(results, failed) {
    document.getElementById('selftest-report')?.remove();
    const box = document.createElement('div');
    box.id = 'selftest-report';
    box.setAttribute('style', [
      'position:fixed', 'inset:0', 'z-index:2147483647', 'overflow:auto',
      'background:#0f1117', 'color:#e0e0ff', 'padding:16px',
      // auth-gate.js hides body until sign-in resolves; opt back in explicitly
      // so selftest is readable signed-out too, exactly as #auth-gate does.
      'visibility:visible',
      'font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace',
    ].join(';'));

    const head = document.createElement('div');
    head.setAttribute('style', 'display:flex;align-items:center;gap:12px;margin-bottom:14px');
    const title = document.createElement('strong');
    title.textContent = `SelfTest — ${results.length - failed.length}/${results.length} passed`;
    title.style.color = failed.length ? '#ff8c8c' : '#6fe0a0';
    title.style.fontSize = '15px';
    const close = document.createElement('button');
    close.textContent = 'Close';
    close.setAttribute('style',
      'margin-left:auto;background:#334155;color:#fff;border:none;padding:6px 14px;border-radius:8px;cursor:pointer');
    close.onclick = () => box.remove();
    head.append(title, close);
    box.append(head);

    results.forEach(r => {
      const line = document.createElement('div');
      line.style.marginBottom = '6px';
      const tag = document.createElement('span');
      tag.textContent = r.pass ? 'PASS  ' : 'FAIL  ';
      tag.style.color = r.pass ? '#6fe0a0' : '#ff8c8c';
      line.append(tag, document.createTextNode(r.name));
      if (!r.pass) {
        const pre = document.createElement('pre');
        pre.textContent = r.err;                       // textContent: a failure message can quote markup
        pre.setAttribute('style',
          'margin:4px 0 10px 48px;white-space:pre-wrap;color:#ffb4b4;background:#1a1a2e;padding:8px;border-radius:6px');
        line.append(pre);
      }
      box.append(line);
    });

    document.body.appendChild(box);
  }

  function requested() {
    try { return new URLSearchParams(location.search).get('debug') === 'selftest'; }
    catch { return false; }
  }

  return { test, run, requested, ok, eq, has, lacks, withWorld };
})();

window.SelfTest = SelfTest;
