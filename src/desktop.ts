// Best-effort, read-only view of Claude Desktop's Code sessions.
// This reads the app's private metadata files, which are not a public API:
// every field is optional and anything unexpected is ignored.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface DesktopSession {
  id: string;
  title?: string;
  cwd?: string;
  lastActivityAt?: number;
  archived?: boolean;
  /** The app's own one-line summary of the last turn, e.g. "completed". */
  category?: string;
  detail?: string;
  /** Non-empty when the session is waiting on the person. */
  needsAction?: string;
  /** A run of a scheduled task rather than a session someone opened. */
  scheduled?: boolean;
}

export function defaultSessionsDir(): string {
  const home = os.homedir();
  switch (process.platform) {
    case 'darwin':
      return path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code-sessions');
    case 'win32':
      return path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Claude', 'claude-code-sessions');
    default:
      return path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'Claude', 'claude-code-sessions');
  }
}

export class DesktopIndex {
  private files = new Map<string, string>();
  private cache = new Map<string, { mtime: number; session: DesktopSession }>();
  private lastScan = 0;

  constructor(private dir: string = defaultSessionsDir()) {}

  /** Finds session files (dir/<account>/<org>/<id>.json); cheap, rate-limited. */
  private scan(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastScan < 10_000) return;
    this.lastScan = now;
    this.files.clear();
    for (const a of list(this.dir)) {
      for (const b of list(path.join(this.dir, a))) {
        for (const f of list(path.join(this.dir, a, b))) {
          if (f.endsWith('.json')) this.files.set(f.slice(0, -5), path.join(this.dir, a, b, f));
        }
      }
    }
  }

  get(id: string): DesktopSession | undefined {
    if (!this.files.has(id)) this.scan();
    const file = this.files.get(id);
    if (!file) return undefined;
    let mtime: number;
    try {
      mtime = fs.statSync(file).mtimeMs;
    } catch {
      this.scan(true);
      return undefined;
    }
    const hit = this.cache.get(id);
    if (hit && hit.mtime === mtime) return hit.session;
    const session = readSession(id, file);
    if (session) this.cache.set(id, { mtime, session });
    return session;
  }
}

/**
 * Every session of the account and organization used most recently. Older
 * organizations' folders keep sessions the app no longer shows.
 */
export function allSessions(dir: string = defaultSessionsDir()): DesktopSession[] {
  let best: DesktopSession[] = [];
  let bestAt = -1;
  for (const a of list(dir)) {
    for (const b of list(path.join(dir, a))) {
      const org = path.join(dir, a, b);
      const sessions = list(org)
        .filter((f) => f.endsWith('.json'))
        .map((f) => readSession(f.slice(0, -5), path.join(org, f)))
        .filter((s): s is DesktopSession => !!s);
      const at = Math.max(-1, ...sessions.map((s) => s.lastActivityAt ?? 0));
      if (at > bestAt) {
        best = sessions;
        bestAt = at;
      }
    }
  }
  return best;
}

function list(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

function readSession(id: string, file: string): DesktopSession | undefined {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!d || typeof d !== 'object' || Array.isArray(d)) return undefined;
    const s = d.postTurnSummary && typeof d.postTurnSummary === 'object' && !Array.isArray(d.postTurnSummary)
      ? d.postTurnSummary
      : {};
    return {
      id,
      title: str(d.title),
      cwd: str(d.cwd),
      lastActivityAt: typeof d.lastActivityAt === 'number' ? d.lastActivityAt : undefined,
      archived: d.isArchived === true,
      category: str(s.status_category),
      detail: str(s.status_detail),
      needsAction: str(s.needs_action),
      scheduled: !!d.scheduledTaskId,
    };
  } catch {
    return undefined;
  }
}
