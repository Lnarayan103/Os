import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  BOOTSTRAPPED_OWNER_EMAIL,
  testFirestoreConnection,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { UserProfile, UserRole } from '../types/erp';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  needsVerification: boolean;
  authError: string | null;
  providerSetupHint: boolean;
  connectionState: 'checking' | 'online' | 'offline';
  isOwner: boolean;
  isManagerOrOwner: boolean;
  isCashier: boolean;
  isStaff: boolean;
  isCustomer: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(err: unknown): { message: string; providerDisabled: boolean } {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return {
      message: 'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In now, or enable Email/Password in Authentication → Sign-in method.',
      providerDisabled: true,
    };
  }
  if (code === 'auth/popup-closed-by-user') {
    return { message: 'Sign-in window was closed before completing.', providerDisabled: false };
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return { message: 'Invalid email or password. Please check your credentials and try again.', providerDisabled: false };
  }
  if (code === 'auth/email-already-in-use') {
    return { message: 'An account with this email already exists. Please sign in instead.', providerDisabled: false };
  }
  if (code === 'auth/weak-password') {
    return { message: 'Password must be at least 6 characters long.', providerDisabled: false };
  }
  if (code === 'auth/network-request-failed') {
    return { message: 'Network unavailable. Connect to the internet to complete first-time sign-in.', providerDisabled: false };
  }
  const msg = err instanceof Error ? err.message : 'Unable to sign in. Please try again.';
  return { message: msg, providerDisabled: false };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [providerSetupHint, setProviderSetupHint] = useState(false);
  const [connectionState, setConnectionState] = useState<'checking' | 'online' | 'offline'>('checking');

  useEffect(() => {
    const syncOnline = () => setConnectionState(navigator.onLine ? 'online' : 'offline');
    if (!firebaseUser) {
      syncOnline();
      window.addEventListener('online', syncOnline);
      window.addEventListener('offline', syncOnline);
      return () => {
        window.removeEventListener('online', syncOnline);
        window.removeEventListener('offline', syncOnline);
      };
    }
    let active = true;
    testFirestoreConnection().then((state) => {
      if (active) setConnectionState(state === 'online' ? 'online' : 'offline');
    });
    return () => {
      active = false;
    };
  }, [firebaseUser]);

  const ensureProfile = useCallback(async (user: User): Promise<UserProfile | null> => {
    const isBootstrap =
      Boolean(user.emailVerified) &&
      (user.email || '').toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();

    if (!user.emailVerified) {
      return {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || (user.email || 'Team Member').split('@')[0],
        role: isBootstrap ? 'owner' : 'customer',
        active: true,
      };
    }

    const userRef = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        return data;
      }

      const assignedRole: UserRole = isBootstrap ? 'owner' : 'customer';
      const displayName = (user.displayName || (user.email || 'User').split('@')[0]).slice(0, 100);
      const newProfile = {
        uid: user.uid,
        email: (user.email || '').slice(0, 160),
        displayName,
        role: assignedRole,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, newProfile);
      return {
        uid: user.uid,
        email: user.email || '',
        displayName,
        role: assignedRole,
        active: true,
      };
    } catch (error) {
      // Allow graceful offline fallback for already-cached user
      if (error instanceof Error && error.message.toLowerCase().includes('offline')) {
        return {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || (user.email || 'Team Member').split('@')[0],
          role: isBootstrap ? 'owner' : 'customer',
          active: true,
        };
      }
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }
      try {
        const loaded = await ensureProfile(user);
        setProfile(loaded);
      } catch (err) {
        console.error('Failed to load user profile:', err);
        setAuthError('Unable to load your team profile. Please verify your permissions or retry.');
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [ensureProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setProviderSetupHint(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setProviderSetupHint(formatted.providerDisabled);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setProviderSetupHint(false);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setProviderSetupHint(formatted.providerDisabled);
    }
  }, []);

  const signUpWithEmail = useCallback(async (name: string, email: string, password: string) => {
    setAuthError(null);
    setProviderSetupHint(false);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
      }
      await sendEmailVerification(cred.user);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setProviderSetupHint(formatted.providerDisabled);
    }
  }, []);

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      setAuthError(formatAuthError(err).message);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const updated = auth.currentUser;
    setFirebaseUser(updated);
    if (updated.emailVerified) {
      const loaded = await ensureProfile(updated);
      setProfile(loaded);
    }
  }, [ensureProfile]);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
    setProfile(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
    setProviderSetupHint(false);
  }, []);

  const needsVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);
  const effectiveRole: UserRole = profile?.role || 'customer';
  const isOwner = effectiveRole === 'owner';
  const isManagerOrOwner = effectiveRole === 'owner' || effectiveRole === 'manager';
  const isCashier = effectiveRole === 'cashier';
  const isStaff = effectiveRole === 'owner' || effectiveRole === 'manager' || effectiveRole === 'cashier';
  const isCustomer = effectiveRole === 'customer';

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        needsVerification,
        authError,
        providerSetupHint,
        connectionState,
        isOwner,
        isManagerOrOwner,
        isCashier,
        isStaff,
        isCustomer,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resendVerification,
        refreshUser,
        signOut,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
