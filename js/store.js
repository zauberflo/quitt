// Speichert alles lokal im Browser. `me` (wer bin ich in welcher Gruppe)
// bleibt auf dem Gerät und wird nie mitgeteilt.
import { sanitizeGroup, mergeGroups } from './logic.js';

const KEY = 'quitt.v1';
export const state = { groups: {}, me: {} };

export function load() {
  state.groups = {}; state.me = {};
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
}
export function save() {
  localStorage.setItem(KEY, JSON.stringify({ groups: state.groups, me: state.me }));
}
export function absorb(group) {
  const old = state.groups[group.id];
  state.groups[group.id] = old ? mergeGroups(old, group) : group;
}
export function upsert(list, item) {
  const next = { ...item, updatedAt: Date.now() };
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) list.push(next); else list[i] = next;
}
export const onExternalChange = (fn) =>
  addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { load(); fn(); } });
