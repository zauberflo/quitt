// Verschickt Benachrichtigungen für Quitt (Cloudflare Worker, ohne Abhängigkeiten).
//
// Er sieht nur Empfängeradressen und verschlüsselte Texte und speichert nichts.
// Verwendet ausschließlich Web-Standards (fetch, WebCrypto) und läuft deshalb
// auch bei anderen Anbietern, die solche Module ausführen.
//
// Einrichtung: ohne VAPID_KEY zeigt die Adresse des Workers einen neuen
// Schlüssel an. Diesen als Secret mit dem Namen VAPID_KEY speichern.

const APP = 'https://zauberflo.github.io';
const CONTACT = 'https://zauberflo.github.io/quitt/';
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const MAX_MESSAGES = 40;

const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (s) => new TextEncoder().encode(s);

/** VAPID_KEY = privater Teil und öffentlicher Punkt, durch einen Punkt getrennt. */
async function newKey() {
  const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return `${d}.${b64(await crypto.subtle.exportKey('raw', pair.publicKey))}`;
}
function readKey(env) {
  const [, d, pub] = /^([\w-]{43})\.([\w-]{87})$/.exec((env.VAPID_KEY ?? '').trim()) ?? [];
  return d ? { d, pub } : null;
}
async function signer({ d, pub }) {
  const p = unb64(pub);
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d, x: b64(p.slice(1, 33)), y: b64(p.slice(33)) }, EC, false, ['sign']);
  const cache = new Map();
  return (origin) => {
    if (!cache.has(origin)) {
      cache.set(origin, (async () => {
        const claims = { aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACT };
        const head = `${b64(text('{"typ":"JWT","alg":"ES256"}'))}.${b64(text(JSON.stringify(claims)))}`;
        return `vapid t=${head}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(head)))}, k=${pub}`;
      })());
    }
    return cache.get(origin);
  };
}

async function deliver(message, auth) {
  let url, body;
  try { url = new URL(message.endpoint); body = unb64(message.body); } catch { return 400; }
  if (url.protocol !== 'https:' || url.port || !HOSTS.test(url.hostname) || !body.length || body.length > 4096) return 400;
  try {
    const res = await fetch(url, {
      method: 'POST', redirect: 'manual', body,
      headers: { Authorization: await auth(url.origin), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '259200', Urgency: 'normal' },
    });
    return res.status;
  } catch { return 502; }
}

const page = (body) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Quitt</title><body style="font:17px/1.5 system-ui;max-width:36em;margin:2em auto;padding:0 1em">${body}`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env) {
    const cors = { 'Access-Control-Allow-Origin': env.APP_ORIGIN ?? APP, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    const json = (data, status = 200) => Response.json(data, { status, headers: cors });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const key = readKey(env);
    if (request.method === 'GET' && new URL(request.url).pathname === '/key') return key ? json({ key: key.pub }) : json({ error: 'VAPID_KEY fehlt' }, 503);
    if (request.method === 'GET') {
      if (key) return page('<h1>Alles bereit</h1><p>Die Benachrichtigungen für Quitt sind eingerichtet. Schick jetzt die Adresse dieser Seite an Claude.</p>');
      return page(`<h1>Fast fertig</h1>${env.VAPID_KEY ? '<p><b>Der gespeicherte VAPID_KEY ist unvollständig. Bitte noch einmal ganz kopieren.</b></p>' : ''}<p>Speichere diesen Schlüssel im Worker unter <b>Settings → Variables and Secrets</b> als <b>Secret</b> mit dem Namen <b>VAPID_KEY</b>. Gib ihn nicht weiter.</p><p><textarea readonly rows="4" style="width:100%;font:15px monospace" onclick="this.select()">${await newKey()}</textarea></p><p>Lade diese Seite danach neu.</p>`);
    }
    if (request.method !== 'POST') return json({ error: 'Nicht erlaubt' }, 405);
    if (request.headers.get('Origin') !== cors['Access-Control-Allow-Origin']) return json({ error: 'Nicht erlaubt' }, 403);
    if (!key) return json({ error: 'VAPID_KEY fehlt' }, 503);
    let messages;
    try { ({ messages } = await request.json()); } catch { /* unten */ }
    if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) return json({ error: 'Ungültig' }, 400);
    const auth = await signer(key);
    return json({ status: await Promise.all(messages.map((m) => deliver(m ?? {}, auth))) });
  },
};
