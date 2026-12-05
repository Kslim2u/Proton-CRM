import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().some((a) => a.name === '[DEFAULT]')
  ? getApp()
  : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Isolated secondary Firebase Auth instance (in-memory only) for obtaining
// Google Workspace OAuth tokens without mutating the primary CRM auth session
// or failing with credential-already-in-use / user-mismatch.
const WORKSPACE_APP_NAME = 'google-workspace-oauth';
const existingWorkspaceApp = getApps().find((a) => a.name === WORKSPACE_APP_NAME);
const workspaceApp =
  existingWorkspaceApp ?? initializeApp(firebaseConfig, WORKSPACE_APP_NAME);
const workspaceAuth = existingWorkspaceApp
  ? getAuth(workspaceApp)
  : initializeAuth(workspaceApp, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
] as const;

const GOOGLE_EMAIL_HINT_PREFIX = 'proton_crm_google_email_';

function getRememberedGoogleEmail(uid?: string | null): string | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(`${GOOGLE_EMAIL_HINT_PREFIX}${uid}`);
    return val && val.includes('@') ? val.trim() : null;
  } catch {
    return null;
  }
}

function setRememberedGoogleEmail(uid?: string | null, email?: string | null) {
  if (!uid || !email || !email.includes('@') || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${GOOGLE_EMAIL_HINT_PREFIX}${uid}`, email.trim());
  } catch {
    // Ignore storage failures
  }
}

export function resolveGoogleLoginHint(currentUser: User | null): string | null {
  if (!currentUser) return null;
  const remembered = getRememberedGoogleEmail(currentUser.uid);
  if (remembered) return remembered;
  const googleProviderEmail = currentUser.providerData.find(
    (p) => p.providerId === 'google.com' && p.email
  )?.email;
  if (googleProviderEmail) return googleProviderEmail.trim();
  if (currentUser.email && currentUser.email.includes('@')) {
    return currentUser.email.trim();
  }
  return null;
}

export function createGoogleWorkspaceProvider(options?: {
  loginHint?: string | null;
  forceAccountSelect?: boolean;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }

  const customParams: Record<string, string> = {};
  if (options?.forceAccountSelect) {
    customParams.prompt = 'consent select_account';
  } else if (options?.loginHint) {
    customParams.login_hint = options.loginHint;
  } else {
    customParams.prompt = 'consent';
  }
  provider.setCustomParameters(customParams);
  return provider;
}

export function formatGoogleAuthError(err: unknown): string {
  const errObj =
    typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const code = typeof errObj.code === 'string' ? errObj.code : '';
  const customDataStr = (() => {
    try {
      return errObj.customData ? JSON.stringify(errObj.customData) : '';
    } catch {
      return '';
    }
  })();
  const raw = err instanceof Error ? err.message : String(err);
  const combined = `${code} ${raw} ${customDataStr}`.toLowerCase();

  if (combined.includes('access_denied') || combined.includes('403')) {
    return 'Google OAuth Error 403 (access_denied): This app is in Google Testing mode. Add your Google email to Test Users in Google Cloud Console (Google Auth Platform > Audience), or click "Choose Google Account" to use an authorized test account.';
  }
  if (combined.includes('org_internal')) {
    return 'Google OAuth access restricted (org_internal): Set OAuth Audience / User Type to External in Google Cloud Console, or sign in with an internal organization account.';
  }
  if (combined.includes('auth/popup-blocked')) {
    return 'Popup was blocked by your browser. Please allow popups for this site and click Connect Google again.';
  }
  if (
    combined.includes('auth/popup-closed-by-user') ||
    combined.includes('auth/user-cancelled')
  ) {
    return 'Google authorization popup was closed before completing. If Google showed Error 403 (access_denied), make sure your Google email is added under Test Users in Google Cloud Console.';
  }
  if (combined.includes('auth/cancelled-popup-request')) {
    return 'Another Google authorization popup is already open. Please complete or close it and try again.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Authentication. Add it under Authentication > Settings > Authorized domains.`;
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Google Sign-In is not enabled in Firebase Authentication (Sign-in method > Google).';
  }
  if (combined.includes('auth/admin-restricted-operation')) {
    return 'Google authentication is restricted by your Firebase project settings.';
  }
  if (combined.includes('auth/network-request-failed')) {
    return 'Network error while connecting to Google. Please check your internet connection and try again.';
  }
  if (
    combined.includes('auth/credential-already-in-use') ||
    combined.includes('auth/email-already-in-use')
  ) {
    return 'This Google account is already linked to another user profile.';
  }
  if (combined.includes('auth/user-mismatch')) {
    return 'The selected Google account does not match your signed-in account.';
  }
  return raw || 'Failed to connect Google Workspace.';
}

// Strictly in-memory OAuth access token cache (never localStorage or sessionStorage)
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleEmail: string | null = null;
type TokenListener = (connected: boolean, email: string | null) => void;
const tokenListeners = new Set<TokenListener>();

export function subscribeGoogleTokenState(listener: TokenListener): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

function notifyTokenListeners() {
  const connected = Boolean(cachedGoogleAccessToken);
  for (const listener of tokenListeners) {
    listener(connected, cachedGoogleEmail);
  }
}

export function setGoogleAccessToken(token: string | null, email?: string | null) {
  cachedGoogleAccessToken = token;
  if (token) {
    cachedGoogleEmail = email ?? cachedGoogleEmail;
  } else {
    cachedGoogleEmail = null;
  }
  notifyTokenListeners();
}

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function getGoogleAccountEmail(): string | null {
  return cachedGoogleEmail;
}

export function clearGoogleAccessToken() {
  cachedGoogleAccessToken = null;
  cachedGoogleEmail = null;
  notifyTokenListeners();
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const provider = createGoogleWorkspaceProvider({ forceAccountSelect: true });
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;
    const connectedEmail = result.user.email || null;
    if (connectedEmail) {
      setRememberedGoogleEmail(result.user.uid, connectedEmail);
    }
    setGoogleAccessToken(accessToken, connectedEmail);
    return { user: result.user, accessToken };
  } catch (err) {
    throw new Error(formatGoogleAuthError(err));
  }
}

export async function authorizeGoogleWorkspaceForCurrentUser(options?: {
  forceAccountSelect?: boolean;
}): Promise<{ accessToken: string; email: string | null }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must sign in first before connecting Google Workspace.');
  }
  const loginHint = options?.forceAccountSelect ? null : resolveGoogleLoginHint(currentUser);
  const provider = createGoogleWorkspaceProvider({
    loginHint,
    forceAccountSelect: options?.forceAccountSelect,
  });
  try {
    const result = await signInWithPopup(workspaceAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google sign-in succeeded, but Drive & Calendar permission was not granted. Please check the permission boxes and try again.'
      );
    }
    const connectedEmail =
      result.user.email ||
      result.user.providerData.find((p) => p.email)?.email ||
      loginHint ||
      null;
    if (connectedEmail) {
      setRememberedGoogleEmail(currentUser.uid, connectedEmail);
    }
    setGoogleAccessToken(credential.accessToken, connectedEmail);
    void signOut(workspaceAuth).catch(() => {});
    return { accessToken: credential.accessToken, email: connectedEmail };
  } catch (err) {
    throw new Error(formatGoogleAuthError(err));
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
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();
