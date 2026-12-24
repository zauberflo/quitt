// Freiwilliges Benutzerprofil über Firebase Authentication (REST). Es verwahrt nur
// den Schlüssel zur Sicherung (js/backup.js). Quitt bleibt danach nicht angemeldet:
// Zum Sichern genügt der Schlüssel, für alles andere wird das Passwort neu gefragt.
import { firebaseConfig } from './firebase-config.js';
import { create, destroy, docPath, rest, CloudError } from './backup.js';
import { isSecret } from './room.js';

const { apiKey, authEmulator } = firebaseConfig ?? {};
const HOST = `${authEmulator ? `http://localhost:${authEmulator}/` : 'https://'}identitytoolkit.googleapis.com/v1/accounts`;

async function call(method, body) {
  let res;
  try {
    res = await fetch(`${HOST}:${method}?key=${apiKey}`, {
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

export async function register(email, password, fresh) {
  const user = await call('signUp', { email, password, returnSecureToken: true });
  const secret = await unlock(user, fresh);
  // Die Mail zeigt, ob die Adresse stimmt. Ohne sie ginge „Passwort vergessen“ ins Leere.
  await call('sendOobCode', { requestType: 'VERIFY_EMAIL', idToken: user.idToken }).catch((e) => console.warn(e));
  return secret;
}
/** `fresh` greift nur, wenn das Anlegen damals auf halbem Weg abbrach. */
export const login = async (email, password, fresh) => unlock(await signIn(email, password), fresh);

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
