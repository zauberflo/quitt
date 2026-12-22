// Live-Abgleich über Firestore. Der lokale Speicher bleibt führend: Quitt
// funktioniert ohne Netz weiter und holt den Abgleich später nach.
import { firebaseConfig } from './firebase-config.js';
import { newer, stable } from './logic.js';
import { openRoom, toItems, fromItems } from './room.js';

export const enabled = !!firebaseConfig;
const live = new Map(); // Gruppe → Verbindung
let hooks; // { getGroup, onRemote, onStatus }
let ready;

export const init = (h) => { hooks = h; };

const firestore = () => (ready ??= (async () => {
  const fb = await import('./vendor/firebase.js');
  const { emulator, ...config } = firebaseConfig;
  const db = fb.getFirestore(fb.initializeApp(config));
  if (emulator) fb.connectFirestoreEmulator(db, 'localhost', emulator);
  return { fb, db };
})().catch((e) => { ready = undefined; throw e; }));

async function decryptInto(items, docs, crypt) {
  await Promise.all(docs.map(async (d) => {
    try { items.set(d.id, await crypt.unseal(d.id, d.data().d.toUint8Array())); } catch { /* fremder oder defekter Datensatz */ }
  }));
}

// Das SDK wartet ohne Netz unbegrenzt; beim Teilen soll es eine Antwort geben.
const within = (ms, promise) => {
  let timer;
  const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('Zeitüberschreitung')), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
};

// Markiert einen Raum, dessen Zugang erneuert wurde. Als Buchung ist der
// Datensatz ungültig und fällt beim Zusammensetzen der Gruppe heraus.
const CLOSED = 'e-renewed';

/** Lädt eine Gruppe einmalig. `null`: unbekannt, `'renewed'`: Link ersetzt. */
export async function fetchGroup(secret) {
  const { fb, db } = await firestore();
  const crypt = await openRoom(secret);
  const snap = await within(12000, fb.getDocsFromServer(fb.collection(db, 'rooms', crypt.room, 'items')));
  const items = new Map();
  await decryptInto(items, snap.docs, crypt);
  if (items.has(CLOSED)) return 'renewed';
  return items.has('meta') ? fromItems(items) : null;
}

export const status = (gid) => live.get(gid)?.status;

function setStatus(gid, c, value) {
  if (c.status === value || live.get(gid) !== c) return;
  c.status = value;
  hooks.onStatus(gid);
}

export async function connect(gid, secret) {
  if (live.get(gid)?.secret === secret) return;
  disconnect(gid);
  const c = { secret, items: new Map(), sent: new Map(), online: false, queue: Promise.resolve(), stop: null, status: 'offline' };
  live.set(gid, c);
  try {
    const { fb, db } = await firestore();
    c.crypt = await openRoom(secret);
    if (live.get(gid) !== c) return;
    c.write = (name, bytes, u) => fb.setDoc(fb.doc(db, 'rooms', c.crypt.room, 'items', name), { u, d: fb.Bytes.fromUint8Array(bytes) });
    c.stop = fb.onSnapshot(fb.collection(db, 'rooms', c.crypt.room, 'items'), { includeMetadataChanges: true }, (snap) => {
      const docs = snap.docChanges().filter((x) => x.type !== 'removed').map((x) => x.doc);
      // Nacheinander verarbeiten, damit ältere Stände neuere nicht überholen.
      c.queue = c.queue.then(async () => {
        await decryptInto(c.items, docs, c.crypt);
        if (live.get(gid) !== c || c.status === 'renewed') return;
        if (c.items.has(CLOSED)) {
          // Ab hier nichts mehr annehmen oder senden; Lokales bleibt für den neuen Link erhalten.
          c.online = false;
          c.stop?.();
          setStatus(gid, c, 'renewed');
          return;
        }
        c.online = !snap.metadata.fromCache;
        setStatus(gid, c, c.online ? 'live' : 'offline');
        if (docs.length && c.items.has('meta')) {
          const g = fromItems(c.items);
          if (g.id === gid) hooks.onRemote(g);
        }
        if (c.online) push(gid);
      }).catch((e) => console.error(e));
    }, (e) => { console.error(e); setStatus(gid, c, 'error'); });
  } catch (e) {
    console.error(e);
    if (live.get(gid) === c) { setStatus(gid, c, 'error'); live.delete(gid); }
  }
}

export function disconnect(gid) {
  live.get(gid)?.stop?.();
  live.delete(gid);
}

/** Überträgt alles, was lokal neuer ist als der bekannte Stand in Firebase. */
export async function push(gid) {
  const c = live.get(gid), g = hooks.getGroup(gid);
  if (!c?.online || !g) return;
  await Promise.all([...toItems(g)].map(async ([name, value]) => {
    const remote = c.items.get(name), text = stable(value);
    if (c.sent.get(name) === text || (remote && (stable(remote) === text || newer(remote, value) === remote))) return;
    c.sent.set(name, text); // jeder Stand wird nur einmal gesendet
    try { await c.write(name, await c.crypt.seal(name, value), value.updatedAt); } catch (e) {
      // Abgelehnt, weil schon ein neuerer Stand da ist: der kommt über onSnapshot.
      if (e.code !== 'permission-denied') { c.sent.delete(name); setStatus(gid, c, 'error'); }
      console.warn(name, e.code ?? e);
    }
  }));
}

/** Legt den Raum an und kehrt erst zurück, wenn alles auf dem Server ist. */
export async function publish(g, secret) {
  const { fb, db } = await firestore();
  const crypt = await openRoom(secret);
  await within(12000, fb.getDocsFromServer(fb.collection(db, 'rooms', crypt.room, 'items'))); // erst prüfen, ob Firebase antwortet
  await within(30000, Promise.all([...toItems(g)].map(async ([name, v]) =>
    fb.setDoc(fb.doc(db, 'rooms', crypt.room, 'items', name), { u: v.updatedAt, d: fb.Bytes.fromUint8Array(await crypt.seal(name, v)) }))));
}

/** Sagt allen Geräten im alten Raum, dass es einen neuen Link gibt. */
export async function close(secret) {
  const { fb, db } = await firestore();
  const crypt = await openRoom(secret), u = Date.now();
  const d = fb.Bytes.fromUint8Array(await crypt.seal(CLOSED, { id: 'renewed', updatedAt: u }));
  await within(12000, fb.setDoc(fb.doc(db, 'rooms', crypt.room, 'items', CLOSED), { u, d }));
}
