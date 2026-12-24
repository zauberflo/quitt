// Freiwilliges Benutzerprofil über Firebase Authentication (REST). Es verwahrt nur
// den Schlüssel zur Sicherung (js/backup.js). Quitt bleibt danach nicht angemeldet:
// Zum Sichern genügt der Schlüssel, für alles andere wird das Passwort neu gefragt.
import { firebaseConfig } from './firebase-config.js';
import { create, destroy, docPath, rest, CloudError } from './backup.js';
import { isSecret } from './room.js';

const { apiKey, authEmulator } = firebaseConfig ?? {};
const BASE = authEmulator ? `http://localhost:${authEmulator}/` : 'https://';

const call = (method, body) => post(`identitytoolkit.googleapis.com/v1/accounts:${method}`, body);
async function post(path, body) {
  let res;
  try {
    res = await fetch(`${BASE}${path}?key=${apiKey}`, {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json', 'X-Firebase-Locale': 'de' }, body: JSON.stringify(body),
    });
    if (res.ok) return await res.json();
  } catch (e) { throw new CloudError('offline', String(e)); }
  const { error } = await res.json().catch(() => ({}));
  // Manche Meldungen haben einen Zusatz: „WEAK_PASSWORD : Password should be …“
  throw new CloudError((error?.message ?? '').split(' ')[0] || 'error', error?.message);
}

const MESSAGES = {
  offline: 'Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.',
  denied: 'Firebase lehnt den Zugriff ab. Sind die Regeln aus firestore.rules eingetragen?',
  EMAIL_EXISTS: 'Zu dieser E-Mail-Adresse gibt es schon ein Profil. Melde dich damit an.',
  INVALID_EMAIL: 'Diese E-Mail-Adresse stimmt nicht.',
  WEAK_PASSWORD: 'Das Passwort ist zu einfach. Nimm ein längeres.',
  PASSWORD_DOES_NOT_MEET_REQUIREMENTS: 'Das Passwort ist zu einfach. Nimm ein längeres.',
  USER_DISABLED: 'Dieses Profil ist gesperrt.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Zu viele Versuche. Warte ein paar Minuten.',
  OPERATION_NOT_ALLOWED: 'Profile sind in Quitt noch nicht freigeschaltet.',
  CONFIGURATION_NOT_FOUND: 'Profile sind in Quitt noch nicht freigeschaltet.',
};
for (const k of ['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_NOT_FOUND', 'INVALID_ID_TOKEN']) MESSAGES[k] = 'Bitte melde dich noch einmal an.';
for (const k of ['INVALID_LOGIN_CREDENTIALS', 'EMAIL_NOT_FOUND', 'INVALID_PASSWORD']) MESSAGES[k] = 'E-Mail-Adresse oder Passwort stimmt nicht.';
export const explain = (e) => MESSAGES[e.code] ?? 'Das hat nicht geklappt. Versuch es später noch einmal.';

const signIn = (email, password) => call('signInWithPassword', { email, password, returnSecureToken: true });
const profileOf = ({ localId }) => docPath(`profiles/${localId}`);

async function readSecret(user) {
  try {
    const s = (await rest(profileOf(user), { token: user.idToken })).fields?.s?.stringValue;
    return isSecret(s) ? s : null;
  } catch (e) { if (e.code === 'missing') return null; throw e; }
}
/** Liefert den Schlüssel des Profils und legt beim ersten Mal `fresh` als solchen ab. */
async function unlock(user, fresh) {
  let secret = await readSecret(user);
  if (!secret) {
    await rest(`${profileOf(user)}?currentDocument.exists=false`, { method: 'PATCH', token: user.idToken, body: { fields: { s: { stringValue: fresh } } } });
    secret = fresh;
  }
  await create(secret);
  return secret;
}

// Gesichert wird erst, wenn die Adresse bestätigt ist: Bei einem Tippfehler ginge
// „Passwort vergessen“ sonst ins Leere oder an jemand Fremden.
const sendMail = (idToken) => call('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken });
const isConfirmed = async (idToken) => (await call('lookup', { idToken })).users?.[0]?.emailVerified === true;

/** Legt das Profil an und liefert, womit sich die Bestätigung später abfragen lässt. */
export async function register(email, password) {
  const { idToken, refreshToken } = await call('signUp', { email, password, returnSecureToken: true });
  await sendMail(idToken).catch((e) => console.warn(e)); // lässt sich noch einmal anfordern
  return refreshToken;
}
/** `{ secret }`, oder `{ refresh }`, solange die Adresse nicht bestätigt ist. */
export async function login(email, password, fresh) {
  const user = await signIn(email, password);
  return await isConfirmed(user.idToken) ? { secret: await unlock(user, fresh) } : { refresh: user.refreshToken };
}

async function renew(refresh) {
  const t = await post('securetoken.googleapis.com/v1/token', { grant_type: 'refresh_token', refresh_token: refresh });
  return { idToken: t.id_token, localId: t.user_id };
}
/** Schlüssel des Profils, sobald die Adresse bestätigt ist, sonst `null`. */
export async function confirmed(refresh, fresh) {
  const user = await renew(refresh);
  return await isConfirmed(user.idToken) ? unlock(user, fresh) : null;
}
export const resendMail = async (refresh) => sendMail((await renew(refresh)).idToken);
/** Die Anmeldung gilt nicht mehr, etwa nach einem neuen Passwort: neu anmelden. */
export const isExpired = (e) => ['TOKEN_EXPIRED', 'INVALID_REFRESH_TOKEN', 'USER_NOT_FOUND', 'USER_DISABLED', 'INVALID_ID_TOKEN'].includes(e.code);

/** Ob es die Adresse gibt, verrät Firebase nicht, und Quitt auch nicht. */
export async function resetPassword(email) {
  try { await call('sendOobCode', { requestType: 'PASSWORD_RESET', email }); } catch (e) { if (e.code !== 'EMAIL_NOT_FOUND') throw e; }
}

/** Löscht Sicherung, Schlüssel und Profil. Bricht es ab, lässt es sich wiederholen. */
export async function remove(email, password) {
  const user = await signIn(email, password);
  const secret = await readSecret(user);
  if (secret) {
    await destroy(secret);
    await rest(profileOf(user), { method: 'DELETE', token: user.idToken });
  }
  await call('delete', { idToken: user.idToken });
}
