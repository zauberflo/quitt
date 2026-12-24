import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fingerprint, reconcile } from '../js/backup.js';
import { pack, unpack } from '../js/logic.js';
import { newSecret, openRoom } from '../js/room.js';

const entry = (id, updatedAt = 1, title = id) => ({ id, type: 'expense', title, amount: 100, paidBy: 'anna', date: '2026-01-02', category: 'food', mode: 'equal', parts: { anna: 1 }, updatedAt });
const set = (entries, me = 'anna', secret) => ({
  group: { id: 'grp1', name: 'Test', theme: 'quitte', currency: 'EUR', updatedAt: 1, members: [{ id: 'anna', name: 'Anna', updatedAt: 1 }, { id: 'bert', name: 'Bert', updatedAt: 1 }], entries, extras: [] }, me, secret,
});
const baseOf = (x) => ({ h: fingerprint(x), link: `${x.me ?? ''}|${x.secret ?? ''}` });

test('Neues wird gesichert, Gesichertes wiederhergestellt', () => {
  const a = set([entry('aaaa')]);
  assert.deepEqual(reconcile(a, null), { keep: a, write: true });
  assert.deepEqual(reconcile(null, a), { keep: a, write: false });
  assert.equal(reconcile(a, a, baseOf(a)).write, false);
  assert.equal(fingerprint(set([entry('aaaa'), entry('bbbb')])), fingerprint(set([entry('bbbb'), entry('aaaa')])));
});

test('Änderungen zweier Geräte werden zusammengeführt', () => {
  const base = baseOf(set([entry('aaaa')]));
  const { keep, write } = reconcile(set([entry('aaaa', 5, 'neu')]), set([entry('aaaa'), entry('bbbb')]), base);
  assert.equal(write, true);
  assert.deepEqual(keep.group.entries.map((e) => e.title).sort(), ['bbbb', 'neu']);
});

test('Entfernte Gruppen verschwinden überall, außer es kam etwas dazu', () => {
  const a = set([entry('aaaa')]), more = set([entry('aaaa'), entry('bbbb')]);
  assert.deepEqual(reconcile(null, a, baseOf(a), true), { keep: null, write: true });
  assert.deepEqual(reconcile(a, { gone: true }, baseOf(a)), { keep: null, write: false });
  assert.deepEqual(reconcile(more, { gone: true }, baseOf(a)), { keep: more, write: true });
  assert.equal(reconcile(a, { gone: true }).write, true); // nach „Rückgängig“ oder neuem Beitritt
  assert.deepEqual(reconcile(null, { gone: true }), { keep: null, write: false });
});

test('Beim Zugang gilt die letzte Änderung', () => {
  const old = set([], 'anna', 'alt'), renewed = set([], 'anna', 'neu');
  assert.equal(reconcile(old, renewed, baseOf(old)).keep.secret, 'neu');
  assert.equal(reconcile(renewed, old, baseOf(old)).keep.secret, 'neu');
  assert.equal(reconcile(set([], undefined), set([], 'bert')).keep.me, 'bert');
});

test('Sicherung ist gepackt, verschlüsselt und von geteilten Gruppen getrennt', async () => {
  const s = newSecret(), vault = await openRoom(s, 'vault-'), room = await openRoom(s), a = JSON.parse(JSON.stringify(set([entry('aaaa')])));
  assert.notEqual(vault.room, room.room);
  const bytes = await vault.sealBytes('g-grp1', await pack(a));
  assert.deepEqual(await unpack(await vault.unsealBytes('g-grp1', bytes)), a);
  await assert.rejects(vault.unsealBytes('g-grp2', bytes));
  await assert.rejects(room.unsealBytes('g-grp1', bytes));
});

test('Neue Dateien sind offline dabei, und die Adressen sind erlaubt', () => {
  const file = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  for (const name of ['js/backup.js', 'js/account.js', 'datenschutz.html']) assert.ok(file('sw.js').includes(`'${name}'`), name);
  assert.match(file('index.html'), /connect-src[^;]*https:\/\/firestore\.googleapis\.com[^;]*https:\/\/identitytoolkit\.googleapis\.com[^;]*https:\/\/securetoken\.googleapis\.com/);
});
