import { strict as assert } from 'assert';
import { test } from 'node:test';
import { descendants, parse, path, toggleGo } from '../model';
import { Entry, match, similarity } from '../sidecar';
import { view } from '../view';
import { DesktopIndex, DesktopSession } from '../desktop';

const SRC = `# Launch
- pricing page !
  - stripe checkout
- docs

\`\`\`
- not an item
\`\`\`

## Later
plain thought
`;

test('parses headings, nesting, go markers, and skips code fences', () => {
  const items = parse(SRC);
  assert.deepEqual(
    items.map((i) => [i.line, i.kind, i.text, i.go]),
    [
      [0, 'heading', 'Launch', false],
      [1, 'item', 'pricing page', true],
      [2, 'item', 'stripe checkout', false],
      [3, 'item', 'docs', false],
      [9, 'heading', 'Later', false],
      [10, 'text', 'plain thought', false],
    ],
  );
  assert.deepEqual(path(items, 2), ['Launch', 'pricing page']);
  assert.deepEqual(path(items, 5), ['Launch', 'Later']);
  assert.deepEqual(descendants(items, 0), [1, 2, 3, 4, 5]);
  assert.deepEqual(descendants(items, 1), [2]);
});

test('toggles the go marker', () => {
  assert.equal(toggleGo('- a thing'), '- a thing !');
  assert.equal(toggleGo('- a thing !'), '- a thing');
});

function entry(id: string, key: string, parentKey: string, line?: number): Entry {
  return { id, key, text: key, parentKey, line, status: 'working', updated: new Date(0).toISOString() };
}

test('matches entries to lines through moves, edits and deletes', () => {
  const items = parse(`# A
- alpha task
- beta task, reworded slightly
# B
- gamma
`);
  const m = match(items, [
    entry('1', 'alpha task', 'a', 1),
    entry('2', 'beta task', 'a', 2),
    entry('3', 'gamma', 'a', 9), // moved from A to B
    entry('4', 'deleted thing', 'a', 3),
  ]);
  const at = (line: number) => m.byItem.get(items.findIndex((i) => i.line === line));
  assert.equal(at(1)?.entry.id, '1');
  assert.equal(at(1)?.edited, false);
  assert.equal(at(2)?.entry.id, '2');
  assert.equal(at(2)?.edited, true);
  assert.equal(at(4)?.entry.id, '3');
  assert.equal(at(4)?.moved, true);
  assert.deepEqual(m.orphans.map((e) => e.id), ['4']);
});

test('similarity is 1 for equal strings and low for unrelated ones', () => {
  assert.equal(similarity('abc', 'abc'), 1);
  assert.ok(similarity('ship the pricing page', 'ship pricing page') > 0.7);
  assert.ok(similarity('ship the pricing page', 'fix flaky tests') < 0.3);
});

test('view derives queued, edited and rollups', () => {
  const items = parse(`# Goal
- one !
- two
- three
`);
  const e2 = entry('2', 'two', 'goal', 2);
  e2.status = 'done';
  const e3 = entry('3', 'three-ish', 'goal', 3);
  const v = view(items, match(items, [e2, e3]));
  assert.equal(v[1].look, 'queued');
  assert.equal(v[2].look, 'done');
  assert.equal(v[3].look, 'edited');
  assert.equal(v[0].inline, '1/3 done · 1 queued · 1 edited');
});

test('live Desktop state: waiting on you, and archived means done', () => {
  const items = parse(`# Goal\n- one\n- two\n`);
  const e1 = entry('1', 'one', 'goal', 1);
  e1.sessions = ['s1'];
  const e2 = entry('2', 'two', 'goal', 2);
  e2.sessions = ['s2'];
  const live: Record<string, DesktopSession> = {
    s1: { id: 's1', needsAction: 'which repo?' },
    s2: { id: 's2', archived: true },
  };
  const desk = { get: (id: string) => live[id] } as unknown as DesktopIndex;
  const v = view(items, match(items, [e1, e2]), desk);
  assert.equal(v[1].look, 'question');
  assert.equal(v[1].question, 'which repo?');
  assert.equal(v[2].look, 'done');
  assert.match(v[2].inline ?? '', /^done/);
});
