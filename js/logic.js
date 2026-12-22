// Reine Rechenlogik – ohne DOM, damit sie sich mit `npm test` prüfen lässt.
// Alle Beträge sind ganze Cent.

export const CURRENCIES = ['EUR', 'CHF', 'USD', 'GBP', 'DKK', 'SEK', 'NOK', 'PLN', 'CZK', 'TRY', 'HUF', 'RON', 'EGP', 'THB', 'AUD', 'CAD'];
export const MODES = ['equal', 'exact', 'percent', 'shares'];
export const CATEGORIES = {
  food: 'Essen & Trinken', groceries: 'Einkauf', home: 'Wohnen', transport: 'Unterwegs',
  travel: 'Reise', stay: 'Unterkunft', fun: 'Freizeit', bills: 'Rechnungen',
  gift: 'Geschenke', health: 'Gesundheit', other: 'Sonstiges',
};
export const THEMES = ['quitte', 'pflaume', 'himbeere', 'salbei', 'himmel', 'aprikose'];
const MAX_CENTS = 1e11;

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('');

/** Versteht "12,50", "12.50", "1.234,56" und "1 234". Liefert Cent oder null. */
export function parseAmount(input) {
  let s = String(input ?? '').replace(/[\s€$£']/g, '');
  if (!s) return null;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = s.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents <= MAX_CENTS ? cents : null;
}

const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/**
 * Verteilt `amount` nach Gewichten, sodass die Summe auf den Cent stimmt.
 * Bei Gleichstand entscheidet `seed`, wer den Restcent trägt – so trifft es
 * nicht immer dieselbe Person, aber jedes Gerät rechnet gleich.
 */
export function allocate(amount, weights, seed = '') {
  const ids = Object.keys(weights).filter((id) => weights[id] > 0).sort();
  const total = ids.reduce((s, id) => s + weights[id], 0);
  const out = {};
  if (!total) return out;
  let rest = amount;
  const order = ids.map((id) => {
    const raw = (amount * weights[id]) / total;
    out[id] = Math.floor(raw + 1e-9);
    rest -= out[id];
    return { id, frac: Math.max(0, raw - out[id]), tie: hash(seed + id) };
  });
  order.sort((a, b) => (Math.abs(b.frac - a.frac) > 1e-6 ? b.frac - a.frac : a.tie - b.tie));
  for (let i = 0; i < rest; i++) out[order[i % order.length].id]++;
  return out;
}

export const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);

export function sharesOf(entry) {
  if (entry.mode === 'exact') return { ...entry.parts };
  return allocate(entry.amount, entry.parts, entry.id);
}

export const liveEntries = (g) => g.entries.filter((e) => !e.deleted);

/** Wer in Buchungen vorkommt, bleibt sichtbar – auch wenn anderswo entfernt. */
export function involved(g) {
  const ids = new Set();
  for (const e of liveEntries(g)) {
    ids.add(e.paidBy);
    if (e.type === 'payment') ids.add(e.to);
    else Object.keys(e.parts).forEach((id) => e.parts[id] > 0 && ids.add(id));
  }
  return ids;
}
export function membersOf(g) {
  const used = involved(g);
  return g.members.filter((m) => !m.deleted || used.has(m.id));
}

/** Positiv = bekommt Geld, negativ = schuldet Geld. */
export function balances(g) {
  const net = Object.fromEntries(membersOf(g).map((m) => [m.id, 0]));
  const add = (id, v) => { net[id] = (net[id] ?? 0) + v; };
  for (const e of liveEntries(g)) {
    add(e.paidBy, e.amount);
    if (e.type === 'payment') add(e.to, -e.amount);
    else for (const [id, v] of Object.entries(sharesOf(e))) add(id, -v);
  }
  return net;
}

/** Wenige Überweisungen, die alle Salden auf null bringen (höchstens n − 1). */
export function settlements(net) {
  const byAmount = (a, b) => b.v - a.v || (a.id < b.id ? -1 : 1);
  const plus = [], minus = [];
  for (const [id, v] of Object.entries(net)) {
    if (v > 0) plus.push({ id, v });
    if (v < 0) minus.push({ id, v: -v });
  }
  const out = [];
  // Genau passende Paare zuerst: spart eine Überweisung.
  for (const d of minus) {
    const c = plus.find((p) => p.v === d.v);
    if (c) { out.push({ from: d.id, to: c.id, amount: d.v }); c.v = d.v = 0; }
  }
  for (;;) {
    plus.sort(byAmount); minus.sort(byAmount);
    if (!plus[0]?.v || !minus[0]?.v) return out;
    const amount = Math.min(plus[0].v, minus[0].v);
    out.push({ from: minus[0].id, to: plus[0].id, amount });
    plus[0].v -= amount; minus[0].v -= amount;
  }
}

export function categoryTotals(g) {
  const t = {};
  for (const e of liveEntries(g)) if (e.type === 'expense') t[e.category] = (t[e.category] ?? 0) + e.amount;
  return Object.entries(t).sort((a, b) => b[1] - a[1]);
}

/* ---------- Zusammenführen ---------- */

/** JSON mit fester Schlüsselreihenfolge, damit gleiche Inhalte gleich aussehen. */
export const stable = (v) => JSON.stringify(v, (_, x) =>
  (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

// Der jüngere Stand gewinnt; bei Gleichstand entscheidet der Inhalt, damit
// beide Geräte unabhängig von der Reihenfolge beim selben Ergebnis landen.
export const newer = (a, b) => {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return stable(a) >= stable(b) ? a : b;
};
const mergeList = (a, b) => {
  const map = new Map(a.map((x) => [x.id, x]));
  for (const x of b) map.set(x.id, map.has(x.id) ? newer(map.get(x.id), x) : x);
  return [...map.values()];
};
const meta = ({ id, name, theme, currency, updatedAt }) => ({ id, name, theme, currency, updatedAt });
export function mergeGroups(a, b) {
  return { ...newer(meta(a), meta(b)), members: mergeList(a.members, b.members), entries: mergeList(a.entries, b.entries) };
}

/* ---------- Eingehende Daten prüfen ---------- */

const ID = /^[a-z0-9]{4,24}$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const time = (v) => (Number.isFinite(v) && v > 0 ? Math.min(v, Date.now() + 864e5) : 0);
const cents = (v) => Number.isInteger(v) && v > 0 && v <= MAX_CENTS;
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Baut aus fremden Daten (Link, Datei) eine saubere Gruppe oder wirft einen Fehler. */
export function sanitizeGroup(raw) {
  if (!raw || typeof raw !== 'object' || !ID.test(raw.id) || !Array.isArray(raw.members) || !Array.isArray(raw.entries)) {
    throw new Error('Keine gültigen Gruppendaten');
  }
  const flag = (x) => (x.deleted === true ? { deleted: true } : {});
  const members = raw.members.filter((m) => m && ID.test(m.id)).map((m) => ({
    id: m.id, name: str(m.name, 40) || '?', updatedAt: time(m.updatedAt), ...flag(m),
  }));
  const known = new Set(members.map((m) => m.id));
  const entries = [];
  for (const e of raw.entries) {
    if (!e || !ID.test(e.id) || !cents(e.amount) || !known.has(e.paidBy) || !isDate(e.date)) continue;
    const base = { id: e.id, amount: e.amount, paidBy: e.paidBy, date: e.date, updatedAt: time(e.updatedAt), ...flag(e) };
    if (e.type === 'payment') {
      if (known.has(e.to) && e.to !== e.paidBy) entries.push({ ...base, type: 'payment', to: e.to });
      continue;
    }
    if (!MODES.includes(e.mode) || !e.parts || typeof e.parts !== 'object') continue;
    const parts = {};
    for (const [id, v] of Object.entries(e.parts)) if (known.has(id) && Number.isFinite(v) && v > 0 && v <= MAX_CENTS) parts[id] = v;
    if (!Object.keys(parts).length) continue;
    if (e.mode === 'exact' && (sum(parts) !== e.amount || !Object.values(parts).every(Number.isInteger))) continue;
    entries.push({
      ...base, type: 'expense', title: str(e.title, 80) || 'Ausgabe', mode: e.mode, parts,
      category: Object.hasOwn(CATEGORIES, e.category) ? e.category : 'other',
    });
  }
  return {
    id: raw.id, name: str(raw.name, 60) || 'Gruppe', updatedAt: time(raw.updatedAt),
    theme: THEMES.includes(raw.theme) ? raw.theme : THEMES[0],
    currency: CURRENCIES.includes(raw.currency) ? raw.currency : 'EUR',
    members, entries,
  };
}

/* ---------- Teilen-Link ---------- */

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeGroup(g) {
  const bytes = new TextEncoder().encode(JSON.stringify(g));
  if (typeof CompressionStream === 'undefined') return 'j' + toB64(bytes);
  return 'z' + toB64(await pipe(bytes, new CompressionStream('deflate-raw')));
}
export async function decodeGroup(code) {
  let bytes = fromB64(code.slice(1));
  if (code[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (code[0] !== 'j') throw new Error('Unbekanntes Format');
  return sanitizeGroup(JSON.parse(new TextDecoder().decode(bytes)));
}

/* ---------- Kategorie erraten ---------- */

const HINTS = {
  groceries: /rewe|edeka|aldi|lidl|penny|netto|migros|coop|billa|spar\b|supermarkt|einkauf|wocheneinkauf|\bdm\b|rossmann/,
  food: /pizza|essen|restaurant|caf[eé]|kaffee|bar\b|bier|wein|lunch|dinner|abendessen|frühstück|mittag|sushi|döner|burger|\beis\b|brunch/,
  transport: /taxi|uber|tank|benzin|\bbahn|zug\b|bus\b|ticket|parken|maut|mietwagen|fähre/,
  stay: /hotel|airbnb|hostel|unterkunft|ferienwohnung|camping/,
  travel: /flug|flüge|reise|urlaub/,
  home: /miete|möbel|ikea|putz|wohnung/,
  bills: /strom|gas\b|internet|wlan|telefon|handy|netflix|spotify|versicherung|rechnung|nebenkosten/,
  fun: /kino|konzert|museum|eintritt|party|spiel|theater|sport/,
  gift: /geschenk|blumen|geburtstag/,
  health: /apotheke|arzt|medikament/,
};
export const guessCategory = (title) =>
  Object.keys(HINTS).find((k) => HINTS[k].test(title.toLowerCase())) ?? null;
