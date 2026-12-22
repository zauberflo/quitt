// Speichert alles lokal im Browser. `me` (wer bin ich in welcher Gruppe)
// bleibt auf dem Gerät und wird nie mitgeteilt. `cloud` enthält je live
// geteilter Gruppe das Geheimnis aus dem Einladungslink.
import { sanitizeGroup, mergeGroups } from './logic.js';
import { isSecret } from './room.js';

const KEY = 'quitt.v1';
export const state = { groups: {}, me: {}, cloud: {} };

export function load() {
  state.groups = {}; state.me = {}; state.cloud = {};
  const raw = localStorage.getItem(KEY);
  if (!raw) return;
  let data;
  try { data = JSON.parse(raw); } catch {
    localStorage.setItem(`${KEY}.defekt`, raw); // nichts stillschweigend überschreiben
    return;
  }
  for (const g of Object.values(data.groups ?? {})) {
    try { const c = sanitizeGroup(g); state.groups[c.id] = c; } catch { /* unlesbare Gruppe überspringen */ }
  }
  Object.assign(state.me, data.me);
  for (const [id, s] of Object.entries(data.cloud ?? {})) if (state.groups[id] && isSecret(s)) state.cloud[id] = s;
}
export function save() {
  localStorage.setItem(KEY, JSON.stringify({ groups: state.groups, me: state.me, cloud: state.cloud }));
}
export function wipe() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(`${KEY}.defekt`);
}
export function absorb(group) {
  const old = state.groups[group.id];
  // Am Objekt ändern, nicht ersetzen: offene Dialoge halten eine Referenz darauf.
  if (old) Object.assign(old, mergeGroups(old, group)); else state.groups[group.id] = group;
}
export function upsert(list, item) {
  const i = list.findIndex((x) => x.id === item.id);
  // Auch bei nachgehender Uhr muss die neue Fassung jünger sein als die alte.
  const next = { ...item, updatedAt: Math.max(Date.now(), (list[i]?.updatedAt ?? 0) + 1) };
  if (i < 0) list.push(next); else list[i] = next;
}
export const onExternalChange = (fn) =>
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { load(); fn(); } });
