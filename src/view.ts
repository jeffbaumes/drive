// What each line should show: status, inline text, hover facts.
// Pure logic shared by the editor extension and the CLI.

import { DesktopIndex, DesktopSession } from './desktop';
import { Item, descendants } from './model';
import { Binding, Entry, Match, Status } from './sidecar';

/** Everything a line can look like; 'queued' and 'edited' are derived, never stored. */
export type Look = Status | 'queued' | 'edited';

export interface LineView {
  item: number;
  look?: Look;
  binding?: Binding;
  sessions: DesktopSession[];
  /** Text drawn after the line, without the leading glyph. */
  inline?: string;
  /** Human question pending on this line. */
  question?: string;
}

export const GLYPH: Record<Look, string> = {
  queued: '○',
  working: '◐',
  question: '?',
  review: '◆',
  blocked: '■',
  done: '✓',
  failed: '✗',
  dropped: '–',
  idle: '·',
  edited: '✎',
};

export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function lookOf(item: Item, b: Binding | undefined): Look | undefined {
  if (b) return b.edited ? 'edited' : b.entry.status;
  return item.go ? 'queued' : undefined;
}

export function view(items: Item[], m: Match, desktop?: DesktopIndex, now = Date.now()): LineView[] {
  const views: LineView[] = items.map((item, i) => {
    const binding = m.byItem.get(i);
    const sessions = (binding?.entry.sessions ?? [])
      .map((id) => desktop?.get(id))
      .filter((s): s is DesktopSession => !!s);
    let look = lookOf(item, binding);
    let question = binding?.entry.question;
    // Archiving every linked session finishes the line.
    if (sessions.length && sessions.every((s) => s.archived) && look !== 'edited' && look !== 'dropped' && look !== 'failed') {
      look = 'done';
    }
    // A session waiting on the person outranks a stale "working".
    const waiting = sessions.find((s) => s.needsAction);
    if (waiting && (look === 'working' || look === 'idle')) {
      look = 'question';
      question = question ?? waiting.needsAction;
    }
    return { item: i, look, binding, sessions, question, inline: undefined };
  });

  for (const v of views) v.inline = inlineText(items, views, v, now);
  return views;
}

function inlineText(items: Item[], views: LineView[], v: LineView, now: number): string | undefined {
  const e: Entry | undefined = v.binding?.entry;
  const parts: string[] = [];

  if (v.look === 'queued') parts.push('queued');
  if (v.look === 'edited' && e) parts.push(`edited since ${e.status}`);
  if (e && v.look !== 'edited') parts.push(v.look === 'question' ? 'waiting on you' : v.look ?? e.status);

  if (v.look === 'question' && v.question) {
    parts[parts.length - 1] = `asks: ${v.question}`;
  } else if (e) {
    const latest = newest(v.sessions);
    const updated = Date.parse(e.updated);
    // Prefer the session's own latest summary when it is newer than the coordinator's note.
    const detail = latest?.detail && (latest.lastActivityAt ?? 0) > updated ? latest.detail : e.detail;
    const when = Math.max(updated || 0, latest?.lastActivityAt ?? 0);
    if (when) parts.push(ago(when, now));
    const pr = e.links?.find((l) => /\/pull\/\d+/.test(l.url));
    if (pr) parts.push(`PR #${/\/pull\/(\d+)/.exec(pr.url)![1]}${pr.state ? ' ' + pr.state : ''}`);
    if (detail) parts.push(detail);
  }

  // Rollup for lines with children and no status of their own.
  const kids = descendants(items, v.item).map((i) => views[i].look).filter((l): l is Look => !!l);
  if (!e && kids.length) {
    const done = kids.filter((l) => l === 'done').length;
    const counts = new Map<Look, number>();
    for (const l of kids) if (l !== 'done') counts.set(l, (counts.get(l) ?? 0) + 1);
    const rest = [...counts].map(([l, n]) => `${n} ${l}`);
    parts.push([`${done}/${kids.length} done`, ...rest].join(' · '));
  }
  return parts.length ? parts.join(' · ') : undefined;
}

function newest(sessions: DesktopSession[]): DesktopSession | undefined {
  return [...sessions].sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))[0];
}
