import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type Unsubscribe,
  type User
} from "firebase/auth";
import firebaseAppletConfig from "../firebase-applet-config.json";

export interface AuthServiceState {
  configured: boolean;
  error?: string;
}

export interface AuthOperationResult {
  configured: boolean;
  user?: User;
  cancelled?: boolean;
  error?: string;
}

export interface AuthSubscriptionResult {
  configured: boolean;
  unsubscribe: Unsubscribe;
  error?: string;
}

const UNCONFIGURED_MESSAGE =
  "Firebase authentication is not configured. Check firebase-applet-config.json before signing in.";

function readConfig(): FirebaseOptions | null {
  const envValues = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim()
  };

  if (Object.values(envValues).every((v) => typeof v === "string" && v.length > 0)) {
    return envValues as FirebaseOptions;
  }

  if (
    firebaseAppletConfig &&
    typeof firebaseAppletConfig.apiKey === "string" &&
    firebaseAppletConfig.apiKey.trim() &&
    typeof firebaseAppletConfig.authDomain === "string" &&
    firebaseAppletConfig.authDomain.trim() &&
    typeof firebaseAppletConfig.projectId === "string" &&
    firebaseAppletConfig.projectId.trim() &&
    typeof firebaseAppletConfig.appId === "string" &&
    firebaseAppletConfig.appId.trim()
  ) {
    return {
      apiKey: firebaseAppletConfig.apiKey,
      authDomain: firebaseAppletConfig.authDomain,
      projectId: firebaseAppletConfig.projectId,
      storageBucket: firebaseAppletConfig.storageBucket,
      messagingSenderId: firebaseAppletConfig.messagingSenderId,
      appId: firebaseAppletConfig.appId
    };
  }

  return null;
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let persistenceInitialized = false;

function getAuthInstance(): Auth | null {
  const config = readConfig();
  if (!config) {
    return null;
  }

  if (!firebaseApp) {
    firebaseApp = getApps()[0] ?? initializeApp(config);
  }
  if (!firebaseAuth) {
    firebaseAuth = getAuth(firebaseApp);
  }
  if (!persistenceInitialized) {
    persistenceInitialized = true;
    void setPersistence(firebaseAuth, browserLocalPersistence).catch((err) => {
      console.warn("Could not enforce local auth persistence:", err);
    });
  }
  return firebaseAuth;
}

function formatAuthError(error: unknown, fallback: string): { message: string; cancelled: boolean } {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String((error as { code?: unknown }).code);
    switch (code) {
      case "auth/popup-closed-by-user":
      case "auth/cancelled-popup-request":
        return { message: "Sign-in was cancelled. Click the button whenever you are ready to try again.", cancelled: true };
      case "auth/popup-blocked":
        return { message: "Your browser blocked the Google pop-up window. Please allow pop-ups for this site and try again.", cancelled: false };
      case "auth/network-request-failed":
        return { message: "Network error while contacting Google. Check your connection and try again.", cancelled: false };
      case "auth/unauthorized-domain":
        return {
          message: "This domain is not yet allowlisted in Firebase Authentication Authorized Domains.",
          cancelled: false
        };
      default:
        break;
    }
  }
  return {
    message: error instanceof Error && error.message ? error.message : fallback,
    cancelled: false
  };
}

export function getAuthServiceState(): AuthServiceState {
  return getAuthInstance()
    ? { configured: true }
    : { configured: false, error: UNCONFIGURED_MESSAGE };
}

export function getCurrentUser(): User | null {
  return getAuthInstance()?.currentUser ?? null;
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const user = getCurrentUser();
  if (!user) return null;
  return user.getIdToken(forceRefresh);
}

export async function signInWithGoogle(): Promise<AuthOperationResult> {
  const auth = getAuthInstance();
  if (!auth) {
    return { configured: false, error: UNCONFIGURED_MESSAGE };
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const result = await signInWithPopup(auth, provider);
    return {
      configured: true,
      user: result.user
    };
  } catch (error: unknown) {
    const parsed = formatAuthError(error, "Google sign-in failed.");
    return {
      configured: true,
      cancelled: parsed.cancelled,
      error: parsed.message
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

  return {
    configured: true,
    unsubscribe: onAuthStateChanged(auth, listener)
  };
}
