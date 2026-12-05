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

export function createGoogleWorkspaceProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'consent select_account' });
  return provider;
}

export function formatGoogleAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const raw = err instanceof Error ? err.message : String(err);
  const combined = `${code} ${raw}`;

  if (combined.includes('auth/popup-blocked')) {
    return 'Popup was blocked by your browser. Please allow popups for this site and click Connect Google again.';
  }
  if (combined.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing authorization.';
  }
  if (combined.includes('auth/cancelled-popup-request')) {
    return 'Another Google authorization popup is already open. Please complete or close it and try again.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Authentication. Add it under Authorized Domains in Firebase Console.`;
  }
  if (combined.includes('auth/operation-not-allowed')) {
    return 'Google Sign-In is not enabled in Firebase Authentication.';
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
type TokenListener = (connected: boolean) => void;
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
    listener(connected);
  }
}

export function setGoogleAccessToken(token: string | null) {
  cachedGoogleAccessToken = token;
  notifyTokenListeners();
}

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function clearGoogleAccessToken() {
  cachedGoogleAccessToken = null;
  notifyTokenListeners();
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const provider = createGoogleWorkspaceProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;
    setGoogleAccessToken(accessToken);
    return { user: result.user, accessToken };
  } catch (err) {
    throw new Error(formatGoogleAuthError(err));
  }
}

export async function authorizeGoogleWorkspaceForCurrentUser(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must sign in first before connecting Google Workspace.');
  }
  const provider = createGoogleWorkspaceProvider();
  try {
    const result = await signInWithPopup(workspaceAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Google sign-in succeeded, but Drive & Calendar permission was not granted. Please check the permission boxes and try again.'
      );
    }
    setGoogleAccessToken(credential.accessToken);
    void signOut(workspaceAuth).catch(() => {});
    return credential.accessToken;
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
