import { strict as assert } from 'assert';
import { test } from 'node:test';
import { importable, seed } from '../bootstrap';
import { DesktopSession } from '../desktop';
import { parse } from '../model';
import { match } from '../sidecar';
import { todo } from '../todo';

const s = (id: string, title: string, at: number, extra: Partial<DesktopSession> = {}): DesktopSession => ({ id, title, lastActivityAt: at, ...extra });

test('imports open sessions people started, newest first, as linked plain lines', () => {
  const picked = importable(
    [
      s('a', 'Older work', 1),
      s('b', 'Ship it!', 3, { category: 'review_ready', detail: 'PR open' }),
      s('c', 'Nightly run', 4, { scheduled: true }),
      s('d', 'Gone', 5, { archived: true }),
      s('e', 'Coordinator', 6, { cwd: '/home/goals' }),
      s('f', 'Older work', 2, { category: 'blocked' }),
    ],
    '/home/goals',
  );
  assert.deepEqual(picked.map((p) => p.id), ['b', 'f', 'a']);

  const { markdown, entries } = seed('# Goals\n', picked);
  assert.equal(markdown, '# Goals\n\n## Sessions\n- Ship it\n- Older work\n- Older work (2)\n');
  assert.deepEqual(entries.map((e) => [e.sessions, e.status, e.detail]), [
    [['b'], 'review', 'PR open'],
    [['f'], 'blocked', undefined],
    [['a'], 'idle', undefined],
  ]);

  const items = parse(markdown);
  const t = todo(items, match(items, entries));
  assert.deepEqual([t.queued, t.edited, t.deleted], [[], [], []], 'every line is linked and nothing is queued');
});
