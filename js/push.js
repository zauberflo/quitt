// Benachrichtigungen (Web Push). Jedes Gerät legt seine Empfangsadresse
// verschlüsselt in der Gruppe ab. Wer etwas einträgt, verschlüsselt den Text für
// jedes Gerät einzeln (RFC 8291); der Worker leitet ihn nur weiter.
import { pushUrl } from './push-config.js';

export const enabled = !!pushUrl;
export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const text = (s) => new TextEncoder().encode(s);
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength; }
  return out;
};
const hkdf = async (salt, secret, info, length) => new Uint8Array(await crypto.subtle.deriveBits(
  { name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), length * 8));

/** `fixed` gibt es nur für den Test mit den Werten aus dem Standard. */
export async function encrypt(message, { p256dh, auth }, fixed = {}) {
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  const receiver = unb64(p256dh);
  const pair = fixed.pair ?? await crypto.subtle.generateKey(EC, true, ['deriveBits']);
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', receiver, EC, false, []) }, pair.privateKey, 256);
  const ikm = await hkdf(unb64(auth), shared, concat(text('WebPush: info\0'), receiver, sender), 32);
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, concat(text(message), Uint8Array.of(2)));
  return concat(salt, Uint8Array.of(0, 0, 16, 0, sender.length), sender, body);
}

/* ---------- Dieses Gerät ---------- */

const DEVICE = 'quitt.device';
export function deviceId() {
  let id = localStorage.getItem(DEVICE);
  if (!/^[a-z0-9]{10}$/.test(id ?? '')) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('');
    localStorage.setItem(DEVICE, id);
  }
  return id;
}

let keyRequest;
/** Früh aufrufen: Safari erlaubt das Anmelden nur kurz nach dem Antippen. */
export const serverKey = () => (keyRequest ??= fetch(`${pushUrl}/key`).then(async (r) => {
  if (!r.ok) throw new Error(`Worker antwortet mit ${r.status}`);
  return (await r.json()).key;
}).catch((e) => { keyRequest = undefined; throw e; }));

/** Meldet das Gerät an (oder findet die bestehende Anmeldung) und liefert die Empfangsadresse. */
export async function subscribe() {
  const [reg, key] = await Promise.all([navigator.serviceWorker.ready, serverKey()]);
  let sub = await reg.pushManager.getSubscription();
  if (sub && b64(sub.options.applicationServerKey ?? new ArrayBuffer(0)) !== key) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(key) });
  return { endpoint: sub.endpoint, p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')) };
}

/** Meldet das Gerät beim Browser ganz ab, etwa wenn alle Daten gelöscht werden. */
export async function unsubscribe() {
  if (!enabled || !supported()) return;
  try { await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); } catch (e) { console.warn(e); }
}

/** Schickt an jedes Ziel `payload`. Liefert die Ziele, die es nicht mehr gibt. */
export async function send(targets) {
  if (!targets.length) return [];
  const messages = await Promise.all(targets.map(async ({ to, payload }) => ({ endpoint: to.endpoint, body: b64(await encrypt(JSON.stringify(payload), to)) })));
  const gone = [];
  for (let i = 0; i < messages.length; i += 40) {
    const res = await fetch(pushUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: messages.slice(i, i + 40) }),
      signal: AbortSignal.timeout?.(15000) }); // sonst blockiert eine hängende Anfrage alle weiteren
    if (!res.ok) throw new Error(`Worker antwortet mit ${res.status}`);
    (await res.json()).status.forEach((s, n) => {
      if (s === 404 || s === 410) gone.push(targets[i + n].to);
      else if (s >= 300) console.warn('Benachrichtigung abgelehnt:', s);
    });
  }
  return gone;
}

/* ---------- Ausgang: übersteht Funklöcher und Neustarts ---------- */

const OUTBOX = 'quitt.outbox', KEEP = 3 * 864e5;
const readBox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX)) ?? []; } catch { return []; } };
const writeBox = (list) => { try { localStorage.setItem(OUTBOX, JSON.stringify(list)); } catch { /* dann eben ohne Nachricht */ } };
export const enqueue = (note) => { if (enabled) writeBox([...readBox(), { ...note, at: Date.now() }]); };

let running = false, again = false;
/** `handle(note)`: true = erledigt, false = später noch einmal. */
export async function flush(handle) {
  if (!enabled) return;
  if (running) { again = true; return; } // inzwischen kam etwas dazu
  running = true;
  try {
    do {
      again = false;
      for (const note of readBox()) {
        let done = Date.now() - note.at > KEEP;
        if (!done) try { done = await handle(note); } catch (e) { console.warn(e); }
        if (done) writeBox(readBox().filter((n) => JSON.stringify(n) !== JSON.stringify(note)));
      }
    } while (again);
  } finally { running = false; }
}
