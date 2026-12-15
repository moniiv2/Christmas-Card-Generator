import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type UserCredential,
  type Unsubscribe
} from "firebase/auth";

export interface AuthServiceState {
  configured: boolean;
  error?: string;
}

export interface AuthOperationResult {
  configured: boolean;
  user?: User;
  credential?: UserCredential;
  error?: string;
}

export interface AuthSubscriptionResult {
  configured: boolean;
  unsubscribe: Unsubscribe;
  error?: string;
}

const UNCONFIGURED_MESSAGE =
  "Firebase authentication is not configured. Set the VITE_FIREBASE_* values before signing in.";

function readConfig(): Record<string, string> | null {
  const values = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID
  };

  if (!Object.values(values).every((value) => typeof value === "string" && value.trim())) {
    return null;
  }

  return {
    apiKey: values.apiKey as string,
    authDomain: values.authDomain as string,
    projectId: values.projectId as string,
    storageBucket: values.storageBucket as string,
    messagingSenderId: values.messagingSenderId as string,
    appId: values.appId as string
  };
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;

function getAuthInstance(): Auth | null {
  const config = readConfig();
  if (!config) {
    return null;
  }

  if (!firebaseApp) {
    firebaseApp = getApps()[0] ?? initializeApp(config);
  }
  firebaseAuth ??= getAuth(firebaseApp);
  return firebaseAuth;
}

export function getAuthServiceState(): AuthServiceState {
  return getAuthInstance()
    ? { configured: true }
    : { configured: false, error: UNCONFIGURED_MESSAGE };
}

export async function signInWithGoogle(): Promise<AuthOperationResult> {
  const auth = getAuthInstance();
  if (!auth) {
    return { configured: false, error: UNCONFIGURED_MESSAGE };
  }

  try {
    const credential = await signInWithPopup(auth, new GoogleAuthProvider());
    return { configured: true, user: credential.user, credential };
  } catch (error: unknown) {
    return {
      configured: true,
      error: error instanceof Error ? error.message : "Google sign-in failed."
    };
  }
}

export async function signOutUser(): Promise<AuthOperationResult> {
  const auth = getAuthInstance();
  if (!auth) {
    return { configured: false, error: UNCONFIGURED_MESSAGE };
  }

  try {
    await signOut(auth);
    return { configured: true };
  } catch (error: unknown) {
    return {
      configured: true,
      error: error instanceof Error ? error.message : "Sign-out failed."
    };
  }
}

export function subscribeToAuthState(listener: (user: User | null) => void): AuthSubscriptionResult {
  const auth = getAuthInstance();
  if (!auth) {
    return {
      configured: false,
      unsubscribe: () => undefined,
      error: UNCONFIGURED_MESSAGE
    };
  }

  return { configured: true, unsubscribe: onAuthStateChanged(auth, listener) };
}
