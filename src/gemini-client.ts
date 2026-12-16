import { getFirebaseIdToken } from "./auth";

export interface GenerateCardMessageInput {
  senderName: string;
  receiverName: string;
  occasion?: string;
  tone?: string;
  details?: string;
}

export interface GenerateCardMessageResult {
  ok: true;
  message: string;
}

interface GenerateCardMessageError {
  ok: false;
  error: string;
}

const REQUEST_TIMEOUT_MS = 15_000;

function isResult(value: unknown): value is GenerateCardMessageResult {
  return typeof value === "object" && value !== null && (value as { ok?: unknown }).ok === true && typeof (value as { message?: unknown }).message === "string";
}

function isError(value: unknown): value is GenerateCardMessageError {
  return typeof value === "object" && value !== null && (value as { ok?: unknown }).ok === false && typeof (value as { error?: unknown }).error === "string";
}

export async function generateCardMessage(input: GenerateCardMessageInput, retries = 1): Promise<string> {
  const idToken = await getFirebaseIdToken();
  if (!idToken) {
    throw new Error("Please sign in with your Google account before generating an AI message.");
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch("/api/generate-message", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify(input),
        signal: controller.signal
      });
      const payload: unknown = await response.json();

      if (isResult(payload)) return payload.message;
      if (isError(payload)) throw new Error(payload.error);
      throw new Error(`Gemini request failed with HTTP ${response.status}.`);
    } catch (error: unknown) {
      lastError = error instanceof Error && error.name === "AbortError" ? new Error("Gemini request timed out.") : error instanceof Error ? error : new Error("Gemini request failed.");
      if (attempt === retries) throw lastError;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  throw lastError ?? new Error("Gemini request failed.");
}
