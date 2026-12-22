import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/room.js';
import { stable } from '../js/logic.js';

const g = {
  id: 'grp1', name: 'Test', theme: 'quitte', currency: 'EUR', updatedAt: 1,
  members: [{ id: 'anna', name: 'Anna', updatedAt: 1 }],
  extras: [{ id: 'catzabcde', type: 'category', name: 'Kinder', icon: 'baby', updatedAt: 1 }, { id: 'period', type: 'period', from: '2026-01-01', to: '', updatedAt: 1 }],
  entries: [{ id: 'aaaa', type: 'expense', title: 'Käse', amount: 100, paidBy: 'anna', date: '2026-01-02', category: 'food', mode: 'equal', parts: { anna: 1 }, updatedAt: 1 }],
};

test('Gruppe zerlegen und wieder zusammensetzen', () => {
  assert.equal(stable(R.fromItems(R.toItems(g))), stable(g));
});

test('Verschlüsseln: nur mit passendem Geheimnis und Namen lesbar', async () => {
  const s = R.newSecret();
  assert.ok(R.isSecret(s));
  const a = await R.openRoom(s), b = await R.openRoom(R.newSecret());
  const box = await a.seal('e-aaaa', g.entries[0]);
  assert.match(a.room, /^[0-9a-f]{64}$/);
  assert.notEqual(a.room, b.room);
  assert.deepEqual(await a.unseal('e-aaaa', box), g.entries[0]);
  assert.equal(new TextDecoder().decode(box).includes('Käse'), false);
  await assert.rejects(b.unseal('e-aaaa', box));
  await assert.rejects(a.unseal('e-bbbb', box));
});
