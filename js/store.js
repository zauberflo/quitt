// Speichert alles lokal im Browser. `me` (wer bin ich in welcher Gruppe)
// bleibt auf dem Gerät und wird nie mitgeteilt. `cloud` enthält je live
// geteilter Gruppe das Geheimnis aus dem Einladungslink.
import { sanitizeGroup, mergeGroups } from './logic.js';
import { isSecret } from './room.js';

const KEY = 'quitt.v1';
// `fresh`: je Gruppe die Kennungen der Buchungen, die seit dem letzten Besuch dazukamen.
// `vault`: automatische Sicherung (js/backup.js) oder `null`. `secret` öffnet sie, `mail` steht
// nur bei einem Profil, `saved` sagt, ob der persönliche Link notiert ist, `at` ist der letzte
// Erfolg, `base` je Gruppe der zuletzt gesicherte Stand, `gone` hier entfernte Gruppen.
export const state = { groups: {}, me: {}, cloud: {}, fresh: {}, vault: null, wait: null };
export const newVault = (secret, mail = '') => ({ secret, mail, saved: !!mail, confirmed: !!mail, at: 0, base: {}, gone: [] });

// `wait`: Profil, dessen E-Mail-Adresse noch nicht bestätigt ist. Bis dahin sichert es nichts.
// `refresh` fragt den Stand ab (leer: neu anmelden), `adopt` übernimmt die Link-Sicherung.
export const newWait = (mail, refresh = '', adopt = false) => ({ mail, refresh, adopt });

/** Kennung der Beispielgruppe. Sie wird nie gespeichert. */
export const sample = { id: null };

// Frühere Versionen haben das Beispiel gespeichert. Nur die unveränderte Fassung entfernen.
const OLD_SAMPLE = 'Abendessen am Tejo|Fado-Abend|Ferienwohnung Alfama|Mietwagen nach Sintra|Pastéis de Belém|Tram & Metro|Wocheneinkauf|undefined';
const isOldSample = (g) => g.name === 'Lissabon' && g.members.map((m) => m.name).join() === 'Mia,Jonas,Leyla,Tom'
  && g.entries.every((e) => !e.deleted) && g.entries.map((e) => String(e.title)).sort().join('|') === OLD_SAMPLE;

export function load() {
  state.groups = {}; state.me = {}; state.cloud = {}; state.fresh = {}; state.vault = null; state.wait = null;
  const raw = localStorage.getItem(KEY);
  if (!raw) return;
  let data;
  try { data = JSON.parse(raw); } catch {
    localStorage.setItem(`${KEY}.defekt`, raw); // nichts stillschweigend überschreiben
    return;
  }
  for (const g of Object.values(data.groups ?? {})) {
    try { const c = sanitizeGroup(g); if (!data.cloud?.[c.id] && isOldSample(c)) continue; state.groups[c.id] = c; } catch { /* unlesbare Gruppe überspringen */ }
  }
  Object.assign(state.me, data.me);
  for (const [id, s] of Object.entries(data.cloud ?? {})) if (state.groups[id] && isSecret(s)) state.cloud[id] = s;
  for (const [id, list] of Object.entries(data.fresh ?? {})) if (state.groups[id] && Array.isArray(list)) state.fresh[id] = list;
  if (isSecret(data.vault?.secret)) state.vault = { ...newVault(data.vault.secret), ...data.vault };
  if (typeof data.wait?.mail === 'string') state.wait = { ...newWait(''), ...data.wait };
  // Die erste Fassung sicherte auch ohne Bestätigung: einmal neu anmelden, dann ist es geklärt.
  if (state.vault?.mail && !state.vault.confirmed) { state.wait = newWait(state.vault.mail); state.vault = null; }
}
export function save() {
  const { [sample.id]: _, ...groups } = state.groups;
  localStorage.setItem(KEY, JSON.stringify({ groups, me: state.me, cloud: state.cloud, fresh: state.fresh, vault: state.vault, wait: state.wait }));
}
export function wipe() {
  localStorage.removeItem('quitt.outbox');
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
