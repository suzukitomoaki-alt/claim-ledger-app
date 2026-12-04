'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ACTIVE_FIREBASE_PROJECT_ID,
  ADMIN_EMAIL,
  auth,
  db,
  driveConsentProvider,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '@/lib/firebase';
import { clearDriveMediaCache } from '@/lib/drive-media';

// In-memory only OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  authError: string | null;
  driveAccessToken: string | null;
  signInWithGoogle: () => Promise<void>;
  refreshDriveAccessToken: (forceConsent?: boolean) => Promise<string | null>;
  clearDriveAccessToken: () => void;
  signOut: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(
  undefined,
);

export function FirebaseProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        cachedDriveAccessToken = null;
        clearDriveMediaCache();
        setDriveAccessToken(null);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      setDriveAccessToken(cachedDriveAccessToken);

      const isBootstrapped =
        Boolean(nextUser.emailVerified) && nextUser.email === ADMIN_EMAIL;

      let adminMarkerExists = false;
      if (!isBootstrapped) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
          adminMarkerExists = adminSnap.exists();
        } catch {
          adminMarkerExists = false;
        }
      }
      setIsAdmin(isBootstrapped || adminMarkerExists);

      // Sync private user profile if email is verified
      try {
        if (nextUser.emailVerified && nextUser.email) {
          const userPath = `users/${nextUser.uid}`;
          const userRef = doc(db, 'users', nextUser.uid);
          try {
            const existingSnap = await getDoc(userRef);
            const safeDisplayName = (
              nextUser.displayName ||
              nextUser.email.split('@')[0] ||
              '担当者'
            )
              .trim()
              .slice(0, 100);
            const safeEmail = nextUser.email.trim().slice(0, 200);

            if (!existingSnap.exists()) {
              await setDoc(userRef, {
                uid: nextUser.uid,
                displayName: safeDisplayName,
                email: safeEmail,
                department: '',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              await updateDoc(userRef, {
                displayName: safeDisplayName,
                email: safeEmail,
                updatedAt: serverTimestamp(),
              });
            }
          } catch (error) {
            handleFirestoreError(error, OperationType.WRITE, userPath);
          }
        }
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken || null;
      cachedDriveAccessToken = token;
      setDriveAccessToken(token);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        return;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'ログイン用のポップアップがブロックされました。ブラウザのポップアップ許可を有効にして再度お試しください。',
        );
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        const currentHost =
          typeof window !== 'undefined' ? window.location.hostname : '';
        const projectHint = ACTIVE_FIREBASE_PROJECT_ID
          ? `（プロジェクト: ${ACTIVE_FIREBASE_PROJECT_ID}）`
          : '';
        setAuthError(
          `このドメイン${currentHost ? `（${currentHost}）` : ''}は Firebase Authentication${projectHint}の承認済みドメインに登録されていません。Firebase Console の「Authentication ＞ 設定 ＞ 承認済みドメイン」に追加してください。`,
        );
        return;
      }
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Googleログインに失敗しました。',
      );
    }
  }, []);

  const refreshDriveAccessToken = useCallback(
    async (forceConsent = false): Promise<string | null> => {
      setAuthError(null);
      try {
        const provider = forceConsent ? driveConsentProvider : googleProvider;
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const token = credential?.accessToken || null;
        if (!token) {
          setAuthError(
            'Googleドライブのアクセストークンを取得できませんでした。認証画面でGoogleドライブへのアクセス許可にチェックを入れて再度お試しください。',
          );
          return null;
        }
        cachedDriveAccessToken = token;
        setDriveAccessToken(token);
        return token;
      } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Googleドライブ認証用のポップアップがブロックされました。ブラウザのポップアップ許可を有効にして再度お試しください。',
        );
        return null;
      }
      if (code === 'auth/unauthorized-domain') {
        const currentHost =
          typeof window !== 'undefined' ? window.location.hostname : '';
        const projectHint = ACTIVE_FIREBASE_PROJECT_ID
          ? `（プロジェクト: ${ACTIVE_FIREBASE_PROJECT_ID}）`
          : '';
        setAuthError(
          `このドメイン${currentHost ? `（${currentHost}）` : ''}は Firebase Authentication${projectHint}の承認済みドメインに登録されていません。Firebase Console の「Authentication ＞ 設定 ＞ 承認済みドメイン」に追加してください。`,
        );
        return null;
      }
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Googleドライブ連携の再認証に失敗しました。',
      );
      return null;
    }
  }, []);

  const clearDriveAccessToken = useCallback(() => {
    cachedDriveAccessToken = null;
    clearDriveMediaCache();
    setDriveAccessToken(null);
  }, []);

  const signOut = useCallback(async () => {
    cachedDriveAccessToken = null;
    clearDriveMediaCache();
    setDriveAccessToken(null);
    await firebaseSignOut(auth);
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        authError,
        driveAccessToken,
        signInWithGoogle,
        refreshDriveAccessToken,
        clearDriveAccessToken,
        signOut,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider.');
  }
  return ctx;
}
