// What needs the coordinator, and whether any of it is new since a baseline.

import { Item, path as goalPath } from './model';
import { Match } from './sidecar';

export interface Todo {
  queued: { line: number; text: string; path: string[] }[];
  edited: { line: number; text: string; path: string[]; id: string; was: string; status: string; sessions: string[] }[];
  deleted: { id: string; was: string; status: string; sessions: string[] }[];
  questions: { line: number; text: string; path: string[]; id: string; question: string; sessions: string[] }[];
}

export function todo(items: Item[], m: Match): Todo {
  const line = (i: number) => ({ line: items[i].line + 1, text: items[i].text, path: goalPath(items, i) });
  const t: Todo = { queued: [], edited: [], deleted: [], questions: [] };
  items.forEach((it, i) => {
    const b = m.byItem.get(i);
    if (!b && it.go) t.queued.push(line(i));
    if (b?.edited) t.edited.push({ ...line(i), id: b.entry.id, was: b.entry.text, status: b.entry.status, sessions: b.entry.sessions ?? [] });
    if (b && !b.edited && b.entry.question) t.questions.push({ ...line(i), id: b.entry.id, question: b.entry.question, sessions: b.entry.sessions ?? [] });
  });
  t.deleted = m.orphans.map((e) => ({ id: e.id, was: e.text, status: e.status, sessions: e.sessions ?? [] }));
  return t;
}

/**
 * One key per piece of work the person created: a queued line, an edit, a
 * deletion. Line numbers are left out, so moving a line is not new work.
 * Questions are left out: the coordinator writes those, and the person
 * answers them in chat, not in the file.
 */
export function workKeys(t: Todo): Set<string> {
  return new Set([
    ...t.queued.map((q) => `queued\0${q.path.join('\0')}\0${q.text}`),
    ...t.edited.map((e) => `edited\0${e.id}\0${e.text}`),
    ...t.deleted.map((d) => `deleted\0${d.id}`),
  ]);
}

/** Keys in `now` that were not in `baseline`. */
export function newWork(baseline: Set<string>, now: Set<string>): string[] {
  return [...now].filter((k) => !baseline.has(k));
}
