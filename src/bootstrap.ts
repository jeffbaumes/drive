// Seeds a new goals file with the person's existing Claude Desktop sessions:
// one plain line per session, most recent first, each with a sidecar entry
// linking it, so status shows from the start. Organizing them is the person's.

import { DesktopSession } from './desktop';
import { parse } from './model';
import { ack, Entry, newId, Status } from './sidecar';

export const SESSIONS_HEADING = 'Sessions';

/** Open sessions someone started, not scheduled runs or the coordinator itself. */
export function importable(sessions: DesktopSession[], goalsDir: string): DesktopSession[] {
  return sessions
    .filter((s) => !s.archived && !s.scheduled && s.title && s.cwd !== goalsDir)
    .sort((a, b) => (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0));
}

/** A session title as a goal line: one line, no trailing go marker, unique. */
function lineText(title: string, seen: Set<string>): string {
  const base = title.replace(/\s+/g, ' ').replace(/[\s!]+$/, '').trim() || 'untitled';
  let text = base;
  for (let n = 2; seen.has(text.toLowerCase()); n++) text = `${base} (${n})`;
  seen.add(text.toLowerCase());
  return text;
}

function statusOf(s: DesktopSession): Status {
  if (s.category === 'review_ready') return 'review';
  if (s.category === 'blocked') return 'blocked';
  return 'idle';
}

export function seed(intro: string, sessions: DesktopSession[]): { markdown: string; entries: Entry[] } {
  const seen = new Set<string>();
  const lines = sessions.map((s) => lineText(s.title ?? '', seen));
  const markdown = `${intro}\n## ${SESSIONS_HEADING}\n${lines.map((t) => `- ${t}\n`).join('')}`;
  const items = parse(markdown);
  const entries: Entry[] = [];
  let k = 0;
  for (const it of items) {
    if (it.kind !== 'item') continue;
    const s = sessions[k++];
    const at = new Date(s.lastActivityAt ?? Date.now()).toISOString();
    const e: Entry = {
      id: newId(),
      key: '',
      text: '',
      parentKey: '',
      status: statusOf(s),
      ...(s.detail ? { detail: s.detail } : {}),
      sessions: [s.id],
      updated: at,
      history: [{ at: new Date().toISOString(), note: 'imported from Claude Desktop' }],
    };
    ack(e, it);
    entries.push(e);
  }
  return { markdown, entries };
}
