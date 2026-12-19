/**
 * Nuevo (rama folio-ideas): split one Markdown document into groups and items.
 *
 * The first half of "import a Word file as entities": the Word converter
 * produces one long Markdown text, and this decides which part of it becomes
 * which group and which item. Pure - no State, no DOM, no saving - so the import
 * preview can re-run it every time the reader changes a level, and the
 * self-test can pin it down.
 *
 *   splitMarkdownTree(md, { groupLevel: 2, itemLevel: 3 })
 *   → { preamble, groups: [{ name, intro, items: [{ name, content }] }] }
 *
 * The rule is deliberately the simplest one that can be explained in a sentence:
 * ONLY the two chosen heading levels cut the text. Every other heading - a
 * `#` document title above the groups, a `####` subsection inside a character -
 * is just text of whatever block it falls in.
 *
 *  - A groupLevel heading opens a group; its text up to the first item is the
 *    group's intro.
 *  - An itemLevel heading opens an item in the current group; everything down
 *    to the next cut is its content, deeper headings included.
 *  - Text before the first cut is the preamble. Where it goes is the caller's
 *    call (the preview asks), so it is returned, never dropped.
 *  - An item before any group heading - or every item, with groupLevel 0
 *    ("no group headings") - lands in a group with name '', which the caller
 *    must route to a real group.
 *
 * Headings are found with marked's lexer, not a regex, so a `## ` line inside a
 * code fence is code, and setext headings (Title / ====) count like `#` ones.
 */

// The plain text of a heading: "**Aria** the *Bold*" → "Aria the Bold".
// A ref keeps its display half, which is what the reader sees.
function _importPlain(tokens) {
  return (tokens || []).map(t =>
    t.type === 'ppRef' ? t.display
    : t.tokens         ? _importPlain(t.tokens)
    : (t.text ?? '')
  ).join('');
}

function splitMarkdownTree(md, opts = {}) {
  const groupLevel = opts.groupLevel ?? 2;
  const itemLevel  = opts.itemLevel  ?? 3;
  if (!(itemLevel >= 1 && itemLevel <= 6)) throw new Error('itemLevel must be 1-6');
  if (!(groupLevel >= 0 && groupLevel <= 6)) throw new Error('groupLevel must be 0-6');
  if (groupLevel && itemLevel <= groupLevel) throw new Error('itemLevel must be deeper than groupLevel');

  _ensureMarked();   // lex with the same extensions renderMarkdown uses
  const tokens = marked.lexer(String(md ?? '').replace(/\r\n|\r/g, '\n'));

  const out = { preamble: '', groups: [] };
  let preamble = '';
  let group = null;        // the group being filled
  let item  = null;        // the item being filled, or null while in the intro
  let intro = '';

  const closeItem = () => {
    if (item) { item.content = item.content.trim(); group.items.push(item); }
    item = null;
  };
  const closeGroup = () => {
    closeItem();
    if (group) { group.intro = intro.trim(); out.groups.push(group); }
    group = null; intro = '';
  };
  const openGroup = name => { closeGroup(); group = { name, intro: '', items: [] }; };

  for (const t of tokens) {
    if (t.type === 'heading' && groupLevel && t.depth === groupLevel) {
      openGroup(_importPlain(t.tokens).trim());
      continue;
    }
    if (t.type === 'heading' && t.depth === itemLevel) {
      if (!group) openGroup('');            // an item with no group above it
      closeItem();
      item = { name: _importPlain(t.tokens).trim(), content: '' };
      continue;
    }
    if (item)       item.content += t.raw;
    else if (group) intro += t.raw;
    else            preamble += t.raw;
  }
  closeGroup();

  out.preamble = preamble.trim();
  return out;
}

// Which heading levels a document actually uses, with how many of each:
// { 1: 1, 2: 4, 3: 12 }. The preview uses it to suggest levels and to say
// "## (4 headings)" next to each choice.
function markdownHeadingCounts(md) {
  _ensureMarked();
  const counts = {};
  marked.lexer(String(md ?? '').replace(/\r\n|\r/g, '\n')).forEach(t => {
    if (t.type === 'heading') counts[t.depth] = (counts[t.depth] || 0) + 1;
  });
  return counts;
}

/* ── Suggesting levels ─────────────────────────────────────────────
   A first guess for the preview, from markdownHeadingCounts(). A lone `#` is
   taken as the document's title, not as a group: that is how both Word files
   and our own Markdown export start. Then the two shallowest levels left are
   group and item; with only one level left, those headings are the items and
   there are no group headings. */
function suggestImportLevels(counts) {
  let levels = Object.keys(counts || {}).map(Number).filter(n => counts[n] > 0).sort((a, b) => a - b);
  if (levels[0] === 1 && counts[1] === 1 && levels.length > 1) levels = levels.slice(1);
  if (levels.length >= 2) return { groupLevel: levels[0], itemLevel: levels[1] };
  if (levels.length === 1) return { groupLevel: 0, itemLevel: levels[0] };
  return { groupLevel: 0, itemLevel: 1 };
}

/* ── Adding a split document to a world ────────────────────────────
   Adds, never replaces: nothing that is already in the world is removed or
   rewritten, except that the preamble may be APPENDED to Home when asked.

     mergeImportTree(data, tree, { unnamedGroup: 'Imported', preambleToHome: false })
     → { created: [slugs], extended: [slugs], items: n }

   - A group whose name matches an existing list or graph group (same name,
     ignoring case, or same slug) receives the items there. A matching text or
     menu group can't hold items, so a new group is made beside it.
   - New groups are `list`, with a slug no other group has (name-2, name-3...).
     The intro only fills an EMPTY intro; it never overwrites one.
   - Items get a fresh id and updatedAt; in a graph group, an empty parents list.
   - The unnamed group (items with no group heading above them) uses
     opts.unnamedGroup as its name, and merges like any other.

   `data` is mutated in place - it is State.data, the same object the world row
   saves - and nothing is saved here: the caller saves once, after. */
function mergeImportTree(data, tree, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const result = { created: [], extended: [], items: 0 };
  data.groups = data.groups || [];

  const holdsItems = g => g.type === 'list' || g.type === 'graph';
  const uniqueSlug = name => {
    const base = slugify(name) || 'imported';
    let slug = base, n = 2;
    while (data.groups.some(g => g.slug === slug)) slug = base + '-' + n++;
    return slug;
  };
  const uniqueId = group => {
    let id;
    do { id = generateId(); } while ((group.items || []).some(it => it.id === id));
    return id;
  };

  (tree.groups || []).forEach(tg => {
    if (!tg.items.length && !tg.intro) return;           // nothing to add
    const name = tg.name || opts.unnamedGroup || 'Imported';
    const key = name.toLowerCase();
    let group = data.groups.find(g => holdsItems(g) &&
      ((g.name || '').toLowerCase() === key || g.slug === slugify(name)));

    if (group) {
      if (!result.extended.includes(group.slug)) result.extended.push(group.slug);
    } else {
      group = { name, slug: uniqueSlug(name), type: 'list', items: [] };
      data.groups.push(group);
      result.created.push(group.slug);
    }
    if (tg.intro && !(group.intro || '').trim()) group.intro = tg.intro;

    group.items = group.items || [];
    tg.items.forEach(ti => {
      const item = { id: uniqueId(group), name: ti.name || 'Untitled', content: ti.content, updatedAt: now };
      if (group.type === 'graph') item.parents = [];
      group.items.push(item);
      result.items++;
    });
  });

  if (opts.preambleToHome && tree.preamble) {
    data.home = data.home || { content: '' };
    const cur = (data.home.content || '').trimEnd();
    data.home.content = (cur ? cur + '\n\n' : '') + tree.preamble;
    data.home.updatedAt = now;
  }
  return result;
}

/* ── Leaving embedded images out ───────────────────────────────────
   Word files, and Folio's .md made from them, carry their pictures INSIDE the
   text as data: URLs. In PlotPot that text lands in the world's JSON, which is
   written whole on every save and read whole by every visitor - three photos
   made a 2 KB world 1.8 MB. So an import keeps only images that point
   somewhere (https://…) and swaps each embedded one for a visible marker, to
   be replaced later with a link:

     ![Map|420](data:image/png;base64,…)   →   [image omitted: Map]

   Covers Markdown images and raw <img> tags. Not code-fence aware: a data: URL
   is not something anyone writes in a code sample by hand. */
function stripEmbeddedImages(md) {
  let count = 0, bytes = 0;
  const marker = alt => '[image omitted' + (alt ? ': ' + alt : '') + ']';
  const take = (m, alt) => { count++; bytes += m.length; return marker(String(alt || '').trim()); };

  let out = String(md ?? '')
    // ![alt](data:…) and ![alt](<data:…> "title"); the |size suffix is dropped from the alt.
    .replace(/!\[([^\]]*)\]\(\s*<?data:[^)\s>]*>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g,
      (m, alt) => take(m, imgSizeFromAlt(alt).alt))
    // <img … src="data:…" …>
    .replace(/<img\b[^>]*\bsrc\s*=\s*["']data:[^"']*["'][^>]*>/gi,
      m => take(m, (/\balt\s*=\s*["']([^"']*)["']/i.exec(m) || [])[1]));
  return { md: out, count, bytes };
}
