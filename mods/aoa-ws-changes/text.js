// Plain functions behind the diff: coloring, changed words and wrapping. No UI, so they can be tested alone.
const words = s => new Set(s.split(" "));
const C = words("abstract as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in instanceof interface let namespace new of package private protected public readonly return set static super switch this throw try type typeof var void while with yield struct union impl trait fn mut pub use mod match move ref self where unsafe loop crate dyn go func chan defer map range select goto int float double char bool boolean long short unsigned signed auto extern inline sizeof template typename using virtual override final throws synchronized null undefined nil true false NULL nullptr None Some");
const PY = words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield None True False self");
const SH = words("if then else elif fi for in do done while until case esac function return local export readonly set unset source exit break continue true false");
const SQL = words("select from where insert into values update set delete create table index view drop alter add column primary key foreign references not null default join left right inner outer full on group by order having limit offset union all distinct as and or in is like between case when then else end begin commit rollback with");
const RB = words("alias and begin break case class def do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require");
const LANGS = [
  [/^(js|jsx|ts|tsx|mjs|cjs|mts|cts|java|c|h|cc|cpp|hpp|cs|go|rs|kt|swift|scala|dart|php|proto|sol|zig|vue|svelte)$/, { keys: C, line: ["//"], block: ["/*", "*/"], quotes: "\"'`" }],
  [/^(css|scss|less)$/, { keys: new Set(), line: [], block: ["/*", "*/"], quotes: "\"'" }],
  [/^(json|jsonc)$/, { keys: words("true false null"), line: ["//"], quotes: "\"" }],
  [/^(py|pyi)$/, { keys: PY, line: ["#"], quotes: "\"'", triple: true }],
  [/^(sh|bash|zsh|fish|dockerfile|makefile|mk)$/, { keys: SH, line: ["#"], quotes: "\"'" }],
  [/^(rb|rake|gemspec)$/, { keys: RB, line: ["#"], quotes: "\"'" }],
  [/^(yml|yaml|toml|ini|cfg|conf|env|properties)$/, { keys: words("true false null yes no on off"), line: ["#", ";"], quotes: "\"'" }],
  [/^(sql)$/, { keys: SQL, fold: true, line: ["--"], block: ["/*", "*/"], quotes: "'\"" }],
  [/^(lua|hs)$/, { keys: words("and break do else elseif end false for function goto if in local nil not or repeat return then true until while where let of module import data type class instance"), line: ["--"], quotes: "\"'" }],
  [/^(html|xml|svg|htm)$/, { keys: new Set(), line: [], block: ["<!--", "-->"], quotes: "\"'" }],
];
export function language(path) {
  const name = path.split("/").pop().toLowerCase(), ext = name.includes(".") ? name.split(".").pop() : name;
  return LANGS.find(([test]) => test.test(ext))?.[1] ?? null;
}

// One line as [{ text, kind }]. `open` is the comment or string still running from the line above;
// the new one is returned with the spans.
export function spans(text, lang, open = null) {
  if (!lang) return { spans: [{ text, kind: "" }], open: null };
  const out = [];
  const push = (part, kind) => { if (!part) return; const last = out.at(-1); if (last?.kind === kind) last.text += part; else out.push({ text: part, kind }); };
  let i = 0;
  const until = (end, kind, from) => {
    const at = text.indexOf(end, from);
    push(text.slice(i, at < 0 ? undefined : at + end.length), kind);
    i = at < 0 ? text.length : at + end.length;
    return at < 0 ? { end, kind } : null;
  };
  if (open) open = until(open.end, open.kind, 0);
  while (i < text.length && !open) {
    const rest = text.slice(i), ch = text[i];
    const line = lang.line.find(mark => rest.startsWith(mark));
    // `#` and `;` start a comment only at a word's start (`$#`, `a;b` don't).
    if (line && (line.length > 1 || i === 0 || /\s/.test(text[i - 1]))) { push(rest, "comment"); break; }
    if (lang.block && rest.startsWith(lang.block[0])) { open = until(lang.block[1], "comment", i + lang.block[0].length); continue; }
    if (lang.triple && (rest.startsWith('"""') || rest.startsWith("'''"))) { open = until(rest.slice(0, 3), "string", i + 3); continue; }
    if (lang.quotes.includes(ch)) {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === "\\" ? 2 : 1;
      push(text.slice(i, j + 1), "string"); i = Math.min(text.length, j + 1); continue;
    }
    const number = /^(0x[\da-f_]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)/i.exec(rest);
    if (number) { push(number[0], "number"); i += number[0].length; continue; }
    const word = /^[\p{L}_$][\p{L}\p{N}_$]*/u.exec(rest);
    if (word) {
      const w = word[0];
      push(w, lang.keys.has(lang.fold ? w.toLowerCase() : w) ? "keyword" : /^\s*\(/.test(rest.slice(w.length)) ? "function" : /^\p{Lu}.*\p{Ll}/u.test(w) ? "type" : "");
      i += w.length; continue;
    }
    push(ch, ""); i++;
  }
  return { spans: out, open };
}

// The changed parts of a removed and an added line, as [start, end) ranges on each side.
// Null when the lines have too little in common for that to help.
export function changed(before, after) {
  const cut = s => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
  const a = cut(before), b = cut(after);
  if (!a.length || !b.length || a.length * b.length > 40000) return null;
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const left = [], right = [];
  let i = 0, j = 0, x = 0, y = 0, same = 0;
  const mark = (list, from, to) => { if (list.at(-1)?.[1] === from) list.at(-1)[1] = to; else list.push([from, to]); };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { if (a[i].trim()) same += a[i].length; x += a[i++].length; y += b[j++].length; }
    else if (j >= b.length || (i < a.length && table[i + 1][j] >= table[i][j + 1])) { mark(left, x, x + a[i].length); x += a[i++].length; }
    else { mark(right, y, y + b[j].length); y += b[j++].length; }
  }
  const size = s => s.replace(/\s/g, "").length;
  return same * 2 < 0.4 * (size(before) + size(after)) ? null : { before: left, after: right };
}

// Splits spans where a range starts or ends; the parts inside get `strong`.
export function emphasise(list, ranges) {
  if (!ranges?.length) return list;
  const out = [];
  let at = 0;
  for (const span of list) {
    let from = 0;
    while (from < span.text.length) {
      const pos = at + from, inside = ranges.find(([s, e]) => pos >= s && pos < e);
      const stop = inside ? inside[1] : Math.min(...ranges.map(([s]) => s).filter(s => s > pos), Infinity);
      const to = Math.min(span.text.length, stop - at);
      out.push({ ...span, text: span.text.slice(from, to), strong: Boolean(inside) });
      from = to;
    }
    at += span.text.length;
  }
  return out;
}

const WIDE = /[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
const columns = ch => ch < "\u1100" ? 1 : /\p{M}|\u200d|\ufe0f/u.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1;

// Spans as rows of at most `width` columns. Rows after the first are indented as far as the
// line's own code, so wrapped code stays under it. Breaks at a space when one is near.
export function wrap(list, width) {
  const cells = list.flatMap(span => [...span.text].map(ch => ({ ch, span })));
  const total = cells.reduce((n, c) => n + columns(c.ch), 0);
  if (total <= width) return [{ indent: 0, spans: list }];
  const lead = cells.findIndex(c => c.ch !== " "), hang = Math.min(Math.max(0, lead) + 2, Math.floor(width / 2));
  const rows = [];
  let i = 0;
  while (i < cells.length) {
    const indent = rows.length ? hang : 0, room = Math.max(4, width - indent);
    let end = i, used = 0;
    while (end < cells.length && used + columns(cells[end].ch) <= room) used += columns(cells[end++].ch);
    if (end === i) end++;
    if (end < cells.length) for (let k = end; k > i + room * 0.6; k--) if (/[\s,;)]/.test(cells[k - 1].ch)) { end = k; break; }
    const spans = [];
    for (const { ch, span } of cells.slice(i, end)) {
      if (spans.at(-1)?.from === span) spans.at(-1).text += ch;
      else spans.push({ ...span, from: span, text: ch });
    }
    rows.push({ indent, spans });
    i = end;
  }
  return rows;
}
