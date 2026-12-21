/**
 * Nuevo (rama folio-ideas): the Book view — a group's items read as pages.
 *
 * The third way to show the same data, beside Cards and Expanded (items.js).
 * Nothing here is stored: the book is assembled from the group every time it
 * is shown, which is the whole idea — the world stays a set of small pieces,
 * and the book is one way of looking at them.
 *
 * Two halves, kept apart so the first can be tested without a page:
 *   bookMarkdown / splitBookPages  pure: group → one markdown text → pages.
 *   groupBookEl                    DOM: pages → sheets on screen.
 *
 * Page and column breaks are the hidden commands of js/core/markdown.js
 * (`\page`, `\column`): hidden in every other view, acted on here.
 */

/* ── Pure: assemble and cut ────────────────────────────────────── */

// The group as one markdown text, in the order the caller gives: group name as
// the title, the intro, then every item as a section with its name as heading.
function bookMarkdown(group, entries) {
  const parts = ['# ' + _bookHeadingText(group.name || 'Untitled')];
  if (group.intro && group.intro.trim()) parts.push(group.intro.trim());
  entries.forEach(({ item }) => {
    parts.push('## ' + _bookHeadingText(item.name || 'Untitled'));
    if (item.content && item.content.trim()) parts.push(item.content.trim());
  });
  return parts.join('\n\n') + '\n';
}

// A heading is one line: a name with a line break would end it early.
function _bookHeadingText(s) {
  return String(s).replace(/\s*\n\s*/g, ' ').trim();
}

// Cut a markdown text into pages at every top-level `\page`. Uses the lexer,
// so a `\page` inside a code fence is not a cut. A page with nothing on it
// (two `\page` in a row, one at the very start) is dropped. Always at least
// one page, so an empty group still shows a sheet.
function splitBookPages(md) {
  _ensureMarked();
  const pages = [];
  let cur = '';
  marked.lexer(String(md || '').replace(/\r\n?/g, '\n')).forEach(t => {
    if (t.type === 'ppCommand' && t.name === 'page') { pages.push(cur); cur = ''; return; }
    cur += t.raw;
  });
  pages.push(cur);
  const kept = pages.map(p => p.trim()).filter(Boolean);
  return kept.length ? kept : [''];
}

/* ── DOM: the sheets ───────────────────────────────────────────── */

// Every sheet has the same fixed size (CSS .book-page, Letter like Folio).
const BOOK_PAGE_W = 816;

function groupBookEl(group, entries) {
  const view = UI.make('div').class('book-view').getElement();

  if (State.editMode)
    view.appendChild(UI.make('p').class('book-note')
      .text('The book is read-only. Switch to Cards or Expanded to edit.').getElement());

  const sheetsBox = document.createElement('div');
  sheetsBox.className = 'book-sheets';
  view.appendChild(sheetsBox);

  const pages = splitBookPages(bookMarkdown(group, entries));
  // The footer text is the group's name for now; making it editable comes later.
  _bookFill(sheetsBox, pages, { footer: group.name || '' });

  if (!entries.length && !State.editMode)
    view.appendChild(UI.make('p').class('book-note').text('Nothing here yet.').getElement());

  _bookFitWidth(view);
  return view;
}

// Lay the pages out into sheets. An image whose size is not known yet would
// be measured as nothing and later push the text off its sheet, so when one
// finishes loading the whole book is laid out again (the browser has it
// cached by then, so the second pass measures it right and adds no listener).
function _bookFill(box, pages, opts) {
  box.replaceChildren(..._bookSheets(pages, opts));
  let again = null;
  box.querySelectorAll('img').forEach(img => {
    if (img.complete) return;
    img.addEventListener('load', () => {
      clearTimeout(again);
      again = setTimeout(() => { if (box.isConnected) _bookFill(box, pages, opts); }, 50);
    }, { once: true });
  });
}

// Pages (markdown, already cut at `\page`) → fixed-size sheets. Blocks go in
// one at a time; when one makes the sheet overflow, it moves whole to a new
// sheet — a paragraph is never split. A heading left last on a sheet goes
// along with the block it introduces. A single block bigger than a whole sheet
// stays where it is and the sheet is marked, since there's nowhere to put it.
// Measured off-screen, because sizes only exist for elements in the document.
//   opts.footer  text for every sheet's footer, beside the page number.
function _bookSheets(pages, opts) {
  const host = document.createElement('div');
  host.className = 'book-measure';
  document.body.appendChild(host);

  const sheets = [];
  const newSheet = () => {
    const sheet = document.createElement('section');
    sheet.className = 'book-page';
    const text = document.createElement('div');
    // 'mark' (below): `\column` arrives as an empty element CSS turns into a column break.
    text.className = 'preview-only book-text';
    sheet.appendChild(text);
    host.appendChild(sheet);
    sheets.push(sheet);
    return text;
  };
  const overflows = text => text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1;

  try {
    pages.forEach(md => {
      const tmp = document.createElement('div');
      tmp.innerHTML = renderMarkdown(md, { commands: 'mark' });
      bindRefLinks(tmp);
      let text = newSheet();
      [...tmp.children].forEach(block => {
        text.appendChild(block);
        if (!overflows(text)) return;
        if (text.children.length === 1) { text.parentNode.classList.add('book-page--over'); return; }
        const carry = [block];
        const prev = block.previousElementSibling;
        if (prev && /^H[1-6]$/.test(prev.tagName) && text.children.length > 2) carry.unshift(prev);
        carry.forEach(b => b.remove());
        text = newSheet();
        carry.forEach(b => text.appendChild(b));
        if (overflows(text)) text.parentNode.classList.add('book-page--over');
      });
    });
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
function _bookFitWidth(view) {
  const fit = () => {
    const w = view.clientWidth;
    if (!w) return;
    view.style.setProperty('--book-zoom', Math.min(1, w / BOOK_PAGE_W).toFixed(4));
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(view);
}
