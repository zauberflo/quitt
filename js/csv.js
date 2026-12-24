// CSV-Import und CSV-Export – ohne DOM.
//
// `parseCsv` liest Dateien aus Splitwise und Quitt ohne Rückfrage, `inspect` und
// `parseList` jede andere Tabelle mit einer Ausgabe je Zeile.
//
// Aufbau bei Splitwise und Quitt: Datum, Beschreibung, Kategorie, Kosten, Währung, dann je Person eine
// Spalte mit „ausgelegt minus eigener Anteil“. Splitwise nennt den Zahler nicht,
// er ergibt sich aus der Person mit positivem Wert. Quitt ergänzt „Bezahlt von“.
import {
  CATEGORIES, CURRENCIES, allCategories, allocate, balances, categoryInfo, guessCategory, liveEntries, membersOf, parseAmount, sharesOf, sum, uid,
} from './logic.js';
import { LANGS, lang, t, tr } from './i18n.js';

const HEAD = {
  date: ['datum', 'date'], title: ['beschreibung', 'description'], category: ['kategorie', 'category'],
  cost: ['kosten', 'cost'], currency: ['währung', 'currency'], payer: ['bezahlt von', 'paid by'],
};
const PAYMENT = /^(rück)?zahlung$|^(re)?payment$/i;
const CATS = [
  ['groceries', /lebensmittel|groceries|haushaltswaren|household supplies/], ['food', /auswärts|dining|alkohol|liquor|essen|food/],
  ['stay', /hotel|unterkunft/], ['transport', /bus|zug|train|parken|parking|treibstoff|benzin|gas\/fuel|taxi|auto\b|\bcar\b|fahrrad|bicycle|transport/],
  ['travel', /flugzeug|plane|reise/], ['bills', /elektriz|electric|strom|versicherung|insurance|heizung|heat|wasser|water|müll|trash|telefon|phone|internet|\btv\b|nebenkosten|utilities|steuer|tax/],
  ['home', /reinigung|cleaning|miete|rent|möbel|furniture|hypothek|mortgage|wartung|maintenance|haustier|pets|dienstleistung|services|elektronik|electronics|zuhause|home/],
  ['gift', /geschenk|gift/], ['health', /medizin|medical|arzt|gesundheit/], ['fun', /unterhaltung|entertainment|spiele|games|film|movie|musik|music|sport/],
];
function categoryOf(label, title) {
  const own = Object.keys(CATEGORIES).find((k) => Object.keys(LANGS).some((l) => tr(CATEGORIES[k], l) === label));
  if (own) return own;
  return CATS.find(([, re]) => re.test(label.toLowerCase()))?.[0] ?? guessCategory(title) ?? 'other';
}

export function decodeText(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { return new TextDecoder('windows-1252').decode(buffer); }
}

export function parseRows(text) {
  const s = text.replace(/^\uFEFF/, '');
  // Das richtige Trennzeichen kommt in den meisten Zeilen gleich oft vor.
  const lines = s.replace(/"[^"]*"/g, '').split(/\r?\n/).filter(Boolean).slice(0, 40);
  const score = (d) => {
    const n = {};
    for (const l of lines) { const k = l.split(d).length; if (k > 1) n[k] = (n[k] ?? 0) + 1; }
    return Math.max(0, ...Object.entries(n).map(([k, times]) => times * 100 + Number(k)));
  };
  const sep = [';', '\t', ','].sort((a, b) => score(b) - score(a))[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  row.push(cell); rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

const signed = (v) => {
  const m = /^([-−+]?)(.*)$/.exec(v ?? '');
  const c = parseAmount(m[2], 'de'); // unabhängig von der Sprache der App
  return c === null ? null : m[1] === '-' || m[1] === '−' ? -c || 0 : c;
};
function toDate(v) {
  let m = /^(\d{4})-(\d\d)-(\d\d)/.exec(v);
  if (!m) { const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v); if (d) m = [0, d[3], d[2].padStart(2, '0'), d[1].padStart(2, '0')]; }
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`, t = new Date(`${iso}T00:00Z`);
  return !Number.isNaN(+t) && t.toISOString().startsWith(iso) ? iso : null;
}

/** Zerlegt eine Zeile in Buchungen mit je einem Zahler; null, wenn sie nicht aufgeht. */
function split(cost, net, payer) {
  if (sum(net) !== 0) return null;
  const ids = Object.keys(net), plus = ids.filter((id) => net[id] > 0), minus = ids.filter((id) => net[id] < 0);
  if (payer) {
    if (ids.some((id) => id !== payer && net[id] > 0) || net[payer] > cost) return null;
    const parts = Object.fromEntries(minus.filter((id) => id !== payer).map((id) => [id, -net[id]]));
    if (cost > net[payer]) parts[payer] = cost - net[payer];
    return [{ paidBy: payer, amount: cost, parts }];
  }
  const total = plus.reduce((s, id) => s + net[id], 0);
  if (!plus.length || total > cost) return null;
  // Was die Zahler selbst verbraucht haben, steht nur als Summe fest.
  const own = allocate(cost - total, Object.fromEntries(plus.map((id) => [id, 1])), 'csv');
  const debt = Object.fromEntries(minus.map((id) => [id, -net[id]]));
  return plus.map((id) => {
    const parts = own[id] ? { [id]: own[id] } : {};
    let open = net[id];
    for (const d of minus) {
      const v = Math.min(open, debt[d]);
      if (v) { parts[d] = v; debt[d] -= v; open -= v; }
    }
    return { paidBy: id, amount: net[id] + (own[id] ?? 0), parts };
  });
}

/** Liest eine Datei: { people, sets: [{ currency, entries, net, matches }], skipped }. Personen stehen als Index. */
export function parseCsv(text) {
  const rows = parseRows(text);
  const find = (r, key) => r.findIndex((c) => HEAD[key].includes(c.toLowerCase()));
  const at = rows.findIndex((r) => ['date', 'title', 'cost', 'currency'].every((k) => find(r, k) >= 0));
  if (at < 0) throw new Error('Kopfzeile fehlt');
  const head = rows[at], col = Object.fromEntries(Object.keys(HEAD).map((k) => [k, find(head, k)]));
  const known = new Set(Object.values(col));
  const cols = head.map((_, i) => i).filter((i) => !known.has(i) && head[i]);
  if (!cols.length) throw new Error('Keine Personen');
  const people = cols.map((i) => head[i].slice(0, 40));
  const sets = {}, skipped = [];
  for (const r of rows.slice(at + 1)) {
    const cell = (k) => (col[k] < 0 ? '' : r[col[k]] ?? '');
    const currency = cell('currency').toUpperCase();
    const title = cell('title').replace(/^'(?=[=+\-@])/, '').slice(0, 80).trim();
    const net = Object.fromEntries(cols.map((c, i) => [i, r[c] ? signed(r[c]) : 0]));
    const valid = Object.values(net).every((v) => v !== null);
    if (!cell('cost')) { // Summenzeile
      if (valid && CURRENCIES.includes(currency) && sum(Object.fromEntries(Object.entries(net).map(([k, v]) => [k, Math.abs(v)])))) (sets[currency] ??= { entries: [] }).stated = net;
      continue;
    }
    const cost = signed(cell('cost')), date = toDate(cell('date'));
    const payer = people.indexOf(cell('payer'));
    const parts = valid && cost > 0 && date && CURRENCIES.includes(currency) ? split(cost, net, payer >= 0 ? String(payer) : null) : null;
    if (!parts) { skipped.push(title || cell('date') || '?'); continue; }
    const set = (sets[currency] ??= { entries: [] });
    parts.forEach((p, i) => {
      const receivers = Object.keys(p.parts);
      const base = { date, amount: p.amount, paidBy: p.paidBy };
      if (PAYMENT.test(cell('category')) && receivers.length === 1 && receivers[0] !== p.paidBy) set.entries.push({ ...base, type: 'payment', to: receivers[0] });
      else {
        set.entries.push({
          ...base, type: 'expense', parts: p.parts, category: categoryOf(cell('category'), title), label: cell('category'),
          title: (title || t`Ausgabe`) + (parts.length > 1 ? ` (${i + 1}/${parts.length})` : ''),
        });
      }
    });
  }
  return {
    people, skipped,
    sets: Object.entries(sets).filter(([, s]) => s.entries.length).map(([currency, s]) => {
      const net = netOf(people, s.entries);
      return { currency, entries: s.entries, net, matches: s.stated ? people.every((_, i) => s.stated[i] === net[i]) : null };
    }),
  };
}

function netOf(people, entries) {
  const net = Object.fromEntries(people.map((_, i) => [i, 0]));
  for (const e of entries) {
    net[e.paidBy] += e.amount;
    for (const [id, v] of Object.entries(e.type === 'payment' ? { [e.to]: e.amount } : e.parts)) net[id] -= v;
  }
  return net;
}

/* ---------- Beliebige Tabellen ---------- */

const GUESS = {
  payer: /bezahlt|gezahlt|zahler|paid|payer/i,
  forWhom: /für wen|for whom|beteiligt|teilnehmer|participants|geteilt mit/i,
  split: /split amount|einzelbetr|anteile/i,
  date: /datum|date|buchungstag|valuta|\btag\b/i,
  amount: /betrag|amount|kosten|cost|summe|preis|price|umsatz|total/i,
  currency: /währung|currency/i,
  category: /kategorie|category/i,
  title: /beschreibung|description|titel|title|zweck|purpose|bezeichnung|empfänger|name|text|was\b|ausgabe|artikel|notiz/i,
};
// Beträge aus Tabellen: mit Währung, Tausenderpunkt, Minus vorn oder hinten.
const looseAmount = (v) => {
  let s = String(v ?? '').replace(/[A-Za-z€$£\s\u00a0]/g, '').replace(/^(\d.*)-$/, '-$1');
  s = s.replace(/^\((.+)\)$/, '-$1');
  return /\d/.test(s) ? signed(s) : null;
};
const DAY = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/;
const isDateLike = (v) => DAY.test(v) || toDate(v) !== null;

/** Findet Kopfzeile und Spalten. `map` ist nur ein Vorschlag; -1 heißt: keine Spalte. */
export function inspect(text) {
  const rows = parseRows(text);
  const isData = (r) => {
    const rest = r.filter((c) => c && !isDateLike(c));
    return rest.some((c) => looseAmount(c) !== null && !/[A-Za-z]{4}/.test(c)) && rest.some((c) => looseAmount(c) === null);
  };
  let at = rows.findIndex((r) => r.length > 1 && r.some((c) => GUESS.amount.test(c) && !/\d/.test(c)) && r.some((c) => GUESS.date.test(c) || GUESS.title.test(c)));
  if (at < 0) at = rows.findIndex((r) => r.length > 1 && isData(r)) - 1;
  if (at === -2) throw new Error('Keine Tabelle gefunden');
  const width = Math.max(...rows.slice(at + 1).map((r) => r.length), 0);
  if (width < 2) throw new Error('Keine Tabelle gefunden');
  const header = at >= 0 ? rows[at] : [];
  const body = rows.slice(at + 1);
  const columns = Array.from({ length: width }, (_, i) => ({
    name: (header[i] || t`Spalte ${i + 1}`).slice(0, 40), sample: (body.find((r) => r[i])?.[i] ?? '').slice(0, 24),
  }));
  const taken = new Set(), map = {};
  const take = (key, ok) => {
    const i = columns.findIndex((c, n) => !taken.has(n) && ok(c, n));
    map[key] = i;
    if (i >= 0) taken.add(i);
  };
  const most = (n, test) => { const v = body.map((r) => r[n]).filter(Boolean); return v.length > 0 && v.filter(test).length >= v.length * 0.6; };
  for (const [key, re] of Object.entries(GUESS)) {
    take(key, (c, n) => re.test(header[n] ?? '') && (key !== 'amount' || most(n, (v) => looseAmount(v) !== null)) && (key !== 'date' || most(n, isDateLike)));
  }
  if (map.date < 0) take('date', (_, n) => most(n, isDateLike));
  if (map.amount < 0) take('amount', (_, n) => most(n, (v) => !isDateLike(v) && looseAmount(v) !== null && !/[A-Za-z]{4}/.test(v)));
  if (map.title < 0) take('title', (_, n) => most(n, (v) => looseAmount(v) === null && !isDateLike(v)));
  return { columns, body, map };
}

const namesIn = (cell) => cell.split(/[,;/&+|]| und | and /).map((s) => s.trim().slice(0, 40)).filter(Boolean);
const uniq = (list) => [...new Map(list.map((n) => [n.toLowerCase(), n])).values()];
/** Alle Namen, die in den gewählten Spalten vorkommen. */
export const peopleIn = (body, map) => uniq(body.flatMap((r) => [
  ...(map.payer >= 0 && r[map.payer] ? [r[map.payer].slice(0, 40)] : []), ...(map.forWhom >= 0 ? namesIn(r[map.forWhom] ?? '') : [])]));

/**
 * Eine Ausgabe je Zeile. Ohne Zahler-Spalte hat `payer` alles bezahlt, ohne
 * „Für wen“ wird unter allen geteilt. Ergebnis wie bei `parseCsv`.
 */
export function parseList({ body, map, people, payer, currency, today }) {
  people = uniq(people);
  const index = (name) => { const i = people.findIndex((p) => p.toLowerCase() === (name ?? '').slice(0, 40).toLowerCase()); return i < 0 ? null : String(i); };
  const cell = (r, k) => (map[k] >= 0 ? r[map[k]] ?? '' : '');
  const amounts = body.map((r) => looseAmount(cell(r, 'amount')));
  // Kontoauszug: Ausgaben sind negativ, Eingänge positiv. Dann zählen nur die Ausgaben.
  const bank = amounts.some((v) => v < 0) && amounts.some((v) => v > 0);
  // 03/04/2026: Reihenfolge aus der ganzen Spalte ableiten, im Zweifel Tag zuerst.
  const days = body.map((r) => DAY.exec(cell(r, 'date'))).filter(Boolean);
  const monthFirst = days.some((d) => d[2] > 12) && !days.some((d) => d[1] > 12);
  const dateOf = (v) => {
    const d = DAY.exec(v);
    if (!d) return toDate(v);
    const [day, month] = monthFirst ? [d[2], d[1]] : [d[1], d[2]];
    return toDate(`${day}.${month}.${d[3].length === 2 ? `20${d[3]}` : d[3]}`);
  };
  const sets = {}, skipped = [];
  let income = 0;
  body.forEach((r, i) => {
    if (!r.some(Boolean)) return;
    const title = cell(r, 'title').replace(/\s+/g, ' ').replace(/^'(?=[=+\-@])/, '').slice(0, 80).trim();
    if (amounts[i] === null && !cell(r, 'date')) return; // Fuß- und Summenzeilen
    if (bank && amounts[i] > 0) { income++; return; }
    const amount = Math.abs(amounts[i] ?? 0);
    const date = map.date >= 0 ? dateOf(cell(r, 'date')) : today;
    const cur = (cell(r, 'currency').toUpperCase().replace('€', 'EUR')) || currency;
    const by = index(map.payer >= 0 ? cell(r, 'payer') : payer);
    const names = namesIn(cell(r, 'forWhom'));
    const who = names.length ? names.map(index) : people.map((_, n) => String(n));
    if (!amount || !date || !CURRENCIES.includes(cur) || by === null || who.includes(null)) { skipped.push(title || t`Zeile ${i + 1}`); return; }
    const category = cell(r, 'category');
    const base = { amount, date, paidBy: by };
    let entry;
    if (PAYMENT.test(category) && who.length === 1 && who[0] !== by) entry = { ...base, type: 'payment', to: who[0] };
    else {
      let parts = allocate(amount, Object.fromEntries(who.map((id) => [id, 1])), `${date}${title}${amount}`);
      if (cell(r, 'split')) {
        const own = cell(r, 'split').split(/[;|/]/).map((v) => looseAmount(v));
        if (own.length !== who.length || own.some((v) => v === null || v < 0) || own.reduce((a, b) => a + b, 0) !== amount) { skipped.push(title || t`Zeile ${i + 1}`); return; }
        parts = Object.fromEntries(who.map((id, n) => [id, own[n]]).filter(([, v]) => v));
      }
      entry = { ...base, type: 'expense', parts, title: title || t`Ausgabe`, category: categoryOf(category, title), label: category };
    }
    (sets[cur] ??= []).push(entry);
  });
  return { people, skipped, income, sets: Object.entries(sets).map(([cur, entries]) => ({ currency: cur, entries, net: netOf(people, entries), matches: null })) };
}

/** Behält nur die angekreuzten Buchungen und rechnet die Salden neu. */
export function pickEntries(file, keep) {
  return { ...file, sets: file.sets.map((s, i) => { const entries = s.entries.filter((_, n) => keep(i, n)); return { ...s, entries, net: netOf(file.people, entries) }; }).filter((s) => s.entries.length) };
}

const fingerprint = (e, name) => JSON.stringify([
  e.type, e.date, e.amount, name(e.paidBy), e.type === 'payment' ? name(e.to) : e.title,
  e.type === 'payment' ? 0 : Object.entries(e.mode ? sharesOf(e) : e.parts).filter(([, v]) => v).map(([id, v]) => [name(id), v]).sort(),
]);

/**
 * Bereitet einen Teil der Datei für eine Gruppe vor. Was dort schon steht (auch
 * Gelöschtes), kommt nicht noch einmal. Liefert neue Personen und Buchungen.
 */
export function plan(people, set, group) {
  const low = (s) => s.trim().toLowerCase();
  const members = [], ids = people.map((name) => {
    const old = group && (membersOf(group).find((m) => low(m.name) === low(name)));
    if (old) return old.id;
    const m = { id: uid(), name }; members.push(m); return m.id;
  });
  const names = new Map([...(group?.members ?? []).map((m) => [m.id, low(m.name)]), ...members.map((m) => [m.id, low(m.name)])]);
  const seen = new Map();
  for (const e of group?.entries ?? []) { const f = fingerprint(e, (id) => names.get(id)); seen.set(f, (seen.get(f) ?? 0) + 1); }
  const cats = group ? allCategories(group) : [];
  const now = Date.now(), entries = [];
  let known = 0;
  set.entries.forEach((e, i) => {
    const f = fingerprint(e, (n) => low(people[n]));
    if (seen.get(f)) { seen.set(f, seen.get(f) - 1); known++; return; }
    const base = { id: uid(), type: e.type, amount: e.amount, paidBy: ids[e.paidBy], date: e.date, updatedAt: now - set.entries.length + i };
    if (e.type === 'payment') { entries.push({ ...base, to: ids[e.to] }); return; }
    const parts = Object.fromEntries(Object.entries(e.parts).map(([n, v]) => [ids[n], v]));
    entries.push({ ...base, title: e.title, category: cats.find((c) => e.label && low(c.name) === low(e.label))?.key ?? e.category, ...asEqual(base, parts) });
  });
  return { ids, members, entries, known };
}

// Gleichmäßig Geteiltes soll auch so bearbeitbar sein. Die Kennung entscheidet
// über den Restcent, also eine suchen, bei der er wie in der Datei fällt.
function asEqual(base, parts) {
  const v = Object.values(parts);
  if (Math.max(...v) - Math.min(...v) <= 1) {
    const ones = Object.fromEntries(Object.keys(parts).map((id) => [id, 1]));
    for (let i = 0, id = base.id; i < 200; i++, id = uid()) {
      const a = allocate(base.amount, ones, id);
      if (Object.keys(parts).every((k) => a[k] === parts[k])) return { id, mode: 'equal', parts: ones };
    }
  }
  return { mode: 'exact', parts };
}

/** Auf Deutsch Semikolon und Dezimalkomma, auf Englisch Komma und Punkt, immer mit BOM: So öffnen es Excel und Numbers richtig. */
export function toCsv(g) {
  const members = membersOf(g);
  const [sep, point] = lang === 'en' ? [',', '.'] : [';', ','];
  const num = (c) => (c / 100).toFixed(2).replace('.', point);
  const text = (s) => {
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // sonst liest Excel es als Formel
    return /[";,\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const nameOf = (id) => members.find((m) => m.id === id).name;
  const line = (cells) => cells.join(sep);
  const rows = liveEntries(g).sort((a, b) => (a.date === b.date ? a.updatedAt - b.updatedAt : a.date < b.date ? -1 : 1)).map((e) => {
    const net = Object.fromEntries(members.map((m) => [m.id, 0]));
    net[e.paidBy] += e.amount;
    for (const [id, v] of Object.entries(e.type === 'payment' ? { [e.to]: e.amount } : sharesOf(e))) net[id] -= v;
    return line([e.date, text(e.type === 'payment' ? t`Rückzahlung` : e.title), e.type === 'payment' ? t`Rückzahlung` : text(categoryInfo(g, e.category).name),
      num(e.amount), g.currency, text(nameOf(e.paidBy)), ...members.map((m) => num(net[m.id]))]);
  });
  const net = balances(g);
  return `\uFEFF${[
    line([t`Datum`, t`Beschreibung`, t`Kategorie`, t`Kosten`, t`Währung`, t`Bezahlt von`, ...members.map((m) => text(m.name))]),
    ...rows, line(['', t`Gesamtbilanz`, '', '', g.currency, '', ...members.map((m) => num(net[m.id]))]),
  ].join('\r\n')}\r\n`;
}
