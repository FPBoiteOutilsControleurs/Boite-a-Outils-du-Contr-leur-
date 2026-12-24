import { getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  UserCredential,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const CALENDAR_EVENTS_SCOPE =
  'https://www.googleapis.com/auth/calendar.events';

const app =
  getApps().find((a) => a.name === 'boc-app') ??
  initializeApp(firebaseConfig, 'boc-app');

let calendarOAuthAuthInstance: Auth | null = null;
function getCalendarOAuthAuth(): Auth {
  if (!calendarOAuthAuthInstance) {
    const calApp =
      getApps().find((a) => a.name === 'boc-calendar-oauth') ??
      initializeApp(firebaseConfig, 'boc-calendar-oauth');
    calendarOAuthAuthInstance = getAuth(calApp);
  }
  return calendarOAuthAuthInstance;
}

const configuredDbId = (firebaseConfig as { firestoreDatabaseId?: string })
  .firestoreDatabaseId;
const firestoreDatabaseId: string =
  typeof configuredDbId === 'string' && configuredDbId.length > 0
    ? configuredDbId
    : 'ai-studio-boiteaoutilcontr-9a0d972a-3329-4bce-bb4b-0883f8f3d1f8';

let firestoreInstance;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firestoreDatabaseId);
}

export const db = firestoreInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope(CALENDAR_EVENTS_SCOPE);
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isGoogleSignedIn(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export function isGoogleEmailAddress(email?: string | null): boolean {
  const clean = (email ?? '').trim().toLowerCase();
  return clean.endsWith('@gmail.com') || clean.endsWith('@googlemail.com');
}

function getCalEmailPrefKey(scopeKey?: string | null): string {
  const clean = (scopeKey ?? auth.currentUser?.uid ?? 'default').trim().toLowerCase();
  return `boc_cal_google_email_${clean || 'default'}`;
}

export function getPreferredCalendarGoogleEmail(scopeKey?: string | null): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(getCalEmailPrefKey(scopeKey)) ?? '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export function setPreferredCalendarGoogleEmail(
  email: string,
  scopeKey?: string | null
): void {
  if (typeof window === 'undefined') return;
  const clean = email.trim().toLowerCase();
  try {
    if (!clean) {
      window.localStorage.removeItem(getCalEmailPrefKey(scopeKey));
    } else {
      window.localStorage.setItem(getCalEmailPrefKey(scopeKey), clean);
    }
  } catch {
    // ignore storage errors
  }
}

// Jeton OAuth conservé uniquement en mémoire (jamais dans localStorage/sessionStorage)
let cachedCalendarAccessToken: string | null = null;
let cachedCalendarAuthorizedEmail: string | null = null;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedCalendarAccessToken = null;
    cachedCalendarAuthorizedEmail = null;
  }
});

export function captureGoogleCredentialToken(
  result: UserCredential
): string | null {
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedCalendarAccessToken = credential.accessToken;
    cachedCalendarAuthorizedEmail = result.user.email
      ? result.user.email.trim().toLowerCase()
      : cachedCalendarAuthorizedEmail;
    return credential.accessToken;
  }
  return null;
}

export function getCachedCalendarAccessToken(): string | null {
  return cachedCalendarAccessToken;
}

export function getCachedCalendarAuthorizedEmail(): string | null {
  return cachedCalendarAuthorizedEmail;
}

export function clearCachedCalendarAccessToken(): void {
  cachedCalendarAccessToken = null;
  cachedCalendarAuthorizedEmail = null;
}

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code)
      : '';
  const msg = err instanceof Error ? err.message : '';

  if (
    code === 'auth/unauthorized-domain' ||
    msg.includes('auth/unauthorized-domain')
  ) {
    const host =
      typeof window !== 'undefined' && window.location.hostname
        ? window.location.hostname
        : 'domaine inconnu';
    return `Domaine non autorisé pour la connexion Google (« ${host} »). Si vous avez installé l’appli depuis une ancienne adresse ou un autre hébergeur (ex. GitHub Pages), désinstallez l’icône puis réinstallez-la depuis le lien partagé B.O.C, ou ajoutez « ${host} » dans Firebase Console → Authentication → Paramètres → Domaines autorisés.`;
  }

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return 'Connexion annulée avant validation.';
  }

  if (code === 'auth/popup-blocked') {
    return 'La fenêtre de connexion a été bloquée par le navigateur. Autorisez les pop-ups pour ce site puis réessayez.';
  }

  if (code === 'auth/operation-not-allowed') {
    return 'Ce mode de connexion n’est pas encore activé dans Firebase Console → Authentication → Sign-in method (activez « Adresse e-mail/Mot de passe »).';
  }

  if (code === 'auth/account-exists-with-different-credential') {
    return 'Cette adresse e-mail existe déjà avec un autre mode de connexion (par ex. Google). Connectez-vous avec votre méthode habituelle.';
  }

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Adresse e-mail ou mot de passe incorrect.';
  }

  if (code === 'auth/email-already-in-use') {
    return 'Un compte existe déjà avec cette adresse e-mail. Essayez de vous connecter ou utilisez « Mot de passe oublié ».';
  }

  if (code === 'auth/weak-password') {
    return 'Mot de passe trop court (minimum 6 caractères).';
  }

  if (code === 'auth/invalid-email') {
    return 'Adresse e-mail invalide.';
  }

  if (code === 'auth/too-many-requests') {
    return 'Trop de tentatives récentes. Patientez quelques instants puis réessayez.';
  }

  if (code === 'auth/user-mismatch') {
    return 'Le compte sélectionné ne correspond pas à la session ouverte.';
  }

  return msg || 'Impossible de finaliser la connexion.';
}

export async function requestCalendarAccessToken(options?: {
  forceConsent?: boolean;
  loginHint?: string;
}): Promise<string> {
  const calendarProvider = new GoogleAuthProvider();
  calendarProvider.addScope(CALENDAR_EVENTS_SCOPE);
  const forceConsent = Boolean(options?.forceConsent);

  const isSecondaryFlow = Boolean(auth.currentUser && !isGoogleSignedIn());
  const rawHint = isSecondaryFlow
    ? options?.loginHint ||
      getPreferredCalendarGoogleEmail(auth.currentUser?.uid) ||
      ''
    : auth.currentUser?.email || options?.loginHint || '';
  const hint = rawHint.trim().toLowerCase();

  if (hint && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(hint)) {
    calendarProvider.setCustomParameters(
      forceConsent
        ? {
            login_hint: hint,
            prompt: 'consent',
          }
        : {
            login_hint: hint,
          }
    );
  } else {
    calendarProvider.setCustomParameters({
      prompt: forceConsent ? 'select_account consent' : 'select_account',
    });
  }

  try {
    let result: UserCredential;
    if (isSecondaryFlow) {
      const calAuth = getCalendarOAuthAuth();
      try {
        result = await signInWithPopup(calAuth, calendarProvider);
      } finally {
        await signOut(calAuth).catch(() => {
          // ignore secondary sign-out cleanup error
        });
      }
      if (result.user.email && auth.currentUser?.uid) {
        setPreferredCalendarGoogleEmail(
          result.user.email,
          auth.currentUser.uid
        );
      }
    } else {
      result = auth.currentUser
        ? await reauthenticateWithPopup(auth.currentUser, calendarProvider)
        : await signInWithPopup(auth, calendarProvider);
    }

    const token = captureGoogleCredentialToken(result);
    if (!token) {
      throw new Error(
        'Autorisation Google Calendar incomplète : aucun accès accordé pour votre messagerie.'
      );
    }
    return token;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request'
    ) {
      throw new Error(
        'Accord annulé : aucune invitation n’a été envoyée depuis votre messagerie.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'La fenêtre d’accord Google a été bloquée par le navigateur. Autorisez les pop-ups pour ce site puis réessayez.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(formatFirebaseAuthError(err));
    }
    throw err;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Veuillez vérifier votre configuration Firebase.');
    }
  }
}

void testConnection();
