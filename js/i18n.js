// Sprachen. Der deutsche Text im Code ist zugleich der Schlüssel zur Übersetzung:
// t`Noch ${x} zu verteilen` sucht in js/en.js nach „Noch {0} zu verteilen“.
// Fehlt dort etwas, erscheint der deutsche Text. `npm test` findet solche Lücken.
import { EN } from './en.js';

const KEY = 'quitt.lang';
export const LANGS = { de: 'Deutsch', en: 'English' };
const LOCALE = { de: 'de-DE', en: 'en-GB' };

/** Ohne eigene Wahl gilt die erste Sprache des Geräts, die Quitt kann, sonst Englisch. */
export const pickLang = (wanted, chosen) => (Object.hasOwn(LANGS, chosen ?? '') ? chosen
  : wanted.map((l) => l.slice(0, 2).toLowerCase()).find((l) => Object.hasOwn(LANGS, l)) ?? 'en');

const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export let lang = typeof document === 'undefined' ? 'de' : pickLang(navigator.languages ?? [navigator.language], stored());
export function setLang(next) {
  lang = next;
  if (typeof document === 'undefined') return;
  try { localStorage.setItem(KEY, next); } catch { /* gilt dann nur bis zum Neuladen */ }
}
export const locale = (l = lang) => LOCALE[l];

/** Übersetzt einen festen Text, der nicht als Vorlage im Code steht. */
export const tr = (text, l = lang) => (l === 'en' ? EN[text] ?? text : text);
/** Setzt Werte in eine Vorlage ein. `show` macht aus jedem Wert Text. */
export function fill(strings, values, show, l = lang) {
  const text = tr(strings.reduce((out, part, i) => `${out}{${i - 1}}${part}`), l);
  return text.replace(/\{(\d+)\}/g, (_, i) => show(values[i]));
}
const show = (v) => (v == null || v === false ? '' : String(v));
export const t = (strings, ...values) => fill(strings, values, show);
/** Wie `t`, aber in einer bestimmten Sprache, etwa der des Empfängers. */
export const textIn = (l) => (strings, ...values) => fill(strings, values, show, l);
