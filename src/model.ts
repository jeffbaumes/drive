// Parses a goals file into items. No VS Code imports: the CLI and tests use this too.

export type ItemKind = 'heading' | 'item' | 'text';

export interface Item {
  /** 0-based line number. */
  line: number;
  kind: ItemKind;
  /** Heading level (1-6) for headings; indent width for list items and text. */
  depth: number;
  /** The line as written. */
  raw: string;
  /** The line without list markers, checkbox or go marker. */
  text: string;
  /** Normalized text used to match the line to its sidecar entry. */
  key: string;
  /** Index (into the items array) of the enclosing heading or list item, or -1. */
  parent: number;
  /** Key of the parent, '' at the top level. */
  parentKey: string;
  /** The line ends with a go marker (" !"): the human wants it worked on. */
  go: boolean;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const LIST = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const GO = /\s+!\s*$/;
const FENCE = /^\s*(```|~~~)/;

export function normalize(text: string): string {
  return text
    .replace(GO, '')
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function indentWidth(ws: string): number {
  let n = 0;
  for (const c of ws) n += c === '\t' ? 4 : 1;
  return n;
}

export function parse(source: string): Item[] {
  const lines = source.split(/\r?\n/);
  const items: Item[] = [];
  const headings: number[] = []; // stack of item indexes
  let lists: number[] = []; // stack of item indexes, reset by headings
  let inFence = false;

  lines.forEach((raw, line) => {
    if (FENCE.test(raw)) {
      inFence = !inFence;
      return;
    }
    if (inFence || raw.trim() === '') return;

    const h = HEADING.exec(raw);
    if (h) {
      const level = h[1].length;
      while (headings.length && items[headings[headings.length - 1]].depth >= level) headings.pop();
      const parent = headings.length ? headings[headings.length - 1] : -1;
      const text = h[2].replace(GO, '').trim();
      items.push(mk(line, 'heading', level, raw, text, parent, items, GO.test(h[2])));
      headings.push(items.length - 1);
      lists = [];
      return;
    }

    const l = LIST.exec(raw);
    const kind: ItemKind = l ? 'item' : 'text';
    const indent = indentWidth((l ? l[1] : /^\s*/.exec(raw)![0]));
    const body = l ? l[2] : raw.trim();
    while (lists.length && items[lists[lists.length - 1]].depth >= indent) lists.pop();
    const parent = lists.length
      ? lists[lists.length - 1]
      : headings.length
        ? headings[headings.length - 1]
        : -1;
    items.push(mk(line, kind, indent, raw, body.replace(GO, '').trim(), parent, items, GO.test(body)));
    if (kind === 'item') lists.push(items.length - 1);
  });
  return items;
}

function mk(
  line: number,
  kind: ItemKind,
  depth: number,
  raw: string,
  text: string,
  parent: number,
  items: Item[],
  go: boolean,
): Item {
  return {
    line,
    kind,
    depth,
    raw,
    text,
    key: normalize(text),
    parent,
    parentKey: parent >= 0 ? items[parent].key : '',
    go,
  };
}

/** Texts of the item's ancestors, outermost first: the goal chain it serves. */
export function path(items: Item[], index: number): string[] {
  const out: string[] = [];
  for (let p = items[index].parent; p >= 0; p = items[p].parent) out.unshift(items[p].text);
  return out;
}

/** Indexes of every item nested under `index`. */
export function descendants(items: Item[], index: number): number[] {
  // A subtree is contiguous, so stop at the first item outside it.
  const out: number[] = [];
  for (let i = index + 1; i < items.length; i++) {
    let p = items[i].parent;
    while (p > index) p = items[p].parent;
    if (p !== index) break;
    out.push(i);
  }
  return out;
}

/** Adds or removes the go marker on a raw line. */
export function toggleGo(raw: string): string {
  if (GO.test(raw)) return raw.replace(GO, '');
  return raw.replace(/\s*$/, '') + ' !';
}
