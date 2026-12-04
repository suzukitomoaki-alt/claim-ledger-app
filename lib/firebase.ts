import { FirebaseOptions, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseAppletConfig from '../firebase-applet-config.json';

function resolveConfigValue(
  viteValue: string | undefined,
  nextPublicValue: string | undefined,
  fallbackValue: string | undefined,
): string {
  for (const candidate of [viteValue, nextPublicValue, fallbackValue]) {
    const cleaned = (candidate || '').trim();
    if (cleaned && !cleaned.startsWith('MY_')) {
      return cleaned;
    }
  }
  return '';
}

const measurementId = resolveConfigValue(
  process.env.VITE_FIREBASE_MEASUREMENT_ID,
  process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
  firebaseAppletConfig.measurementId,
);

const firebaseConfig: FirebaseOptions = {
  apiKey: resolveConfigValue(
    process.env.VITE_FIREBASE_API_KEY,
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    firebaseAppletConfig.apiKey,
  ),
  authDomain: resolveConfigValue(
    process.env.VITE_FIREBASE_AUTH_DOMAIN,
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    firebaseAppletConfig.authDomain,
  ),
  projectId: resolveConfigValue(
    process.env.VITE_FIREBASE_PROJECT_ID,
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    firebaseAppletConfig.projectId,
  ),
  storageBucket: resolveConfigValue(
    process.env.VITE_FIREBASE_STORAGE_BUCKET,
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    firebaseAppletConfig.storageBucket,
  ),
  messagingSenderId: resolveConfigValue(
    process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    firebaseAppletConfig.messagingSenderId,
  ),
  appId: resolveConfigValue(
    process.env.VITE_FIREBASE_APP_ID,
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    firebaseAppletConfig.appId,
  ),
  ...(measurementId ? { measurementId } : {}),
};

function normalizeFirestoreDatabaseId(rawId: string): string {
  const cleaned = rawId.trim();
  if (
    !cleaned ||
    cleaned.toLowerCase() === 'default' ||
    cleaned.toLowerCase() === '(default)'
  ) {
    return '';
  }
  return cleaned;
}

const configuredProjectId = resolveConfigValue(
  process.env.VITE_FIREBASE_PROJECT_ID,
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  firebaseAppletConfig.projectId,
);

const isCustomProject =
  Boolean(configuredProjectId) &&
  configuredProjectId !== firebaseAppletConfig.projectId;

const appletConfigRecord = firebaseAppletConfig as {
  firestoreDatabaseId?: string;
};

const firestoreDatabaseId = normalizeFirestoreDatabaseId(
  resolveConfigValue(
    process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
    process.env.NEXT_PUBLIC_FIREBASE_FIRESTORE_DATABASE_ID,
    isCustomProject ? '' : appletConfigRecord.firestoreDatabaseId,
  ),
);

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const ACTIVE_FIREBASE_PROJECT_ID = configuredProjectId;
export const db = firestoreDatabaseId
  ? getFirestore(app, firestoreDatabaseId)
  : getFirestore(app);
export const auth = getAuth(app);
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
] as const;

export const DEFAULT_DRIVE_FOLDER_ID = resolveConfigValue(
  process.env.VITE_GOOGLE_DRIVE_FOLDER_ID || process.env.VITE_DRIVE_FOLDER_ID,
  process.env.NEXT_PUBLIC_GOOGLE_DRIVE_FOLDER_ID ||
    process.env.NEXT_PUBLIC_DRIVE_FOLDER_ID,
  '',
);

export const googleProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => {
  googleProvider.addScope(scope);
});
googleProvider.setCustomParameters({
  prompt: 'select_account',
  include_granted_scopes: 'true',
});

export const driveConsentProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => {
  driveConsentProvider.addScope(scope);
});
driveConsentProvider.setCustomParameters({
  prompt: 'consent select_account',
  include_granted_scopes: 'true',
});

export const ADMIN_EMAIL = 'suzuki_tomoaki@hirayama.com';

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
  path: string | null,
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

let connectionTested = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}
