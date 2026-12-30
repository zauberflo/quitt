import * as L from './logic.js';
import { ICONS } from './icons.js';
import * as sync from './sync.js';
import * as push from './push.js';
import * as backup from './backup.js';
import * as account from './account.js';
import { isSecret, newSecret, roomTag } from './room.js';
import * as csv from './csv.js';
import * as lock from './lock.js';
import { readPhoto } from './receipt.js';
import { topics, pieces } from './help.js';
import { LANGS, fill, lang, locale, setLang, t, textIn, tr } from './i18n.js';
import { encode as encodeQr } from './vendor/uqr.js';
import { state, sample, load, save, wipe, absorb, upsert, newVault, newWait, onExternalChange } from './store.js';
import { setupKeyboard, setupScreen } from './screen.js';

/* ---------- Kleine Helfer ---------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Vorlagen, die jeden eingesetzten Wert maskieren. Nur `Safe` bleibt HTML.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const val = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join('') : v == null || v === false ? '' : esc(v));
const html = (s, ...v) => new Safe(s.reduce((out, part, i) => out + val(v[i - 1]) + part));
/** Übersetzung mit HTML darin; eingesetzte Werte werden wie bei `html` maskiert. */
const th = (s, ...v) => new Safe(fill(s, v, val));

const icon = (name) => new Safe(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);
const modeLabel = (mode) => ({ equal: t`Gleich`, exact: t`Beträge`, percent: t`Prozent`, shares: t`Anteile` })[mode];
const privacyPage = () => (lang === 'en' ? 'privacy.html' : 'datenschutz.html');

const formats = {};
const money = (c, cur, l = lang) => (formats[l + cur] ??= new Intl.NumberFormat(locale(l), { style: 'currency', currency: cur })).format(c / 100);
const decimal = (n) => (lang === 'en' ? String(n) : String(n).replace('.', ','));
const plain = (c) => decimal((c / 100).toFixed(2));
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDate(new Date());
const shortDate = (iso) => new Date(`${iso}T12:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
const isOpen = (g) => L.periodState(g, today()) === 'open';
function periodText(g) {
  const p = L.periodOf(g);
  if (!p) return '';
  return { early: t`Ausgaben ab ${shortDate(p.from || today())}`, over: t`Eingabe endete am ${shortDate(p.to || today())}`, open: p.to ? t`Ausgaben bis ${shortDate(p.to)}` : '' }[L.periodState(g, today())];
}
const monthName = (iso) => new Date(`${iso}T12:00`).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
const dayName = (iso) => {
  const d = new Date(`${iso}T12:00`);
  return { day: d.getDate(), mon: d.toLocaleDateString(locale(), { month: 'short' }).replace('.', '') };
};

const colorOf = (g, id) => g.members.findIndex((m) => m.id === id) % 8 + 1;
const nameOf = (g, id) => g.members.find((m) => m.id === id)?.name ?? '?';
const isMe = (g, id) => state.me[g.id] === id;
const who = (g, id) => (isMe(g, id) ? t`Du` : nameOf(g, id));
const avatar = (g, id) => html`<span class="av c${colorOf(g, id)}" aria-hidden="true">${[...nameOf(g, id)].slice(0, 2).join('')}</span>`;

function avatars(g, max = 5) {
  const ms = L.membersOf(g), shown = ms.length > max ? max - 1 : max;
  return html`<span class="avs">${ms.slice(0, shown).map((m) => avatar(g, m.id))}${ms.length > shown && html`<span class="more">+${ms.length - shown}</span>`}</span>`;
}

const onTouch = matchMedia('(pointer: coarse)').matches;
const canScan = !!navigator.mediaDevices?.getUserMedia;
const LOGO = new Safe('<svg class="logo" viewBox="6 4 50 52" aria-hidden="true"><path d="M30 35V16a19 19 0 1 0 19 19z" class="q1"/><path d="M35 30V13a17 17 0 0 1 17 17z" class="q2"/><path d="M29 12c-1-5-6-7-11-6 1 5 5 8 11 6z" class="q3"/></svg>');
const WHOLE = new Safe('<svg class="whole" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="68" r="42" class="q1"/><path d="M60 28c0-9 3-15 9-19" class="stem"/><path d="M58 22C52 8 38 4 24 9c5 14 19 20 34 13z" class="q3"/><path d="M46 70q14 15 28 0" class="smile"/><circle cx="46" cy="58" r="3"/><circle cx="74" cy="58" r="3"/></svg>');

/** Die Frucht, aufgeschnitten nach Anteilen. */
function pie(g, shares, total) {
  const R = 46, place = (id) => g.members.findIndex((m) => m.id === id); // feste Reihenfolge, damit gleiche Runden gleich aussehen
  const list = Object.entries(shares).filter(([, v]) => v > 0).sort(([a], [b]) => place(a) - place(b));
  const label = list.map(([id, v]) => `${who(g, id)} ${money(v, g.currency)}`).join(', ');
  let a = -Math.PI / 2;
  const slices = list.map(([id, v]) => {
    const hint = html`<title>${who(g, id)}: ${money(v, g.currency)}</title>`;
    if (v >= total) return html`<circle cx="50" cy="50" r="${R}" class="f${colorOf(g, id)}">${hint}</circle>`;
    const b = a + (v / total) * 2 * Math.PI;
    const p = (x) => `${(50 + R * Math.cos(x)).toFixed(2)} ${(50 + R * Math.sin(x)).toFixed(2)}`;
    const d = `M50 50L${p(a)}A${R} ${R} 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b)}Z`;
    a = b;
    return html`<path d="${d}" class="f${colorOf(g, id)}">${hint}</path>`;
  });
  return html`<svg class="pie" viewBox="0 0 100 100" role="img" aria-label="${label ? t`Aufteilung: ${label}` : t`Noch nichts aufgeteilt`}"><circle cx="50" cy="50" r="${R}" class="pie-bg"/>${slices}</svg>`;
}

/* ---------- Speichern & Meldungen ---------- */

let toastTimer;
function toast(text, action, run) {
  const box = $('#toast');
  box.innerHTML = html`<span>${text}</span>${action && html`<button type="button">${action}</button>`}`;
  box.classList.add('on');
  // Als Popover liegt die Meldung auch über einem offenen Dialog.
  if (box.showPopover) { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); }
  if (action) $('button', box).onclick = () => { box.classList.remove('on'); run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('on'), Math.max(action ? 7000 : 3500, text.length * 60));
}
function commit() {
  try { save(); } catch { toast(t`Speichern hat nicht geklappt – der Browser-Speicher ist voll oder gesperrt.`); }
  render();
  syncAll();
  backup.soon();
}

/** Verbindet geteilte Gruppen und überträgt, was hier neu ist. */
function syncAll() {
  if (!sync.enabled) return;
  for (const [id, secret] of Object.entries(state.cloud)) if (state.groups[id]) { sync.connect(id, secret); sync.push(id); }
  notifyOthers();
}
const liveText = (gid) => {
  if (!sync.enabled || !state.cloud[gid]) return '';
  return { live: t`Live`, error: t`Kein Abgleich`, renewed: t`Neuer Link nötig` }[sync.status(gid)] ?? t`Offline`;
};
sync.init({
  getGroup: (id) => state.groups[id],
  onRemote(g) {
    const old = state.groups[g.id], before = L.stable(old ?? null);
    const known = new Set(old?.entries.map((e) => e.id));
    absorb(g);
    if (old) {
      const added = L.liveEntries(state.groups[g.id]).filter((e) => !known.has(e.id)).map((e) => e.id);
      if (added.length) state.fresh[g.id] = [...(state.fresh[g.id] ?? []), ...added];
    }
    if (L.stable(state.groups[g.id]) === before) return;
    try { save(); } catch { /* wird beim nächsten eigenen Eintrag gemeldet */ }
    render();
    backup.soon();
  },
  onStatus(id) {
    if (sync.status(id) === 'live') { quietly(refreshPush(id)); notifyOthers(); }
    const el = $('#live');
    if (el && route().g?.id === id) { el.textContent = liveText(id); el.className = sync.status(id); }
    if (sync.status(id) === 'renewed') toast(t`Der Zugang zu „${state.groups[id]?.name}“ wurde erneuert. Lass dir den neuen Link schicken.`);
  },
});

backup.init({
  state,
  sampleId: () => sample.id,
  // Stand aus der Sicherung übernehmen; ohne `keep` wurde die Gruppe auf einem anderen Gerät entfernt.
  apply(gid, keep) {
    if (!keep) {
      toast(t`„${state.groups[gid].name}“ wurde auf einem anderen Gerät entfernt.`);
      forget(gid);
      return;
    }
    absorb(keep.group);
    if (keep.me) state.me[gid] = keep.me;
    if (keep.secret) state.cloud[gid] = keep.secret;
  },
  changed: commit,
  status() {
    try { save(); } catch { /* wird beim nächsten eigenen Eintrag gemeldet */ }
    if ($('#side')) $('#side').innerHTML = renderSide(route().g);
    const el = $('#vault-state');
    if (el) el.textContent = vaultText();
  },
  closed() {
    state.vault = null;
    commit();
    toast(t`Die automatische Sicherung wurde auf einem anderen Gerät gelöscht. Deine Gruppen bleiben hier erhalten.`);
  },
});
/** Entfernt eine Gruppe von diesem Gerät. */
function forget(gid) {
  sync.disconnect(gid);
  delete state.groups[gid]; delete state.me[gid]; delete state.cloud[gid]; delete state.fresh[gid];
}

/* ---------- Seiten ---------- */

const route = () => {
  const [, id, tab] = location.hash.match(/^#\/g\/([a-z0-9]+)(?:\/(\w+))?$/) ?? [];
  return { g: Object.hasOwn(state.groups, id) ? state.groups[id] : null, tab: tab ?? 'ausgaben' };
};
const groupList = () => Object.values(state.groups).sort((a, b) => lastTouched(b) - lastTouched(a));
const lastTouched = (g) => Math.max(g.updatedAt, ...g.entries.map((e) => e.updatedAt));

function balanceWords(g, net) {
  const v = net[state.me[g.id]];
  if (v === undefined) return { cls: '', text: t`Wähle, wer du bist` };
  if (!v) return { cls: '', text: t`Du bist quitt` };
  return v > 0
    ? { cls: 'plus', text: t`Du bekommst`, amount: money(v, g.currency) }
    : { cls: 'minus', text: t`Du schuldest`, amount: money(-v, g.currency) };
}

const freshCount = (g) => (state.fresh[g.id] ?? []).filter((id) => g.entries.some((e) => e.id === id && !e.deleted)).length;
function clearFresh(gid) {
  if (!state.fresh[gid]) return;
  delete state.fresh[gid];
  try { save(); } catch { /* unwichtig */ }
}

function groupCard(g, current) {
  const fresh = freshCount(g);
  const b = balanceWords(g, L.balances(g));
  return html`<a class="card t-${g.theme}" href="#/g/${g.id}" ${current?.id === g.id && new Safe('aria-current="page"')}>
    <span class="card-top"><span class="card-name">${g.name}</span>${fresh > 0 && html`<span class="news">${t`${fresh} neu`}</span>`}</span>
    ${avatars(g)}
    <span class="card-bal ${b.cls}">${b.text}${b.amount && html` <b>${b.amount}</b>`}</span>
  </a>`;
}

const helpButton = () => html`<button class="help-btn" data-do="help">${icon('circle-help')}${t`Hilfe`}</button>`;

function renderSide(current) {
  const groups = groupList();
  const per = {};
  for (const g of groups) {
    const v = L.balances(g)[state.me[g.id]];
    if (v !== undefined) per[g.currency] = (per[g.currency] ?? 0) + v;
  }
  const open = Object.entries(per).filter(([, v]) => v);
  return html`
    <header class="brand"><button data-do="home" aria-label="${t`Quitt, zur Startseite`}">${LOGO}<span>Quitt</span></button>
      <span class="tools">${helpButton()}<button class="icon-btn" data-do="settings" aria-label="${t`Einstellungen`}">${icon('settings')}</button></span></header>
    ${vaultNotice()}
    ${groups.length > 0 && html`<section class="total">
      <h2>${t`Unterm Strich`}</h2>
      ${open.length ? open.map(([cur, v]) => html`<p class="${v > 0 ? 'plus' : 'minus'}"><span>${v > 0 ? t`Du bekommst` : t`Du schuldest`}</span><strong>${money(Math.abs(v), cur)}</strong></p>`)
    : html`<p><strong>${t`Alles quitt.`}</strong></p>`}
    </section>
    <nav class="cards" aria-label="${t`Gruppen`}">${groups.map((g) => groupCard(g, current))}</nav>
    <div class="stack"><button class="btn wide" data-do="new-group">${icon('plus')}${t`Neue Gruppe`}</button>
      <button class="btn wide quiet" data-do="open-link">${canScan ? t`QR-Code scannen oder Link einfügen` : t`Einladungslink einfügen`}</button></div>`}`;
}

const welcome = () => html`<section class="empty">
  ${WHOLE}
  <h1>${th`Teilt alles.<br>Außer Streit.`}</h1>
  <p>${t`Leg eine Gruppe an, trag Ausgaben ein, und Quitt rechnet aus, wer wem was schuldet. Geht ohne Konto und ohne Werbung.`}</p>
  <div class="row"><button class="btn primary" data-do="new-group">${icon('plus')}${t`Gruppe anlegen`}</button>
  <button class="btn" data-do="demo">${t`Beispiel ansehen`}</button>
  <button class="btn quiet" data-do="open-link">${canScan ? t`QR-Code scannen oder Link einfügen` : t`Einladungslink einfügen`}</button>
  ${backup.enabled && !state.vault && !state.wait && html`<button class="btn quiet" data-do="restore">${t`Sicherung wiederherstellen`}</button>`}
  <button class="btn quiet" data-do="import-csv">${t`Daten importieren`}</button>
  <button class="btn quiet" data-do="help">${t`Wie funktioniert das?`}</button></div>
  <p class="legal"><a href="${privacyPage()}">${t`Datenschutz`}</a>${Object.entries(LANGS).filter(([l]) => l !== lang).map(([l, name]) => html`<button data-do="lang" data-lang="${l}" lang="${l}">${name}</button>`)}</p>
</section>`;

let query = '';
function entryList(g) {
  const found = L.liveEntries(g).filter((e) => L.matches(g, e, query));
  const list = found.sort((a, b) => (a.date === b.date ? b.updatedAt - a.updatedAt : a.date < b.date ? 1 : -1));
  if (!list.length) return html`<div class="empty small"><h2>${t`Nichts gefunden`}</h2><p>${t`Such nach Titel, Person, Kategorie, Betrag oder Monat.`}</p></div>`;
  const spent = list.filter((e) => e.type === 'expense');
  const fresh = new Set(state.fresh[g.id]);
  const mark = (e) => fresh.has(e.id) && html`<span class="dot">${t`Neu`}</span>`;
  const me = state.me[g.id];
  const months = Map.groupBy ? Map.groupBy(list, (e) => e.date.slice(0, 7)) : list.reduce((m, e) => {
    const k = e.date.slice(0, 7); return m.set(k, [...(m.get(k) ?? []), e]);
  }, new Map());
  const row = (e) => {
    const d = dayName(e.date);
    const date = html`<span class="date"><b>${d.day}</b>${d.mon}</span>`;
    if (e.type === 'payment') {
      return html`<li><button class="entry pay" data-do="edit-entry" data-id="${e.id}">${date}<span class="cat">${icon('handshake')}</span>
        <span class="what"><b>${who(g, e.paidBy)} → ${isMe(g, e.to) ? t`dich` : nameOf(g, e.to)}</b><small>${mark(e)}${t`Rückzahlung`}</small></span>
        <span class="amt"><b>${money(e.amount, g.currency)}</b></span></button></li>`;
    }
    const shares = L.sharesOf(e);
    const mine = shares[me] ?? 0;
    const diff = e.paidBy === me ? e.amount - mine : -mine;
    return html`<li><button class="entry" data-do="edit-entry" data-id="${e.id}">${date}<span class="cat">${icon(L.categoryInfo(g, e.category).icon)}<span class="mini">${pie(g, shares, e.amount)}</span></span>
      <span class="what"><b>${e.title}</b><small>${mark(e)}${isMe(g, e.paidBy) ? t`Du hast bezahlt` : t`${nameOf(g, e.paidBy)} hat bezahlt`}</small></span>
      <span class="amt"><b>${money(e.amount, g.currency)}</b><small class="${diff > 0 ? 'plus' : diff < 0 ? 'minus' : ''}">${diff ? `${diff > 0 ? '+' : '−'}${money(Math.abs(diff), g.currency)}` : t`ohne dich`}</small></span></button></li>`;
  };
  return html`${query.trim() && html`<p class="hint hits">${list.length === 1 ? t`1 Treffer` : t`${list.length} Treffer`}${spent.length > 0 && t`, Ausgaben zusammen ${money(spent.reduce((s, e) => s + e.amount, 0), g.currency)}`}</p>`}${[...months.values()].map((es) => html`<section class="month"><h2>${monthName(es[0].date)}</h2><ul>${es.map(row)}</ul></section>`)}`;
}

function expensesTab(g) {
  if (!L.liveEntries(g).length) {
    return html`<div class="empty small">${WHOLE}<h2>${t`Noch keine Ausgaben`}</h2><p>${t`Wer hat zuletzt bezahlt? Trag es ein, dann muss es sich niemand merken.`}</p>
      ${isOpen(g) && html`<button class="btn primary" data-do="expense">${icon('plus')}${t`Erste Ausgabe`}</button>`}</div>`;
  }
  return html`<label class="search">${icon('search')}<span class="sr">${t`Buchungen durchsuchen`}</span><input id="search" type="search" enterkeyhint="search" autocomplete="off" placeholder="${t`Suchen`}" value="${query}"></label>
    <div id="entries">${entryList(g)}</div>`;
}

function balancesTab(g) {
  const net = L.balances(g);
  const pays = L.settlements(net);
  const max = Math.max(1, ...Object.values(net).map(Math.abs));
  const ids = Object.keys(net).sort((a, b) => net[b] - net[a]);
  return html`
    ${pays.length ? html`<section class="panel"><h2>${t`So seid ihr quitt`}</h2><p class="hint">${pays.length === 1 ? t`Eine Überweisung reicht.` : t`${pays.length} Überweisungen reichen.`}</p>
      <ul class="pays">${pays.map((p) => html`<li>${avatar(g, p.from)}<span class="what">${th`<b>${who(g, p.from)}</b> an <b>${isMe(g, p.to) ? t`dich` : nameOf(g, p.to)}</b>`}</span>
        <b class="num">${money(p.amount, g.currency)}</b>
        <button class="btn small" data-do="settle" data-from="${p.from}" data-to="${p.to}" data-amount="${p.amount}">${t`Begleichen`}</button></li>`)}</ul>
      <button class="btn wide quiet" data-do="account">${icon('landmark')}${L.accountOf(g, state.me[g.id]) ? t`Meine Kontodaten` : t`Meine Kontodaten hinterlegen`}</button></section>`
    : html`<div class="empty small">${WHOLE}<h2>${t`Ihr seid quitt.`}</h2><p>${t`Niemand schuldet hier jemandem etwas.`}</p></div>`}
    <section class="panel"><h2>${t`Salden`}</h2><ul class="scale">${ids.map((id) => html`<li>
      <span class="who">${avatar(g, id)}${who(g, id)}</span>
      <span class="track" aria-hidden="true"><i class="${net[id] < 0 ? 'neg' : 'pos'}" style="--w:${(Math.abs(net[id]) / max * 50).toFixed(2)}%"></i></span>
      <span class="num ${net[id] > 0 ? 'plus' : net[id] < 0 ? 'minus' : ''}">${net[id] ? `${net[id] > 0 ? '+' : '−'}${money(Math.abs(net[id]), g.currency)}` : t`quitt`}</span></li>`)}</ul>
      <button class="btn wide" data-do="settle">${icon('handshake')}${t`Rückzahlung eintragen`}</button></section>`;
}

function turnPanel(g) {
  if (g.members.filter((m) => !m.deleted).length < 2) return '';
  const { behind, tied, ahead, bill } = L.nextPayer(g);
  // Unter einem Euro lohnt sich kein Hinweis.
  if (!behind.length || behind[0].amount < 100) {
    return html`<section class="panel"><h2>${t`Wer ist dran?`}</h2><p class="turn">${t`Ihr seid ausgeglichen.`}</p><p class="hint">${t`Die nächste Rechnung kann übernehmen, wer mag.`}</p></section>`;
  }
  const [first] = behind, me = isMe(g, first.id);
  const about = money(bill >= 1000 ? Math.round(bill / 100) * 100 : bill, g.currency).replace(/[.,]00(?=\D*$)/, '');
  return html`<section class="panel"><h2>${t`Wer ist dran?`}</h2>
    ${tied.length > 1 ? html`<p class="turn"><span>${tied.length > 4 ? t`${tied.length} Personen sind gleich weit im Rückstand.` : t`Gleich weit im Rückstand: ${new Intl.ListFormat(locale()).format([...tied].sort((x, y) => isMe(g, y) - isMe(g, x)).map((id) => who(g, id)))}`}</span></p>
    <p class="hint">${t`Wer davon die nächste gemeinsame Rechnung von rund ${about} übernimmt, ist wieder ausgeglichen.`}</p>` : html`<p class="turn">${avatar(g, first.id)}<span>${me ? t`Du bist am weitesten im Rückstand.` : t`${nameOf(g, first.id)} ist am weitesten im Rückstand.`}</span></p>
    <p class="hint">${me ? t`Mit einer gemeinsamen Rechnung von rund ${about} wärst du wieder ausgeglichen.` : t`Mit einer gemeinsamen Rechnung von rund ${about} wäre ${nameOf(g, first.id)} wieder ausgeglichen.`}</p>`}
    <ul class="bars behind">${behind.map((p) => html`<li>${avatar(g, p.id)}<span class="lbl">${who(g, p.id)}</span><span class="num"><b>${money(p.amount, g.currency)}</b></span><span class="bar" aria-hidden="true"><i style="width:${(p.amount / first.amount * 100).toFixed(2)}%"></i></span></li>`)}</ul>
    ${ahead.length > 0 && html`<p class="hint ahead">${t`Im Plus: ${ahead.map((p) => `${who(g, p.id)} (+${money(p.amount, g.currency)})`).join(', ')}`}</p>`}</section>`;
}

function statsTab(g) {
  const cats = L.categoryTotals(g);
  const total = cats.reduce((s, [, v]) => s + v, 0);
  if (!total) return html`<div class="empty small"><h2>${t`Noch nichts auszuwerten`}</h2><p>${t`Sobald Ausgaben da sind, siehst du hier, wofür das Geld draufging.`}</p></div>`;
  const paid = {}, used = {};
  for (const e of L.liveEntries(g)) {
    if (e.type !== 'expense') continue;
    paid[e.paidBy] = (paid[e.paidBy] ?? 0) + e.amount;
    for (const [id, v] of Object.entries(L.sharesOf(e))) used[id] = (used[id] ?? 0) + v;
  }
  return html`${turnPanel(g)}
    <section class="panel"><h2>${t`Wofür`}</h2><p class="big">${money(total, g.currency)}</p><p class="hint">${t`insgesamt ausgegeben, ohne Rückzahlungen`}</p>
      <ul class="bars">${cats.map(([c, v]) => html`<li><span class="cat">${icon(L.categoryInfo(g, c).icon)}</span><span class="lbl">${L.categoryInfo(g, c).name}</span>
        <span class="num"><b>${money(v, g.currency)}</b> <small>${t`${v / total < 0.01 ? '< 1' : Math.round(v / total * 100)} %`}</small></span><span class="bar" aria-hidden="true"><i style="width:${(v / cats[0][1] * 100).toFixed(2)}%"></i></span></li>`)}</ul></section>
    <section class="panel"><h2>${t`Wer`}</h2><table><thead><tr><th scope="col">${t`Person`}</th><th scope="col">${t`Ausgelegt`}</th><th scope="col">${t`Verbraucht`}</th></tr></thead>
      <tbody>${L.membersOf(g).map((m) => html`<tr><th scope="row"><span class="who">${avatar(g, m.id)}${who(g, m.id)}</span></th><td>${money(paid[m.id] ?? 0, g.currency)}</td><td>${money(used[m.id] ?? 0, g.currency)}</td></tr>`)}</tbody></table></section>`;
}

const TABS = { ausgaben: [() => t`Ausgaben`, expensesTab, 'receipt-text'], salden: [() => t`Salden`, balancesTab, 'scale'], auswertung: [() => t`Auswertung`, statsTab, 'chart-pie'] };

function renderGroup(g, tab) {
  if (!TABS[tab]) tab = 'ausgaben';
  const b = balanceWords(g, L.balances(g));
  return html`<header class="hero t-${g.theme}">
      <div class="bar-top"><button class="back" data-do="home">${icon('arrow-left')}${t`Startseite`}</button><span class="gap"></span><span id="live" class="${sync.status(g.id)}" role="status">${liveText(g.id)}</span>${helpButton()}</div>
      <div class="title"><h1>${g.name}</h1>
        <button class="icon-btn" data-do="share" aria-label="${t`Gruppe teilen`}">${icon('share-2')}</button>
        <button class="icon-btn" data-do="edit-group" aria-label="${t`Gruppe bearbeiten`}">${icon('settings')}</button></div>${g.id === sample.id && html`<p class="sample">${t`Beispiel zum Ausprobieren. Es wird nicht gespeichert.`}</p>`}
      ${periodText(g) && html`<p class="period">${icon('calendar')}${periodText(g)}</p>`}
      <div class="hero-foot">
        ${state.me[g.id] ? html`<p>${b.text}${b.amount && html`<strong>${b.amount}</strong>`}</p>` : html`<p><button class="btn small" data-do="edit-group">${t`Wer bist du?`}</button></p>`}
        ${avatars(g)}</div>
    </header>
    <nav class="tabs" aria-label="${t`Ansicht`}">${Object.entries(TABS).map(([k, [label]]) => html`<a href="#/g/${g.id}/${k}" ${k === tab && new Safe('aria-current="page"')}>${label()}</a>`)}</nav>
    <div class="content">${TABS[tab][1](g)}</div>`;
}
const fab = (g) => (isOpen(g) ? html`<button class="fab" data-do="expense">${icon('plus')}${t`Ausgabe`}</button>` : html`<button class="fab" data-do="settle">${icon('handshake')}${t`Rückzahlung`}</button>`);
// Seitenleiste in der Uhrzeit-Spalte am iPhone Duo. Sie ersetzt dort Reiter, Zurück und den Knopf unten rechts.
const railButton = (action, name, label, cls) => html`<button class="${cls}" data-do="${action}">${icon(name)}<span>${label}</span></button>`;
const rail = (g, tab) => (g ? html`${railButton('home', 'house', t`Startseite`)}
    ${Object.entries(TABS).map(([k, [label, , name]]) => html`<a href="#/g/${g.id}/${k}" ${k === tab && new Safe('aria-current="page"')}>${icon(name)}<span>${label()}</span></a>`)}
    ${isOpen(g) ? railButton('expense', 'plus', t`Ausgabe`, 'add') : railButton('settle', 'handshake', t`Rückzahlung`, 'add')}`
  : html`${railButton('settings', 'settings', t`Einstellungen`)}${railButton('help', 'circle-help', t`Hilfe`)}${railButton('new-group', 'plus', t`Neue Gruppe`, 'add')}`);
const toTop = () => { scrollTo(0, 0); $('#main').scrollTop = 0; };

let lastView = '';
function render() {
  const { g, tab } = route();
  if (sample.id && g?.id !== sample.id) { // Beispiel verlassen: weg damit
    delete state.groups[sample.id]; delete state.me[sample.id];
    sample.id = null;
  }
  if ((g?.id ?? '') !== lastView) { query = ''; clearFresh(lastView); }
  const typing = document.activeElement?.id === 'search' ? $('#search').selectionStart : null;
  $('#side').innerHTML = renderSide(g);
  $('#main').innerHTML = g ? renderGroup(g, tab)
    : Object.keys(state.groups).length ? html`<section class="empty pick">${WHOLE}<h1>${t`Wer war dran?`}</h1><p>${t`Wähl links eine Gruppe aus.`}</p></section>` : welcome();
  $('#action').innerHTML = g ? fab(g) : '';
  $('#rail').innerHTML = rail(g, TABS[tab] ? tab : 'ausgaben');
  $('#rail').className = g ? `t-${g.theme}` : '';
  document.body.classList.toggle('in-group', !!g);
  document.body.classList.toggle('no-groups', !Object.keys(state.groups).length);
  document.documentElement.lang = lang;
  // Damit heißt die App beim Installieren richtig.
  $('link[rel=manifest]').href = lang === 'en' ? 'manifest.en.webmanifest' : 'manifest.webmanifest';
  $('#rail').setAttribute('aria-label', t`Seitenleiste`);
  document.title = g ? `${g.name} – Quitt` : t`Quitt – Ausgaben fair teilen`;
  if (typing !== null && $('#search')) { $('#search').focus(); $('#search').setSelectionRange(typing, typing); }
  const view = g?.id ?? '';
  if (view !== lastView) { toTop(); lastView = view; }
}

document.addEventListener('input', (e) => {
  if (e.target.id !== 'search') return;
  query = e.target.value;
  $('#entries').innerHTML = entryList(route().g);
});

/* ---------- Dialog ---------- */

const sheet = $('#sheet');
function openSheet(title, body, onSubmit) {
  sheet.innerHTML = html`<form method="dialog" novalidate><header><h2 id="sheet-title">${title}</h2>
    <button type="button" class="icon-btn" data-do="close" aria-label="${t`Schließen`}">${icon('x')}</button></header><div class="sheet-body">${body}</div></form>`;
  const form = $('form', sheet);
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const err = onSubmit?.(form);
    if (err) { showError(err); return; }
    sheet.close();
  };
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  return form;
}
function showError(text) {
  const box = $('.error', sheet);
  box.textContent = text;
  box.scrollIntoView({ block: 'nearest' });
}
const errorBox = html`<p class="error" role="alert"></p>`;
let downOnBackdrop = false;
sheet.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === sheet; });
sheet.addEventListener('click', (e) => { if (e.target === sheet && downOnBackdrop) sheet.close(); });

const personChips = (g, name, selected, ids) => html`<div class="chips">${ids.map((id) => html`<label class="chip"><input type="radio" name="${name}" value="${id}" ${id === selected && new Safe('checked')}>${avatar(g, id)}<span>${who(g, id)}</span></label>`)}</div>`;

/* ---------- Ausgabe ---------- */

function expenseSheet(g, entry) {
  const open = isOpen(g);
  if (!entry && !open) { toast(periodText(g)); return; }
  const ids = L.membersOf(g).filter((m) => !m.deleted || (entry && (entry.paidBy === m.id || entry.parts[m.id]))).map((m) => m.id);
  const draft = {
    id: entry?.id ?? L.uid(), type: 'expense', amount: entry?.amount ?? 0, mode: entry?.mode ?? 'equal',
    category: entry?.category ?? 'other', parts: { ...(entry?.parts ?? Object.fromEntries(ids.map((id) => [id, 1]))) },
  };
  let catTouched = !!entry;
  draft.category = L.categoryInfo(g, draft.category).key;
  const payer = entry?.paidBy ?? (ids.includes(state.me[g.id]) ? state.me[g.id] : ids[0]);

  const form = openSheet(!open ? t`Ausgabe ansehen` : entry ? t`Ausgabe bearbeiten` : t`Neue Ausgabe`, html`
    ${!open && html`<p class="hint">${t`${periodText(g)}. Ändern geht erst wieder, wenn ihr den Zeitraum in den Einstellungen der Gruppe anpasst.`}</p>`}
    <div class="top"><div>
      <label class="amount"><span class="sr">${t`Betrag in ${g.currency}`}</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="${plain(0)}" value="${entry ? plain(entry.amount) : ''}"><span aria-hidden="true">${g.currency}</span></label>
      <label class="field"><span class="sr">${t`Wofür?`}</span><input name="title" maxlength="80" autocomplete="off" placeholder="${t`Wofür?`}" value="${entry?.title}"></label></div>
      <div id="pie"></div></div>
    ${!entry && html`<div class="receipt"><div class="actions"><button type="button" class="btn" id="snap">${icon('camera')}${t`Rechnung scannen`}</button>${onTouch && html`<button type="button" class="btn" id="pick">${t`Foto wählen`}</button>`}</div>
      <input type="file" accept="image/*" hidden><p class="hint" role="status"></p></div>`}
    <fieldset><legend>${t`Kategorie`}</legend><div class="chips scroll">${L.allCategories(g).filter((c) => !c.hidden || c.key === draft.category).map((c) => html`<label class="chip cat-chip"><input type="radio" name="category" value="${c.key}" ${c.key === draft.category && new Safe('checked')}>${icon(c.icon)}<span>${c.name}</span></label>`)}</div></fieldset>
    <fieldset><legend>${t`Bezahlt von`}</legend>${personChips(g, 'paidBy', payer, ids)}</fieldset>
    <fieldset><legend>${t`Aufteilen`}</legend><div class="seg">${L.MODES.map((m) => html`<label><input type="radio" name="mode" value="${m}" ${m === draft.mode && new Safe('checked')}><span>${modeLabel(m)}</span></label>`)}</div>
      <ul class="split"></ul><p class="rest" aria-live="polite"></p></fieldset>
    <label class="field"><span>${t`Datum`}</span><input type="date" name="date" value="${entry?.date ?? today()}"></label>
    ${errorBox}
    <div class="actions">${entry && html`<button type="button" class="btn danger" data-do="delete-entry" data-id="${entry.id}">${icon('trash-2')}${t`Löschen`}</button>`}<button class="btn primary">${t`Speichern`}</button></div>`,
  (f) => {
    if (!isOpen(g)) return `${periodText(g)}.`;
    const amount = L.parseAmount(f.amount.value);
    if (!amount) { f.amount.focus(); return t`Bitte gib einen Betrag ein, zum Beispiel 12,50.`; }
    const title = f.title.value.trim();
    if (!title) { f.title.focus(); return t`Wofür war die Ausgabe?`; }
    if (!f.date.value) { f.date.focus(); return t`Bitte wähle ein Datum.`; }
    readParts();
    const problem = check();
    if (problem) return problem;
    upsert(g.entries, {
      id: draft.id, type: 'expense', title, amount, paidBy: f.paidBy.value, date: f.date.value,
      category: f.category.value, mode: draft.mode, parts: draft.parts,
    });
    if (!entry) announce(g, { entry: draft.id });
    commit();
    if (!entry) toast(t`Ausgabe eingetragen`);
  });

  const list = $('.split', form);
  let invalid = false;
  function drawRows() {
    list.innerHTML = html`${ids.map((id) => {
      const v = draft.parts[id];
      const shown = draft.mode === 'exact' ? (v ? plain(v) : '') : v ? decimal(v) : '';
      return draft.mode === 'equal'
        ? html`<li><label><input type="checkbox" data-id="${id}" ${v > 0 && new Safe('checked')}>${avatar(g, id)}<span class="nm">${who(g, id)}</span><span class="share" data-share="${id}"></span></label></li>`
        : html`<li><label>${avatar(g, id)}<span class="nm">${who(g, id)}</span>${draft.mode !== 'exact' && html`<span class="share" data-share="${id}"></span>`}<input data-id="${id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${shown}"><span class="unit">${{ exact: g.currency, percent: '%', shares: '×' }[draft.mode]}</span></label></li>`;
    })}`;
  }
  function readParts() {
    invalid = false;
    draft.parts = {};
    for (const el of $$('[data-id]', list)) {
      let v;
      if (draft.mode === 'equal') v = el.checked ? 1 : 0;
      else {
        const c = el.value.trim() ? L.parseAmount(el.value) : 0;
        if (c === null) invalid = true;
        v = draft.mode === 'exact' ? c : c / 100;
        el.setAttribute('aria-invalid', c === null);
      }
      if (v > 0) draft.parts[el.dataset.id] = v;
    }
  }
  const partSum = () => Math.round(L.sum(draft.parts) * 100) / 100;
  function check() {
    if (invalid) return t`Eine Eingabe bei der Aufteilung ist keine gültige Zahl.`;
    if (!Object.keys(draft.parts).length) return t`Mindestens eine Person muss beteiligt sein.`;
    if (draft.mode === 'exact' && partSum() !== draft.amount) return t`Die Einzelbeträge ergeben noch nicht den Gesamtbetrag.`;
    if (draft.mode === 'percent' && partSum() !== 100) return t`Die Prozente müssen zusammen 100 ergeben.`;
    return null;
  }
  function refresh() {
    draft.amount = L.parseAmount(form.amount.value) ?? 0;
    readParts();
    const shares = L.sharesOf(draft);
    for (const el of $$('[data-share]', list)) el.textContent = draft.amount && shares[el.dataset.share] ? money(shares[el.dataset.share], g.currency) : '–';
    const total = draft.mode === 'exact' ? Math.max(draft.amount, partSum()) : draft.mode === 'percent' && partSum() < 100 ? draft.amount * 100 / (partSum() || 1) : draft.amount;
    $('#pie', form).innerHTML = pie(g, draft.amount || draft.mode === 'exact' ? shares : draft.parts, draft.amount || draft.mode === 'exact' ? total : L.sum(draft.parts));
    const rest = $('.rest', form);
    let text = '', ok = true;
    if (draft.mode === 'exact' && draft.amount) {
      const d = draft.amount - partSum();
      ok = !d; text = d > 0 ? t`Noch ${money(d, g.currency)} zu verteilen` : d < 0 ? t`${money(-d, g.currency)} zu viel verteilt` : t`Geht genau auf`;
    } else if (draft.mode === 'percent') {
      const d = Math.round((100 - partSum()) * 100) / 100;
      ok = !d; text = d > 0 ? t`Noch ${decimal(d)} % zu verteilen` : d < 0 ? t`${decimal(-d)} % zu viel` : t`Geht genau auf`;
    }
    rest.textContent = text;
    rest.classList.toggle('ok', ok);
  }
  function switchMode(mode) {
    const active = ids.filter((id) => draft.parts[id] > 0);
    const base = Object.fromEntries((active.length ? active : ids).map((id) => [id, 1]));
    draft.mode = mode;
    if (mode === 'exact') draft.parts = L.allocate(draft.amount, base, draft.id);
    else if (mode === 'percent') draft.parts = Object.fromEntries(Object.entries(L.allocate(10000, base, draft.id)).map(([k, v]) => [k, v / 100]));
    else draft.parts = base;
    drawRows();
  }
  function suggest() {
    if (catTouched) return;
    form.category.value = L.guessFor(g, form.title.value);
    // Der Vorschlag rückt nach vorn, statt die Reihe unter dem Finger wegzurollen.
    for (const chip of $$('.cat-chip', form)) chip.classList.toggle('guess', $('input', chip).checked && form.category.value !== 'other');
    $('.chips.scroll', form).scrollLeft = 0;
  }
  form.addEventListener('input', (e) => {
    if (e.target.name === 'category') catTouched = true;
    if (e.target.name === 'mode') switchMode(e.target.value);
    if (e.target.name === 'title') suggest();
    $('.error', form).textContent = '';
    refresh();
  });
  drawRows();
  refresh();
  if (!entry) {
    form.amount.focus();
    setupReceipt(g, form, () => { $('.error', form).textContent = ''; suggest(); refresh(); });
  }
  if (!open) {
    for (const el of $$('.sheet-body input, .sheet-body button', form)) el.disabled = true;
    $('.actions', form).hidden = true;
  }
}

/** Füllt eine neue Ausgabe aus dem Foto einer Rechnung vor. Das Foto bleibt auf dem Gerät und wird nicht gespeichert. */
function setupReceipt(g, form, filled) {
  const file = $('.receipt input', form), note = $('.receipt .hint', form), buttons = $$('.receipt button', form);
  const fields = ['amount', 'title', 'date'];
  const last = {}; // was zuletzt aus einem Foto kam, darf das nächste Foto ersetzen
  const open = (camera) => { file.toggleAttribute('capture', false); if (camera) file.setAttribute('capture', 'environment'); file.click(); };
  $('#snap', form).onclick = () => open(onTouch);
  if (onTouch) $('#pick', form).onclick = () => open(false);
  file.onchange = async () => {
    const [photo] = file.files;
    file.value = '';
    if (!photo) return;
    document.activeElement?.blur(); // Tastatur weg, damit das Ergebnis zu sehen ist
    const stop = new AbortController();
    sheet.addEventListener('close', () => stop.abort(), { once: true });
    const before = Object.fromEntries(fields.map((k) => [k, form[k].value]));
    for (const b of buttons) b.disabled = true;
    note.textContent = t`Rechnung wird gelesen …`;
    try {
      const r = await readPhoto(photo, { currency: g.currency, today: today() }, {
        signal: stop.signal, progress: (p) => { if (!stop.signal.aborted) note.textContent = p === null ? t`Rechnung wird gelesen …` : t`Rechnung wird gelesen … ${Math.round(p * 100)} %`; },
      });
      if (stop.signal.aborted || !form.isConnected) return;
      const foreign = r.amount && r.currency !== g.currency;
      // Was jemand inzwischen selbst eingetippt hat, bleibt stehen.
      const put = (k, v) => { if (v && form[k].value === before[k] && (k !== 'title' || !before[k] || before[k] === last[k])) { form[k].value = v; last[k] = v; } };
      if (r.amount && !foreign) put('amount', plain(r.amount));
      put('title', r.title);
      put('date', r.date);
      note.textContent = foreign ? t`Die Rechnung lautet auf ${money(r.amount, r.currency)}. Rechne den Betrag in ${g.currency} um und trag ihn oben ein.`
        : !r.amount ? t`Kein Betrag gefunden. Fotografiere die Rechnung gerade, ganz und bei gutem Licht, oder tippe den Betrag ein.`
          : r.code && !r.title ? t`Betrag aus dem QR-Code übernommen. Den Namen konnte Quitt nicht lesen. Fotografiere die ganze Rechnung oder trag ihn selbst ein.`
            : r.code ? t`Betrag aus dem QR-Code übernommen. Prüfe kurz, ob alles stimmt.` : r.sure ? t`Gelesen. Prüfe kurz, ob alles stimmt.` : t`Beim Betrag ist Quitt nicht sicher. Vergleiche ihn mit der Rechnung.`;
      filled();
      form.scrollIntoView({ block: 'start' });
    } catch (err) {
      if (stop.signal.aborted) return;
      console.error(err);
      note.textContent = err.name === 'ImageError' ? t`Dieses Bild lässt sich nicht öffnen. Nimm ein Foto oder einen Screenshot.`
        : t`Das Lesen hat nicht geklappt. Beim ersten Mal braucht Quitt dafür Internet. Versuch es noch einmal oder tippe den Betrag ein.`;
    } finally { for (const b of buttons) b.disabled = false; }
  };
}

/* ---------- Rückzahlung ---------- */

function paymentSheet(g, p, entry) {
  const ids = L.membersOf(g).map((m) => m.id);
  if (ids.length < 2) { toast(t`Dafür braucht die Gruppe mindestens zwei Personen.`); return; }
  const from = p.from ?? state.me[g.id] ?? ids[0];
  const to = p.to ?? ids.find((id) => id !== from);
  const form = openSheet(entry ? t`Rückzahlung bearbeiten` : t`Rückzahlung`, html`
    <label class="amount"><span class="sr">${t`Betrag in ${g.currency}`}</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="${plain(0)}" value="${p.amount ? plain(p.amount) : ''}"><span aria-hidden="true">${g.currency}</span></label>
    <fieldset><legend>${t`Von`}</legend>${personChips(g, 'from', from, ids)}</fieldset>
    <fieldset><legend>${t`An`}</legend>${personChips(g, 'to', to, ids)}</fieldset>
    <div id="account"></div>
    <label class="field"><span>${t`Datum`}</span><input type="date" name="date" value="${entry?.date ?? today()}"></label>
    <p class="hint">${t`Quitt überweist kein Geld. Trag hier ein, was ihr euch schon zurückgezahlt habt.`}</p>
    ${errorBox}
    <div class="actions">${entry && html`<button type="button" class="btn danger" data-do="delete-entry" data-id="${entry.id}">${icon('trash-2')}${t`Löschen`}</button>`}<button class="btn primary">${t`Eintragen`}</button></div>`,
  (f) => {
    const amount = L.parseAmount(f.amount.value);
    if (!amount) { f.amount.focus(); return t`Bitte gib einen Betrag ein, zum Beispiel 12,50.`; }
    if (f.from.value === f.to.value) return t`Von und An müssen verschiedene Personen sein.`;
    if (!f.date.value) return t`Bitte wähle ein Datum.`;
    const id = entry?.id ?? L.uid();
    if (!entry) announce(g, { entry: id });
    upsert(g.entries, { id, type: 'payment', amount, paidBy: f.from.value, to: f.to.value, date: f.date.value });
    commit();
    toast(t`Rückzahlung eingetragen`);
  });
  if (entry) return;
  const refresh = () => { $('#account', form).innerHTML = accountBox(g, form.to.value, L.parseAmount(form.amount.value)); };
  form.addEventListener('input', refresh);
  refresh();
}

/** Kontodaten der Person, die Geld bekommt, zum Kopieren. */
function accountBox(g, member, amount) {
  if (isMe(g, member)) return '';
  const a = L.accountOf(g, member), name = nameOf(g, member);
  if (!a) return html`<p class="hint">${t`${name} hat noch keine Kontodaten hinterlegt.`}</p>`;
  const row = (label, shown, value) => html`<li><span class="nm"><small>${label}</small>${shown}</span><button type="button" class="icon-btn" data-do="copy" data-text="${value}" data-label="${label}" aria-label="${t`${label} kopieren`}">${icon('copy')}</button></li>`;
  return html`<section class="account"><h3>${t`So zahlst du an ${name}`}</h3><ul>
    ${a.iban && html`${row(t`Empfänger`, a.holder || name, a.holder || name)}${row(t`IBAN`, L.showIban(a.iban), a.iban)}${amount > 0 && row(t`Betrag`, money(amount, g.currency), plain(amount))}${row(t`Verwendungszweck`, g.name, g.name)}`}
    ${a.note && html`<li><span class="nm"><small>${t`Hinweis`}</small>${a.note}</span></li>`}</ul>
    ${a.paypal && html`<a class="btn wide" href="https://www.paypal.com/paypalme/${a.paypal}${amount > 0 && `/${(amount / 100).toFixed(2)}${g.currency}`}" target="_blank" rel="noopener noreferrer">${icon('external-link')}${t`Mit PayPal zahlen (${a.paypal})`}</a>`}
    <p class="hint">${t`Zuletzt geändert am ${shortDate(isoDate(new Date(a.updatedAt)))}. Frag bei neuen oder geänderten Daten lieber kurz nach, bevor du überweist.`}</p></section>`;
}

/** Jeder bearbeitet nur die eigenen Kontodaten. */
function accountSheet(g) {
  const me = state.me[g.id];
  if (!me) { groupSheet(g); toast(t`Markiere zuerst mit „Ich“, wer du bist.`); return; }
  const mine = L.accountOf(g, me);
  // Aus einer anderen eigenen Gruppe vorschlagen, damit man es nur einmal tippt.
  const other = mine ? null : groupList().map((x) => L.accountOf(x, state.me[x.id])).find(Boolean);
  const a = mine ?? other;
  openSheet(t`Meine Kontodaten`, html`
    <p class="hint">${t`Alle in „${g.name}“ können diese Angaben sehen. Trag nur ein, was du teilen möchtest.`}${other && t` Vorgeschlagen sind die Daten aus einer anderen Gruppe.`}</p>
    <label class="field"><span>${t`Kontoinhaber`}</span><input name="holder" maxlength="70" autocomplete="name" value="${a?.holder}"></label>
    <label class="field"><span>${t`IBAN`}</span><input name="iban" maxlength="42" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="AT00 0000 0000 0000 0000" value="${a?.iban && L.showIban(a.iban)}"></label>
    <label class="field"><span>PayPal.Me</span><input name="paypal" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${t`Name oder Link`}" value="${a?.paypal}"></label>
    <label class="field"><span>${t`Hinweis`}</span><input name="note" maxlength="100" autocomplete="off" placeholder="${t`z. B. am liebsten bar oder per Wero`}" value="${a?.note}"></label>
    ${errorBox}
    <div class="actions">${mine && html`<button type="button" class="btn danger" id="acc-del">${icon('trash-2')}${t`Löschen`}</button>`}<button class="btn primary">${t`Speichern`}</button></div>`,
  (f) => {
    const iban = L.parseIban(f.iban.value), paypal = L.parsePaypal(f.paypal.value), holder = f.holder.value.trim(), note = f.note.value.trim();
    if (f.iban.value.trim() && !iban) { f.iban.focus(); return t`Diese IBAN stimmt nicht. Prüfe, ob eine Ziffer fehlt oder vertauscht ist.`; }
    if (f.paypal.value.trim() && !paypal) { f.paypal.focus(); return t`Gib deinen PayPal.Me-Namen oder den Link ein. Eine E-Mail-Adresse kannst du als Hinweis eintragen.`; }
    if (iban && !holder) { f.holder.focus(); return t`Wem gehört das Konto?`; }
    if (!iban && !paypal && !note) return t`Trag eine IBAN, PayPal.Me oder einen Hinweis ein.`;
    upsert(g.extras, { id: `acc${me}`, type: 'account', holder, iban: iban ?? '', paypal: paypal ?? '', note });
    commit();
    toast(t`Kontodaten gespeichert`);
  });
  if (mine) {
    $('#acc-del').onclick = () => {
      // Inhalte wirklich leeren, nicht nur als gelöscht markieren.
      upsert(g.extras, { id: mine.id, type: 'account', holder: '', iban: '', paypal: '', note: '', deleted: true });
      sheet.close(); commit(); toast(t`Kontodaten gelöscht`);
    };
  }
}

/* ---------- Gruppe ---------- */

function groupSheet(g) {
  const used = g ? L.involved(g) : new Set();
  const people = g ? L.membersOf(g).map((m) => ({ ...m })) : [{ id: L.uid(), name: '' }, { id: L.uid(), name: '' }];
  const original = new Map(g ? people.map((p) => [p.id, p.name]) : []); // nur eigene Änderungen speichern
  let me = g ? state.me[g.id] : people[0].id;
  const form = openSheet(g ? t`Gruppe bearbeiten` : t`Neue Gruppe`, html`
    <label class="field"><span>${t`Name`}</span><input name="name" maxlength="60" autocomplete="off" placeholder="${t`z. B. WG, Urlaub, Skihütte`}" value="${g?.name}"></label>
    <fieldset><legend>${t`Farbe`}</legend><div class="swatches">${L.THEMES.map((c) => html`<label class="t-${c}"><input type="radio" name="theme" value="${c}" aria-label="${tr(c)}" ${c === (g?.theme ?? L.THEMES[Object.keys(state.groups).length % L.THEMES.length]) && new Safe('checked')}><span>${icon('check')}</span></label>`)}</div></fieldset>
    <fieldset><legend>${t`Wer ist dabei?`}</legend><p class="hint">${t`Markiere dich selbst mit „Ich“.`}</p><ul class="people"></ul>
      <button type="button" class="btn small" id="add-person">${icon('plus')}${t`Person`}</button></fieldset>
    <label class="field"><span>${t`Währung`}</span><select name="currency">${L.CURRENCIES.map((c) => html`<option ${c === (g?.currency ?? 'EUR') && new Safe('selected')}>${c}</option>`)}</select></label>
    <fieldset><legend>${t`Eingabezeitraum (optional)`}</legend><div class="dates"><label class="field"><span>${t`Von`}</span><input type="date" name="from" value="${g && L.periodOf(g)?.from}"></label><label class="field"><span>${t`Bis`}</span><input type="date" name="to" value="${g && L.periodOf(g)?.to}"></label></div>
      <p class="hint">${t`Ausgaben lassen sich nur an diesen Tagen eintragen und ändern, Rückzahlungen immer. Leer heißt unbegrenzt.`}</p></fieldset>
    ${errorBox}
    <div class="actions">${g && html`<button type="button" class="btn danger" data-do="remove-group">${icon('trash-2')}${t`Entfernen`}</button>`}<button class="btn primary">${g ? t`Speichern` : t`Gruppe anlegen`}</button></div>
    ${g && html`<button type="button" class="btn" data-do="account">${icon('landmark')}${t`Meine Kontodaten`}</button>`}
    ${g && push.enabled && html`<button type="button" class="btn" data-do="notify">${icon('bell')}${t`Benachrichtigungen`}</button>`}
    ${g && html`<button type="button" class="btn" data-do="categories">${icon('tag')}${t`Kategorien bearbeiten`}</button>`}
    ${g && html`<button type="button" class="btn quiet" data-do="export-csv">${icon('download')}${t`Als Tabelle exportieren (CSV)`}</button>`}`,
  (f) => {
    const name = f.name.value.trim();
    if (!name) { f.name.focus(); return t`Wie soll die Gruppe heißen?`; }
    const kept = people.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name || used.has(p.id));
    if (kept.some((p) => !p.name)) return t`Bitte gib allen Personen einen Namen.`;
    if (!kept.length) return t`Trag mindestens eine Person ein.`;
    if (new Set(kept.map((p) => p.name.toLowerCase())).size < kept.length) return t`Zwei Personen heißen gleich. Bitte unterscheide sie, zum Beispiel mit einem Kürzel.`;
    if (!g && !kept.some((p) => p.id === me)) return t`Trag auch deinen eigenen Namen ein und markiere ihn mit „Ich“.`;
    const from = f.from.value, to = f.to.value;
    if (from && to && to < from) { f.to.focus(); return t`Das Ende liegt vor dem Anfang.`; }
    const group = g ?? { id: L.uid(), members: [], entries: [], extras: [] };
    const old = L.periodOf(group);
    if ((old?.from ?? '') !== from || (old?.to ?? '') !== to) upsert(group.extras, { id: 'period', type: 'period', from, to, ...(!from && !to ? { deleted: true } : {}) });
    if (group.name !== name || group.theme !== f.theme.value || group.currency !== f.currency.value) {
      Object.assign(group, { name, theme: f.theme.value, currency: f.currency.value, updatedAt: Math.max(Date.now(), (group.updatedAt ?? 0) + 1) });
    }
    for (const p of kept) {
      const old = group.members.find((m) => m.id === p.id);
      if (!old || original.get(p.id) !== p.name || old.deleted) upsert(group.members, { id: p.id, name: p.name, pos: old ? old.pos : Math.max(0, ...group.members.map((m) => m.pos ?? 0)) + 1 });
    }
    for (const m of [...group.members]) if (!m.deleted && original.has(m.id) && !kept.some((p) => p.id === m.id)) upsert(group.members, { ...m, deleted: true });
    if (kept.some((p) => p.id === me)) state.me[group.id] = me; else delete state.me[group.id];
    state.groups[group.id] = group;
    commit();
    quietly(refreshPush(group.id)); // „Ich“ entscheidet, wessen Einträge gemeldet werden
    if (!g) location.hash = `#/g/${group.id}`;
  });
  const ul = $('.people', form);
  const draw = () => {
    ul.innerHTML = html`${people.map((p, i) => html`<li><label class="me"><input type="radio" name="me" value="${p.id}" ${p.id === me && new Safe('checked')}><span>${t`Ich`}</span></label>
      <input data-i="${i}" maxlength="40" autocomplete="off" aria-label="${t`Name von Person ${i + 1}`}" placeholder="${!g && i === 0 ? t`Dein Name` : t`Name`}" value="${p.name}">
      <button type="button" class="icon-btn" data-rm="${i}" aria-label="${t`${p.name || t`Person`} entfernen`}" ${used.has(p.id) && new Safe(`disabled title="${t`Kommt in Buchungen vor`}"`)}>${icon('x')}</button></li>`)}`;
  };
  ul.addEventListener('input', (e) => {
    if (e.target.name === 'me') me = e.target.value;
    else people[e.target.dataset.i].name = e.target.value;
  });
  const add = () => { people.push({ id: L.uid(), name: '' }); draw(); $$('input[data-i]', ul).at(-1).focus(); };
  ul.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.dataset.i === undefined) return;
    e.preventDefault();
    const next = $$('input[data-i]', ul)[Number(e.target.dataset.i) + 1];
    if (next) next.focus(); else if (e.target.value.trim()) add();
  });
  ul.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { people.splice(b.dataset.rm, 1); draw(); } });
  $('#add-person', form).onclick = add;
  draw();
  if (!g) form.name.focus();
}

/* ---------- Kategorien ---------- */

function categoriesSheet(g) {
  openSheet(t`Kategorien`, html`<p class="hint">${t`Gilt für alle in „${g.name}“.`}</p>
    <ul class="catlist">${L.allCategories(g).map((c) => html`<li><button type="button" data-do="edit-category" data-key="${c.key}" class="${c.hidden && 'off'}"><span class="cat">${icon(c.icon)}</span><span class="nm">${c.name}</span>${c.hidden && html`<small>${t`Ausgeblendet`}</small>`}${icon('pencil')}</button></li>`)}</ul>
    <div class="actions"><button type="button" class="btn" data-do="edit-group">${t`Zurück`}</button><button type="button" class="btn primary" data-do="edit-category">${icon('plus')}${t`Neue Kategorie`}</button></div>`);
}

function categorySheet(g, key) {
  const c = key && L.allCategories(g).find((x) => x.key === key);
  const used = c?.own ? L.liveEntries(g).filter((e) => e.category === key).length : 0;
  const store = (rec) => { upsert(g.extras, rec); commit(); };
  const back = () => categoriesSheet(g);
  const form = openSheet(c ? t`Kategorie bearbeiten` : t`Neue Kategorie`, html`
    <label class="field"><span>${t`Name`}</span><input name="name" maxlength="30" autocomplete="off" placeholder="${t`z. B. Kinder, Haustier, Skipass`}" value="${c?.name}"></label>
    <fieldset><legend>${t`Symbol`}</legend><div class="icons">${L.ICON_CHOICES.map((i) => html`<label><input type="radio" name="icon" value="${i}" aria-label="${i}" ${i === (c?.icon ?? 'tag') && new Safe('checked')}><span>${icon(i)}</span></label>`)}</div></fieldset>
    ${used > 0 && html`<p class="hint">${t`Wird in ${used === 1 ? t`1 Buchung` : t`${used} Buchungen`} verwendet. Nach dem Löschen stehen sie unter „${L.categoryInfo(g, 'other').name}“.`}</p>`}
    ${errorBox}
    <div class="actions">${c?.own ? html`<button type="button" class="btn danger" id="cat-del">${icon('trash-2')}${t`Löschen`}</button>` : c && c.key !== 'other' && html`<button type="button" class="btn" id="cat-hide">${c.hidden ? t`Einblenden` : t`Ausblenden`}</button>`}<button type="button" class="btn primary" id="cat-save">${t`Speichern`}</button></div>
    <button type="button" class="btn quiet" data-do="categories">${t`Zurück`}</button>`);
  const read = () => {
    const name = form.name.value.trim();
    if (!name) { form.name.focus(); showError(t`Wie soll die Kategorie heißen?`); return null; }
    if (L.allCategories(g).some((x) => x.key !== key && x.name.toLowerCase() === name.toLowerCase())) { form.name.focus(); showError(t`Diese Kategorie gibt es schon.`); return null; }
    return { name, icon: form.icon.value };
  };
  const save = () => {
    const v = read();
    if (v) { store(L.categoryRecord(key ?? L.newCategoryKey(), { ...v, hidden: c?.hidden })); back(); }
  };
  $('#cat-save').onclick = save;
  form.onsubmit = (e) => { e.preventDefault(); save(); };
  if ($('#cat-hide')) $('#cat-hide').onclick = () => { store(L.categoryRecord(key, { name: c.name, icon: c.icon, hidden: !c.hidden })); back(); };
  if ($('#cat-del')) {
    $('#cat-del').onclick = () => {
      const rec = L.categoryRecord(key, c);
      store({ ...rec, deleted: true });
      back();
      toast(t`„${c.name}“ gelöscht`, t`Rückgängig`, () => { upsert(g.extras, rec); commit(); if (sheet.open) back(); });
    };
  }
  if (!c) form.name.focus();
}

/* ---------- Teilen & Übernehmen ---------- */

async function shareSheet(g) {
  if (g.id === sample.id) { toast(t`Das Beispiel lässt sich nicht teilen. Leg dafür eine eigene Gruppe an.`); return; }
  if (sync.enabled) return liveSheet(g);
  const url = `${location.origin}${location.pathname}#teilen=${await L.encodeGroup(g)}`;
  openSheet(t`Gruppe teilen`, html`
    <p>${t`Schick diesen Link an die Gruppe. Wer ihn öffnet, bekommt den aktuellen Stand, und eigene Einträge bleiben dabei erhalten.`}</p>
    <p class="hint">${t`Der Link ist eine Momentaufnahme: Nach neuen Einträgen einfach noch einmal teilen. Er enthält alle Daten der Gruppe, also gib ihn nur an Leute, die sie sehen dürfen.`}</p>
    <input class="link" readonly aria-label="${t`Link zur Gruppe`}" value="${url}">
    ${linkButtons()}`);
  bindLink(g, url);
}

async function liveSheet(g) {
  if (state.cloud[g.id] && sync.status(g.id) === 'renewed') {
    openLinkSheet(t`Neuer Link nötig`, html`<p>${t`Jemand hat den Zugang zu „${g.name}“ erneuert. Lass dir den neuen Link schicken und füge ihn hier ein${canScan && t`, oder scanne den neuen QR-Code`}. Was du inzwischen eingetragen hast, wird dann übernommen.`}</p>`);
    return;
  }
  if (!state.cloud[g.id]) {
    openSheet(t`Gemeinsam nutzen`, html`
      <p>${t`Mit einem Einladungslink führt ihr „${g.name}“ zusammen. Neue Einträge erscheinen dann automatisch bei allen.`}</p>
      <p class="hint">${t`Die Gruppe wird dafür verschlüsselt bei Firebase gespeichert. Lesen kann sie nur, wer den Link hat.`}</p>${errorBox}
      <div class="actions"><button type="button" class="btn primary" id="go-live">${t`Einladungslink erstellen`}</button></div>`);
    const secret = newSecret(); // bleibt bei erneutem Versuch gleich
    $('#go-live').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = t`Wird hochgeladen …`;
      try { await sync.publish(g, secret); } catch (err) {
        console.error(err);
        if (!btn.isConnected) return;
        btn.disabled = false; btn.textContent = t`Noch einmal versuchen`;
        showError(err.code === 'permission-denied' ? t`Firebase lehnt den Zugriff ab. Sind die Regeln aus firestore.rules eingetragen?` : t`Firebase ist nicht erreichbar. Prüfe deine Verbindung.`);
        return;
      }
      if (!state.groups[g.id]) return;
      state.cloud[g.id] = secret;
      commit();
      if (btn.isConnected) liveSheet(g);
    };
    return;
  }
  const url = `${location.origin}${location.pathname}#dabei=${state.cloud[g.id]}`;
  openSheet(t`Einladen`, html`
    <p>${t`Wer Quitt schon nutzt, scannt den Code dort auf der Startseite. Alle anderen nehmen die Handykamera oder den Link. Einmal genügt, danach bleibt ihr automatisch auf demselben Stand.`}</p>
    ${qrCode(url, t`QR-Code mit dem Einladungslink zu „${g.name}“`)}
    <p class="hint">${t`Wer den Link oder den Code hat, kann alles in dieser Gruppe sehen und ändern. Soll jemand keinen Zugang mehr haben, erneuere ihn.`}</p>
    <input class="link" readonly aria-label="${t`Einladungslink`}" value="${url}">
    ${linkButtons()}
    <button type="button" class="btn quiet" id="renew">${t`Zugang erneuern …`}</button>`);
  bindLink(g, url);
  $('#renew').onclick = () => renewSheet(g);
}

function renewSheet(g) {
  const secret = newSecret();
  openSheet(t`Zugang erneuern`, html`
    <p>${t`„${g.name}“ bekommt einen neuen Einladungslink. Der alte erhält keine neuen Einträge mehr.`}</p>
    <p>${t`Schick den neuen Link danach an alle, die dabeibleiben. Ihre Einträge bleiben erhalten.`}</p>
    <p class="hint">${t`Was jemand schon auf dem Handy hat, lässt sich nicht zurückholen.`}</p>${errorBox}
    <div class="actions"><button type="button" class="btn" data-do="close">${t`Abbrechen`}</button><button type="button" class="btn primary" id="do-renew">${t`Erneuern`}</button></div>`);
  $('#do-renew').onclick = async (e) => {
    const btn = e.currentTarget, old = state.cloud[g.id];
    if (sync.status(g.id) !== 'live') { showError(t`Dafür muss die Gruppe live verbunden sein. Prüfe deine Verbindung.`); return; }
    btn.disabled = true; btn.textContent = t`Wird erneuert …`;
    try { await sync.publish(g, secret); } catch (err) {
      console.error(err);
      if (btn.isConnected) { btn.disabled = false; btn.textContent = t`Noch einmal versuchen`; showError(t`Das hat nicht geklappt. Der bisherige Link gilt weiter.`); }
      return;
    }
    // Inzwischen entfernt oder von jemand anderem erneuert: nichts umstellen.
    if (!state.groups[g.id] || state.cloud[g.id] !== old || sync.status(g.id) === 'renewed') { if (btn.isConnected) sheet.close(); return; }
    state.cloud[g.id] = secret;
    commit();
    if (btn.isConnected) liveSheet(g);
    try { await sync.close(old); toast(t`Zugang erneuert. Schick jetzt den neuen Link.`); } catch (err) {
      console.error(err);
      toast(t`Zugang erneuert. Die anderen Geräte konnten nicht benachrichtigt werden, sag ihnen bitte selbst Bescheid.`);
    }
  };
}

const INVITE = /#(dabei|teilen|sicherung)=([\w-]+)$/;
const openCode = (kind, code) => ({ dabei: join, teilen: receive, sicherung: restoreLink })[kind](code);
function openLinkSheet(title = t`Gruppe beitreten`, intro = html`<p>${canScan ? t`Scanne den QR-Code der Gruppe. Oder kopiere den Link, den du bekommen hast, und füge ihn hier ein.` : t`Kopiere den Link, den du bekommen hast, und füge ihn hier ein.`}</p>`) {
  const form = openSheet(title, html`${intro}
    ${canScan && html`<button type="button" class="btn wide" id="scan">${icon('scan-qr-code')}${t`QR-Code scannen`}</button>`}
    <label class="field"><span>${t`Link`}</span><input name="link" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…#dabei=…"></label>${errorBox}
    <div class="actions"><button class="btn primary">${t`Öffnen`}</button></div>`,
  (f) => {
    const [, kind, code] = f.link.value.trim().match(INVITE) ?? [];
    if (!kind) { f.link.focus(); return t`Das ist kein vollständiger Quitt-Link.`; }
    openCode(kind, code);
    return kind === 'sicherung' ? ' ' : null; // dort geht es im selben Dialog weiter
  });
  // Mit Scanner nicht gleich die Tastatur öffnen, sie würde den Knopf verdecken.
  if (canScan) $('#scan', form).onclick = scanSheet; else form.link.focus();
}

/** Liest einen Einladungscode mit der Kamera. Bilder bleiben auf dem Gerät. */
async function scanSheet() {
  const form = openSheet(t`QR-Code scannen`, html`
    <p>${t`Halte die Kamera auf den Code, den dir jemand in Quitt unter „Teilen“ zeigt.`}</p>
    <video class="scan" muted playsinline aria-label="${t`Kamerabild`}"></video>${errorBox}
    <button type="button" class="btn wide quiet" data-do="open-link">${t`Link einfügen`}</button>`);
  const video = $('video', form);
  const active = () => sheet.open && video.isConnected;
  let stream;
  const stop = () => stream?.getTracks().forEach((t) => t.stop());
  sheet.addEventListener('close', stop, { once: true });
  try {
    const [cam, { default: readQr }] = await Promise.all([
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }).then((s) => (stream = s)),
      import('./vendor/jsqr.js'),
    ]);
    if (!active()) return;
    video.muted = true;
    video.srcObject = cam;
    await video.play();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    while (active()) {
      if (video.videoWidth) {
        const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
        const w = canvas.width = Math.round(video.videoWidth * scale), h = canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, w, h);
        const text = readQr(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data;
        const [, kind, code] = text?.match(INVITE) ?? [];
        if (kind) {
          sheet.close();
          openCode(kind, code);
          return;
        }
        if (text) $('.error', form).textContent = t`Das ist kein Einladungscode von Quitt.`;
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  } catch (err) {
    if (!active()) return;
    console.error(err);
    showError(err.name === 'NotAllowedError' ? t`Quitt darf die Kamera nicht verwenden. Erlaube sie in den Einstellungen deines Browsers oder füge den Link ein.`
      : err.name === 'NotFoundError' ? t`Dieses Gerät hat keine Kamera. Füge stattdessen den Link ein.`
        : t`Die Kamera lässt sich gerade nicht öffnen. Versuch es noch einmal oder füge den Link ein.`);
  } finally { stop(); }
}

/** QR-Code als SVG, auf dem Gerät erzeugt: Der Link ist der Schlüssel zur Gruppe. */
function qrCode(text, label) {
  const { data, size } = encodeQr(text, { ecc: 'M', border: 4 });
  const path = data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('');
  return html`<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${path}"/></svg>`;
}

const linkButtons = () => html`<div class="actions">${navigator.share && html`<button type="button" class="btn" id="native">${icon('share-2')}${t`Senden`}</button>`}<button type="button" class="btn primary" id="copy">${t`Link kopieren`}</button></div>`;
function bindLink(g, url) {
  $('#copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); sheet.close(); toast(t`Link kopiert`); } catch { $('.link', sheet).select(); toast(t`Bitte den markierten Link von Hand kopieren.`); }
  };
  if ($('#native')) $('#native').onclick = () => navigator.share({ title: `Quitt: ${g.name}`, text: t`Unsere Ausgaben für „${g.name}“`, url }).then(() => sheet.close(), () => {});
}

async function receive(code) {
  history.replaceState(null, '', `${location.pathname}#/`);
  render();
  let g;
  try { g = await L.decodeGroup(code); } catch {
    toast(t`Dieser Link ist unvollständig oder beschädigt. Lass ihn dir noch einmal schicken.`); return;
  }
  adopt(g);
}

async function join(secret) {
  history.replaceState(null, '', `${location.pathname}#/`);
  render();
  if (!sync.enabled || !isSecret(secret)) { toast(t`Dieser Einladungslink funktioniert hier nicht.`); return; }
  toast(t`Gruppe wird geladen …`);
  let g;
  try { g = await sync.fetchGroup(secret); } catch (e) {
    console.error(e);
    toast(t`Die Gruppe ließ sich nicht laden. Prüfe deine Verbindung und öffne den Link noch einmal.`); return;
  }
  if (g === 'renewed') { toast(t`Dieser Link wurde ersetzt. Lass dir den neuen schicken.`); return; }
  if (!g) { toast(t`Zu diesem Link gibt es keine Gruppe. Ist er vollständig?`); return; }
  $('#toast').classList.remove('on');
  adopt(g, secret);
}

function adopt(g, secret) {
  const known = state.groups[g.id];
  const finish = (me) => {
    absorb(g);
    if (me) state.me[g.id] = me;
    if (secret) state.cloud[g.id] = secret;
    location.hash = `#/g/${g.id}`;
    commit();
    quietly(refreshPush(g.id));
  };
  if (known && state.me[g.id]) { finish(); toast(t`„${g.name}“ ist auf dem neuesten Stand`); return; }
  openSheet(g.name, html`<p>${t`${L.membersOf(g).length} Personen, ${L.liveEntries(g).length === 1 ? t`1 Buchung` : t`${L.liveEntries(g).length} Buchungen`}. Wer davon bist du?`}</p>
    <fieldset><legend class="sr">${t`Wer bist du?`}</legend>${personChips(g, 'me', null, L.membersOf(g).map((m) => m.id))}</fieldset>
    <p class="hint">${t`Du fehlst? Übernimm die Gruppe trotzdem und trag dich danach in den Einstellungen ein.`}</p>${errorBox}
    <div class="actions"><button class="btn primary">${t`Gruppe übernehmen`}</button></div>`,
  (f) => { finish(new FormData(f).get('me')); });
}

/* ---------- Automatische Sicherung ---------- */

const when = (ms) => {
  const d = new Date(ms), time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return isoDate(d) === today() ? t`heute um ${time}` : t`am ${shortDate(isoDate(d))} um ${time}`;
};
function vaultText() {
  const v = state.vault;
  const last = v?.at ? t`Zuletzt gesichert ${when(v.at)}.` : t`Noch nichts gesichert.`;
  const why = { offline: t`Quitt wartet auf Internet.`, denied: t`Der Speicher lehnt die Sicherung gerade ab.`, big: t`Eine Gruppe ist zu groß. Sichere sie als Datei.`, error: t`Es hat zuletzt nicht geklappt. Quitt versucht es weiter.` }[backup.trouble()];
  return why ? `${last} ${why}` : last;
}
const waitTitle = () => (!state.wait.refresh ? t`Die Sicherung mit deinem Profil ist angehalten.` : state.vault ? t`Dein Profil sichert noch nicht.` : t`Deine Gruppen sind noch nicht gesichert.`);
const waitText = () => (state.wait.refresh ? t`Bestätige zuerst deine E-Mail-Adresse ${state.wait.mail}. Tippe dazu auf den Link in der E-Mail, die du bekommen hast.`
  : t`Melde dich einmal neu an, damit Quitt prüfen kann, ob ${state.wait.mail} bestätigt ist.`);
/** Hinweis auf der Startseite, solange etwas zu tun ist. */
function vaultNotice() {
  const v = state.vault;
  if (state.wait) return html`<section class="note alert"><p><b>${waitTitle()}</b> ${waitText()}</p><button class="btn small" data-do="vault">${state.wait.refresh ? t`Bestätigen` : t`Anmelden`}</button></section>`;
  if (!v) return '';
  if (!v.saved) return html`<section class="note alert"><p><b>${t`Speichere deinen Sicherungslink.`}</b> ${t`Ohne ihn kommst du nicht an deine Sicherung, wenn dieses Handy weg ist.`}</p><button class="btn small" data-do="vault">${t`Link speichern`}</button></section>`;
  if (backup.trouble() && Date.now() - v.at > 3 * 864e5 && backup.pending().length) return html`<section class="note alert"><p><b>${t`Neues ist nicht gesichert.`}</b> ${vaultText()}</p><button class="btn small" data-do="vault">${t`Ansehen`}</button></section>`;
  return '';
}

/** Führt etwas im Netz aus und sperrt so lange den Knopf. Fehler stehen im Dialog. */
async function working(btn, label, run) {
  if (btn.disabled) return;
  const before = btn.textContent;
  btn.disabled = true; btn.textContent = label;
  $('.error', sheet).textContent = '';
  try { await run(); } catch (e) {
    console.warn(e);
    if (btn.isConnected) showError(account.explain(e));
  }
  if (btn.isConnected) { btn.disabled = false; btn.textContent = before; }
}
/** Startet die Sicherung auf diesem Gerät und führt beide Seiten zusammen. */
async function startVault(secret, mail) {
  state.wait = null;
  if (state.vault?.secret === secret) Object.assign(state.vault, { mail, saved: true, confirmed: true }); else state.vault = newVault(secret, mail);
  commit();
  await backup.sync(true);
}

function vaultSheet() {
  if (state.wait) { waitSheet(); return; }
  if (state.vault) { vaultShowSheet(); return; }
  openSheet(t`Automatisch sichern`, html`
      <p>${t`Quitt sichert dann alle deine Gruppen von selbst. Handy verloren oder neu? Du holst sie einfach zurück.`}</p>
      <section class="opt"><h3>${t`Mit Profil`}</h3><p class="hint">${t`Du meldest dich mit E-Mail-Adresse und Passwort an, auf jedem Handy. Passwort vergessen ist kein Problem.`}</p>
        <button type="button" class="btn wide primary" data-do="vault-new">${t`Profil anlegen`}</button>
        <button type="button" class="btn wide" data-do="vault-login">${t`Ich habe schon ein Profil`}</button></section>
      <section class="opt"><h3>${t`Ohne Profil`}</h3><p class="hint">${t`Du bekommst einen persönlichen Link und bewahrst ihn selbst auf. Geht er verloren, kommt niemand mehr an die Sicherung.`}</p>
        <button type="button" class="btn wide" data-do="vault-link">${t`Persönlichen Link erstellen`}</button>${errorBox}</section>
      <p class="legal"><a href="${privacyPage()}">${t`Datenschutz`}</a></p>`);
}

function vaultShowSheet() {
  const v = state.vault;
  if (!v) return;
  const status = html`<p id="vault-state" role="status">${vaultText()}</p>`;
  if (v.mail) {
    openSheet(t`Dein Profil`, html`<p>${th`Angemeldet als <b>${v.mail}</b>`}</p>${status}
      <p class="hint">${t`Entfernst du eine Gruppe, verschwindet sie auf allen Geräten mit diesem Profil.`}</p>${errorBox}
      <button type="button" class="btn wide" id="reset">${t`Passwort ändern`}</button>
      <button type="button" class="btn wide" id="vault-off">${t`Abmelden`}</button>
      <button type="button" class="btn wide quiet danger" id="vault-delete">${t`Profil und Sicherung löschen …`}</button>`);
    $('#reset').onclick = (e) => working(e.currentTarget, t`Wird gesendet …`, async () => {
      await account.resetPassword(v.mail);
      toast(t`Wir haben dir eine E-Mail geschickt. Dort legst du ein neues Passwort fest.`);
    });
  } else {
    const url = `${location.origin}${location.pathname}#sicherung=${v.secret}`;
    openSheet(t`Dein Sicherungslink`, html`
      <p>${v.saved ? t`Mit diesem Link holst du deine Gruppen auf ein anderes Handy.` : t`Bewahre diesen Link gut auf, zum Beispiel in deiner Notizen-App oder als E-Mail an dich selbst. Nur mit ihm kommst du auf einem neuen Handy an deine Gruppen.`}</p>${status}
      <input class="link" readonly aria-label="${t`Sicherungslink`}" value="${url}">
      ${linkButtons()}
      ${!v.saved && html`<button type="button" class="btn wide" id="vault-saved">${icon('check')}${t`Ich habe den Link gespeichert`}</button>`}
      <p class="note">${t`Schick diesen Link niemandem. Wer ihn hat, sieht alle deine Gruppen. Zum Einladen gibt es in jeder Gruppe einen eigenen Link.`}</p>
      <details><summary>${t`Als QR-Code für dein anderes Handy`}</summary><div>${qrCode(url, t`QR-Code mit deinem Sicherungslink`)}</div></details>${errorBox}
      <button type="button" class="btn wide quiet" data-do="vault-new">${t`Lieber ein Profil anlegen`}</button>
      <button type="button" class="btn wide quiet" id="vault-off">${t`Auf diesem Gerät ausschalten`}</button>
      <button type="button" class="btn wide quiet danger" id="vault-delete">${t`Sicherung löschen …`}</button>`);
    $('#copy').onclick = async () => {
      try { await navigator.clipboard.writeText(url); toast(t`Link kopiert. Füge ihn jetzt dort ein, wo du ihn wiederfindest.`); } catch { $('.link', sheet).select(); toast(t`Bitte den markierten Link von Hand kopieren.`); }
    };
    if ($('#native')) $('#native').onclick = () => navigator.share({ title: t`Mein Quitt-Sicherungslink`, url }).catch(() => {});
    if (!v.saved) $('#vault-saved').onclick = () => { if (state.vault) state.vault.saved = true; commit(); sheet.close(); toast(t`Gut. Ab jetzt sichert Quitt von selbst.`); };
  }
  $('#vault-off').onclick = () => vaultOffSheet(v);
  $('#vault-delete').onclick = () => vaultDeleteSheet(v);
}

/** Wechselt in das bestätigte Profil. Eine Link-Sicherung geht darin auf. */
async function enterProfile(secret, mail) {
  const old = state.vault?.secret === secret ? null : state.vault;
  if (old) await backup.sync(true); // zuerst holen, was nur in der alten Sicherung liegt
  const merged = !backup.trouble();
  await startVault(secret, mail);
  if (backup.trouble()) { toast(t`Angemeldet. ${vaultText()}`); return; }
  if (old && merged) quietly(backup.destroy(old.secret));
  restored();
}

let checking = null;
/** Fragt nach, ob die Adresse inzwischen bestätigt ist, und fängt dann an zu sichern. */
function checkWait() {
  const w = state.wait;
  if (!backup.enabled || !w?.refresh) return Promise.resolve(false);
  return (checking ??= (async () => {
    try {
      const secret = await account.confirmed(w.refresh, (w.adopt && state.vault?.secret) || newSecret());
      if (!secret || state.wait?.mail !== w.mail) return false;
      if (sheet.open && $('#wait-state')) sheet.close();
      await enterProfile(secret, w.mail);
      return true;
    } catch (e) {
      if (account.isExpired(e) && state.wait?.refresh === w.refresh) { state.wait.refresh = ''; commit(); }
      throw e;
    }
  })().finally(() => { checking = null; }));
}

/** Das Profil gibt es, aber die Adresse ist noch nicht bestätigt. */
function waitSheet() {
  const { mail, refresh } = state.wait;
  openSheet(t`E-Mail-Adresse bestätigen`, html`
    <p id="wait-state"><b>${waitTitle()}</b> ${waitText()}</p>
    ${refresh && html`<p class="hint">${t`Danach fängt Quitt von selbst an. Keine E-Mail da? Schau im Spam-Ordner nach und prüfe, ob die Adresse stimmt.`}</p>`}
    ${state.vault && html`<p class="hint">${t`Bis dahin läuft die Sicherung über deinen persönlichen Link weiter.`}</p>`}${errorBox}
    ${refresh ? html`<button type="button" class="btn wide primary" id="wait-check">${t`Ich habe bestätigt`}</button>
      <button type="button" class="btn wide" id="resend">${t`E-Mail noch einmal schicken`}</button>` : html`<button type="button" class="btn wide primary" data-do="vault-login">${t`Anmelden`}</button>`}
    ${state.vault && html`<button type="button" class="btn wide quiet" data-do="vault-show">${t`Sicherungslink anzeigen`}</button>`}
    <button type="button" class="btn wide quiet" id="wait-off">${t`Abmelden`}</button>
    <button type="button" class="btn wide quiet danger" id="wait-delete">${t`Adresse falsch? Profil löschen …`}</button>`);
  if (refresh) {
    const again = (e) => { if (account.isExpired(e) && $('#wait-state')) { if (state.wait) state.wait.refresh = ''; commit(); waitSheet(); } throw e; };
    $('#wait-check').onclick = (e) => working(e.currentTarget, t`Wird geprüft …`, async () => {
      if (!await checkWait().catch(again) && $('#wait-state')) showError(t`Noch nicht bestätigt. Öffne die E-Mail und tippe dort auf den Link.`);
    });
    $('#resend').onclick = (e) => working(e.currentTarget, t`Wird gesendet …`, async () => {
      await account.resendMail(refresh).catch(again);
      toast(t`E-Mail an ${mail} geschickt. Schau auch im Spam-Ordner nach.`);
    });
  }
  $('#wait-off').onclick = () => { state.wait = null; commit(); sheet.close(); toast(t`Abgemeldet`); };
  $('#wait-delete').onclick = () => vaultDeleteSheet({ mail });
}

function vaultOffSheet(v) {
  openSheet(v.mail ? t`Abmelden` : t`Sicherung ausschalten`, html`
    <p>${t`Deine Gruppen bleiben auf diesem Gerät, werden hier aber nicht mehr gesichert.`} ${v.mail ? t`Mit deiner E-Mail-Adresse und deinem Passwort kannst du dich jederzeit wieder anmelden.` : t`Was schon gesichert ist, erreichst du weiter über deinen Sicherungslink. Hast du ihn gespeichert?`}</p>
    <div class="actions"><button type="button" class="btn" data-do="vault">${t`Zurück`}</button><button type="button" class="btn primary" id="do-off">${v.mail ? t`Abmelden` : t`Ausschalten`}</button></div>`);
  $('#do-off').onclick = () => { state.vault = null; commit(); sheet.close(); toast(v.mail ? t`Abgemeldet` : t`Automatische Sicherung ausgeschaltet`); };
}

function vaultDeleteSheet(v) {
  const form = openSheet(v.mail ? t`Profil löschen` : t`Sicherung löschen`, html`
    <p>${v.mail ? t`Dein Profil und alle damit gesicherten Gruppen werden gelöscht.` : t`Alle gesicherten Gruppen werden gelöscht, und der Sicherungslink gilt nicht mehr.`} ${t`Das lässt sich nicht rückgängig machen.`}</p>
    <p class="hint">${t`Auf diesem Gerät bleiben deine Gruppen erhalten. Gemeinsam genutzte Gruppen laufen für alle weiter.`}</p>
    ${v.mail && html`<input type="email" autocomplete="username" value="${v.mail}" hidden><label class="field"><span>${t`Dein Passwort`}</span><input name="password" type="password" autocomplete="current-password"></label>`}${errorBox}
    <div class="actions"><button type="button" class="btn" data-do="vault">${t`Zurück`}</button><button class="btn danger" id="do-delete">${icon('trash-2')}${t`Endgültig löschen`}</button></div>`);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (v.mail && !form.password.value) { form.password.focus(); showError(t`Gib zur Sicherheit dein Passwort ein.`); return; }
    working($('#do-delete'), t`Wird gelöscht …`, async () => {
      // Zuerst hier ausschalten, sonst legt ein laufender Durchgang gleich wieder etwas ab.
      const { vault, wait } = state;
      if (vault?.mail === (v.mail ?? '')) state.vault = null; // eine Link-Sicherung neben einem wartenden Profil bleibt
      if (v.mail) state.wait = null;
      try { await (v.mail ? account.remove(v.mail, form.password.value) : backup.destroy(v.secret)); } catch (err) { Object.assign(state, { vault, wait }); throw err; }
      commit();
      if (sheet.open) sheet.close();
      toast(v.mail ? t`Profil und Sicherung gelöscht` : t`Sicherung gelöscht`);
    });
  };
}

/** Persönlicher Link: ohne Profil, der Schlüssel bleibt allein bei dir. */
function linkVault(_, __, btn) {
  const secret = newSecret();
  working(btn, t`Wird eingerichtet …`, async () => {
    await backup.create(secret);
    state.vault = newVault(secret);
    commit();
    if (btn.isConnected) vaultSheet();
    await backup.sync(true);
  });
}

const mailField = (value) => html`<label class="field"><span>${t`E-Mail-Adresse`}</span><input name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" value="${value}"></label>`;
function readLogin(form, fresh) {
  const email = form.email.value.trim(), password = form.password.value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { form.email.focus(); showError(t`Gib deine E-Mail-Adresse ein.`); return null; }
  if (!password || (fresh && password.length < 8)) { form.password.focus(); showError(fresh ? t`Das Passwort braucht mindestens 8 Zeichen.` : t`Gib dein Passwort ein.`); return null; }
  return { email, password };
}

function registerSheet() {
  const old = state.vault?.mail ? null : state.vault;
  const form = openSheet(t`Profil anlegen`, html`
    <p>${t`Du bekommst eine E-Mail mit einem Link. Sobald du ihn angetippt hast, sichert Quitt alle deine Gruppen von selbst.`}${old && t` Deine bisherige Sicherung wandert in das Profil, der Sicherungslink gilt weiter.`}</p>
    ${mailField('')}
    <label class="field"><span>${t`Passwort (mindestens 8 Zeichen)`}</span><input name="password" type="password" autocomplete="new-password"></label>
    <p class="hint">${th`Damit du auch nach „Passwort vergessen“ an deine Gruppen kommst, liegt der Schlüssel dazu beim Profil. Der Betreiber von Quitt könnte die gesicherten Gruppen also technisch lesen. Beim persönlichen Link geht das nicht. Mehr dazu steht unter ${html`<a href="${privacyPage()}" target="_blank">${t`Datenschutz`}</a>`}.`}</p>${errorBox}
    <div class="actions"><button class="btn primary" id="go">${t`Profil anlegen`}</button></div>
    <button type="button" class="btn quiet" data-do="vault-login">${t`Ich habe schon ein Profil`}</button>`);
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = readLogin(form, true);
    if (!v) return;
    working($('#go'), t`Wird angelegt …`, async () => {
      state.wait = newWait(v.email, await account.register(v.email, v.password), !!old);
      commit();
      if (form.isConnected) waitSheet();
    });
  };
  form.email.focus();
}

function loginSheet() {
  const old = state.vault, mail = state.wait?.mail;
  const form = openSheet(t`Anmelden`, html`
    <p>${t`Deine gesicherten Gruppen kommen auf dieses Gerät. Was hier schon ist, bleibt und wird mitgesichert.`}${old && t` Dein bisheriger Sicherungslink gilt danach nicht mehr.`}</p>
    ${mailField(mail)}
    <label class="field"><span>${t`Passwort`}</span><input name="password" type="password" autocomplete="current-password"></label>${errorBox}
    <div class="actions"><button class="btn primary" id="go">${t`Anmelden`}</button></div>
    <button type="button" class="btn quiet" id="reset">${t`Passwort vergessen?`}</button>
    <button type="button" class="btn quiet" data-do="vault-new">${t`Neues Profil anlegen`}</button>`);
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = readLogin(form);
    if (!v) return;
    working($('#go'), t`Wird angemeldet …`, async () => {
      const { secret, refresh } = await account.login(v.email, v.password, newSecret());
      if (refresh) {
        state.wait = newWait(v.email, refresh, state.wait?.mail === v.email && state.wait.adopt);
        commit();
        if (form.isConnected) waitSheet();
        return;
      }
      if (sheet.open) sheet.close();
      await enterProfile(secret, v.email);
    });
  };
  $('#reset').onclick = (e) => {
    const email = form.email.value.trim();
    if (!email) { form.email.focus(); showError(t`Gib zuerst oben deine E-Mail-Adresse ein.`); return; }
    working(e.currentTarget, t`Wird gesendet …`, async () => {
      await account.resetPassword(email);
      toast(t`Gibt es zu dieser Adresse ein Profil, bekommst du gleich eine E-Mail. Schau auch im Spam-Ordner nach.`);
    });
  };
  (mail ? form.password : form.email).focus();
}
function restored() {
  const n = Object.keys(state.groups).filter((id) => id !== sample.id).length;
  toast(n === 0 ? t`Fertig. Neue Gruppen werden ab jetzt gesichert.` : n === 1 ? t`Fertig. Deine Gruppe ist gesichert.` : t`Fertig. Deine ${n} Gruppen sind gesichert.`);
}

function restoreSheet() {
  const form = openSheet(t`Sicherung wiederherstellen`, html`
    <section class="opt"><h3>${t`Mit Profil`}</h3><button type="button" class="btn wide primary" data-do="vault-login">${t`Anmelden`}</button></section>
    <section class="opt"><h3>${t`Mit deinem Sicherungslink`}</h3>
      ${canScan && html`<button type="button" class="btn wide" id="scan">${icon('scan-qr-code')}${t`QR-Code scannen`}</button>`}
      <label class="field"><span>${t`Link`}</span><input name="link" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…#sicherung=…"></label>${errorBox}
      <button class="btn wide">${t`Weiter`}</button></section>`,
  (f) => {
    const [, kind, code] = f.link.value.trim().match(INVITE) ?? [];
    if (!kind) { f.link.focus(); return t`Das ist kein vollständiger Sicherungslink.`; }
    openCode(kind, code);
    return kind === 'sicherung' ? ' ' : null;
  });
  if (canScan) $('#scan', form).onclick = scanSheet;
}

/** Vor dem Übernehmen fragen: Ein fremder Link würde die eigenen Gruppen preisgeben. */
function restoreLink(secret) {
  if (location.hash.startsWith('#sicherung=')) { history.replaceState(null, '', `${location.pathname}#/`); render(); }
  const stop = (text) => { if (sheet.open) sheet.close(); toast(text); };
  if (!backup.enabled || !isSecret(secret)) { stop(t`Dieser Sicherungslink ist nicht vollständig.`); return; }
  if (state.vault?.secret === secret) { stop(t`Diese Sicherung läuft hier schon.`); return; }
  if (state.vault) { stop(t`Auf diesem Gerät läuft schon eine andere Sicherung. Schalte sie zuerst in den Einstellungen aus.`); return; }
  openSheet(t`Ist das dein eigener Link?`, html`
    <p>${t`Deine gesicherten Gruppen kommen auf dieses Gerät. Ab dann sichert Quitt auch von hier aus, einschließlich der Gruppen, die hier schon sind.`}</p>
    <p class="note">${t`Hat dir jemand anderes diesen Link geschickt? Dann brich ab. Diese Person könnte sonst alle deine Gruppen sehen.`}</p>${errorBox}
    <div class="actions"><button type="button" class="btn" data-do="close">${t`Abbrechen`}</button><button type="button" class="btn primary" id="go">${t`Ja, wiederherstellen`}</button></div>`);
  $('#go').onclick = (e) => working(e.currentTarget, t`Wird geladen …`, async () => {
    if (!await backup.exists(secret)) { showError(t`Zu diesem Link gibt es keine Sicherung. Ist er vollständig, oder wurde sie gelöscht?`); return; }
    if (sheet.open) sheet.close();
    state.vault = { ...newVault(secret), saved: true };
    commit();
    await backup.sync(true);
    if (backup.trouble()) toast(vaultText()); else restored();
  });
}

/* ---------- Benachrichtigungen ---------- */

const myPush = (g) => g.extras.find((x) => x.id === `push${push.deviceId()}` && !x.deleted);
/** Merkt eine Nachricht vor. Verschickt wird sie, sobald die Gruppe verbunden ist. */
const announce = (g, note) => { if (state.cloud[g.id]) push.enqueue({ gid: g.id, ...note }); };

function notifyOthers() {
  push.flush(async ({ gid, entry, count }) => {
    const g = state.groups[gid], secret = state.cloud[gid];
    if (!g || !secret) return true;
    if (sync.status(gid) !== 'live') return false;
    const e = entry && L.liveEntries(g).find((x) => x.id === entry);
    if (entry && !e) return true; // inzwischen gelöscht
    const me = state.me[gid];
    // In der Sprache des Empfängers, nicht in der eigenen.
    const say = (to) => {
      const l = to.lang ?? 'de', t = textIn(l), sum = (c) => money(c, g.currency, l);
      const author = me ? nameOf(g, me) : t`Jemand`;
      if (count) return t`${author} hat ${count} Buchungen importiert.`;
      if (e.type === 'payment') return t`${author}: Rückzahlung ${nameOf(g, e.paidBy)} an ${nameOf(g, e.to)}, ${sum(e.amount)}`;
      const share = L.sharesOf(e)[to.member];
      return share ? t`${author}: ${e.title}, ${sum(e.amount)}. Dein Anteil: ${sum(share)}` : `${author}: ${e.title}, ${sum(e.amount)}`;
    };
    const targets = L.pushTargets(g, await roomTag(secret), { device: push.deviceId(), me });
    const gone = await push.send(targets.map((to) => ({ to, payload: { gid, title: g.name, body: say(to), lang: to.lang ?? 'de' } })));
    for (const x of gone) upsert(g.extras, { ...x, deleted: true });
    if (gone.length) { save(); sync.push(gid); }
    return true;
  });
}

/** Hält die eigene Empfangsadresse aktuell, auch nach „Zugang erneuern“. */
async function refreshPush(gid, turnOn = false) {
  const g = state.groups[gid], secret = state.cloud[gid];
  if (!push.enabled || !push.supported() || !g || !secret || Notification.permission !== 'granted') return;
  const old = myPush(g);
  if (!old && !turnOn) return;
  const rec = { id: `push${push.deviceId()}`, type: 'push', member: state.me[gid] ?? L.NOBODY, ...await push.subscribe(), room: await roomTag(secret), ...(lang !== 'de' && { lang }) };
  if (old && old.lang === rec.lang && Object.keys(rec).every((k) => old[k] === rec[k])) return;
  upsert(g.extras, rec);
  commit();
}
const quietly = (p) => p.catch((e) => console.warn(e));

function notifySheet(g) {
  const back = html`<button type="button" class="btn quiet" data-do="edit-group">${t`Zurück`}</button>`;
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const home = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let why = '';
  if (!state.cloud[g.id]) why = t`Benachrichtigungen gibt es, sobald ihr die Gruppe gemeinsam nutzt. Erstelle dafür zuerst über das Teilen-Symbol einen Einladungslink.`;
  else if (apple && !home) why = t`Am iPhone und iPad klappt das nur in der App auf dem Home-Bildschirm. Tippe in Safari auf „Teilen“, dann auf „Zum Home-Bildschirm“, und öffne Quitt von dort. Die Gruppe holst du dir in der App über „Einladungslink einfügen“.`;
  else if (!push.supported()) why = t`Dieser Browser kann keine Benachrichtigungen empfangen.`;
  else if (Notification.permission === 'denied') why = t`Benachrichtigungen sind für Quitt blockiert. Erlaube sie in den Einstellungen deines Geräts oder Browsers und komm dann wieder hierher.`;
  if (why) { openSheet(t`Benachrichtigungen`, html`<p>${why}</p>${back}`); return; }
  const on = !!myPush(g) && Notification.permission === 'granted';
  openSheet(t`Benachrichtigungen`, html`
    <p>${on ? t`Auf diesem Gerät sind sie für „${g.name}“ eingeschaltet.` : t`Du bekommst eine Nachricht, wenn jemand anderes in „${g.name}“ etwas einträgt.`}</p>
    <p class="hint">${t`Titel und Betrag können auf dem Sperrbildschirm erscheinen, auch wenn du eine PIN eingerichtet hast.`}</p>${errorBox}
    <div class="actions">${on ? html`<button type="button" class="btn" id="push-off">${t`Ausschalten`}</button><button type="button" class="btn primary" id="push-test">${t`Testnachricht`}</button>` : html`<button type="button" class="btn primary" id="push-on">${icon('bell')}${t`Einschalten`}</button>`}</div>${back}`);
  quietly(push.serverKey());
  if (!on) {
    $('#push-on').onclick = async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        if (await Notification.requestPermission() !== 'granted') { notifySheet(g); return; }
        await refreshPush(g.id, true);
        notifySheet(g);
      } catch (e) {
        console.error(e);
        if (btn.isConnected) { btn.disabled = false; showError(t`Das Einschalten hat nicht geklappt. Prüfe deine Verbindung und versuch es noch einmal.`); }
      }
    };
    return;
  }
  $('#push-off').onclick = () => { upsert(g.extras, { ...myPush(g), deleted: true }); commit(); notifySheet(g); };
  $('#push-test').onclick = async () => {
    try {
      const gone = await push.send([{ to: myPush(g), payload: { gid: g.id, title: g.name, body: t`So sieht eine Nachricht von Quitt aus.`, lang } }]);
      if (gone.length) showError(t`Dieses Gerät ist nicht mehr angemeldet. Schalte die Benachrichtigungen aus und wieder ein.`);
      else toast(t`Testnachricht verschickt`);
    } catch (e) { console.error(e); showError(t`Der Benachrichtigungsdienst ist gerade nicht erreichbar.`); }
  };
}

/* ---------- PIN ---------- */

const lockBox = $('#lock');
const pinField = (name, label) => html`<label class="field"><span>${label}</span><input name="${name}" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label>`;
let locked = false;

function showLock() {
  locked = true;
  lockBox.innerHTML = html`<form novalidate>${LOGO}<h1 id="lock-title">${t`Quitt ist gesperrt`}</h1>${pinField('pin', t`PIN`)}
    <p class="error" role="alert"></p><button class="btn primary wide">${t`Entsperren`}</button>
    <button type="button" class="btn quiet wide" id="forgot">${t`PIN vergessen?`}</button></form>`;
  const form = $('form', lockBox), err = $('.error', lockBox);
  let sure = false, busy = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const problem = await lock.checkPin(form.pin.value);
    busy = false;
    if (problem) { err.textContent = problem; form.pin.value = ''; form.pin.focus(); return; }
    locked = false;
    lockBox.close();
    lockBox.innerHTML = '';
    if (!started) start();
  };
  $('#forgot').onclick = async (e) => {
    if (!sure) {
      sure = true;
      err.textContent = t`Ohne PIN hilft nur, alle Quitt-Daten auf diesem Gerät zu löschen. Mit automatischer Sicherung holst du sie dir danach über dein Profil oder deinen persönlichen Link zurück. Live geteilte Gruppen kommen auch über ihren Einladungslink wieder, alles andere ist weg.`;
      e.currentTarget.textContent = t`Alles auf diesem Gerät löschen`;
      e.currentTarget.classList.add('danger');
      return;
    }
    await push.unsubscribe();
    wipe(); lock.clearPin();
    location.reload();
  };
  if (!lockBox.open) lockBox.showModal();
  form.pin.focus();
}
lockBox.addEventListener('cancel', (e) => e.preventDefault());
lockBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
lockBox.addEventListener('close', () => { if (locked) lockBox.showModal(); });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); clearFresh(route().g?.id); }
  else if (!locked && lock.hasPin() && hiddenAt && Date.now() - hiddenAt > 60000) showLock();
});

function pinSheet() {
  const has = lock.hasPin();
  const form = openSheet(has ? t`PIN ändern` : t`PIN einrichten`, html`
    <p class="hint">${t`Quitt fragt beim Öffnen nach der PIN und wenn du länger als eine Minute weg warst. Sie gilt nur auf diesem Gerät und schützt vor neugierigen Blicken. Eine Sperre für das ganze Handy ersetzt sie nicht.`}</p>
    ${has && pinField('old', t`Bisherige PIN`)}${pinField('pin', t`Neue PIN (4 bis 8 Ziffern)`)}${pinField('again', t`Neue PIN wiederholen`)}${errorBox}
    <div class="actions">${has && html`<button type="button" class="btn danger" id="pin-off">${t`PIN ausschalten`}</button>`}<button class="btn primary">${t`Speichern`}</button></div>`,
  (f) => {
    if (!lock.isPin(f.pin.value)) { f.pin.focus(); return t`Die PIN braucht 4 bis 8 Ziffern.`; }
    if (f.pin.value !== f.again.value) { f.again.focus(); return t`Die beiden Eingaben sind verschieden.`; }
    allowed(async () => { await lock.setPin(f.pin.value); toast(t`PIN gespeichert`); });
    return ' ';
  });
  async function allowed(run) {
    const problem = has ? await lock.checkPin(form.old.value) : null;
    if (problem) { showError(problem); form.old.focus(); return; }
    await run();
    sheet.close();
  }
  if (has) $('#pin-off').onclick = () => allowed(() => { lock.clearPin(); toast(t`PIN ausgeschaltet`); });
  (has ? form.old : form.pin).focus();
}

/* ---------- Hilfe ---------- */

/** Sagt in ganzen Sätzen, was die Person in dieser Gruppe gerade tun muss. */
function helpStatus(g) {
  const me = state.me[g.id];
  if (!me) return html`<section class="account"><h3>${t`Quitt weiß noch nicht, wer du bist`}</h3><p>${t`Markiere deinen Namen mit „Ich“ und tippe auf „Speichern“.`}</p><button type="button" class="btn wide" data-do="edit-group">${t`Sagen, wer ich bin`}</button></section>`;
  if (!L.liveEntries(g).length) return html`<section class="account"><h3>${t`Hier ist noch nichts eingetragen`}</h3><p>${t`Hast du etwas für die Gruppe bezahlt? Dann trag es ein.`}</p></section>`;
  const pays = L.settlements(L.balances(g));
  const owe = pays.filter((p) => p.from === me), get = pays.filter((p) => p.to === me);
  if (owe.length) {
    return html`<section class="account"><h3>${t`Du musst noch zahlen`}</h3><ul class="pays">${owe.map((p) => html`<li>${avatar(g, p.to)}<span class="what">${th`an <b>${nameOf(g, p.to)}</b>`}</span><b class="num">${money(p.amount, g.currency)}</b>
      <button type="button" class="btn small" data-do="settle" data-from="${p.from}" data-to="${p.to}" data-amount="${p.amount}">${t`Begleichen`}</button></li>`)}</ul></section>`;
  }
  if (get.length) {
    return html`<section class="account"><h3>${t`Du musst nichts tun`}</h3><p>${t`Du bekommst noch Geld:`}</p><ul class="pays">${get.map((p) => html`<li>${avatar(g, p.from)}<span class="what">${th`von <b>${nameOf(g, p.from)}</b>`}</span><b class="num">${money(p.amount, g.currency)}</b></li>`)}</ul></section>`;
  }
  return html`<section class="account"><h3>${t`Du musst nichts tun`}</h3><p>${t`Du bist quitt. Niemand bekommt Geld von dir, und du bekommst keins.`}</p></section>`;
}

function helpSheet(g) {
  openSheet(t`Hilfe`, html`${g && helpStatus(g)}
    <section><h3 class="ask">${t`Was möchtest du wissen?`}</h3>
    <ul class="catlist">${topics().map((x) => html`<li><button type="button" data-do="help-topic" data-key="${x.key}"><span class="cat">${icon(x.icon)}</span><span class="nm">${x.title}</span>${icon('arrow-right')}</button></li>`)}</ul></section>`);
}

const helpText = (text) => pieces(text).map((p) => (p.label ? html`<b>${p.label}</b>` : p.icon ? icon(p.icon) : p.text));

function helpTopicSheet(g, key) {
  const topic = topics().find((x) => x.key === key), groups = groupList();
  const go = (label, gid, cls) => html`<button type="button" class="btn wide ${cls}" data-do="help-go" data-key="${key}" data-gid="${gid}">${label}</button>`;
  let next = topic.act && go(topic.act[0], g?.id, 'primary');
  if (topic.group && !g) {
    next = !groups.length ? html`<p class="hint">${t`Dafür brauchst du zuerst eine Gruppe.`}</p><button type="button" class="btn wide primary" data-do="new-group">${t`Gruppe anlegen`}</button>`
      : groups.length === 1 ? go(topic.act[0], groups[0].id, 'primary')
        : html`<section class="opt"><h3>${t`${topic.act[0]}: In welcher Gruppe?`}</h3>${groups.map((x) => go(x.name, x.id, 'name'))}</section>`;
  }
  openSheet(topic.title, html`<ol class="steps">${topic.steps.map((s) => html`<li><span>${helpText(s)}</span></li>`)}</ol>
    ${topic.note && html`<p class="note">${helpText(topic.note)}</p>`}${next}
    <button type="button" class="btn quiet" data-do="help">${t`Zurück zur Hilfe`}</button>`);
}

/** Führt direkt dorthin, wo es passiert. Von der Startseite aus zuerst in die Gruppe. */
function helpGo(g, { key, gid }) {
  const { act: [, run, tab], group } = topics().find((x) => x.key === key);
  const target = group ? state.groups[gid] : g;
  if (group && !target) { helpSheet(g); return; } // inzwischen entfernt
  if (group && (tab || !g)) {
    history.pushState(null, '', `#/g/${target.id}${tab ? `/${tab}` : ''}`);
    render();
  }
  if (tab) { sheet.close(); toTop(); } else actions[run](target, {});
}

/* ---------- Einstellungen ---------- */

function switchLang(next) {
  setLang(next);
  render();
  // Nachrichten an dieses Gerät sollen ab jetzt in der neuen Sprache kommen.
  for (const gid of Object.keys(state.cloud)) quietly(refreshPush(gid));
}

function settingsSheet() {
  openSheet(t`Einstellungen`, html`<section class="opt"><h3>${lang === 'de' ? 'Sprache / Language' : 'Language / Sprache'}</h3>
    <div class="seg" style="--n:${Object.keys(LANGS).length}">${Object.entries(LANGS).map(([l, name]) => html`<label lang="${l}"><input type="radio" name="lang" value="${l}" ${l === lang && new Safe('checked')}><span>${name}</span></label>`)}</div></section>
    <section class="opt"><h3>${t`App-Sperre`}</h3>
    <p class="hint">${lock.hasPin() ? t`Eine PIN ist eingerichtet.` : t`Auf Wunsch fragt Quitt beim Öffnen nach einer PIN.`}</p>
    <button type="button" class="btn wide" data-do="pin">${lock.hasPin() ? t`PIN ändern oder ausschalten` : t`PIN einrichten`}</button></section>
    ${backup.enabled && html`<section class="opt"><h3>${t`Automatische Sicherung`}</h3>
    <p class="hint">${state.wait ? waitText() : state.vault ? vaultText() : t`Deine Gruppen liegen nur auf diesem Gerät. Mit der automatischen Sicherung sind sie auch auf einem neuen Handy gleich wieder da.`}</p>
    <button type="button" class="btn wide ${(state.wait || !state.vault) && 'primary'}" data-do="vault">${icon('shield')}${state.wait ? (state.wait.refresh ? t`E-Mail-Adresse bestätigen` : t`Neu anmelden`) : state.vault ? t`Sicherung verwalten` : t`Automatisch sichern`}</button>
    ${!state.vault && !state.wait && html`<button type="button" class="btn wide quiet" data-do="restore">${t`Sicherung wiederherstellen`}</button>`}</section>`}
    <section class="opt"><h3>${t`Sicherung als Datei`}</h3><p>${t`Speichert den Stand von jetzt in einer Datei, die du selbst aufbewahrst.`}</p>
    ${Object.keys(state.cloud).length > 0 && html`<p class="hint">${t`Die Datei enthält auch die Zugänge zu deinen geteilten Gruppen. Behalte sie für dich.`}</p>`}
    <div class="actions"><label class="btn">${icon('upload')}${t`Einspielen`}<input type="file" accept="application/json,.json" class="sr"></label>
    <button type="button" class="btn primary" id="export">${icon('download')}${t`Sichern`}</button></div></section>
    <section class="opt"><h3>${t`Import und Export`}</h3><p class="hint">${t`Importiert Ausgaben aus Splitwise, anderen Apps, Excel oder einem Kontoauszug als CSV-Datei. Eine Gruppe exportierst du über ihr Zahnrad.`}</p>
    <button type="button" class="btn wide" data-do="import-csv">${icon('upload')}${t`Daten importieren`}</button></section>
    <p class="credit">${t`Entwickler: Florian Gabriel`}<a href="https://github.com/zauberflo/quitt" target="_blank" rel="noopener noreferrer">${t`Quitt auf GitHub`}${icon('external-link')}</a><a href="${privacyPage()}">${t`Datenschutz`}</a></p>`);
  for (const el of $$('input[name=lang]', sheet)) el.onchange = () => { switchLang(el.value); settingsSheet(); $(`input[value=${lang}]`, sheet).focus(); };
  $('#export').onclick = () => {
    download(`quitt-${today()}.json`, new Blob([JSON.stringify({ app: 'quitt', groups: state.groups, me: state.me, cloud: state.cloud }, null, 1)], { type: 'application/json' }));
    sheet.close();
  };
  $('input[type=file]', sheet).onchange = async (e) => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      const groups = Object.values(data.groups).map(L.sanitizeGroup);
      for (const g of groups) {
        absorb(g);
        if (!state.me[g.id] && g.members.some((m) => m.id === data.me?.[g.id])) state.me[g.id] = data.me[g.id];
        if (!state.cloud[g.id] && isSecret(data.cloud?.[g.id])) state.cloud[g.id] = data.cloud[g.id];
      }
      commit(); sheet.close();
      toast(groups.length === 1 ? t`1 Gruppe eingespielt` : t`${groups.length} Gruppen eingespielt`);
    } catch { toast(t`Diese Datei ist keine Quitt-Sicherung.`); }
  };
}

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- CSV ---------- */

const csvInput = $('#csv-file');
csvInput.onchange = async () => {
  const [file] = csvInput.files;
  if (!file) return;
  const bytes = await file.arrayBuffer();
  csvInput.value = ''; // dieselbe Datei darf noch einmal gewählt werden
  if (/^(PK|\xD0\xCF)/.test(String.fromCharCode(...new Uint8Array(bytes.slice(0, 2))))) {
    toast(t`Das ist eine Excel- oder Numbers-Datei. Speichere sie dort als CSV und wähle dann diese Datei.`); return;
  }
  const text = csv.decodeText(bytes);
  let known = null;
  try { known = csv.parseCsv(text); } catch { /* keine Splitwise- oder Quitt-Datei */ }
  if (known?.sets.length) { importSheet(known); return; }
  try { mapSheet(csv.inspect(text)); } catch { toast(t`In dieser Datei hat Quitt keine Tabelle mit Beträgen gefunden.`); }
};

/** Fremde Tabelle: Spalten zuordnen und sagen, wer dabei ist. */
function mapSheet({ columns, body, map }) {
  const fields = [['title', t`Beschreibung`], ['amount', t`Betrag`], ['date', t`Datum`], ['payer', t`Bezahlt von`], ['forWhom', t`Für wen`], ['split', t`Einzelbeträge`], ['category', t`Kategorie`], ['currency', t`Währung`]];
  const none = { title: t`Keine`, date: t`Keine, heutiges Datum`, payer: t`Keine, immer dieselbe Person`, forWhom: t`Keine, immer alle`, split: t`Keine, gleich geteilt`, category: t`Keine, automatisch erkennen`, currency: t`Keine, für alle gleich` };
  const select = ([key, label]) => html`<label class="field"><span>${label}</span><select name="${key}">${none[key] && html`<option value="-1">${none[key]}</option>`}${columns.map((c, i) => html`<option value="${i}" ${map[key] === i && new Safe('selected')}>${c.name}${c.sample && ` (${c.sample})`}</option>`)}</select></label>`;
  const form = openSheet(t`Spalten zuordnen`, html`
    <p class="hint">${t`Quitt hat ${body.length} Zeilen gefunden und die Spalten vorgeschlagen. In Klammern steht jeweils ein Beispiel.`}</p>
    ${fields.slice(0, 4).map(select)}
    <details ${['forWhom', 'split', 'category', 'currency'].some((k) => map[k] >= 0) && new Safe('open')}><summary>${t`Weitere Spalten`}</summary><div>${fields.slice(4).map(select)}</div></details>
    <label class="field" id="one-cur"><span>${t`Währung der Beträge`}</span><select name="cur">${L.CURRENCIES.map((c) => html`<option>${c}</option>`)}</select></label>
    <label class="field"><span>${t`Wer teilt sich die Ausgaben?`}</span><input name="people" autocomplete="off" placeholder="${t`Alle Namen, mit Komma getrennt`}"></label>
    <label class="field" id="one-payer"><span>${t`Wer hat bezahlt?`}</span><input name="who" autocomplete="off" maxlength="40" placeholder="${t`Name`}"></label>
    ${errorBox}<div class="actions"><button type="button" class="btn primary" id="next">${t`Weiter`}</button></div>`);
  const chosen = () => Object.fromEntries(fields.map(([k]) => [k, Number(form[k].value)]));
  let typed = false;
  const refresh = () => {
    const m = chosen();
    $('#one-payer', form).hidden = m.payer >= 0;
    $('#one-cur', form).hidden = m.currency >= 0;
    if (!typed) form.people.value = csv.peopleIn(body, m).slice(0, 30).join(', ');
  };
  form.addEventListener('input', (e) => {
    if (e.target === form.people) typed = true;
    $('.error', form).textContent = '';
    refresh();
  });
  refresh();
  const next = () => {
    const m = chosen(), people = form.people.value.split(',').map((s) => s.trim().slice(0, 40)).filter(Boolean), payer = form.who.value.trim();
    if (m.amount === m.title || m.amount === m.date) { showError(t`Der Betrag braucht eine eigene Spalte.`); return; }
    if (!people.length) { form.people.focus(); showError(t`Trag die Namen aller ein, die sich die Ausgaben teilen.`); return; }
    if (m.payer < 0 && !people.some((p) => p.toLowerCase() === payer.toLowerCase())) { form.who.focus(); showError(t`Trag ein, wer bezahlt hat. Der Name muss auch oben in der Liste stehen.`); return; }
    const file = csv.parseList({ body, map: m, people, payer, currency: form.cur.value, today: today() });
    if (!file.sets.length) { showError(t`Mit dieser Zuordnung lässt sich keine Zeile lesen. Prüfe vor allem Betrag, Datum und Bezahlt von.`); return; }
    pickSheet(file);
  };
  $('#next', form).onclick = next;
  form.onsubmit = (e) => { e.preventDefault(); next(); };
}

/** Auswahl, welche Zeilen übernommen werden – vor allem für Kontoauszüge. */
function pickSheet(file) {
  const form = openSheet(t`Was gehört dazu?`, html`
    ${file.income > 0 && html`<p class="hint">${t`Die Datei enthält Eingänge und Ausgaben, wie ein Kontoauszug. Quitt übernimmt nur die Ausgaben, ${file.income === 1 ? t`1 Eingang bleibt` : t`${file.income} Eingänge bleiben`} weg.`}</p>`}
    ${file.skipped.length > 0 && html`<p class="hint minus">${t`Nicht lesbar: ${file.skipped.slice(0, 5).join(', ')}${file.skipped.length > 5 && t` und ${file.skipped.length - 5} weitere`}`}</p>`}
    <label class="all"><input type="checkbox" id="all" checked><span>${t`Alle auswählen`}</span></label>
    <ul class="split picks">${file.sets.map((s, i) => s.entries.map((e, n) => html`<li><label><input type="checkbox" data-pick="${i}-${n}" checked><span class="nm">${e.type === 'payment' ? t`Rückzahlung` : e.title}<small>${new Date(`${e.date}T12:00`).toLocaleDateString(locale())}, ${file.people[e.paidBy]}</small></span><b class="num">${money(e.amount, s.currency)}</b></label></li>`))}</ul>
    <div class="actions"><button type="button" class="btn primary" id="next"></button></div>`);
  const boxes = $$('[data-pick]', form), btn = $('#next', form), all = $('#all', form);
  const refresh = () => {
    const n = boxes.filter((b) => b.checked).length;
    btn.disabled = !n;
    btn.textContent = n === 1 ? t`Weiter mit 1 Buchung` : t`Weiter mit ${n} Buchungen`;
    all.checked = n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
  };
  all.onchange = () => { for (const b of boxes) b.checked = all.checked; refresh(); };
  form.addEventListener('change', refresh);
  refresh();
  const next = () => {
    const keep = new Set(boxes.filter((b) => b.checked).map((b) => b.dataset.pick));
    if (keep.size) importSheet(csv.pickEntries(file, (i, n) => keep.has(`${i}-${n}`)));
  };
  btn.onclick = next;
  form.onsubmit = (e) => { e.preventDefault(); next(); };
}

function importSheet(file) {
  const { people, sets, skipped } = file;
  if (!sets.length) { toast(t`In dieser Datei stehen keine Buchungen, die Quitt lesen kann.`); return; }
  const lowNames = people.map((p) => p.toLowerCase());
  const targets = sets.length > 1 ? [] : groupList().filter((g) => g.currency === sets[0].currency && L.membersOf(g).some((m) => lowNames.includes(m.name.toLowerCase())));
  const total = sets.reduce((s, x) => s + x.entries.length, 0);
  const missing = skipped.slice(0, 5).join(', ') + (skipped.length > 5 ? ' …' : '');
  const form = openSheet(t`Daten importieren`, html`
    <p>${th`<strong>${total === 1 ? t`1 Buchung` : t`${total} Buchungen`}</strong> von ${people.length} Personen gefunden.`}</p>
    ${skipped.length > 0 && html`<p class="error">${skipped.length === 1 ? t`1 Zeile ist nicht lesbar und fehlt im Import: ${missing}` : t`${skipped.length} Zeilen sind nicht lesbar und fehlen im Import: ${missing}`}</p>`}
    ${sets.map((s) => html`<section class="opt"><h3>${t`Salden in ${s.currency}`}</h3><ul class="nets">${people.map((p, i) => s.net[i] !== 0 && html`<li><span>${p}</span><b class="num ${s.net[i] > 0 ? 'plus' : 'minus'}">${s.net[i] > 0 ? '+' : '−'}${money(Math.abs(s.net[i]), s.currency)}</b></li>`)}</ul>
      ${s.matches !== null && html`<p class="hint">${s.matches ? t`Stimmt mit der Gesamtbilanz in der Datei überein.` : t`Achtung: Weicht von der Gesamtbilanz in der Datei ab.`}</p>`}</section>`)}
    ${targets.length > 0 && html`<label class="field"><span>${t`Ziel`}</span><select name="target"><option value="">${t`Neue Gruppe`}</option>${targets.map((g) => html`<option value="${g.id}">${t`Ergänzen: ${g.name}`}</option>`)}</select></label>`}
    <p class="hint" id="plan" aria-live="polite"></p>
    <div id="fresh"><label class="field"><span>${t`Name der Gruppe`}</span><input name="name" maxlength="50" autocomplete="off" value="${people.length < 4 ? people.join(' & ').slice(0, 50) : ''}" placeholder="${t`z. B. WG, Urlaub`}"></label>
    <fieldset><legend>${t`Wer bist du?`}</legend><div class="chips">${people.map((p, i) => html`<label class="chip"><input type="radio" name="me" value="${i}"><span class="av c${i % 8 + 1}" aria-hidden="true">${[...p].slice(0, 2).join('')}</span><span>${p}</span></label>`)}</div></fieldset></div>
    ${errorBox}<div class="actions"><button class="btn primary">${t`Importieren`}</button></div>`,
  (f) => {
    const target = state.groups[f.target?.value];
    if (target) {
      if (!isOpen(target)) return t`${periodText(target)}. Passe zuerst den Zeitraum der Gruppe an.`;
      const p = csv.plan(people, sets[0], target);
      absorb(L.sanitizeGroup({ ...target, members: [...target.members, ...p.members.map((m, i) => ({ ...m, pos: Math.max(0, ...target.members.map((x) => x.pos ?? 0)) + i + 1, updatedAt: Date.now() }))], entries: [...target.entries, ...p.entries] }));
      if (p.entries.length) announce(target, p.entries.length === 1 ? { entry: p.entries[0].id } : { count: p.entries.length });
      commit();
      location.hash = `#/g/${target.id}`;
      toast(p.entries.length ? p.entries.length === 1 ? t`1 neue Buchung ergänzt` : t`${p.entries.length} neue Buchungen ergänzt` : t`Nichts Neues in dieser Datei`);
      return;
    }
    const name = f.name.value.trim(), me = new FormData(f).get('me');
    if (!name) { f.name.focus(); return t`Wie soll die Gruppe heißen?`; }
    if (me === null) return t`Wähle aus, wer du bist.`;
    let first;
    for (const s of sets) {
      const p = csv.plan(people, s), now = Date.now(), id = L.uid();
      state.groups[id] = L.sanitizeGroup({
        id, name: sets.length > 1 ? `${name} (${s.currency})` : name, currency: s.currency, updatedAt: now,
        theme: L.THEMES[Object.keys(state.groups).length % L.THEMES.length],
        members: p.members.map((m, i) => ({ ...m, pos: i + 1, updatedAt: now })), entries: p.entries,
      });
      state.me[id] = p.ids[me];
      first ??= id;
    }
    commit();
    location.hash = `#/g/${first}`;
    toast(total === 1 ? t`1 Buchung importiert` : t`${total} Buchungen importiert`);
  });
  if (form.target) {
    form.target.onchange = () => {
      const g = state.groups[form.target.value];
      $('#fresh').hidden = !!g;
      if (!g) { $('#plan').textContent = ''; return; }
      const p = csv.plan(people, sets[0], g);
      $('#plan').textContent = t`${p.entries.length} neu, ${p.known} schon vorhanden.${p.members.length ? t` Neue Personen: ${p.members.map((m) => m.name).join(', ')}.` : ''}`;
    };
  }
}

function exportCsv(g) {
  download(`${g.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Quitt'} ${today()}.csv`, new Blob([csv.toCsv(g)], { type: 'text/csv;charset=utf-8' }));
}

function demo() {
  const now = Date.now();
  const [a, b, c, d] = ['Mia', 'Jonas', 'Leyla', 'Tom'].map((name) => ({ id: L.uid(), name, updatedAt: now }));
  const day = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return isoDate(x); };
  const all = { [a.id]: 1, [b.id]: 1, [c.id]: 1, [d.id]: 1 };
  const e = (title, amount, by, category, ago, mode = 'equal', parts = all) =>
    ({ id: L.uid(), type: 'expense', title, amount, paidBy: by.id, category, date: day(ago), mode, parts, updatedAt: now - ago * 1000 });
  const g = {
    id: L.uid(), name: t`Lissabon`, theme: 'quitte', currency: 'EUR', updatedAt: now, members: [a, b, c, d],
    entries: [
      e(t`Ferienwohnung Alfama`, 48600, b, 'stay', 9),
      e(t`Tram & Metro`, 2720, a, 'transport', 8),
      e(t`Pastéis de Belém`, 1480, c, 'food', 8),
      e(t`Wocheneinkauf`, 6735, a, 'groceries', 7),
      e(t`Fado-Abend`, 9200, d, 'fun', 6, 'shares', { [a.id]: 1, [c.id]: 1, [d.id]: 2 }),
      e(t`Mietwagen nach Sintra`, 7450, a, 'transport', 5),
      e(t`Abendessen am Tejo`, 11260, c, 'food', 4, 'exact', { [a.id]: 3110, [b.id]: 2650, [c.id]: 2400, [d.id]: 3100 }),
      { id: L.uid(), type: 'payment', amount: 5000, paidBy: d.id, to: b.id, date: day(2), updatedAt: now },
    ],
    extras: [],
  };
  sample.id = g.id;
  state.groups[g.id] = g; state.me[g.id] = a.id;
  history.pushState(null, '', `#/g/${g.id}`);
  render();
}

/* ---------- Aktionen ---------- */

const actions = {
  close: () => sheet.close(),
  lang: (_, d) => switchLang(d.lang),
  demo,
  home: () => { if (route().g) history.pushState(null, '', '#/'); render(); },
  settings: settingsSheet, vault: vaultSheet, 'vault-show': vaultShowSheet, restore: restoreSheet, 'vault-new': registerSheet, 'vault-login': loginSheet, 'vault-link': linkVault, pin: pinSheet, 'import-csv': () => csvInput.click(), 'export-csv': exportCsv, 'open-link': () => openLinkSheet(),
  'new-group': () => groupSheet(),
  'edit-group': (g) => groupSheet(g),
  categories: categoriesSheet,
  'edit-category': (g, d) => categorySheet(g, d.key),
  notify: notifySheet, account: accountSheet,
  help: helpSheet, 'help-topic': (g, d) => helpTopicSheet(g, d.key), 'help-go': helpGo,
  copy: async (_, d) => {
    try { await navigator.clipboard.writeText(d.text); toast(t`${d.label} kopiert`); } catch { toast(t`Kopieren hat nicht geklappt. Halte den Text gedrückt, um ihn auszuwählen.`); }
  },
  share: shareSheet,
  expense: (g) => expenseSheet(g),
  settle: (g, d) => paymentSheet(g, { from: d.from, to: d.to, amount: Number(d.amount) || 0 }),
  'edit-entry': (g, d) => {
    const e = g.entries.find((x) => x.id === d.id);
    if (e.type === 'payment') paymentSheet(g, { from: e.paidBy, to: e.to, amount: e.amount }, e); else expenseSheet(g, e);
  },
  'delete-entry': (g, d) => {
    const e = g.entries.find((x) => x.id === d.id);
    if (e.type === 'expense' && !isOpen(g)) { showError(`${periodText(g)}.`); return; }
    upsert(g.entries, { ...e, deleted: true });
    sheet.close(); commit();
    toast(t`Buchung gelöscht`, t`Rückgängig`, () => {
      const { deleted, ...rest } = g.entries.find((x) => x.id === d.id);
      upsert(state.groups[g.id].entries, rest); commit();
    });
  },
  'remove-group': (g) => {
    if (g.id === sample.id) { sheet.close(); actions.home(); return; }
    const me = state.me[g.id], secret = state.cloud[g.id];
    const sub = secret && myPush(g);
    if (sub) { upsert(g.extras, { ...sub, deleted: true }); quietly(sync.push(g.id)); }
    forget(g.id);
    if (state.vault) { state.vault.gone = [...new Set([...state.vault.gone, g.id])]; delete state.vault.base[g.id]?.h; }
    sheet.close(); location.hash = '#/'; commit();
    toast(state.vault ? t`Gruppe entfernt, auch aus deiner Sicherung` : t`Gruppe von diesem Gerät entfernt`, t`Rückgängig`, () => {
      if (state.vault) { state.vault.gone = state.vault.gone.filter((id) => id !== g.id); delete state.vault.base[g.id]?.h; }
      state.groups[g.id] = g; if (me) state.me[g.id] = me;
      if (secret) state.cloud[g.id] = secret;
      commit(); location.hash = `#/g/${g.id}`;
    });
  },
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (el) actions[el.dataset.do](route().g, el.dataset, el);
});

let asking = false;
function onRoute() {
  const m = location.hash.match(/^#teilen=(.+)$/);
  if (m) return receive(m[1]);
  const inv = location.hash.match(/^#dabei=(.+)$/);
  if (inv) return join(inv[1]);
  const kept = location.hash.match(/^#sicherung=(.+)$/);
  if (kept) {
    // Ein Wechsel der Adresse meldet sich doppelt (popstate und hashchange). Das zweite Mal darf die Frage nicht schließen.
    asking = true;
    setTimeout(() => { asking = false; }, 300);
    return restoreLink(kept[1]);
  }
  if (sheet.open && !asking) sheet.close();
  render();
}

let started = false;
function start() {
  started = true;
  addEventListener('hashchange', onRoute);
  addEventListener('popstate', onRoute);
  onExternalChange(() => { if (sheet.open) sheet.close(); render(); syncAll(); });
  load();
  // Immer auf der Startseite beginnen, außer jemand öffnet einen Einladungslink.
  if (location.hash.startsWith('#/g/')) history.replaceState(null, '', '#/');
  // Antippen einer Benachrichtigung öffnet die Gruppe.
  const [, tapped] = location.hash.match(/^#zeige=([a-z0-9]+)$/) ?? [];
  if (tapped) history.replaceState(null, '', `#/g/${tapped}`);
  navigator.serviceWorker?.addEventListener('message', (e) => { if (Object.hasOwn(state.groups, e.data?.open ?? '')) { location.hash = `#/g/${e.data.open}`; } });
  onRoute();
  syncAll();
  backup.sync(true);
  quietly(checkWait());
  addEventListener('online', () => { backup.sync(true); quietly(checkWait()); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) backup.flush(); else if (!locked) { notifyOthers(); backup.sync(true); quietly(checkWait()); } });
  navigator.storage?.persist?.();
}
setupScreen();
setupKeyboard();
if (lock.hasPin()) showLock(); else start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
