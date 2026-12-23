import test from 'node:test';
import assert from 'node:assert/strict';
import { duoPose, isDuo, railSide, roomAboveKeyboard } from '../js/screen.js';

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
test('Platz über der Tastatur', () => {
  assert.deepEqual(roomAboveKeyboard({ height: 370, offsetTop: 0, scale: 1 }, 678, 678), { height: 370, bottom: 308 });
  assert.deepEqual(roomAboveKeyboard({ height: 370, offsetTop: 100, scale: 1 }, 678, 678), { height: 370, bottom: 208 });
  assert.deepEqual(roomAboveKeyboard({ height: 370, offsetTop: 0, scale: 1 }, 678, 370), { height: 370, bottom: 0 }); // Seite schrumpft mit
});
test('keine Tastatur: Browserleisten, Zoom, unsinnige Werte', () => {
  for (const v of [{ height: 600, scale: 1 }, { height: 339, scale: 2 }, { height: -20, scale: 1 }]) assert.equal(roomAboveKeyboard({ offsetTop: 0, ...v }, 678, 678), null);
});
test('Seitenleiste nur, wo iOS eine Spalte meldet und genug Höhe da ist', () => {
  assert.equal(railSide(0, 84, 678), 'right');
  assert.equal(railSide(84, 0, 669), 'left');
  assert.equal(railSide(0, 0, 678), '');
  assert.equal(railSide(59, 59, 700), '');
  assert.equal(railSide(0, 84, 466), '');
});
