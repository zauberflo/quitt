// Reine Rechenlogik – ohne DOM, damit sie sich mit `npm test` prüfen lässt.
// Alle Beträge sind ganze Cent.

import { LANGS, lang, locale, t, tr } from './i18n.js';

export const CURRENCIES = ['EUR', 'CHF', 'USD', 'GBP', 'DKK', 'SEK', 'NOK', 'PLN', 'CZK', 'TRY', 'HUF', 'RON', 'EGP', 'THB', 'AUD', 'CAD'];
export const MODES = ['equal', 'exact', 'percent', 'shares'];
export const CATEGORIES = {
  food: 'Essen & Trinken', groceries: 'Einkauf', home: 'Wohnen', transport: 'Unterwegs',
  travel: 'Reise', stay: 'Unterkunft', fun: 'Freizeit', bills: 'Rechnungen',
  gift: 'Geschenke', health: 'Gesundheit', other: 'Sonstiges',
};
const CATEGORY_ICON = {
  food: 'utensils', groceries: 'shopping-cart', home: 'house', transport: 'car', travel: 'plane', stay: 'bed-double',
  fun: 'ticket', bills: 'zap', gift: 'gift', health: 'heart-pulse', other: 'shapes',
};
/** Auswahl für eigene Kategorien. */
export const ICON_CHOICES = ['tag', 'utensils', 'coffee', 'beer', 'wine', 'shopping-cart', 'house', 'sofa', 'sparkles', 'wrench', 'leaf',
  'car', 'fuel', 'square-parking', 'train-front', 'bike', 'plane', 'ship', 'bed-double', 'tent', 'umbrella', 'snowflake', 'ticket', 'music',
  'camera', 'gamepad-2', 'dumbbell', 'baby', 'graduation-cap', 'book-open', 'paw-print', 'fish', 'shirt', 'gift', 'heart-pulse', 'zap',
  'wifi', 'smartphone', 'shield', 'piggy-bank', 'shapes'];
export const THEMES = ['quitte', 'pflaume', 'himbeere', 'salbei', 'himmel', 'aprikose'];
const MAX_CENTS = 1e11;

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('');

/** Versteht "12,50", "12.50", "1.234,56" und "1 234". Liefert Cent oder null.
 *  Drei Ziffern hinter einem einzelnen Zeichen sind Tausender: "1.234" auf Deutsch, "1,234" auf Englisch. */
export function parseAmount(input, l = lang) {
  let s = String(input ?? '').replace(/[\s€$£']/g, '');
  if (!s) return null;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (l === 'en' && /^\d{1,3}(,\d{3})+$/.test(s)) {
    s = s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = s.replace(',', '.');
  } else if (l !== 'en' && /^\d{1,3}(\.\d{3})+$/.test(s)) {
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

/* ---------- Kategorien und Eingabezeitraum ---------- */

// Beides steckt als einzelne Datensätze in `g.extras`, damit gleichzeitige
// Änderungen verschiedener Geräte sich nicht gegenseitig überschreiben.
export const newCategoryKey = () => `z${uid()}`;
export const categoryRecord = (key, { name, icon, hidden }) => ({ id: `cat${key}`, type: 'category', name, icon, ...(hidden ? { hidden: true } : {}) });
const isKey = (k) => Object.hasOwn(CATEGORIES, k) || (typeof k === 'string' && /^z[a-z0-9]{4,20}$/.test(k));

// Beim Ausblenden oder bei neuem Symbol wird der Name mitgespeichert. Ist es der vorgegebene, egal in welcher Sprache, übersetzen.
const builtinName = (key, name) => (!name || Object.keys(LANGS).some((l) => tr(CATEGORIES[key], l) === name) ? tr(CATEGORIES[key]) : name);

/** Alle Kategorien der Gruppe, auch ausgeblendete; Sonstiges steht am Ende. */
export function allCategories(g) {
  const mine = new Map((g.extras ?? []).filter((x) => x.type === 'category').map((x) => [x.id.slice(3), x]));
  const builtin = Object.keys(CATEGORIES).map((key) => {
    const x = mine.get(key);
    return { key, name: builtinName(key, x?.name), icon: x?.icon ?? CATEGORY_ICON[key], hidden: key !== 'other' && !!x?.hidden, own: false, changed: !!x };
  });
  const own = [...mine].filter(([key, x]) => !Object.hasOwn(CATEGORIES, key) && !x.deleted)
    .map(([key, x]) => ({ key, name: x.name, icon: x.icon, hidden: false, own: true }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
  return [...builtin.slice(0, -1), ...own, builtin.at(-1)];
}
/** Gelöschte oder noch nicht übertragene Kategorien erscheinen als Sonstiges. */
export function categoryInfo(g, key) {
  const all = allCategories(g);
  return all.find((c) => c.key === key) ?? all.at(-1);
}

export const periodOf = (g) => (g.extras ?? []).find((x) => x.type === 'period' && !x.deleted) ?? null;
/** 'open', 'early' (noch nicht begonnen) oder 'over'. */
export function periodState(g, today) {
  const p = periodOf(g);
  if (p?.from && today < p.from) return 'early';
  return p?.to && today > p.to ? 'over' : 'open';
}

/* ---------- Kontodaten ---------- */

const IBAN_LENGTH = { DE: 22, AT: 20, CH: 21, LI: 21, IT: 27, FR: 27, NL: 18, BE: 16, LU: 20, ES: 24, DK: 18, HR: 21, SI: 19, CZ: 24, PL: 28, HU: 28, GB: 22, SE: 24, NO: 15 };
/** Prüft Länge und Prüfziffer. Liefert die IBAN ohne Leerzeichen oder null. */
export function parseIban(input) {
  const s = String(input ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) || (IBAN_LENGTH[s.slice(0, 2)] ?? s.length) !== s.length) return null;
  let rest = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) for (const d of String(parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1 ? s : null;
}
export const showIban = (s) => s.replace(/(.{4})(?=.)/g, '$1 ');
/** Nimmt „name“, „@name“ oder einen PayPal.Me-Link. */
export function parsePaypal(input) {
  const s = String(input ?? '').trim().replace(/^(https?:\/\/)?(www\.)?(paypal\.me|paypal\.com\/paypalme)\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');
  return /^[A-Za-z0-9]{1,20}$/.test(s) ? s : null;
}
export const accountOf = (g, member) => (g.extras ?? []).find((x) => x.type === 'account' && x.id === `acc${member}` && !x.deleted) ?? null;

/** Steht bei Geräten, auf denen niemand mit „Ich“ markiert ist. Sie bekommen jede Nachricht. */
export const NOBODY = 'niemand';
/**
 * Geräte, die eine Nachricht bekommen. `room` hängt am Einladungslink: Nach
 * „Zugang erneuern“ zählen nur Geräte, die den neuen Link geöffnet haben.
 */
export const pushTargets = (g, room, { device, me }) => (g.extras ?? []).filter((x) => x.type === 'push' && !x.deleted
  && x.room === room && x.id !== `push${device}` && x.member !== me);

/* ---------- Suche ---------- */

const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Jedes Suchwort muss vorkommen: in Titel, Kategorie, Personen, Betrag oder Datum. */
export function matches(g, e, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const name = (id) => g.members.find((m) => m.id === id)?.name ?? '';
  const [y, m, d] = e.date.split('-');
  const amount = (e.amount / 100).toFixed(2);
  const text = fold([
    e.type === 'payment' ? `${t`Rückzahlung`} ${name(e.to)}` : `${e.title} ${categoryInfo(g, e.category).name}`, name(e.paidBy),
    amount, amount.replace('.', ','), amount.replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.'), amount.replace(/\B(?=(\d{3})+\.)/g, ','),
    e.date, `${d}.${m}.${y}`, `${+d}.${+m}.${y}`, `${d}/${m}/${y}`, `${+d}/${+m}/${y}`, new Date(`${e.date}T12:00`).toLocaleDateString(locale(), { month: 'long' }),
  ].join(' '));
  return words.every((w) => text.includes(w));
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

/**
 * Wer sollte die nächste Rechnung übernehmen? `behind`: alle im Rückstand, der
 * größte zuerst. `bill`: so hoch müsste eine unter allen gleich geteilte
 * Rechnung sein, damit die erste Person danach bei null steht. `tied`: alle, die
 * weniger als einen Euro hinter ihr liegen, also praktisch gleichauf sind.
 */
export function nextPayer(g) {
  const net = balances(g);
  const active = g.members.filter((m) => !m.deleted).map((m) => m.id);
  const list = (sign) => active.filter((id) => net[id] * sign > 0).map((id) => ({ id, amount: Math.abs(net[id]) }))
    .sort((a, b) => b.amount - a.amount || (a.id < b.id ? -1 : 1));
  const behind = list(-1), n = active.length;
  return { behind, tied: behind.filter((p) => behind[0].amount - p.amount < 100).map((p) => p.id), ahead: list(1), bill: behind.length && n > 1 ? Math.round(behind[0].amount * n / (n - 1)) : 0 };
}

export function categoryTotals(g) {
  const t = {};
  for (const e of liveEntries(g)) {
    if (e.type !== 'expense') continue;
    const { key } = categoryInfo(g, e.category);
    t[key] = (t[key] ?? 0) + e.amount;
  }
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
  return { ...newer(meta(a), meta(b)), members: mergeList(a.members, b.members).sort((x, y) => (x.pos ?? 0) - (y.pos ?? 0) || (x.id < y.id ? -1 : 1)), entries: mergeList(a.entries, b.entries),
    extras: mergeList(a.extras ?? [], b.extras ?? []) };
}

/* ---------- Eingehende Daten prüfen ---------- */

const ID = /^[a-z0-9]{4,24}$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const time = (v) => (Number.isFinite(v) && v > 0 ? Math.min(v, Date.now() + 864e5) : 0);
const PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;
const isPush = (x) => /^push[a-z0-9]{10}$/.test(x.id) && ID.test(x.member) && typeof x.endpoint === 'string' && x.endpoint.length < 1500
  && PUSH_HOST.test(x.endpoint) && /^[\w-]{87}$/.test(x.p256dh) && /^[\w-]{22}$/.test(x.auth) && /^[0-9a-f]{16}$/.test(x.room);
const cents = (v) => Number.isInteger(v) && v > 0 && v <= MAX_CENTS;
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Baut aus fremden Daten (Link, Datei) eine saubere Gruppe oder wirft einen Fehler. */
export function sanitizeGroup(raw) {
  if (!raw || typeof raw !== 'object' || !ID.test(raw.id) || !Array.isArray(raw.members) || !Array.isArray(raw.entries)) {
    throw new Error('Keine gültigen Gruppendaten');
  }
  const flag = (x) => (x.deleted === true ? { deleted: true } : {});
  const members = raw.members.filter((m) => m && ID.test(m.id)).map((m) => ({
    id: m.id, name: str(m.name, 40) || '?', updatedAt: time(m.updatedAt),
    ...(Number.isInteger(m.pos) && m.pos > 0 && m.pos < 1e4 ? { pos: m.pos } : {}), ...flag(m),
  }));
  // Gleiche Reihenfolge und damit gleiche Farben auf allen Geräten.
  members.sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || (a.id < b.id ? -1 : 1));
  const known = new Set(members.map((m) => m.id));
  const entries = [], extras = [];
  // Aus dem Live-Abgleich kommen die Zusätze zusammen mit den Buchungen.
  for (const x of [...(Array.isArray(raw.extras) ? raw.extras : []), ...raw.entries]) {
    if (x?.type === 'category' && typeof x.id === 'string' && x.id.startsWith('cat') && isKey(x.id.slice(3)) && str(x.name, 30)) {
      extras.push({
        id: x.id, type: 'category', name: str(x.name, 30), icon: ICON_CHOICES.includes(x.icon) ? x.icon : 'tag',
        updatedAt: time(x.updatedAt), ...(x.hidden === true ? { hidden: true } : {}), ...flag(x),
      });
    } else if (x?.type === 'period' && x.id === 'period') {
      extras.push({ id: 'period', type: 'period', from: isDate(x.from) ? x.from : '', to: isDate(x.to) ? x.to : '', updatedAt: time(x.updatedAt), ...flag(x) });
    } else if (x?.type === 'account' && ID.test(x.id) && x.id.startsWith('acc')) {
      extras.push({
        id: x.id, type: 'account', holder: str(x.holder, 70), iban: parseIban(x.iban) ?? '', paypal: parsePaypal(x.paypal) ?? '',
        note: str(x.note, 100), updatedAt: time(x.updatedAt), ...flag(x),
      });
    } else if (x?.type === 'push' && isPush(x)) {
      const { id, member, endpoint, p256dh, auth, room } = x;
      // Sprache des Geräts; ohne Angabe Deutsch.
      extras.push({ id, type: 'push', member, endpoint, p256dh, auth, room, ...(x.lang === 'en' ? { lang: 'en' } : {}), updatedAt: time(x.updatedAt), ...flag(x) });
    }
  }
  for (const e of raw.entries) {
    if (['category', 'period', 'push', 'account'].includes(e?.type)) continue;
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
      category: isKey(e.category) ? e.category : 'other',
    });
  }
  return {
    id: raw.id, name: str(raw.name, 60) || 'Gruppe', updatedAt: time(raw.updatedAt),
    theme: THEMES.includes(raw.theme) ? raw.theme : THEMES[0],
    currency: CURRENCIES.includes(raw.currency) ? raw.currency : 'EUR',
    members, entries, extras,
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

/** Beliebige Daten gepackt als Bytes; das erste Byte nennt das Format wie beim Link. */
export async function pack(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const zip = typeof CompressionStream !== 'undefined';
  const body = zip ? await pipe(bytes, new CompressionStream('deflate-raw')) : bytes;
  const out = new Uint8Array(body.length + 1);
  out[0] = (zip ? 'z' : 'j').charCodeAt(0); out.set(body, 1);
  return out;
}
export async function unpack(bytes) {
  const body = bytes.slice(1);
  return JSON.parse(new TextDecoder().decode(bytes[0] === 'z'.charCodeAt(0) ? await pipe(body, new DecompressionStream('deflate-raw')) : body));
}

/* ---------- Kategorie erraten ---------- */

const HINTS = {
  groceries: /rewe|edeka|aldi|lidl|penny|netto|migros|coop|billa|spar\b|hofer|mpreis|sutterlüty|kaufland|bipa|supermarkt|einkauf|wocheneinkauf|\bdm\b|rossmann|\bgrocer|supermarket|\btesco|sainsbury|walmart|\bweekly shop/,
  food: /pizz|essen|restaurant|gasthaus|gasthof|wirtshaus|bäckerei|mcdonald|starbucks|caf[eé]|kaffee|bar\b|bier|wein|lunch|dinner|abendessen|frühstück|mittag|sushi|döner|burger|\beis\b|brunch|coffee|\bbeer|\bwine|\bdrinks?\b|\bfood\b|\bmeal|breakfast|\bsnack/,
  transport: /taxi|uber|tank|\bshell\b|\bomv\b|\baral\b|\besso\b|benzin|\bbahn|zug\b|bus\b|ticket|parken|maut|mietwagen|fähre|\btrain\b|\bfuel\b|\bpetrol\b|parking|\brental car|\bcar rental|\bcar hire|\bferry\b|\btolls?\b|\btram\b|\bmetro\b/,
  stay: /hotel|airbnb|hostel|unterkunft|ferienwohnung|camping|accommodation|\bapartment|holiday (flat|home)/,
  travel: /flug|flüge|reise|urlaub|\bflights?\b|\btrip\b|\btravel/,
  home: /miete|möbel|ikea|putz|wohnung|\brent\b|furniture|\bcleaning/,
  bills: /strom|gas\b|internet|wlan|telefon|handy|netflix|spotify|versicherung|rechnung|nebenkosten|electric|\bphone\b|insurance|\bbills?\b|utilities/,
  fun: /kino|konzert|museum|eintritt|party|spiel|theater|sport|cinema|\bmovie|concert|\bgames?\b|theatre/,
  gift: /geschenk|blumen|geburtstag|\bgifts?\b|\bpresents?\b|\bflowers|birthday/,
  health: /apotheke|arzt|medikament|pharmacy|\bdoctor|medicine/,
};
export const guessCategory = (title) =>
  Object.keys(HINTS).find((k) => HINTS[k].test(title.toLowerCase())) ?? null;
/** Wie `guessCategory`, kennt aber die eigenen und ausgeblendeten Kategorien der Gruppe. */
export function guessFor(g, title) {
  const cats = allCategories(g).filter((c) => !c.hidden), t = fold(title);
  const own = cats.find((c) => c.own && c.name.length > 2 && t.includes(fold(c.name)));
  const guess = own?.key ?? guessCategory(title);
  return cats.some((c) => c.key === guess) ? guess : 'other';
}
