import { strict as assert } from 'assert';
import { test } from 'node:test';
import { parse } from '../model';
import { ack, Entry, match } from '../sidecar';
import { newWork, todo, workKeys } from '../todo';

function keysFor(src: string, entries: Entry[] = []) {
  const items = parse(src);
  return workKeys(todo(items, match(items, entries)));
}

test('new work is a new go line, an edit or a deletion, not a move or a question', () => {
  const base = `# A\n- first !\n- second\n`;
  const baseline = keysFor(base);
  assert.equal(baseline.size, 1);

  assert.deepEqual(newWork(baseline, keysFor(base)), []);
  assert.deepEqual(newWork(baseline, keysFor(`# A\n- second\n- first !\n`)), [], 'moving a line is not new');
  assert.equal(newWork(baseline, keysFor(`# A\n- first !\n- second !\n`)).length, 1, 'marking a line is new');
  assert.deepEqual(newWork(baseline, keysFor(`# A\n- second\n`)), [], 'unmarking a line is not new');

  const items = parse(base);
  const e: Entry = { id: 'x', key: '', text: '', parentKey: '', status: 'question', question: 'which repo?', updated: '' };
  ack(e, items[1]);
  const withEntry = keysFor(base, [e]);
  assert.equal(withEntry.size, 0, 'an open question is not work for the coordinator');
  assert.equal(newWork(withEntry, keysFor(`# A\n- first one !\n- second\n`, [e])).length, 1, 'an edit is new');
  assert.equal(newWork(withEntry, keysFor(`# A\n- second\n`, [e])).length, 1, 'a deletion is new');
});
