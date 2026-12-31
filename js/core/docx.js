/**
 * Nuevo (rama folio-ideas): Word (.docx) in and out, brought over from Folio.
 *
 * A .docx is a ZIP of XML files (Office Open XML). PlotPot keeps Markdown,
 * which knows the structure of a text but not its look, so both directions
 * lose things — the lists below are shown before either one runs.
 *
 *   Import  .docx → HTML (mammoth) → Markdown (turndown), then the same
 *           preview as Import Markdown: nothing is added until Create.
 *   Export  the world's Markdown (exportMarkdown) → .docx (docx), with
 *           the book's letter and heading colour.
 *
 * The libraries are in lib/vendor and are loaded the first time they are
 * used, so the page doesn't carry them for nothing.
 */

const DOCX_VENDOR = {
  mammoth:  'lib/vendor/mammoth.browser.min.js',
  turndown: 'lib/vendor/turndown.js',
  gfm:      'lib/vendor/turndown-plugin-gfm.js',
  jszip:    'lib/vendor/jszip.min.js',
  docx:     'lib/vendor/docx.umd.js',
};

// What the world loses on its way out to Word (shown in the warning).
const DOCX_EXPORT_LOSES = [
  'The book look: Word gets a similar letter and heading colour, not the parchment',
  'Pictures stay on the web: each one becomes a link, not a picture in the file',
  'Transparent and Mirror on pictures',
  'Stat blocks, notes and warnings all become the same tinted box',
  'Columns (\\columns2, \\columns3, \\column): Word gets one column; \\page does become a new page',
  'References (#name#) become plain text',
  'Groups, items, parents and order become plain headings: importing the file back adds new items, it doesn\'t update these',
];

// What a Word file loses on its way in (shown in the warning).
const DOCX_IMPORT_LOSES = [
  'Fonts, sizes, colours, highlighting, underline and alignment',
  'Headers, footers, comments, tracked changes, text boxes and shapes',
  'Merged table cells: tables come in as simple tables',
  'Pictures inside the file (left out to keep the world light; you can add them back by web address)',
  'Page layout: only page and column breaks are kept, as \\page and \\column',
];

const _vendorLoading = {};
function loadVendor(key) {
  return _vendorLoading[key] ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = DOCX_VENDOR[key];
    s.onload = ok;
    s.onerror = () => { delete _vendorLoading[key]; no(new Error('could not load ' + DOCX_VENDOR[key])); };
    document.head.appendChild(s);
  });
}

/* ── Import ──────────────────────────────────────────────────────── */

// mammoth drops Word's page and column breaks, so before converting they are
// swapped for marker words it keeps: explicit breaks, "page break before",
// section breaks, and the breaks Word saved where it paginated.
const _DOCX_PG = 'PLOTPOTPGBRK', _DOCX_COL = 'PLOTPOTCOLBRK';

async function _docxMarkBreaks(buf) {
  await loadVendor('jszip');
  const z = await JSZip.loadAsync(buf), f = z.file('word/document.xml');
  if (!f) return buf;
  const t = m => '<w:t>' + m + '</w:t>', run = m => '<w:r>' + t(m) + '</w:r>', off = /w:val="(0|false|off)"/;
  let x = await f.async('string');
  x = x.replace(/<w:br\b[^>]*\bw:type="page"[^>]*\/>/g, t(_DOCX_PG))
       .replace(/<w:br\b[^>]*\bw:type="column"[^>]*\/>/g, t(_DOCX_COL))
       .replace(/<w:lastRenderedPageBreak\s*\/>/g, t(_DOCX_PG))
       .replace(/<w:pPr>([\s\S]*?)<\/w:pPr>([\s\S]*?)<\/w:p>/g, (m, pp, rest) => {
         const before = /<w:pageBreakBefore\b[^>]*\/>/.exec(pp), sect = /<w:sectPr\b[\s\S]*?<\/w:sectPr>/.exec(pp);
         const pb = before && !off.test(before[0]), sb = sect && !/<w:type\s+w:val="continuous"/.test(sect[0]);
         return '<w:pPr>' + pp + '</w:pPr>' + (pb ? run(_DOCX_PG) : '') + rest + (sb ? run(_DOCX_PG) : '') + '</w:p>';
       });
  z.file('word/document.xml', x);
  return z.generateAsync({ type: 'arraybuffer' });
}

// The markers → `\page` / `\column` on lines of their own. A marker at the
// start of a block breaks before it; in the middle of a plain paragraph it
// cuts the paragraph there (like Word); in a heading, list item, quote or
// table it goes after. No break at the very start or end, none repeated (a
// page wins over a column). Pure, for the test.
function docxPlaceBreaks(md) {
  const MK = new RegExp('(' + _DOCX_PG + '|' + _DOCX_COL + ')'), out = [], brk = k => out.push('', k, '');
  let inTable = false, later = [];
  const flush = () => { later.forEach(brk); later = []; };
  for (const l of String(md || '').split('\n')) {
    const isTable = /^\s*\|/.test(l);
    if (inTable && !isTable) { inTable = false; flush(); }
    if (isTable) inTable = true;
    if (!MK.test(l)) { out.push(l); continue; }
    const prefix = /^\s*([#>*+-]|\d+[.)])/.test(l) && !isTable;
    let cur = '', cut = false;
    for (const p of l.split(MK)) {
      if (p !== _DOCX_PG && p !== _DOCX_COL) { cur += p; continue; }
      const k = p === _DOCX_PG ? '\\page' : '\\column';
      const empty = !cur.replace(/^\s*(#+|>|[*+-]|\d+[.)])?\s*/, '').replace(/[*_\s]/g, '');
      if (isTable) { later.push(k); continue; }
      if (empty) { brk(k); continue; }
      if (!prefix && (cur.match(/\*/g) || []).length % 2 === 0) { out.push(cur.trimEnd()); brk(k); cur = ''; cut = true; continue; }
      later.push(k);
    }
    // What is left of the line once its breaks are out. A heading or list
    // marker with nothing after it (`## `) would be an empty heading — an
    // item with no name — so it is dropped.
    if (!/^\s*(#{1,6}|>|[*+-]|\d+[.)])?[\s*_]*$/.test(cur)) out.push(cut ? cur.replace(/^\s+/, '') : cur);
    if (!inTable) flush();
  }
  flush();
  let s = out.join('\n').replace(/^[ \t]+$/gm, '');
  s = s.replace(/(?:^(?:\\page|\\column)\n(?:\n)*)+/gm, m => (/\\page/.test(m) ? '\\page' : '\\column') + '\n\n');
  s = s.replace(/^\s*(?:\\page|\\column)\s*\n/, '').replace(/\n\s*(?:\\page|\\column)\s*$/, '\n');
  return s.replace(/\n{3,}/g, '\n\n');
}

// A .docx (ArrayBuffer) → Markdown. Pictures come out as data: images, which
// the import preview leaves out and counts (stripEmbeddedImages).
async function docxToMarkdown(buf) {
  await Promise.all([loadVendor('mammoth'), loadVendor('turndown')]);
  await loadVendor('gfm');
  try { buf = await _docxMarkBreaks(buf); } catch (e) { console.warn('Word breaks:', e); }
  const r = await mammoth.convertToHtml({ arrayBuffer: buf });
  const d = new DOMParser().parseFromString(r.value, 'text/html');

  // A picture is never a heading: if Word left it in a heading (or inside a
  // paragraph of text) it goes to a paragraph of its own, before the text if
  // it was before it, after if not.
  const MARKS = new RegExp(_DOCX_PG + '|' + _DOCX_COL, 'g');
  d.querySelectorAll('body>h1,body>h2,body>h3,body>h4,body>h5,body>h6,body>p').forEach(h => {
    const imgs = [...h.querySelectorAll('img')];
    if (imgs.length && !(h.nodeName === 'P' && !h.textContent.trim())) {
      const pre = d.createElement('p'), post = d.createElement('p');
      imgs.forEach(im => {
        const rg = d.createRange(); rg.setStart(h, 0); rg.setEndBefore(im);
        (rg.toString().trim() ? post : pre).append(im);
      });
      if (pre.childNodes.length) h.before(pre);
      if (post.childNodes.length) h.after(post);
    }
    // A heading with no words — Word's empty lines in a heading style, or one
    // holding only a page break — would become an item with no name. Its
    // breaks stay as a paragraph of their own; the heading goes.
    if (/^H\d$/.test(h.nodeName) && !h.textContent.replace(MARKS, '').trim()) {
      const marks = h.textContent.match(MARKS);
      if (marks) { const p = d.createElement('p'); p.textContent = marks.join(''); h.replaceWith(p); }
      else h.remove();
    }
  });

  // Tables: a one-cell table is how Word documents usually draw a note box,
  // so it becomes a quote (the book shows quotes as note boxes). Any other
  // table is rebuilt as a plain grid of text, which Markdown can hold.
  [...d.querySelectorAll('table')].reverse().forEach(t => {
    const rows = [...t.querySelectorAll('tr')].filter(r => r.closest('table') === t);
    const cells = r => [...r.children].filter(c => /^T[DH]$/.test(c.nodeName));
    if (rows.length === 1 && cells(rows[0]).length === 1) {
      const q = d.createElement('blockquote');
      q.innerHTML = cells(rows[0])[0].innerHTML;
      t.replaceWith(q);
      return;
    }
    const n = d.createElement('table'), th = d.createElement('thead'), tb = d.createElement('tbody');
    rows.forEach((r, i) => {
      const tr = d.createElement('tr');
      cells(r).forEach(c => {
        const x = d.createElement(i ? 'td' : 'th');
        x.textContent = c.textContent.replace(/\s+/g, ' ').trim();
        tr.append(x);
      });
      (i ? tb : th).append(tr);
    });
    n.append(th, tb);
    t.replaceWith(n);
  });

  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*', codeBlockStyle: 'fenced' });
  td.use(turndownPluginGfm.gfm);
  const md = td.turndown(d.body).replace(/\n{3,}/g, '\n\n');
  return docxPlaceBreaks(md).trimEnd() + '\n';
}

/* ── Export ──────────────────────────────────────────────────────── */

// The book's look, as near as Word gets: its serif letter, dark-red small-caps
// headings, quotes as tinted note boxes (css/components.css, .book-page).
const _DOCX_LOOK = { font: 'Book Antiqua', text: '1F1A14', head: '58180D', box: 'E7DCBC', rule: '9C8352', link: '7A2A12' };

// Letter page, 1-inch margins, in twentieths of a point (what Word counts in):
// 12240 wide − 2 × 1440 = 9360 for the text.
const _DOCX_PAGE_W = 12240, _DOCX_MARGIN = 1440, _DOCX_TEXT_W = _DOCX_PAGE_W - 2 * _DOCX_MARGIN;

const _unentity = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };

// Markdown → a .docx Blob. `title` goes in the file's properties.
async function markdownToDocxBlob(md, title) {
  await loadVendor('docx');
  _ensureMarked();                 // so references and hidden commands tokenise
  const D = window.docx, L = _DOCX_LOOK;
  let listId = 0;

  // Inline tokens → runs. f carries bold/italics/... down nested tokens.
  function runs(toks, f = {}) {
    const out = [];
    for (const t of toks || []) {
      if (t.type === 'strong') out.push(...runs(t.tokens, { ...f, bold: true }));
      else if (t.type === 'em') out.push(...runs(t.tokens, { ...f, italics: true }));
      else if (t.type === 'del') out.push(...runs(t.tokens, { ...f, strike: true }));
      else if (t.type === 'codespan') out.push(new D.TextRun({ ...f, text: _unentity(t.text), font: 'Courier New' }));
      else if (t.type === 'br') out.push(new D.TextRun({ ...f, text: '', break: 1 }));
      else if (t.type === 'ppRef') out.push(new D.TextRun({ ...f, text: t.display }));
      else if (t.type === 'link' && /^https?:/i.test(t.href))
        out.push(new D.ExternalHyperlink({ link: t.href, children: runs(t.tokens, { ...f, color: L.link, underline: {} }) }));
      else if (t.type === 'image') {
        // Pictures stay on the web: a link to it, named by its description.
        const alt = imgSizeFromAlt(t.text).alt.trim();
        const label = '[Picture' + (alt ? ': ' + alt : '') + ']';
        out.push(/^https?:/i.test(t.href)
          ? new D.ExternalHyperlink({ link: t.href, children: [new D.TextRun({ ...f, text: label, color: L.link, underline: {} })] })
          : new D.TextRun({ ...f, text: label }));
      }
      else if (t.tokens) out.push(...runs(t.tokens, f));
      else if (t.type !== 'html') out.push(new D.TextRun({ ...f, text: _unentity(t.text ?? t.raw ?? '') }));
    }
    return out;
  }
  function list(t, lvl, out) {
    const id = ++listId;
    t.items.forEach(it => {
      let first = true;
      for (const c of it.tokens) {
        if (c.type === 'list') { list(c, lvl + 1, out); continue; }
        if (c.type !== 'text' && c.type !== 'paragraph') { out.push(...blocks([c])); continue; }
        const ch = runs(c.tokens || [{ type: 'text', text: c.text }]);
        out.push(new D.Paragraph(!first ? { children: ch, indent: { left: 720 * (lvl + 1) } }
          : t.ordered ? { children: ch, numbering: { reference: 'num', level: Math.min(lvl, 5), instance: id } }
          : { children: ch, bullet: { level: Math.min(lvl, 5) } }));
        first = false;
      }
    });
  }
  // A table spans the text width, its columns shared evenly, and is set to
  // AutoFit so Word then widens the columns that need it. The widths have to
  // be written out: "100% wide" alone lets Google Docs and LibreOffice squeeze
  // every column down to one letter.
  function table(t) {
    const n = Math.max(1, t.header.length), w = Math.floor(_DOCX_TEXT_W / n);
    const rows = [t.header, ...t.rows].map((r, ri) => new D.TableRow({ tableHeader: ri === 0, children: r.map(c =>
      new D.TableCell({ width: { size: w, type: D.WidthType.DXA },
        shading: ri % 2 ? { fill: L.box, type: D.ShadingType.CLEAR, color: 'auto' } : undefined,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: [new D.Paragraph({ children: runs(c.tokens, ri ? {} : { bold: true, color: L.head }) })] })) }));
    return new D.Table({ rows, width: { size: _DOCX_TEXT_W, type: D.WidthType.DXA },
      columnWidths: Array(n).fill(w), layout: D.TableLayoutType.AUTOFIT });
  }
  // A quote is the book's note box: a one-cell table, tinted, ruled above and below.
  function noteBox(t) {
    const bd = { style: D.BorderStyle.SINGLE, size: 18, color: L.rule }, no = { style: D.BorderStyle.NONE, size: 0, color: 'auto' };
    const inner = blocks(t.tokens);
    return new D.Table({ width: { size: _DOCX_TEXT_W, type: D.WidthType.DXA }, columnWidths: [_DOCX_TEXT_W],
      rows: [new D.TableRow({ children: [
      new D.TableCell({ width: { size: _DOCX_TEXT_W, type: D.WidthType.DXA },
        shading: { fill: L.box, type: D.ShadingType.CLEAR, color: 'auto' },
        margins: { top: 120, bottom: 120, left: 160, right: 160 },
        borders: { top: bd, bottom: bd, left: no, right: no },
        children: inner.length ? inner : [new D.Paragraph('')] })] })] });
  }
  function blocks(toks) {
    const out = [];
    for (const t of toks) {
      if (t.type === 'heading') out.push(new D.Paragraph({ heading: D.HeadingLevel['HEADING_' + t.depth], children: runs(t.tokens) }));
      else if (t.type === 'paragraph' || t.type === 'text') out.push(new D.Paragraph({ children: runs(t.tokens || [{ type: 'text', text: t.text }]) }));
      else if (t.type === 'list') list(t, 0, out);
      else if (t.type === 'blockquote') out.push(noteBox(t), new D.Paragraph(''));
      // Nuevo (rama fichas-monstruo): any box is a note box; a plain `{{wide` just its content.
      else if (t.type === 'ppBox' && t.plain) out.push(...blocks(t.tokens));
      else if (t.type === 'ppBox') out.push(noteBox({ tokens: [
        ...(t.title ? [{ type: 'paragraph', tokens: [{ type: 'strong', tokens: t.titleTokens }] }] : []), ...t.tokens] }), new D.Paragraph(''));
      else if (t.type === 'ppDefs') t.rows.forEach(r => out.push(new D.Paragraph({ children: [...runs(r.term), new D.TextRun(' '), ...runs(r.def)] })));
      else if (t.type === 'table') out.push(table(t), new D.Paragraph(''));
      else if (t.type === 'hr') out.push(new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 12, color: L.rule, space: 1 } } }));
      else if (t.type === 'code') t.text.split('\n').forEach(l => out.push(new D.Paragraph({ children: [new D.TextRun({ text: l, font: 'Courier New', size: 18 })] })));
      else if (t.type === 'ppCommand' && t.name === 'page') out.push(new D.Paragraph({ children: [new D.PageBreak()] }));
      // \column and \columnsN: Word gets one column, so nothing to do.
    }
    return out;
  }

  const H = (size, extra = {}) => ({ run: { font: L.font, size, bold: true, smallCaps: true, color: L.head, ...extra },
                                     paragraph: { spacing: { before: 240, after: 120 }, keepNext: true } });
  const doc = new D.Document({
    creator: 'PlotPot', title: title || 'PlotPot',
    styles: { default: {
      document: { run: { font: L.font, size: 22, color: L.text }, paragraph: { spacing: { after: 120, line: 276 } } },
      heading1: H(46), heading2: H(32), heading3: H(26), heading4: H(22), heading5: H(22), heading6: H(22, { italics: true }),
    } },
    numbering: { config: [{ reference: 'num', levels: [0, 1, 2, 3, 4, 5].map(l => ({ level: l, format: D.LevelFormat.DECIMAL,
      text: `%${l + 1}.`, alignment: D.AlignmentType.START, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) }] },
    sections: [{ properties: { page: { size: { width: _DOCX_PAGE_W, height: 15840 },
      margin: { top: _DOCX_MARGIN, bottom: _DOCX_MARGIN, left: _DOCX_MARGIN, right: _DOCX_MARGIN } } },
      children: blocks(marked.lexer(String(md || ''))) }],
  });
  return D.Packer.toBlob(doc);
}
