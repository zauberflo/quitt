import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseRows, plan, toCsv, decodeText } from '../js/csv.js';
import { balances, sanitizeGroup, stable } from '../js/logic.js';

// Aufbau wie im deutschen Splitwise-Export, Inhalt erfunden.
const DE = `Notiz: enthält keine Gruppenausgaben

Datum,Beschreibung,Kategorie,Kosten,Währung,Anna,Ben

2026-01-02,Miete ,Allgemein,100.00,EUR,50.00,-50.00
2026-01-03,"Käse, Wein",Lebensmittel,10.01,EUR,-5.01,5.01
2026-01-04,Schuhe,Allgemein,70.00,EUR,70.00,-70.00
2026-01-05,Ben hat gezahlt,Zahlung,20.00,EUR,-20.00,20.00
2026-01-05,Doppelt,Allgemein,2.00,EUR,1.00,-1.00
2026-01-05,Doppelt,Allgemein,2.00,EUR,1.00,-1.00

2026-01-31,Gesamtbilanz, , ,EUR,96.99,-96.99
`;
const build = (file, set, group) => {
  const p = plan(file.people, set, group);
  return sanitizeGroup({ id: 'grpx', name: 'x', theme: 'quitte', currency: set.currency, updatedAt: 1, ...group,
    members: [...(group?.members ?? []), ...p.members.map((m) => ({ ...m, updatedAt: 1 }))], entries: [...(group?.entries ?? []), ...p.entries] });
};
const byName = (g) => { const b = balances(g); return Object.fromEntries(g.members.map((m) => [m.name, b[m.id]])); };

test('Splitwise-Datei: Zahler, Anteile, Kategorien, Salden', () => {
  const f = parseCsv(DE);
  assert.deepEqual(f.people, ['Anna', 'Ben']);
  assert.deepEqual(f.skipped, []);
  const [s] = f.sets;
  assert.equal(s.matches, true);
  assert.deepEqual(s.entries.map((e) => [e.type, e.paidBy, e.category]), [
    ['expense', '0', 'home'], ['expense', '1', 'groceries'], ['expense', '0', 'other'], ['payment', '1', undefined], ['expense', '0', 'other'], ['expense', '0', 'other']]);
  const g = build(f, s);
  assert.deepEqual(byName(g), { Anna: 9699, Ben: -9699 });
  assert.deepEqual(g.entries.map((e) => e.mode), ['equal', 'equal', 'equal', undefined, 'equal', 'equal']);
  assert.equal(g.entries[1].title, 'Käse, Wein');
});

test('Nochmal importieren ergänzt nur Neues, auch nach dem Löschen', () => {
  const f = parseCsv(DE), g = build(f, f.sets[0]);
  g.entries[0].deleted = true;
  assert.deepEqual([plan(f.people, f.sets[0], g).entries.length, plan(f.people, f.sets[0], g).known], [0, 6]);
  const more = parseCsv(DE.replace('2026-01-31,G', '2026-01-06,Doppelt,Allgemein,2.00,EUR,1.00,-1.00\n2026-01-31,G'));
  const p = plan(more.people, more.sets[0], g);
  assert.equal(p.entries.length, 1);
  assert.equal(p.members.length, 0);
});

test('Mehrere Zahler und Währungen, unlesbare Zeilen', () => {
  const f = parseCsv(`Date,Description,Category,Cost,Currency,A,B,C
2026-01-01,Dinner,Dining out,90.00,EUR,20.00,10.00,-30.00
2026-01-01,Taxi,Taxi,30.00,CHF,20.00,-10.00,-10.00
2026-01-01,Kaputt,General,10.00,EUR,5.00,-4.00,0.00
2026-02-31,Datum,General,10.00,EUR,5.00,-5.00,0.00
2026-01-01,Yen,General,10.00,JPY,5.00,-5.00,0.00`);
  assert.deepEqual(f.skipped, ['Kaputt', 'Datum', 'Yen']);
  const eur = f.sets.find((s) => s.currency === 'EUR');
  assert.equal(eur.entries.reduce((s, e) => s + e.amount, 0), 9000);
  assert.deepEqual(byName(build(f, eur)), { A: 2000, B: 1000, C: -3000 });
  assert.equal(f.sets.length, 2);
  assert.throws(() => parseCsv('a,b\n1,2'));
});

test('Quitt-Export lässt sich verlustfrei wieder einlesen', () => {
  const m = ['Anna', 'Ben; "B"', 'Cleo'].map((name, i) => ({ id: `per${i}`, name, updatedAt: 1 }));
  const e = (id, o) => ({ id, type: 'expense', title: id, amount: 1000, paidBy: 'per0', date: '2026-01-01', category: 'fun', mode: 'equal', parts: { per0: 1, per1: 1, per2: 1 }, updatedAt: 1, ...o });
  const g = { id: 'grp1', name: 'T', theme: 'quitte', currency: 'EUR', updatedAt: 1, members: m, entries: [
    e('aaaa'), e('bbbb', { title: '=1+1', mode: 'shares', parts: { per1: 1, per2: 2 } }), e('cccc', { parts: { per0: 1 }, title: 'Nur "ich"; allein' }),
    e('dddd', { deleted: true }), { id: 'eeee', type: 'payment', amount: 123456, paidBy: 'per2', to: 'per0', date: '2026-01-02', updatedAt: 1 }] };
  const f = parseCsv(toCsv(g));
  assert.equal(f.sets[0].matches, true);
  assert.deepEqual(f.skipped, []);
  assert.equal(plan(f.people, f.sets[0], g).entries.length, 0);
  assert.equal(stable(byName(build(f, f.sets[0]))), stable(byName(g)));
  // Von Excel umformatiertes Datum
  assert.equal(parseCsv(toCsv(g).replace('2026-01-02', '02.01.2026')).sets[0].entries.at(-1).date, '2026-01-02');
});

test('Zeichensätze und Anführungszeichen', () => {
  assert.equal(decodeText(Uint8Array.of(0x4b, 0xe4, 0x73, 0x65)), 'Käse');
  assert.deepEqual(parseRows('a,"b ""x""\nc"\r\n1,2'), [['a', 'b "x"\nc'], ['1', '2']]);
});
