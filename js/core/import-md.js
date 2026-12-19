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
