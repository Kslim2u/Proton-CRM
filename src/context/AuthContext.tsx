import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  onIdTokenChanged,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  query,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  signInWithGoogleWorkspace,
  authorizeGoogleWorkspaceForCurrentUser,
  clearGoogleAccessToken,
  getGoogleAccessToken,
  getGoogleAccountEmail,
  subscribeGoogleTokenState,
} from '../lib/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  TeamMember,
  UserProfile,
  UserRole,
} from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  teamMembers: TeamMember[];
  authLoading: boolean;
  authError: string | null;
  googleConnected: boolean;
  googleConnecting: boolean;
  googleAccountEmail: string | null;
  isAdmin: boolean;
  isManager: boolean;
  registerWithEmail: (params: {
    displayName: string;
    email: string;
    password: string;
    branch?: string;
  }) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  connectGoogleWorkspace: (options?: {
    forceAccountSelect?: boolean;
  }) => Promise<string | null>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshVerification: () => Promise<boolean>;
  updateAccountProfile: (params: {
    displayName: string;
    branch?: string;
    phone?: string;
  }) => Promise<void>;
  updateTeamMemberRole: (uid: string, role: UserRole, isActive: boolean) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [googleConnected, setGoogleConnected] = useState(() =>
    Boolean(getGoogleAccessToken())
  );
  const [googleAccountEmail, setGoogleAccountEmail] = useState<string | null>(() =>
    getGoogleAccountEmail()
  );
  const [googleConnecting, setGoogleConnecting] = useState(false);
  const [authRevision, setAuthRevision] = useState(0);

  useEffect(() => {
    return subscribeGoogleTokenState((connected, email) => {
      setGoogleConnected(connected);
      setGoogleAccountEmail(email);
    });
  }, []);

  useEffect(() => {
    return onIdTokenChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthRevision((v) => v + 1);
    });
  }, []);

  const ensureUserProfile = useCallback(async (firebaseUser: User, branchHint?: string) => {
    if (!firebaseUser.emailVerified) return null;
    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);
    const teamRef = doc(db, 'teamDirectory', uid);
    const isBootstrapAdmin =
      (firebaseUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        const assignedRole: UserRole = isBootstrapAdmin ? 'Admin' : 'Sales Advisor';
        const displayName =
          firebaseUser.displayName?.trim() ||
          (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Proton Advisor');

        await setDoc(userRef, {
          uid,
          displayName,
          email: firebaseUser.email || '',
          phone: firebaseUser.phoneNumber || '',
          branch: branchHint || 'Proton Edar HQ',
          role: assignedRole,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await setDoc(teamRef, {
          uid,
          displayName,
          branch: branchHint || 'Proton Edar HQ',
          role: assignedRole,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const fresh = await getDoc(userRef);
        return fresh.exists() ? (fresh.data() as UserProfile) : null;
      }

      const existing = snap.data() as UserProfile;
      // Ensure teamDirectory stays synced
      const teamSnap = await getDoc(teamRef);
      if (!teamSnap.exists()) {
        await setDoc(teamRef, {
          uid: existing.uid,
          displayName: existing.displayName,
          branch: existing.branch || 'Proton Edar HQ',
          role: existing.role,
          isActive: existing.isActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return existing;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
  }, []);

  useEffect(() => {
    let profileUnsub: (() => void) | undefined;
    let teamUnsub: (() => void) | undefined;

    const reportAsyncFirestoreError = (
      error: unknown,
      operationType: OperationType,
      path: string
    ) => {
      try {
        handleFirestoreError(error, operationType, path);
      } catch {
        // Logged via handleFirestoreError; avoid unhandled async throw
      }
      const msg =
        error instanceof Error ? error.message : 'Failed to load account profile.';
      setAuthError(msg);
    };

    const authUnsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (profileUnsub) {
        profileUnsub();
        profileUnsub = undefined;
      }
      if (teamUnsub) {
        teamUnsub();
        teamUnsub = undefined;
      }

      setUser(firebaseUser);
      setAuthError(null);
      setGoogleConnected(Boolean(getGoogleAccessToken()));
      setGoogleAccountEmail(getGoogleAccountEmail());

      if (!firebaseUser) {
        clearGoogleAccessToken();
        setGoogleConnected(false);
        setGoogleAccountEmail(null);
        setProfile(null);
        setTeamMembers([]);
        setAuthLoading(false);
        return;
      }

      if (!firebaseUser.emailVerified) {
        setProfile(null);
        setTeamMembers([]);
        setAuthLoading(false);
        return;
      }

      try {
        await ensureUserProfile(firebaseUser);
        const userRef = doc(db, 'users', firebaseUser.uid);
        profileUnsub = onSnapshot(
          userRef,
          (snap) => {
            if (snap.exists()) {
              setProfile(snap.data() as UserProfile);
            }
            setAuthLoading(false);
          },
          (error) => {
            reportAsyncFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
            setAuthLoading(false);
          }
        );

        const teamQ = query(
          collection(db, 'teamDirectory'),
          where('isActive', 'in', [true, false])
        );
        teamUnsub = onSnapshot(
          teamQ,
          (snap) => {
            const members: TeamMember[] = snap.docs.map((d) => d.data() as TeamMember);
            members.sort((a, b) => a.displayName.localeCompare(b.displayName));
            setTeamMembers(members);
          },
          (error) => {
            reportAsyncFirestoreError(error, OperationType.LIST, 'teamDirectory');
          }
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to initialize user profile.';
        setAuthError(msg);
        setAuthLoading(false);
      }
    });

    return () => {
      authUnsub();
      if (profileUnsub) profileUnsub();
      if (teamUnsub) teamUnsub();
    };
  }, [ensureUserProfile, authRevision]);

  const registerWithEmail = async ({
    displayName,
    email,
    password,
  }: {
    displayName: string;
    email: string;
    password: string;
    branch?: string;
  }) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: displayName.trim() });
    await cred.user.reload();
    await sendEmailVerification(cred.user);
    setUser(auth.currentUser ?? cred.user);
    setAuthRevision((v) => v + 1);
  };

  const loginWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const loginWithGoogle = async () => {
    setGoogleConnecting(true);
    try {
      const res = await signInWithGoogleWorkspace();
      setGoogleConnected(Boolean(res.accessToken));
      setGoogleAccountEmail(res.user.email || getGoogleAccountEmail());
    } finally {
      setGoogleConnecting(false);
    }
  };

  const connectGoogleWorkspace = async (options?: {
    forceAccountSelect?: boolean;
  }): Promise<string | null> => {
    if (googleConnecting) {
      throw new Error(
        'Google authorization is already in progress. Please complete or close the open popup.'
      );
    }
    setGoogleConnecting(true);
    try {
      const { accessToken, email } = await authorizeGoogleWorkspaceForCurrentUser(options);
      setGoogleConnected(Boolean(accessToken));
      setGoogleAccountEmail(email);
      return email;
    } finally {
      setGoogleConnecting(false);
    }
  };

  const sendResetEmail = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerification = async () => {
    if (!auth.currentUser) throw new Error('No active user session.');
    await sendEmailVerification(auth.currentUser);
  };

  const refreshVerification = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    if (refreshed && refreshed.emailVerified) {
      await refreshed.getIdToken(true);
      setUser(auth.currentUser ?? refreshed);
      await ensureUserProfile(refreshed);
      const userSnap = await getDoc(doc(db, 'users', refreshed.uid));
      if (userSnap.exists()) {
        setProfile(userSnap.data() as UserProfile);
      }
      setAuthRevision((v) => v + 1);
      return true;
    }
    setUser(refreshed);
    setAuthRevision((v) => v + 1);
    return false;
  };

  const updateAccountProfile = async ({
    displayName,
    branch,
    phone,
  }: {
    displayName: string;
    branch?: string;
    phone?: string;
  }) => {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('No active user session.');

    const cleanName = displayName.trim().slice(0, 100);
    if (!cleanName) throw new Error('Display name is required.');
    const cleanBranch = (branch ?? '').trim().slice(0, 100);
    const cleanPhone = (phone ?? '').trim().slice(0, 30);

    await updateProfile(currentUser, { displayName: cleanName });
    setUser(auth.currentUser ?? currentUser);
    setAuthRevision((v) => v + 1);

    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        displayName: cleanName,
        branch: cleanBranch,
        phone: cleanPhone,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'teamDirectory', currentUser.uid), {
        displayName: cleanName,
        branch: cleanBranch,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${currentUser.uid}`);
    }
  };

  const updateTeamMemberRole = async (
    targetUid: string,
    role: UserRole,
    isActive: boolean
  ) => {
    try {
      await updateDoc(doc(db, 'users', targetUid), {
        role,
        isActive,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'teamDirectory', targetUid), {
        role,
        isActive,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
    }
  };

  const logout = async () => {
    clearGoogleAccessToken();
    setGoogleConnected(false);
    setGoogleAccountEmail(null);
    await signOut(auth);
  };

  const isAdmin =
    Boolean(user?.emailVerified && user?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) ||
    profile?.role === 'Admin';
  const isManager = isAdmin || profile?.role === 'Manager';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        teamMembers,
        authLoading,
        authError,
        googleConnected,
        googleConnecting,
        googleAccountEmail,
        isAdmin,
        isManager,
        registerWithEmail,
        loginWithEmail,
        loginWithGoogle,
        connectGoogleWorkspace,
        sendResetEmail,
        resendVerification,
        refreshVerification,
        updateAccountProfile,
        updateTeamMemberRole,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
