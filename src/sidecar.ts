// The sidecar: status the coordinator writes about lines the human wrote.
// The human never edits it; the coordinator never edits the goals file.

import * as fs from 'fs';
import * as path from 'path';
import { Item } from './model';

export const STATUSES = [
  'working',
  'question',
  'review',
  'blocked',
  'done',
  'failed',
  'dropped',
  'idle',
] as const;
export type Status = (typeof STATUSES)[number];

export interface Link {
  url: string;
  title?: string;
  /** e.g. "open", "merged", "ci failing". */
  state?: string;
}

export interface HistoryEvent {
  at: string;
  status?: Status;
  note: string;
}

export interface Entry {
  /** Stable id, independent of line numbers. */
  id: string;
  /** Normalized text of the line when the coordinator last acknowledged it. */
  key: string;
  /** The line's text at that time, for showing what changed. */
  text: string;
  /** Normalized text of the parent line at that time. */
  parentKey: string;
  /** Last known 0-based line; only a hint for matching. */
  line?: number;
  status: Status;
  /** One short line shown inline, e.g. the latest report from a session. */
  detail?: string;
  /** What the agent needs from the human. */
  question?: string;
  /** Claude session ids working on this line. */
  sessions?: string[];
  /** PRs, artifacts, docs. */
  links?: Link[];
  updated: string;
  history?: HistoryEvent[];
}

export interface Sidecar {
  version: 1;
  entries: Entry[];
}

export function sidecarPath(goalsPath: string): string {
  return path.join(path.dirname(goalsPath), '.' + path.basename(goalsPath) + '.drive.json');
}

export function readSidecar(file: string): Sidecar {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && Array.isArray(data.entries)) return { version: 1, entries: data.entries };
  } catch {
    // missing or mid-write: treat as empty
  }
  return { version: 1, entries: [] };
}

export function writeSidecar(file: string, sidecar: Sidecar): void {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(sidecar, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 8);
}

export interface Binding {
  entry: Entry;
  /** The line's text changed since the coordinator last acknowledged it. */
  edited: boolean;
  /** The line moved under a different parent. */
  moved: boolean;
}

export interface Match {
  /** Item index -> binding. */
  byItem: Map<number, Binding>;
  /** Entries whose line is gone. */
  orphans: Entry[];
}

/**
 * Re-attaches sidecar entries to lines after the human edits the file.
 * 1. same text under the same parent; 2. same text anywhere (moved);
 * 3. similar text under the same parent or near the old line (edited).
 */
export function match(items: Item[], entries: Entry[]): Match {
  const byItem = new Map<number, Binding>();
  const left = new Set(entries);
  const taken = (i: number) => byItem.has(i);

  const pick = (e: Entry, ok: (it: Item, i: number) => boolean): number => {
    let best = -1;
    let dist = Infinity;
    items.forEach((it, i) => {
      if (taken(i) || !ok(it, i)) return;
      const d = Math.abs((e.line ?? it.line) - it.line);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return best;
  };

  for (const e of entries) {
    const i = pick(e, (it) => it.key === e.key && it.parentKey === e.parentKey);
    if (i >= 0) {
      byItem.set(i, { entry: e, edited: false, moved: false });
      left.delete(e);
    }
  }
  for (const e of [...left]) {
    const i = pick(e, (it) => it.key === e.key);
    if (i >= 0) {
      byItem.set(i, { entry: e, edited: false, moved: true });
      left.delete(e);
    }
  }
  for (const e of [...left]) {
    let best = -1;
    let score = 0;
    items.forEach((it, i) => {
      if (taken(i)) return;
      const near = e.line !== undefined && Math.abs(e.line - it.line) <= 3;
      if (it.parentKey !== e.parentKey && !near) return;
      const s = resemblance(it.key, e.key);
      if (s > score) {
        score = s;
        best = i;
      }
    });
    if (best >= 0 && score >= 0.5) {
      byItem.set(best, { entry: e, edited: true, moved: items[best].parentKey !== e.parentKey });
      left.delete(e);
    }
  }
  return { byItem, orphans: [...left] };
}

/**
 * How likely `a` is an edit of `b`: bigram similarity, or containment when one
 * mostly holds the other (so adding words to a line keeps its status).
 */
export function resemblance(a: string, b: string): number {
  const dice = similarity(a, b);
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 6) return dice;
  const contained = (similarity(short, long) * (short.length + long.length - 2)) / (2 * (short.length - 1));
  return Math.max(dice, 0.8 * contained);
}

/** Dice coefficient over character bigrams. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g) ?? 0;
    if (n > 0) {
      grams.set(g, n - 1);
      hits++;
    }
  }
  return (2 * hits) / (a.length + b.length - 2);
}

/** Binds a fresh entry to an item (or re-acknowledges an existing one). */
export function ack(entry: Entry, item: Item): void {
  entry.key = item.key;
  entry.text = item.text;
  entry.parentKey = item.parentKey;
  entry.line = item.line;
}
