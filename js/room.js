// Verschlüsselung und Zerlegung einer Gruppe in einzelne Datensätze.
// Aus dem Geheimnis im Einladungslink entstehen Raumkennung und Schlüssel;
// Firebase sieht nur die Raumkennung, Zeitstempel und verschlüsselte Inhalte.
import { sanitizeGroup, stable } from './logic.js';

const enc = new TextEncoder(), dec = new TextDecoder();
export const isSecret = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{22}$/.test(s);
export const newSecret = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 22);

/** Kurzes Kennzeichen des Links, um Geräte einem Raum zuzuordnen. */
export async function roomTag(secret) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(`quitt:push:${secret}`));
  return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** `kind` trennt die Datensicherung (`vault-`) von den geteilten Gruppen. */
export async function openRoom(secret, kind = '') {
  const digest = (label) => crypto.subtle.digest('SHA-256', enc.encode(`quitt:${kind}${label}:${secret}`));
  const room = Array.from(new Uint8Array(await digest('room')), (b) => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', await digest('key'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const box = {
    room,
    // Der Name des Datensatzes ist mit gesichert: Inhalte lassen sich nicht vertauschen.
    async sealBytes(name, bytes) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, key, bytes);
      const out = new Uint8Array(12 + body.byteLength);
      out.set(iv); out.set(new Uint8Array(body), 12);
      return out;
    },
    unsealBytes: async (name, bytes) => new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(name) }, key, bytes.slice(12))),
    seal: (name, value) => box.sealBytes(name, enc.encode(stable(value))),
    unseal: async (name, bytes) => JSON.parse(dec.decode(await box.unsealBytes(name, bytes))),
  };
  return box;
}

export function toItems(g) {
  const { members, entries, extras = [], ...meta } = g;
  return new Map([['meta', meta], ...members.map((m) => [`m-${m.id}`, m]), ...[...entries, ...extras].map((e) => [`e-${e.id}`, e])]);
}
export function fromItems(items) {
  const pick = (p) => [...items].filter(([k]) => k.startsWith(p)).map(([, v]) => v);
  return sanitizeGroup({ ...items.get('meta'), members: pick('m-'), entries: pick('e-') });
}
