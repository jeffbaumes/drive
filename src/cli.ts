#!/usr/bin/env node
// `drive`: the coordinator's side. Reads the goals file, writes only the sidecar.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { allSessions, DesktopIndex } from './desktop';
import { importable, seed } from './bootstrap';
import { Item, parse, path as goalPath } from './model';
import { newWork, sessionNews, todo, workKeys } from './todo';
import { ack, Entry, match, newId, readSidecar, sidecarPath, Status, STATUSES, writeSidecar } from './sidecar';
import { GLYPH, view } from './view';

const HELP = `drive — a private goals file that steers Claude sessions

usage: drive <command> [--file goals.md] [options]

  show                 every annotated line, as the editor draws it
  view                 JSON of every heading and list line with its status,
                       inline note and sessions, for drawing
  todo                 JSON of what needs the coordinator: queued lines,
                       edited lines, deleted lines, open questions, and
                       linked sessions active since their line was updated
  wait [--quiet <s>]   block until the person adds work (a new " !" line,
                       an edit, a deletion), then print \`todo\` and exit;
                       waits until the file has been still for --quiet
                       seconds (default 5) so half-typed lines don't count
  status               JSON of every line with its entry and path
  set <line|id> ...    record status for a line (1-based) or entry id
      --status <s>       ${STATUSES.join(' | ')}
      --detail <text>    one short line shown inline
      --question <text>  what the human needs to answer (--clear-question)
      --session <id>     link a Claude session (repeatable)
      --link <url>       link a PR or page (repeatable; --link-state <s>)
      --note <text>      add to the line's history
      --ack              accept the line's current text (clears "edited")
  drop <id>            remove an entry whose line was deleted
  init [--empty]       create a goals file listing your open Claude Desktop
                       sessions, each linked so its status shows; --empty
                       skips the sessions

The file is found from --file, then $DRIVE_FILE, then ./goals.md,
then ~/goals/goals.md. The sidecar sits next to it as .<name>.drive.json.
`;

function args(argv: string[]) {
  const pos: string[] = [];
  const opts = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split(/=(.*)/s);
      const flag = ['ack', 'clear-question', 'json', 'help', 'empty'].includes(k);
      const v = inline ?? (flag ? 'true' : argv[++i]);
      if (v === undefined) die(`--${k} needs a value`);
      opts.set(k, [...(opts.get(k) ?? []), v]);
    } else pos.push(a);
  }
  return { pos, one: (k: string) => opts.get(k)?.at(-1), all: (k: string) => opts.get(k) ?? [], has: (k: string) => opts.has(k) };
}

function die(msg: string): never {
  process.stderr.write(`drive: ${msg}\n`);
  process.exit(1);
}

function findFile(flag?: string): string {
  const candidates = [flag, process.env.DRIVE_FILE, path.resolve('goals.md'), path.join(os.homedir(), 'goals', 'goals.md')];
  for (const c of candidates) if (c && fs.existsSync(c)) return path.resolve(c);
  if (flag) die(`no such file: ${flag}`);
  die('no goals file found (try --file, $DRIVE_FILE, or `drive init`)');
}

function load(file: string) {
  const items = parse(fs.readFileSync(file, 'utf8'));
  const scPath = sidecarPath(file);
  const sidecar = readSidecar(scPath);
  const m = match(items, sidecar.entries);
  return { items, scPath, sidecar, m };
}

function line(items: Item[], i: number) {
  return { line: items[i].line + 1, text: items[i].text, path: goalPath(items, i) };
}

function main(): void {
  const a = args(process.argv.slice(2));
  const cmd = a.pos[0];
  if (!cmd || cmd === 'help' || a.has('help')) {
    process.stdout.write(HELP);
    return;
  }

  if (cmd === 'init') {
    const file = path.resolve(a.one('file') ?? process.env.DRIVE_FILE ?? path.join(os.homedir(), 'goals', 'goals.md'));
    if (fs.existsSync(file)) die(`${file} already exists`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const sessions = a.has('empty') ? [] : importable(allSessions(), path.dirname(file));
    const { markdown, entries } = seed(INTRO, sessions);
    fs.writeFileSync(file, markdown);
    if (entries.length) writeSidecar(sidecarPath(file), { version: 1, entries });
    process.stdout.write(`created ${file} with ${entries.length} existing session${entries.length === 1 ? '' : 's'}\n`);
    return;
  }

  const file = findFile(a.one('file'));
  const { items, scPath, sidecar, m } = load(file);

  if (cmd === 'view') {
    const views = view(items, m, new DesktopIndex());
    const level = (i: number): number => (items[i].parent < 0 ? 0 : 1 + level(items[i].parent));
    const rows = views
      .filter((v) => items[v.item].kind !== 'text')
      .map((v) => {
        const it = items[v.item];
        return {
          line: it.line + 1,
          kind: it.kind,
          level: level(v.item),
          text: it.text,
          go: it.go,
          id: v.binding?.entry.id,
          look: v.look,
          glyph: v.look ? GLYPH[v.look] : undefined,
          inline: v.inline,
          question: v.question,
          sessions: (v.binding?.entry.sessions ?? []).map((id) => {
            const s = v.sessions.find((x) => x.id === id);
            return { id, title: s?.title, archived: s?.archived, needsAction: s?.needsAction };
          }),
          path: goalPath(items, v.item),
        };
      });
    process.stdout.write(JSON.stringify({ file, sidecar: scPath, rows }) + '\n');
    return;
  }

  if (cmd === 'show') {
    const views = view(items, m, new DesktopIndex());
    for (const v of views) {
      const it = items[v.item];
      const mark = v.look ? GLYPH[v.look] : ' ';
      const pad = it.kind === 'heading' ? '' : ' '.repeat(Math.min(it.depth, 8) + 2);
      const label = it.kind === 'heading' ? `${'#'.repeat(it.depth)} ${it.text}` : `${pad}${it.text}`;
      process.stdout.write(`${String(it.line + 1).padStart(4)} ${mark} ${label}${v.inline ? `   — ${v.inline}` : ''}\n`);
    }
    if (m.orphans.length) {
      process.stdout.write(`\n${m.orphans.length} entr${m.orphans.length === 1 ? 'y' : 'ies'} for deleted lines:\n`);
      for (const e of m.orphans) process.stdout.write(`  ${e.id}  ${e.status}  "${e.text}"\n`);
    }
    return;
  }

  if (cmd === 'todo' || cmd === 'status') {
    const out: Record<string, unknown> = { file, sidecar: scPath };
    if (cmd === 'todo') {
      const desk = new DesktopIndex();
      Object.assign(out, todo(items, m), { sessions: sessionNews(items, m, (id) => desk.get(id)) });
    } else {
      out.lines = items.map((it, i) => {
        const b = m.byItem.get(i);
        return { ...line(items, i), kind: it.kind, go: it.go, entry: b?.entry, edited: b?.edited ?? false };
      });
      out.deleted = m.orphans;
    }
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    return;
  }

  if (cmd === 'wait') {
    const quiet = Number(a.one('quiet') ?? 5) * 1000;
    if (!Number.isFinite(quiet) || quiet < 0) die('--quiet needs a number of seconds');
    const baseline = workKeys(todo(items, m));
    const mtime = (f: string) => {
      try {
        return fs.statSync(f).mtimeMs;
      } catch {
        return 0;
      }
    };
    const stamp = () => `${mtime(file)}:${mtime(scPath)}`;
    let checked = stamp();
    const timer = setInterval(() => {
      const s = stamp();
      if (s === checked || Date.now() - mtime(file) < quiet) return;
      checked = s;
      let now;
      try {
        const cur = load(file);
        now = todo(cur.items, cur.m);
      } catch {
        return; // mid-save; the next change retries
      }
      if (!newWork(baseline, workKeys(now)).length) return;
      clearInterval(timer);
      process.stdout.write(JSON.stringify({ file, sidecar: scPath, ...now }, null, 2) + '\n');
    }, 1000);
    return;
  }

  if (cmd === 'set') {
    const target = a.pos[1] ?? die('set needs a line number or entry id');
    let entry: Entry | undefined;
    let index = -1;
    if (/^\d+$/.test(target)) {
      index = items.findIndex((it) => it.line + 1 === Number(target));
      if (index < 0) die(`line ${target} is blank or not a goal line`);
      entry = m.byItem.get(index)?.entry;
    } else {
      entry = sidecar.entries.find((e) => e.id === target) ?? die(`no entry ${target}`);
      for (const [i, b] of m.byItem) if (b.entry === entry) index = i;
    }
    const now = new Date().toISOString();
    if (!entry) {
      const it = items[index];
      entry = { id: newId(), key: '', text: '', parentKey: '', status: 'idle', updated: now };
      ack(entry, it);
      sidecar.entries.push(entry);
    } else if (a.has('ack')) {
      if (index < 0) die(`entry ${entry.id} has no line to acknowledge (it was deleted)`);
      ack(entry, items[index]);
    } else if (index >= 0) {
      entry.line = items[index].line;
    }

    const st = a.one('status');
    if (st) {
      if (!(STATUSES as readonly string[]).includes(st)) die(`unknown status ${st}`);
      entry.status = st as Status;
    }
    const detail = a.one('detail');
    if (detail !== undefined) entry.detail = detail || undefined;
    const q = a.one('question');
    if (q) entry.question = q;
    if (a.has('clear-question')) delete entry.question;
    for (const s of a.all('session')) {
      entry.sessions = [...new Set([...(entry.sessions ?? []), s])];
    }
    const states = a.all('link-state');
    a.all('link').forEach((url, k) => {
      entry!.links = entry!.links ?? [];
      const existing = entry!.links.find((l) => l.url === url);
      const state = states[k] ?? states.at(-1);
      if (existing) {
        if (state) existing.state = state;
      } else entry!.links.push({ url, ...(state ? { state } : {}) });
    });
    if (!a.all('link').length && states.length && entry.links?.length) entry.links[entry.links.length - 1].state = states.at(-1);
    const note = a.one('note');
    if (note || st) {
      entry.history = [...(entry.history ?? []), { at: now, ...(st ? { status: st as Status } : {}), note: note ?? `status ${st}` }].slice(-50);
    }
    entry.updated = now;
    writeSidecar(scPath, sidecar);
    process.stdout.write(JSON.stringify(entry, null, 2) + '\n');
    return;
  }

  if (cmd === 'drop') {
    const id = a.pos[1] ?? die('drop needs an entry id');
    const before = sidecar.entries.length;
    sidecar.entries = sidecar.entries.filter((e) => e.id !== id);
    if (sidecar.entries.length === before) die(`no entry ${id}`);
    writeSidecar(scPath, sidecar);
    process.stdout.write(`dropped ${id}\n`);
    return;
  }

  die(`unknown command ${cmd}\n\n${HELP}`);
}

const INTRO = `# Goals

Write what you want, in your own words. This file is yours: nothing else edits it.
End a line with " !" when you want it worked on. Indent to break a goal down.
`;

main();
