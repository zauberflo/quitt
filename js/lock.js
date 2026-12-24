// Optionale PIN. Sie ist ein Sichtschutz für dieses Gerät und verschlüsselt
// nichts: Eine kurze PIN wäre dafür zu schnell durchprobiert.
import { t } from './i18n.js';

const KEY = 'quitt.pin';
const TRIES = 5, WAIT = 30000;

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (v) => localStorage.setItem(KEY, JSON.stringify(v));
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

async function hash(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200000 }, key, 256));
}

export const hasPin = () => !!read();
export const isPin = (s) => /^\d{4,8}$/.test(s);
export const clearPin = () => localStorage.removeItem(KEY);
export async function setPin(pin) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  write({ salt, hash: await hash(pin, salt), fails: 0, until: 0 });
}
/** Liefert null bei richtiger PIN, sonst eine Meldung. */
export async function checkPin(pin) {
  const p = read();
  if (!p) return null;
  const left = Math.min(p.until - Date.now(), WAIT);
  if (left > 0) return t`Zu viele Versuche. Warte noch ${Math.ceil(left / 1000)} Sekunden.`;
  if (await hash(pin, p.salt) === p.hash) { write({ ...p, fails: 0, until: 0 }); return null; }
  const fails = p.fails + 1;
  write({ ...p, fails: fails % TRIES, until: fails >= TRIES ? Date.now() + WAIT : 0 });
  return fails >= TRIES ? t`Zu viele Versuche. Warte ${WAIT / 1000} Sekunden.` : t`Diese PIN stimmt nicht.`;
}
