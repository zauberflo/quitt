import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOPICS, pieces } from '../js/help.js';
import { ICONS } from '../js/icons.js';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const parts = TOPICS.flatMap((t) => [...t.steps, t.note ?? ''].flatMap(pieces));

test('Hilfe nennt nur Beschriftungen, die es in der App gibt', () => {
  const foreign = ['Teilen', 'Zum Home-Bildschirm', 'App installieren', 'Zum Startbildschirm hinzufügen']; // vom Handy, nicht von Quitt
  for (const { label } of parts) {
    if (!label || foreign.includes(label.slice(1, -1))) continue;
    const text = label.slice(1, -1).replace(/[?]/g, '\\?');
    assert.match(app, new RegExp(`[>'\`}]${text}[<'\`$]`), `${label} fehlt in js/app.js`);
  }
});

test('Symbole und Aktionen der Hilfe sind vorhanden', () => {
  for (const name of [...TOPICS.map((t) => t.icon), ...parts.map((p) => p.icon).filter(Boolean)]) assert.ok(ICONS[name], name);
  const actions = app.slice(app.indexOf('const actions = {'));
  for (const { act } of TOPICS) if (act?.[1]) assert.match(actions, new RegExp(`(^|[\\s,])'?${act[1]}'?[:,]`), act[1]);
  assert.equal(new Set(TOPICS.map((t) => t.key)).size, TOPICS.length);
});
