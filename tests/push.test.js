import test from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, enqueue, flush } from '../js/push.js';
import worker from '../worker/push-worker.js';
import { NOBODY, pushTargets, sanitizeGroup } from '../js/logic.js';

const unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const b64 = (b) => Buffer.from(b).toString('base64url');
const PUB = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';

test('Verschlüsselung entspricht dem Beispiel aus RFC 8291', async () => {
  const pub = unb64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = {
    publicKey: await crypto.subtle.importKey('raw', pub, EC, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)) }, EC, false, ['deriveBits']),
  };
  const out = await encrypt('When I grow up, I want to be a watermelon', { p256dh: PUB, auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { pair, salt: unb64('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

const ORIGIN = 'https://zauberflo.github.io';
const post = (messages, env, origin = ORIGIN) => worker.fetch(new Request('https://w.example/', { method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ messages }) }), env);

test('Worker: Einrichtung, Unterschrift, nur erlaubte Ziele', async (t) => {
  const page = await (await worker.fetch(new Request('https://w.example/'), {})).text();
  const env = { VAPID_KEY: `  ${/>([\w-]{43}\.[\w-]{87})</.exec(page)[1]}\n` };
  assert.equal((await worker.fetch(new Request('https://w.example/key'), {})).status, 503);
  const { key } = await (await worker.fetch(new Request('https://w.example/key'), env)).json();
  assert.equal((await (await worker.fetch(new Request('https://w.example/'), env)).text()).includes(env.VAPID_KEY.trim().slice(0, 43)), false);

  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { calls.push([String(url), init]); return new Response(null, { status: String(url).includes('apple') ? 201 : 410 }); });
  const res = await post([
    { endpoint: 'https://web.push.apple.com/abc', body: 'AAAA' }, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', body: 'AAAA' },
    { endpoint: 'https://evil.example/push.apple.com/', body: 'AAAA' }, { endpoint: 'http://web.push.apple.com/', body: 'AAAA' },
    { endpoint: 'https://web.push.apple.com.evil.example/', body: 'AAAA' }, null], env);
  assert.deepEqual((await res.json()).status, [201, 410, 400, 400, 400, 400]);
  assert.equal(calls.length, 2);

  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(calls.find(([u]) => u.includes('apple'))[1].headers.Authorization);
  assert.equal(k, key);
  const [h, c, s] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://web.push.apple.com');
  const pub = await crypto.subtle.importKey('raw', unb64(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, unb64(s), new TextEncoder().encode(`${h}.${c}`)), true);

  assert.equal((await post([{ endpoint: 'https://web.push.apple.com/abc', body: 'AAAA' }], env, 'https://evil.example')).status, 403);
  assert.equal((await post(Array(41).fill({}), env)).status, 400);
  assert.equal(calls.length, 2);
});

test('Empfänger: nicht ich, nicht abgemeldet, nur mit aktuellem Link', () => {
  const p = (n, o) => ({ id: `push${String(n).repeat(10)}`, type: 'push', member: 'anna', endpoint: 'https://web.push.apple.com/x', p256dh: PUB, auth: 'BTBZMqHH6r4Tts7J_aSIgg', room: 'a'.repeat(16), updatedAt: 1, ...o });
  const g = sanitizeGroup({ id: 'grp1', members: [{ id: 'anna', name: 'A' }], entries: [
    p(1), p(2, { member: 'bene' }), p(3, { deleted: true }), p(4, { room: 'b'.repeat(16) }), p(5), p(6, { endpoint: 'https://evil.example/' })] });
  assert.equal(g.extras.length, 5);
  assert.deepEqual(pushTargets(g, 'a'.repeat(16), { device: '5555555555', me: 'bene' }).map((x) => x.id), ['push1111111111']);
});

test('Empfänger: ein Gerät ohne „Ich“ bekommt auch Einträge der ersten Person', () => {
  const g = sanitizeGroup({ id: 'grp1', members: [{ id: 'anna', name: 'A' }], entries: [
    { id: 'push1111111111', type: 'push', member: NOBODY, endpoint: 'https://web.push.apple.com/x', p256dh: PUB, auth: 'BTBZMqHH6r4Tts7J_aSIgg', room: 'a'.repeat(16), updatedAt: 1 }] });
  assert.equal(pushTargets(g, 'a'.repeat(16), { device: '5555555555', me: 'anna' }).length, 1);
});

test('Ausgang: was während des Versands dazukommt, geht gleich mit', async (t) => {
  const box = new Map(), before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) } });
  t.after(() => { if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage; });
  const sent = [];
  const handle = async ({ entry }) => {
    sent.push(entry);
    if (entry === 'eins') { enqueue({ gid: 'grp1', entry: 'zwei' }); await flush(handle); }
    return true;
  };
  enqueue({ gid: 'grp1', entry: 'eins' });
  await flush(handle);
  assert.deepEqual(sent, ['eins', 'zwei']);
  assert.equal(box.get('quitt.outbox'), '[]');
});
