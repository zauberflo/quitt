// Automatische Sicherung aller Gruppen. Der lokale Speicher bleibt führend; in
// Firestore liegt je Gruppe ein verschlüsselter Datensatz. Den Schlüssel kennt
// der persönliche Link oder, bei einem Benutzerprofil, das Profil (js/account.js).
// Läuft über die REST-Schnittstelle: Nur sie lehnt ein Schreiben ab, wenn ein
// anderes Gerät inzwischen etwas gesichert hat, und lädt kein SDK nach.
import { firebaseConfig } from './firebase-config.js';
import { mergeGroups, pack, sanitizeGroup, stable, unpack } from './logic.js';
import { isSecret, openRoom } from './room.js';

const { projectId, apiKey, emulator } = firebaseConfig ?? {};
const ROOT = `projects/${projectId}/databases/(default)/documents`;
const HOST = `${emulator ? `http://localhost:${emulator}` : 'https://firestore.googleapis.com'}/v1/`;
const MAX_BYTES = 690000; // knapp unter der Grenze in firestore.rules

/* ---------- Firestore ---------- */

/** `code`: `offline`, `conflict`, `denied`, `missing` oder `error`. */
export class CloudError extends Error { constructor(code, detail = code) { super(detail); this.code = code; } }

export async function rest(path, { method = 'GET', body, token } = {}) {
  let res;
  try {
    res = await fetch(`${HOST}${path}${path.includes('?') ? '&' : '?'}key=${apiKey}`, {
      method, cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
    if (res.ok) return await res.json();
  } catch (e) { throw new CloudError('offline', String(e)); }
  const { error } = await res.json().catch(() => ({}));
  const code = { NOT_FOUND: 'missing', FAILED_PRECONDITION: 'conflict', ABORTED: 'conflict', ALREADY_EXISTS: 'conflict', PERMISSION_DENIED: 'denied' }[error?.status] ?? 'error';
  throw new CloudError(code, `${res.status} ${error?.message ?? ''}`);
}
const commit = (writes) => rest(`${ROOT}:commit`, { method: 'POST', body: { writes } });
export const docPath = (path) => `${ROOT}/${path}`;

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function open(secret) {
  const box = await openRoom(secret, 'vault-');
  const dir = `${ROOT}/vaults/${box.room}/groups`;
  return {
    async list() {
      const docs = [];
      let next = '';
      do {
        const page = await rest(`${dir}?pageSize=100${next && `&pageToken=${encodeURIComponent(next)}`}`);
        docs.push(...(page.documents ?? []));
        next = page.nextPageToken ?? '';
      } while (next);
      return docs.map((d) => ({ name: d.name.split('/').at(-1), path: d.name, time: d.updateTime, bytes: d.fields?.d?.bytesValue ?? '' }));
    },
    read: async ({ name, bytes }) => unpack(await box.unsealBytes(name, fromB64(bytes))),
    seal: async (name, value) => box.sealBytes(name, await pack(value)),
    write: (name, bytes, currentDocument) => ({
      update: { name: `${dir}/${name}`, fields: { u: { integerValue: String(Date.now()) }, d: { bytesValue: toB64(bytes) } } }, currentDocument,
    }),
  };
}

/** Legt eine leere Sicherung an. Gibt es sie schon, bleibt sie, wie sie ist. */
export async function create(secret) {
  const vault = await open(secret);
  try { await commit([vault.write('meta', await vault.seal('meta', { v: 1 }), { exists: false })]); } catch (e) { if (e.code !== 'conflict') throw e; }
}
export const exists = async (secret) => (await (await open(secret)).list()).some((d) => d.name === 'meta');
/** Löscht die Sicherung auf dem Server, in einem Zug und samt Inhalt. */
export async function destroy(secret) {
  const docs = await (await open(secret)).list();
  if (docs.length) await commit(docs.map((d) => ({ delete: d.path })));
}

/* ---------- Abgleich ---------- */

const hash = (s) => { // cyrb53: erkennt Änderungen, schützt nichts
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};
const byId = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
const linkOf = (x) => `${x.me ?? ''}|${x.secret ?? ''}`;
/** Gleicher Inhalt, gleiches Kennzeichen, egal in welcher Reihenfolge. */
export function fingerprint(x) {
  const g = sanitizeGroup(x.group);
  return hash(stable([{ ...g, members: byId(g.members), entries: byId(g.entries), extras: byId(g.extras) }, linkOf(x)]));
}

/**
 * Entscheidet für eine Gruppe, was hier gilt und was zu sichern ist.
 * `local`/`remote`: `{ group, me, secret }` oder `null`; `remote.gone`: anderswo entfernt.
 * `base`: Stand, den dieses Gerät zuletzt mit der Sicherung gemeinsam hatte.
 */
export function reconcile(local, remote, base, removed = false) {
  if (removed && !local) return { keep: null, write: !!remote && !remote.gone };
  if (!local) return { keep: remote?.gone ? null : remote, write: false };
  if (!remote) return { keep: local, write: true };
  // Anderswo entfernt: hier auch, außer es kam seitdem etwas dazu.
  if (remote.gone) return base?.h === fingerprint(local) ? { keep: null, write: false } : { keep: local, write: true };
  // Wer ich bin und der Zugang zur geteilten Gruppe: Es gilt, was sich zuletzt geändert hat.
  const mine = base?.link !== undefined && base.link !== linkOf(local);
  const [first, second] = mine ? [local, remote] : [remote, local];
  const keep = { group: mergeGroups(local.group, remote.group), me: first.me ?? second.me, secret: first.secret ?? second.secret };
  return { keep, write: fingerprint(keep) !== fingerprint(remote) };
}

let hooks; // { state, sampleId, apply(gid, keep), changed(), status(), closed() }
export const init = (h) => { hooks = h; };
export const enabled = !!firebaseConfig;

let problem = ''; // '', 'offline', 'denied', 'big' oder 'error'
export const trouble = () => problem;

const localOf = ({ groups, me, cloud }, gid) => (groups[gid] ? { group: groups[gid], me: me[gid], secret: cloud[gid] } : null);
const localIds = (state) => Object.keys(state.groups).filter((id) => id !== hooks.sampleId());

/** Was seit der letzten Sicherung hier geändert wurde. */
export function pending() {
  const { state } = hooks, v = state.vault;
  if (!v) return [];
  return [...new Set([...localIds(state).filter((id) => v.base[id]?.h !== fingerprint(localOf(state, id))), ...v.gone])];
}

async function read(vault, doc) {
  const raw = await vault.read(doc);
  if (raw.gone) return { gone: true };
  const group = sanitizeGroup(raw.group);
  return { group, me: group.members.some((m) => m.id === raw.me) ? raw.me : undefined, secret: isSecret(raw.secret) ? raw.secret : undefined };
}

async function round(secret, full) {
  const { state } = hooks, current = () => state.vault?.secret === secret;
  const vault = await open(secret);
  const times = new Map(); // Gruppe → Zeitstempel des Datensatzes auf dem Server
  let ids = pending();
  if (full) {
    const docs = await vault.list();
    if (!current()) return;
    if (!docs.some((d) => d.name === 'meta')) { hooks.closed(); return; }
    const remote = new Map();
    for (const d of docs) {
      if (d.name === 'meta') continue;
      const gid = d.name.slice(2);
      times.set(gid, d.time);
      // Unlesbares nicht überschreiben, es könnte von einer neueren Fassung stammen.
      try { remote.set(gid, await read(vault, d)); } catch (e) { console.warn(d.name, e); remote.set(gid, null); }
    }
    if (!current()) return;
    // Ab hier ohne Unterbrechung, damit nichts dazwischenkommt.
    const v = state.vault;
    let changed = false;
    ids = [];
    for (const gid of new Set([...remote.keys(), ...localIds(state), ...v.gone])) {
      if (remote.get(gid) === null) continue;
      const local = localOf(state, gid), before = local && fingerprint(local);
      const { keep, write } = reconcile(local, remote.get(gid) ?? null, v.base[gid], v.gone.includes(gid));
      if ((keep && fingerprint(keep)) !== before) { hooks.apply(gid, keep); changed = true; }
      if (write) { ids.push(gid); continue; }
      v.gone = v.gone.filter((x) => x !== gid);
      if (keep) v.base[gid] = { h: fingerprint(keep), t: times.get(gid), link: linkOf(keep) }; else delete v.base[gid];
    }
    if (changed) hooks.changed();
  }
  let big = false;
  while (ids.length) {
    const jobs = [];
    for (const gid of ids.splice(0, 8)) {
      const local = localOf(state, gid);
      const mark = local && { h: fingerprint(local), link: linkOf(local) };
      const bytes = await vault.seal(`g-${gid}`, local ?? { gone: true });
      if (bytes.length > MAX_BYTES) { big = true; continue; }
      const time = full ? times.get(gid) : state.vault?.base[gid]?.t;
      // Entfernt, bevor es je gesichert war: Dort gibt es nichts zu löschen.
      if (!local && !time) { if (current()) state.vault.gone = state.vault.gone.filter((x) => x !== gid); continue; }
      jobs.push({ gid, mark, write: vault.write(`g-${gid}`, bytes, time ? { updateTime: time } : { exists: false }) });
    }
    if (!jobs.length) continue;
    if (!current()) return;
    // `meta` muss noch da sein: So lebt eine anderswo gelöschte Sicherung nicht wieder auf.
    const { writeResults } = await commit([vault.write('meta', await vault.seal('meta', { v: 1 }), { exists: true }), ...jobs.map((j) => j.write)]);
    if (!current()) return;
    const v = state.vault;
    jobs.forEach(({ gid, mark }, i) => {
      if (mark) v.base[gid] = { ...mark, t: writeResults[i + 1].updateTime }; else delete v.base[gid];
      if (mark || !state.groups[gid]) v.gone = v.gone.filter((x) => x !== gid);
    });
  }
  if (!current()) return;
  if (!big) state.vault.at = Date.now();
  problem = big ? 'big' : '';
}

let running = null, again = null; // höchstens ein Durchgang gleichzeitig
/** Sichert Geändertes; mit `full` holt es vorher den Stand der anderen Geräte. */
export function sync(full = false) {
  if (!enabled || !hooks.state.vault) return Promise.resolve();
  if (running) { again = { full: full || !!again?.full }; return running; }
  running = (async () => {
    let todo = { full };
    for (let tries = 0; todo && hooks.state.vault; ) {
      again = null;
      const { secret } = hooks.state.vault;
      try {
        await round(secret, todo.full);
        todo = again;
      } catch (e) {
        if (hooks.state.vault?.secret !== secret) { todo = again; continue; }
        // Ein anderes Gerät war schneller, oder die Sicherung ist weg: alles neu holen.
        if (['conflict', 'missing'].includes(e.code) && tries++ < 4) { todo = { full: true }; continue; }
        console.warn(e);
        problem = ['offline', 'denied'].includes(e.code) ? e.code : 'error';
        todo = null;
      }
    }
  })().finally(() => { running = null; again = null; hooks.status(); });
  return running;
}

let timer;
/** Nach einer Eingabe: kurz sammeln, dann sichern. */
export function soon() {
  if (!enabled || !hooks.state.vault) return;
  clearTimeout(timer);
  timer = setTimeout(() => { if (pending().length) sync(); }, 1500);
}
/** Beim Verlassen der App nicht mehr warten. */
export function flush() { clearTimeout(timer); if (hooks.state.vault && pending().length) sync(); }
