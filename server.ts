import dotenv from "dotenv";
import express, { type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";

import {
  FirebaseAuthVerificationError,
  isFirebaseConfigured,
  verifyFirebaseIdToken,
  type VerifiedFirebaseUser
} from "./src/firebase-verify.js";
import {
  generateCardMessage,
  GeminiNotConfiguredError,
  getGeminiServiceStatus
} from "./src/gemini.js";
import type {
  CardEmailTemplateInput,
  DeliveryMode,
  EmailThemePalette,
  ErrorResponse,
  GenerateMessageRequest,
  GenerateMessageResponse,
  HealthResponse,
  SendCardRequest,
  SendCardResponse
} from "./src/server-types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, ".env") });

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const RESEND_API_ENDPOINT = "https://api.resend.com/emails";

type SendCardHttpRequest = Request<Record<string, never>, SendCardResponse | ErrorResponse, SendCardRequest>;
type GenerateMessageHttpRequest = Request<
  Record<string, never>,
  GenerateMessageResponse | ErrorResponse,
  GenerateMessageRequest
>;

type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from?: string;
};

app.use(express.json({ limit: "1mb" }));
app.use("/CCG images", express.static(path.join(__dirname, "CCG images")));

function getResendConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  const from = process.env.RESEND_FROM?.trim() || "onboarding@resend.dev";
  return { apiKey, from };
}

function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) {
    return null;
  }

  const port = Number(process.env.SMTP_PORT) || 465;
  return {
    host,
    port,
    secure: process.env.SMTP_SECURE !== undefined ? process.env.SMTP_SECURE === "true" : port === 465,
    user,
    pass,
    ...(process.env.SMTP_FROM?.trim() ? { from: process.env.SMTP_FROM.trim() } : {})
  };
}

function getActiveDeliveryMode(): DeliveryMode {
  if (getResendConfig()) return "resend";
  if (getSmtpConfig()) return "smtp";
  return "ethereal";
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sanitizeHeaderText(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

async function authenticateFirebaseRequest(req: Request): Promise<VerifiedFirebaseUser> {
  const token = extractBearerToken(req);
  if (!token) {
    throw new FirebaseAuthVerificationError("Authentication required. Please sign in with your Google account.");
  }
  return verifyFirebaseIdToken(token);
}

function resolveCardImage(imagePath: unknown): string | null {
  if (typeof imagePath !== "string" || !imagePath) return null;
  const normalized = imagePath.replace(/^\/+/, "");
  const fullPath = path.resolve(__dirname, normalized);
  const imagesDir = path.resolve(__dirname, "CCG images");
  if (!fullPath.startsWith(imagesDir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  return fullPath;
}

function getEmailThemePalette(themeId: string): EmailThemePalette {
  switch (themeId) {
    case "emerald":
      return {
        outerBg: "#0b1f18",
        cardBg: "#123126",
        accent: "#d4a353",
        heading: "#fef3c7",
        text: "#ecfdf5",
        muted: "#a7f3d0",
        border: "#2d6a4f"
      };
    case "frost":
      return {
        outerBg: "#0f172a",
        cardBg: "#f8fafc",
        accent: "#1d4ed8",
        heading: "#1e3a8a",
        text: "#1e293b",
        muted: "#475569",
        border: "#bfdbfe"
      };
    case "classic":
    default:
      return {
        outerBg: "#1f0d10",
        cardBg: "#fffdf9",
        accent: "#b91c1c",
        heading: "#991b1b",
        text: "#292524",
        muted: "#78716c",
        border: "#e7d8c5"
      };
  }
}

function buildCardEmailHtml({
  senderName,
  receiverName,
  message,
  theme,
  hasAttachment,
  shareUrl
}: CardEmailTemplateInput): string {
  const palette = getEmailThemePalette(theme);
  const safeSender = escapeHtml(senderName);
  const safeReceiver = escapeHtml(receiverName);
  const safeMessage = escapeHtml(message).replace(/\n/g, "<br>");
  const safeShareUrl = /^https?:\/\//i.test(shareUrl ?? "") ? escapeHtml(shareUrl) : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>A Christmas Card for ${safeReceiver}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:${palette.outerBg};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;">
    <tr><td align="center" style="padding-bottom:16px;"><span style="display:inline-block;padding:6px 14px;border-radius:999px;background-color:rgba(255,255,255,0.1);color:#fde68a;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;font-weight:600;">Holiday Card Studio</span></td></tr>
    <tr><td style="background-color:${palette.cardBg};border-radius:20px;border:2px solid ${palette.border};overflow:hidden;box-shadow:0 20px 40px rgba(0,0,0,0.35);">
      ${hasAttachment ? `<div style="width:100%;background-color:#ffffff;text-align:center;"><img src="cid:card-artwork" alt="Christmas Card Artwork" style="display:block;width:100%;max-height:360px;object-fit:cover;border-bottom:2px solid ${palette.border};" /></div>` : ""}
      <div style="padding:32px 28px;text-align:center;"><p style="margin:0 0 8px 0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${palette.accent};font-weight:700;">Season's Greetings</p>
        <h1 style="margin:0 0 18px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;color:${palette.heading};">Merry Christmas, ${safeReceiver}!</h1>
        <p style="margin:0 0 26px 0;font-size:16px;line-height:1.7;color:${palette.text};">${safeMessage}</p>
        <div style="display:inline-block;padding-top:14px;border-top:1px solid ${palette.border};"><p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:18px;color:${palette.accent};">With love, ${safeSender}</p></div>
        ${safeShareUrl ? `<div style="margin-top:28px;"><a href="${safeShareUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;border-radius:999px;background-color:${palette.accent};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;letter-spacing:0.3px;">Open Interactive Card</a></div>` : ""}
      </div>
    </td></tr>
    <tr><td align="center" style="padding-top:16px;color:#cbd5e1;font-size:12px;">Sent with warmth from Christmas Card Generator</td></tr>
  </table>
</body>
</html>`;
}

app.get("/api/health", (_req: Request, res: Response<HealthResponse>): void => {
  const authConfigured = isFirebaseConfigured();
  const geminiStatus = getGeminiServiceStatus();
  res.json({
    ok: true,
    authConfigured,
    geminiConfigured: geminiStatus.configured,
    geminiModel: geminiStatus.model,
    deliveryMode: getActiveDeliveryMode()
  });
});

app.post("/api/generate-message", async (req: GenerateMessageHttpRequest, res: Response<GenerateMessageResponse | ErrorResponse>) => {
  try {
    await authenticateFirebaseRequest(req);
  } catch (error: unknown) {
    if (error instanceof FirebaseAuthVerificationError) {
      res.status(error.status).json({ ok: false, error: error.message });
      return;
    }
    res.status(401).json({ ok: false, error: "Authentication failed." });
    return;
  }

  if (!getGeminiServiceStatus().configured) {
    res.status(503).json({ ok: false, error: "Gemini message generation is not configured. Set GEMINI_API_KEY on the server." });
    return;
  }

  try {
    const message = await generateCardMessage(req.body ?? {});
    res.json({ ok: true, message });
  } catch (error: unknown) {
    if (error instanceof GeminiNotConfiguredError) {
      res.status(503).json({ ok: false, error: error.message });
      return;
    }
    console.error("Failed to generate card message:", error);
    res.status(500).json({ ok: false, error: "Failed to generate a card message." });
  }
});

app.post("/api/send-card", async (req: SendCardHttpRequest, res: Response<SendCardResponse | ErrorResponse>) => {
  let verifiedUser: VerifiedFirebaseUser;
  try {
    verifiedUser = await authenticateFirebaseRequest(req);
  } catch (error: unknown) {
    if (error instanceof FirebaseAuthVerificationError) {
      res.status(error.status).json({ ok: false, error: error.message });
      return;
    }
    res.status(401).json({ ok: false, error: "Authentication required." });
    return;
  }

  try {
    const body = req.body ?? {};
    const toEmail = sanitizeHeaderText(readString(body.toEmail));
    const requestedReplyTo = sanitizeHeaderText(readString(body.replyTo));
    const replyToEmail =
      requestedReplyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedReplyTo)
        ? requestedReplyTo
        : verifiedUser.email;
    const subject = sanitizeHeaderText(readString(body.subject));
    const senderName = sanitizeHeaderText(readString(body.senderName) || verifiedUser.name || verifiedUser.email);
    const receiverName = readString(body.receiverName);
    const message = readString(body.message);
    const theme = readString(body.theme) || "classic";
    const shareUrl = readString(body.shareUrl);

    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      res.status(400).json({ ok: false, error: "Please enter a valid receiver email address." });
      return;
    }
    if (!senderName || !receiverName || !message) {
      res.status(400).json({ ok: false, error: "Sender name, receiver name, and message are required." });
      return;
    }

    const resolvedImg = resolveCardImage(body.imagePath);
    const emailSubject = subject || `Merry Christmas, ${sanitizeHeaderText(receiverName)}! A card from ${senderName}`;
    const textBody = `Merry Christmas, ${receiverName}!\n\n${message}\n\nWith love,\n${senderName}${shareUrl ? `\n\nOpen your interactive card: ${shareUrl}` : ""}`;
    const html = buildCardEmailHtml({
      senderName,
      receiverName,
      message,
      theme,
      hasAttachment: resolvedImg !== null,
      shareUrl: shareUrl || undefined
    });

    const displayFromName = senderName.replace(/"/g, "");
    const resend = getResendConfig();

    if (resend) {
      const fromAddress = resend.from.includes("<")
        ? resend.from
        : `"${displayFromName} via Holiday Card Studio" <${resend.from}>`;
      const resendAttachments = resolvedImg
        ? [
            {
              filename: path.basename(resolvedImg),
              content: fs.readFileSync(resolvedImg).toString("base64"),
              content_id: "card-artwork"
            }
          ]
        : [];

      const resendRes = await fetch(RESEND_API_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resend.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [toEmail],
          reply_to: replyToEmail,
          subject: emailSubject,
          html,
          text: textBody,
          ...(resendAttachments.length > 0 ? { attachments: resendAttachments } : {})
        })
      });

      const resendPayload = (await resendRes.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!resendRes.ok) {
        res.status(502).json({
          ok: false,
          error: resendPayload.message || `Resend email service returned HTTP ${resendRes.status}.`
        });
        return;
      }

      res.json({
        ok: true,
        mode: "resend",
        messageId: resendPayload.id || "sent",
        replyToEmail
      });
      return;
    }

    const smtp = getSmtpConfig();
    let mode: "smtp" | "ethereal" = "smtp";
    let fromAddress = `"${displayFromName} via Holiday Card Studio" <${smtp?.from || smtp?.user || ""}>`;
    let transporter: nodemailer.Transporter;

    if (smtp) {
      transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass }
      });
    } else {
      mode = "ethereal";
      const testAccount = await nodemailer.createTestAccount();
      transporter = nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: { user: testAccount.user, pass: testAccount.pass }
      });
      fromAddress = `"${displayFromName} via Holiday Card Studio" <${testAccount.user}>`;
    }

    const attachments = resolvedImg
      ? [{ filename: path.basename(resolvedImg), path: resolvedImg, cid: "card-artwork" }]
      : [];

    const info = await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      replyTo: replyToEmail,
      subject: emailSubject,
      text: textBody,
      html,
      attachments
    });

    const previewUrl = mode === "ethereal" ? nodemailer.getTestMessageUrl(info) : null;
    res.json({
      ok: true,
      mode,
      messageId: info.messageId,
      replyToEmail,
      previewUrl
    });
  } catch (error: unknown) {
    console.error("Failed to send card email:", error);
    res.status(500).json({ ok: false, error: errorMessage(error, "Failed to send card email.") });
  }
});

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response): void => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Christmas Card Generator running at http://0.0.0.0:${PORT}`);
    console.log(`Email delivery mode: ${getActiveDeliveryMode()}`);
  });
}

void startServer();
