import test from 'node:test';
import assert from 'node:assert/strict';
import { duoPose, isDuo } from '../js/screen.js';

test('iPhone Duo: Spalte außen hochkant und innen quer, mit und ohne Streifen', () => {
  assert.equal(duoPose(382, 678).width, 466);
  assert.equal(duoPose(466, 678).width, 466);
  assert.equal(duoPose(867, 669).width, 951);
  assert.equal(duoPose(951, 669).width, 951);
});
test('offene Tastatur ändert die Haltung nicht', () => {
  assert.equal(duoPose(466, 340).width, 466);
  assert.equal(duoPose(951, 300).width, 951);
});
test('andere Haltungen und Geräte bleiben unberührt', () => {
  for (const [w, h] of [[669, 951], [678, 466], [470, 669], [390, 844], [440, 956], [956, 440], [768, 884]]) assert.equal(duoPose(w, h), null);
});
test('erkennt das Duo am Bildschirm, nicht andere iPhones', () => {
  assert.ok(isDuo({ width: 466, height: 678 }, 3));
  assert.ok(isDuo({ width: 951, height: 669 }, 3));
  assert.ok(!isDuo({ width: 440, height: 956 }, 3));
  assert.ok(!isDuo({ width: 466, height: 678 }, 1));
});
