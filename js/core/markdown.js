/**
 * Markdown rendering, plus PlotPot's `#display:key#` cross-references.
 *
 * Refs are a real marked inline extension rather than a regex pre-pass over the
 * source string, and that ordering is the whole point: block markers are
 * tokenised first, so a heading can never be swallowed — `# Heading #` used to
 * render as a link instead of a heading — and inline extensions don't run
 * inside code spans or fences, so a `# comment #` in a code block stays code.
 */

function _escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ── Image sizing: `![alt|400](url)` ───────────────────────────────
   Markdown has no way to spell "this wide". The pipe suffix is Obsidian's
   spelling and it is the one that survives marked untouched: the size rides in
   the ALT text, so the URL half is never touched and the image still tokenises
   as a plain image — only the renderer below has to know. (The other common
   spelling, `![a](url =400x)`, does not parse in marked v15 at all: it breaks
   the image outright and leaves the literal text on the page.)

   Elsewhere — GitHub, an editor that doesn't know us — a sized image still
   renders; the size just shows up as part of the alt text. That is the price of
   keeping it in the document instead of in a sidecar the export would drop. */

// "Aria|400" → { alt:'Aria', w:400, h:0 }.  A pipe that isn't followed by a
// size is just part of the alt: "a|b" stays "a|b", and "a|b|400" is "a|b" at
// 400px, because the lazy head only gives up as much as the size needs.
function imgSizeFromAlt(alt) {
  const m = /^([\s\S]*?)\s*\|\s*(\d{1,5})(?:\s*[x×]\s*(\d{1,5}))?\s*$/.exec(alt || '');
  return m ? { alt: m[1], w: +m[2], h: m[3] ? +m[3] : 0 }
           : { alt: alt || '', w: 0, h: 0 };
}

// The inverse. w = 0 removes the suffix entirely, which is how "Auto" is
// spelled: no size in the source at all, so the CSS max-width rule takes over.
function imgAltWithSize(alt, w, h) {
  const base = String(alt ?? '');
  if (!w) return base;
  return base + '|' + Math.round(w) + (h ? 'x' + Math.round(h) : '');
}

// Nuevo (rama folio-ideas): style words in an image's title, like Folio's
// `![](map.png "fundir")`. They are pulled out of the title (so they never show
// as a tooltip) and become classes `pp-img-<style>`; what the class does is up
// to the stylesheet (transparent only in the book, mirror everywhere). Word → style; Folio's
// Spanish word is read too, but PlotPot writes the English one. `mirror`
// flips the picture left to right, wherever it is shown.
const IMG_STYLE_WORDS = { transparent: 'transparent', fundir: 'transparent', mirror: 'mirror' };

// "transparent Old map" → { styles: ['transparent'], rest: 'Old map' }.
function imgTitleStyles(title) {
  const styles = [], rest = [];
  String(title || '').split(/\s+/).filter(Boolean).forEach(w => {
    const s = IMG_STYLE_WORDS[w.toLowerCase()];
    if (!s) rest.push(w);
    else if (!styles.includes(s)) styles.push(s);
  });
  return { styles, rest: rest.join(' ') };
}

// The title with `style` turned on or off, every other word left as it was.
function imgTitleWith(title, style, on) {
  const words = String(title || '').split(/\s+/).filter(Boolean)
    .filter(w => IMG_STYLE_WORDS[w.toLowerCase()] !== style);
  if (on) words.push(style);
  return words.join(' ');
}

// marked's own cleanUrl is not reachable from here, and overriding the renderer
// means we stop getting it. Images can't run a `javascript:` src in any current
// browser, but a data: URL can carry markup, so only image data is let through.
function _imgSrc(href) {
  const s = String(href || '').trim();
  if (/^(javascript|vbscript|file):/i.test(s)) return '';
  if (/^data:/i.test(s) && !/^data:image\//i.test(s)) return '';
  return s;
}

/* marked v15 builds `<img … alt="${text}">` WITHOUT escaping text, so
   `![x" onerror="alert(1)](ok.png)` ships a live handler into every reader's
   page — worlds are public and rendered for strangers. Overriding the renderer
   for the size suffix is also the fix for that, so both live here.
   data-pp-src carries the href exactly as the SOURCE spells it: md-live.js
   matches the clicked <img> back to its `![…](…)` span with it, and the two
   must agree even when the URL needs escaping to survive the attribute. */
const _IMG_EXT = {
  renderer: {
    image({ href, title, text }) {
      const { alt, w, h } = imgSizeFromAlt(text);
      let out = `<img src="${_escHtml(_imgSrc(href))}" alt="${_escHtml(alt)}"`;
      const { styles, rest } = imgTitleStyles(title);   // Nuevo (rama folio-ideas)
      if (rest) out += ` title="${_escHtml(rest)}"`;
      if (styles.length) out += ` class="${styles.map(s => 'pp-img-' + s).join(' ')}"`;
      out += ` data-pp-src="${_escHtml(href)}"`;
      if (w) {
        out += ` data-pp-w="${w}"` + (h ? ` data-pp-h="${h}"` : '');
        // Inline, not an attribute: `.preview-only img` sets height:auto, and a
        // width ATTRIBUTE loses to it, so a stylesheet would silently win.
        out += ` style="width:${w}px;height:${h ? h + 'px' : 'auto'}"`;
      }
      return out + '>';
    },
  },
};

const _REF_EXT = {
  extensions: [{
    name: 'ppRef',
    level: 'inline',
    // Where the next candidate is, so marked doesn't consume past one while
    // scanning a run of plain text. undefined = "none left in this chunk".
    start(src) { const i = src.indexOf('#'); return i < 0 ? undefined : i; },
    tokenizer(src) {
      // The inner text may not begin with whitespace — that single condition is
      // what makes every ATX heading immune, since those always have `# `.
      // Lazy, so `#a# and #b#` pairs up instead of spanning both.
      const m = /^#([^#\s][^#\n]*?)#/.exec(src);
      if (!m) return;
      const colon = m[1].indexOf(':');
      return {
        type: 'ppRef',
        raw: m[0],
        display: (colon >= 0 ? m[1].slice(0, colon) : m[1]).trim(),
        key:     (colon >= 0 ? m[1].slice(colon + 1) : m[1]).trim(),
      };
    },
    renderer(t) {
      // The old pre-pass interpolated the display half into an <a> raw, so
      // `#<b>x</b>:key#` rendered as markup. Escaping is the correct behaviour.
      return `<a href="#" class="ref-link" data-ref="${slugify(t.key)}">${_escHtml(t.display)}</a>`;
    },
  }],
};

/* Nuevo (rama folio-ideas): comandos de línea que se guardan pero no se ven.
   A command is a line holding only `\name` (spaces after it allowed), the way
   Folio writes `\page`. The text keeps it — imports don't lose it and a later
   view (the book) can act on it — but reading views render nothing in its
   place. To add one, add an entry here: the key is the name after the
   backslash, the value a short description shown as a tooltip in the editor.
   A `\name` that is NOT listed stays ordinary text. */
const MD_HIDDEN_COMMANDS = {
  page:   'New page (book view)',
  column: 'New column (book view)',
  columns1: 'From here on, 1 column (book view)',
  columns2: 'From here on, 2 columns (book view)',
  columns3: 'From here on, 3 columns (book view)',
};

function _mdCmdLineRe() {
  const names = Object.keys(MD_HIDDEN_COMMANDS).join('|');
  return new RegExp('^ {0,3}\\\\(' + names + ')[ \\t]*(?:\\n|$)');
}

// Set by renderMarkdown for the length of one synchronous parse: 'show' makes
// commands visible (the editor needs to see and click them), 'mark' leaves an
// empty element a layout can act on (the book's column break), anything else
// hides them.
let _mdCmdMode = 'hide';

const _CMD_EXT = {
  extensions: [{
    name: 'ppCommand',
    level: 'block',
    // Where the next command line starts, so a command right under a line of
    // text still breaks the paragraph instead of being swallowed by it.
    start(src) {
      const names = Object.keys(MD_HIDDEN_COMMANDS).join('|');
      const m = new RegExp('(^|\\n) {0,3}\\\\(' + names + ')[ \\t]*(?=\\n|$)').exec(src);
      return m ? m.index + m[1].length : undefined;
    },
    tokenizer(src) {
      const m = _mdCmdLineRe().exec(src);
      if (!m) return;
      return { type: 'ppCommand', raw: m[0], name: m[1] };
    },
    renderer(t) {
      if (_mdCmdMode === 'mark') return `<div class="md-cmd-mark" data-cmd="${_escHtml(t.name)}"></div>\n`;
      if (_mdCmdMode !== 'show') return '';
      return `<p class="md-cmd" title="${_escHtml(MD_HIDDEN_COMMANDS[t.name] || '')}">\\${_escHtml(t.name)}</p>\n`;
    },
  }],
};

/* ── Nuevo (rama fichas-monstruo): boxes and stat blocks ───────────
   Two spellings of the same thing, so a text pasted from either works as is:

     :::ficha Ilda            Folio's: a kind, an optional title, no nesting
     …
     :::

     {{adversary              Homebrewery's: names separated by commas, one box
     ## Khepri                can hold another ({{descriptive … }})
     …
     }}

   A block extension, not a regex pre-pass: inside a code fence both stay code,
   and the body is real markdown because it is lexed as blocks. The class comes
   only from the names listed here, never from the text. A Homebrewery name not
   listed still hides its braces: its content shows as plain text.
   To add a kind: a name here, its look in components.css (.pp-box--kind), and on paper in book.css. */
const PP_BOX_KINDS = {
  nota: 'nota', note: 'nota',
  aviso: 'aviso', warning: 'aviso', warn: 'aviso',
  ficha: 'ficha', stat: 'ficha', statblock: 'ficha', monster: 'ficha', monstruo: 'ficha',
  adversary: 'adversary', adversario: 'adversary',
  environment: 'environment', entorno: 'environment',
  descriptive: 'descriptive',
};
// The kinds that are a stat block: they share the card look (.pp-card).
const PP_CARD_KINDS = ['ficha', 'adversary', 'environment'];

function ppBoxKind(name) {
  const k = String(name || '').toLowerCase();
  return Object.hasOwn(PP_BOX_KINDS, k) ? PP_BOX_KINDS[k] : '';
}

const _CURLY_OPEN = /^ {0,3}\{\{([^{}\n]*[^{}\s][^{}\n]*)$/;
const _CURLY_CLOSE = /^ {0,3}\}\}[ \t]*$/;

// The `{{names … }}` block `src` starts with → { raw, names, body }, or null
// (none there, or never closed). Counts the ones inside it, skips code fences.
function _curlyBlock(src) {
  if (!/^ {0,3}\{\{/.test(src)) return null;
  const lines = src.split('\n');
  const open = _CURLY_OPEN.exec(lines[0]);
  if (!open) return null;
  let depth = 1, fence = '';
  for (let i = 1; i < lines.length; i++) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i]);
    if (fence) { if (f && f[1].startsWith(fence)) fence = ''; continue; }
    if (f) { fence = f[1]; continue; }
    if (_CURLY_OPEN.test(lines[i])) depth++;
    else if (_CURLY_CLOSE.test(lines[i]) && --depth === 0) {
      const raw = lines.slice(0, i + 1).join('\n');
      return {
        raw: raw + /^\n*/.exec(src.slice(raw.length))[0],
        names: open[1].split(/[\s,]+/).filter(n => n && !/[:=]/.test(n)).map(n => n.toLowerCase()),
        body: lines.slice(1, i).join('\n'),
      };
    }
  }
  return null;
}

let _boxDepth = 0;     // > 0 while a box's body is being lexed (for _DEFS_EXT)

const _BOX_EXT = {
  extensions: [{
    name: 'ppBox',
    level: 'block',
    // Lets a paragraph stop where a box opens instead of swallowing the line.
    start(src) {
      const m = /(^|\n) {0,3}(:::\w|\{\{[^{}\n]+(?=\n))/.exec(src);
      return m ? m.index + m[1].length : undefined;
    },
    tokenizer(src) {
      const bodyTokens = body => {
        _boxDepth++;
        try { return this.lexer.blockTokens(body, []); } finally { _boxDepth--; }
      };
      const c = _curlyBlock(src);
      if (c) return {
        type: 'ppBox', raw: c.raw, title: '', titleTokens: [],
        kind: c.names.map(ppBoxKind).find(Boolean) || '',
        wide: c.names.includes('wide'), plain: !c.names.some(ppBoxKind),
        tokens: bodyTokens(c.body),
      };
      // Open line, optional body, then a line that is ONLY `:::`.
      const m = /^ {0,3}:::(\w+)[ \t]*([^\n]*)(?:\n([\s\S]*?))?\n {0,3}:::[ \t]*(?:\n+|$)/.exec(src);
      if (!m) return;
      const title = m[2].trim();
      return {
        type: 'ppBox', raw: m[0], title,
        titleTokens: title ? this.lexer.inlineTokens(title) : [],
        kind: ppBoxKind(m[1]), wide: false, plain: false,
        tokens: bodyTokens(m[3] || ''),
      };
    },
    renderer(t) {
      const cls = [t.plain ? 'pp-block' : 'pp-box'];
      if (t.kind) cls.push('pp-box--' + t.kind);
      if (PP_CARD_KINDS.includes(t.kind)) cls.push('pp-card');
      if (t.wide) cls.push('pp-wide');
      const head = t.title ? `<div class="pp-box-title">${this.parser.parseInline(t.titleTokens)}</div>` : '';
      return `<div class="${cls.join(' ')}">${head}${this.parser.parse(t.tokens)}</div>\n`;
    },
  }],
};

// Homebrewery's `**Armor Class** :: 15` lines and its lone `:` (a small gap),
// as its monster blocks use them. Only inside a box: elsewhere they are text.
const _DEFS_LINE = /^ {0,3}(?![|>#:]|[-*+] )([^\n]*?\S)[ \t]*::[ \t]*(\S[^\n]*)(?:\n|$)/;
const _DEFS_EXT = {
  extensions: [{
    name: 'ppDefs',
    level: 'block',
    start(src) {
      if (!_boxDepth) return undefined;
      const m = /(^|\n)(?=[^\n]*\S[ \t]*::[ \t]*\S|:+[ \t]*(?:\n|$))/.exec(src);
      return m ? m.index + m[1].length : undefined;
    },
    tokenizer(src) {
      if (!_boxDepth) return;
      const gap = /^:+[ \t]*(?:\n+|$)/.exec(src);
      if (gap) return { type: 'ppDefs', raw: gap[0], rows: [] };
      let raw = '', m;
      const rows = [];
      while ((m = _DEFS_LINE.exec(src.slice(raw.length)))) {
        raw += m[0];
        rows.push({ term: this.lexer.inlineTokens(m[1]), def: this.lexer.inlineTokens(m[2].trimEnd()) });
      }
      if (rows.length) return { type: 'ppDefs', raw, rows };
    },
    renderer(t) {
      if (!t.rows.length) return '<div class="pp-gap"></div>\n';
      return '<dl class="pp-defs">' + t.rows.map(r =>
        `<div><dt>${this.parser.parseInline(r.term)}</dt> <dd>${this.parser.parseInline(r.def)}</dd></div>`).join('') + '</dl>\n';
    },
  }],
};

// The plain boxes of the editors' buttons: label → a `:::kind title` box
// around `text`.
const PP_NOTE_TEMPLATES = {
  Note:    { hint: 'Note box (:::nota)',     kind: 'nota',  title: 'Note',    text: 'Note text.' },
  Warning: { hint: 'Warning box (:::aviso)', kind: 'aviso', title: 'Warning', text: 'Something important.' },
};
const ppNoteMd = n => `:::${n.kind} ${n.title}\n${n.text}\n:::`;

// Ready-made stat blocks for the editors' buttons: label → what it writes.
const PP_CARD_TEMPLATES = {
  Monster: { hint: 'D&D monster stat block', md: `{{monster,frame
## Name
*Medium undead, neutral evil*
___
**Armor Class** :: 13
**Hit Points** :: 45 (6d8 + 18)
**Speed** :: 30 ft.
___
| STR | DEX | CON | INT | WIS | CHA |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 14 (+2) | 12 (+1) | 16 (+3) | 8 (-1) | 11 (+0) | 6 (-2) |
___
**Senses** :: passive Perception 10
**Challenge** :: 2 (450 XP)
___
***Trait.*** What it can always do.

### Actions
***Claw.*** *Melee Weapon Attack:* +4 to hit, reach 5 ft. *Hit:* 7 (2d4 + 2) slashing damage.
}}` },
  Adversary: { hint: 'Daggerheart adversary', md: `{{adversary
## Name
### Tier 1 Standard
*What it looks like.*

**Motives & Tactics:** What it wants and how it fights.

{{descriptive
**Difficulty:** 12 | **Thresholds:** 4/8 | **HP:** 3 | **Stress:** 3
**ATK:** +1 | **Claws:** Melee | 1d6+1 phy
___
**Experience:** Hunter +2
}}

#### Features
**Feature - Passive:** What it does.
}}` },
  Environment: { hint: 'Daggerheart environment', md: `{{environment
## Name
### Tier 1 Exploration
*What the place is like.*

**Impulses:** What the place does to those who enter.

{{descriptive
**Difficulty:** 11

**Potential Adversaries:** Who may be here
}}

#### Features
**Feature - Passive:** What happens here.

*A question for the table?*
}}` },
};

// Registered on first render so this file still only DECLARES things at load,
// like every other file the loader injects. marked.use() is idempotent per
// extension name here because the flag makes it run exactly once.
let _markedReady = false;
function _ensureMarked() {
  if (_markedReady) return;
  marked.use(_REF_EXT);
  marked.use(_IMG_EXT);
  marked.use(_CMD_EXT);
  marked.use(_DEFS_EXT);
  marked.use(_BOX_EXT);
  _markedReady = true;
}

// opts.commands: 'show' renders the hidden commands as a faint marker (the
// live editor), 'mark' as an empty <div class="md-cmd-mark" data-cmd="name">
// (the book view); by default they render as nothing.
function renderMarkdown(text, opts) {
  _ensureMarked();
  const c = opts && opts.commands;
  _mdCmdMode = c === 'show' || c === 'mark' ? c : 'hide';
  try { return marked.parse(text || ''); }
  finally { _mdCmdMode = 'hide'; }
}

// Nuevo (rama folio-ideas): the text cut into its top-level blocks, each with
// where it sits in the text, so a whole block can be moved (book view). A
// block is what a reading view shows as one piece: a paragraph, a heading, a
// whole list, a quote, an image on its own line, a hidden command. Blank lines
// and link definitions are not blocks; they stay in the gaps between them.
//   → [{ start, end, html }]: text.slice(start, end) is the block without its
//     trailing line breaks. null when a block can't be found back in the text
//     (Windows line ends, say), so the caller can just not offer moving.
// opts.commands as for renderMarkdown.
function markdownBlocks(text, opts) {
  _ensureMarked();
  const src = String(text || '');
  const c = opts && opts.commands;
  _mdCmdMode = c === 'show' || c === 'mark' ? c : 'hide';
  try {
    const out = [];
    let pos = 0;
    for (const t of marked.lexer(src)) {
      const raw = String(t.raw || '').replace(/\n+$/, '');
      if (!raw.trim()) continue;                       // blank lines
      const at = src.indexOf(raw, pos);
      if (at < 0) return null;
      pos = at + raw.length;
      if (t.type === 'def') continue;                  // `[x]: url` shows nothing
      out.push({ start: at, end: pos, html: marked.parser([t]) });
    }
    return out;
  } finally { _mdCmdMode = 'hide'; }
}

function bindRefLinks(container) {
  container.querySelectorAll('.ref-link').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      navigateToRef(a.dataset.ref);
    });
  });
}

function navigateToRef(slug) {
  // A group/menu reference (key = slug) navigates to that section directly.
  const group = (State.data?.groups || []).find(g => g.slug === slug);
  if (group) { navigate(group.slug); return; }
  // Otherwise resolve an item by its slugified name.
  for (const g of (State.data?.groups || [])) {
    const idx = (g.items || []).findIndex(item => slugify(item.name) === slug);
    if (idx !== -1) { navigateToItem(g.slug, idx); return; }
  }
  alert('Reference not found: ' + slug);
}
