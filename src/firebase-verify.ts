import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
}

export class FirebaseAuthVerificationError extends Error {
  readonly status: number;

  constructor(message: string, status = 401) {
    super(message);
    this.name = "FirebaseAuthVerificationError";
    this.status = status;
  }
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

function getFirebaseProjectId(): string | null {
  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) {
    return envProjectId;
  }

  const candidatePaths = Array.from(
    new Set([
      path.resolve(__dirname, "..", "firebase-applet-config.json"),
      path.resolve(process.cwd(), "firebase-applet-config.json")
    ])
  );

  for (const configPath of candidatePaths) {
    if (!fs.existsSync(configPath)) {
      continue;
    }
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as { projectId?: unknown };
      if (typeof raw.projectId === "string" && raw.projectId.trim()) {
        return raw.projectId.trim();
      }
    } catch {
      continue;
    }
  }

  return null;
}

export function isFirebaseConfigured(): boolean {
  return getFirebaseProjectId() !== null;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, "base64");
}

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && now < certCache.expiresAt) {
    return certCache.certs;
  }

  const response = await fetch(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new FirebaseAuthVerificationError("Unable to fetch Firebase public verification keys.", 503);
  }

  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get("cache-control") ?? "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  certCache = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSeconds) * 1000
  };
  return certs;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new FirebaseAuthVerificationError("Firebase authentication is not configured on the server.", 503);
  }

  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new FirebaseAuthVerificationError("Invalid authentication token format.");
  }

  const [headerSeg, payloadSeg, sigSeg] = parts as [string, string, string];
  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;

  try {
    header = JSON.parse(decodeBase64Url(headerSeg).toString("utf8")) as { alg?: unknown; kid?: unknown };
    payload = JSON.parse(decodeBase64Url(payloadSeg).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new FirebaseAuthVerificationError("Invalid authentication token payload.");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new FirebaseAuthVerificationError("Unsupported authentication token algorithm.");
  }

  const certs = await getGooglePublicCerts();
  let pem = certs[header.kid];
  if (!pem) {
    certCache = null;
    const refreshed = await getGooglePublicCerts();
    pem = refreshed[header.kid];
  }

  if (!pem) {
    throw new FirebaseAuthVerificationError("Unrecognized authentication token signing key.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerSeg}.${payloadSeg}`);
  verifier.end();

  const signatureValid = verifier.verify(pem, decodeBase64Url(sigSeg));
  if (!signatureValid) {
    throw new FirebaseAuthVerificationError("Invalid authentication token signature.");
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const aud = payload.aud;
  const iss = payload.iss;
  const sub = payload.sub;
  const email = payload.email;

  if (!Number.isFinite(exp) || exp <= nowSeconds) {
    throw new FirebaseAuthVerificationError("Your sign-in session has expired. Please sign in again.");
  }
  if (!Number.isFinite(iat) || iat > nowSeconds + 300) {
    throw new FirebaseAuthVerificationError("Invalid authentication token issue time.");
  }
  if (aud !== projectId) {
    throw new FirebaseAuthVerificationError("Authentication token audience mismatch.");
  }
  if (iss !== `https://securetoken.google.com/${projectId}`) {
    throw new FirebaseAuthVerificationError("Authentication token issuer mismatch.");
  }
  if (typeof sub !== "string" || !sub.trim()) {
    throw new FirebaseAuthVerificationError("Authentication token is missing a user identifier.");
  }
  if (typeof email !== "string" || !email.trim()) {
    throw new FirebaseAuthVerificationError("Authenticated Google account must have an email address.", 403);
  }

  return {
    uid: sub,
    email: email.trim(),
    ...(typeof payload.name === "string" && payload.name.trim() ? { name: payload.name.trim() } : {}),
    ...(typeof payload.picture === "string" && payload.picture.trim() ? { picture: payload.picture.trim() } : {})
  };
}
