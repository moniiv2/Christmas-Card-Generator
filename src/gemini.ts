import { GoogleGenAI } from "@google/genai";

import type { GenerateMessageRequest } from "./server-types.js";

const DEFAULT_MODEL = "gemini-4-hydrogen";
const MAX_GENERATED_MESSAGE_LENGTH = 1_000;

export interface GeminiServiceStatus {
  configured: boolean;
  model: string;
}

export class GeminiNotConfiguredError extends Error {
  constructor() {
    super("Gemini message generation is not configured. Set GEMINI_API_KEY on the server.");
    this.name = "GeminiNotConfiguredError";
  }
}

function getGeminiConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  return {
    apiKey,
    model: process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL
  };
}

export function getGeminiServiceStatus(): GeminiServiceStatus {
  const config = getGeminiConfig();
  return {
    configured: config !== null,
    model: config?.model || DEFAULT_MODEL
  };
}

function readText(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function buildPrompt(request: GenerateMessageRequest): string {
  const senderName = readText(request.senderName, "a loved one");
  const receiverName = readText(request.receiverName, "the recipient");
  const occasion = readText(request.occasion, "Christmas");
  const tone = readText(request.tone, "warm and heartfelt");
  const details = readText(request.details, "");

  return [
    "Write one original greeting-card message.",
    `Occasion: ${occasion}.`,
    `Recipient: ${receiverName}.`,
    `Sender: ${senderName}.`,
    `Tone: ${tone}.`,
    details ? `Additional details: ${details}.` : "",
    "Keep it warm, personal, and under 240 characters so it fits cleanly on a Christmas card.",
    "Return only the message text, with no quotation marks, greeting-card label, or explanation."
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateCardMessage(request: GenerateMessageRequest): Promise<string> {
  const config = getGeminiConfig();
  if (!config) {
    throw new GeminiNotConfiguredError();
  }

  const ai = new GoogleGenAI({
    apiKey: config.apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  const interaction = await ai.interactions.create({
    model: config.model,
    input: buildPrompt(request),
    store: false
  });
  const message = (interaction.output_text ?? "").trim();

  if (!message) {
    throw new Error("Gemini returned an empty card message.");
  }

  return message.slice(0, MAX_GENERATED_MESSAGE_LENGTH);
}
