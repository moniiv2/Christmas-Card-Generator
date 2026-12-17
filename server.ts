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
import type {
  CardEmailTemplateInput,
  DeliveryMode,
  EmailThemePalette,
  ErrorResponse,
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
const CREATE_CARD_URL = "https://christmas-card-generator-bice.vercel.app/";

type SendCardHttpRequest = Request<Record<string, never>, SendCardResponse | ErrorResponse, SendCardRequest>;

type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from?: string;
};

app.use(express.json({ limit: "3mb" }));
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
  let normalized = imagePath.replace(/^\/+/, "");
  try {
    normalized = decodeURIComponent(normalized);
  } catch {
    return null;
  }

  const candidateRoots = Array.from(
    new Set([
      __dirname,
      path.resolve(__dirname, ".."),
      process.cwd(),
      path.join(process.cwd(), "dist")
    ])
  );

  for (const root of candidateRoots) {
    const imagesDir = path.resolve(root, "CCG images");
    const fullPath = path.resolve(root, normalized);
    if (!fullPath.startsWith(imagesDir + path.sep)) {
      continue;
    }
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }

  return null;
}

function getImageMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

interface ValidatedCoverImage {
  buffer: Buffer;
  base64: string;
  mimeType: "image/png" | "image/jpeg";
  ext: "png" | "jpg";
}

const MAX_CUSTOM_COVER_BYTES = 2 * 1024 * 1024;

function parseValidatedCustomCoverDataUrl(value: unknown): ValidatedCoverImage | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = trimmed.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;

  const subtype = match[1];
  const base64Data = match[2];
  if (!subtype || !base64Data) return null;

  const buffer = Buffer.from(base64Data, "base64");
  if (buffer.length < 8 || buffer.length > MAX_CUSTOM_COVER_BYTES) {
    return null;
  }

  if (subtype === "png") {
    const isPng =
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    if (!isPng) return null;
    return { buffer, base64: buffer.toString("base64"), mimeType: "image/png", ext: "png" };
  }

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (!isJpeg) return null;
  return { buffer, base64: buffer.toString("base64"), mimeType: "image/jpeg", ext: "jpg" };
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
  hasAttachment
}: CardEmailTemplateInput): string {
  const palette = getEmailThemePalette(theme);
  const safeSender = escapeHtml(senderName);
  const safeReceiver = escapeHtml(receiverName);
  const safeMessage = escapeHtml(message).replace(/\n/g, "<br>");
  const safeCreateCardUrl = escapeHtml(CREATE_CARD_URL);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>A Christmas Card for ${safeReceiver}</title>
  <style type="text/css">
    @supports (transform-style: preserve-3d) and ((-webkit-backface-visibility: hidden) or (backface-visibility: hidden)) {
      .ccg-support-probe:checked ~ .ccg-interactive-wrap {
        display: block !important;
      }
      .ccg-support-probe:checked ~ .ccg-fallback-wrap {
        display: none !important;
      }
      .ccg-flip-input {
        display: block !important;
        position: absolute;
        opacity: 0;
        width: 1px;
        height: 1px;
        margin: 0;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        pointer-events: none;
      }
      .ccg-flip-label {
        display: block;
        width: 100%;
        max-width: 420px;
        margin: 0 auto;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .ccg-flip-scene {
        display: block;
        width: 100%;
        height: 440px;
        -webkit-perspective: 1200px;
        perspective: 1200px;
      }
      .ccg-flip-card {
        display: block;
        position: relative;
        width: 100%;
        height: 100%;
        border-radius: 20px;
        -webkit-transform-style: preserve-3d;
        transform-style: preserve-3d;
        -webkit-transition: -webkit-transform 800ms cubic-bezier(0.22, 1, 0.36, 1);
        transition: transform 800ms cubic-bezier(0.22, 1, 0.36, 1);
        box-shadow: 0 20px 40px rgba(0, 0, 0, 0.35);
      }
      .ccg-flip-input:checked + .ccg-flip-scene .ccg-flip-card {
        -webkit-transform: rotateY(180deg);
        transform: rotateY(180deg);
      }
      .ccg-face {
        display: block;
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
        width: 100%;
        height: 100%;
        border-radius: 20px;
        overflow: hidden;
        -webkit-backface-visibility: hidden;
        backface-visibility: hidden;
        box-sizing: border-box;
      }
      .ccg-front {
        -webkit-transform: rotateY(0deg);
        transform: rotateY(0deg);
      }
      .ccg-back {
        -webkit-transform: rotateY(180deg);
        transform: rotateY(180deg);
        padding: 18px;
      }
      .ccg-back-frame {
        display: -webkit-flex;
        display: flex;
        -webkit-flex-direction: column;
        flex-direction: column;
        -webkit-justify-content: space-between;
        justify-content: space-between;
        height: 100%;
        border-radius: 14px;
        padding: 20px 18px;
        box-sizing: border-box;
        text-align: center;
      }
      .ccg-message-scroll {
        overflow-y: auto;
        max-height: 185px;
        scrollbar-width: thin;
        scrollbar-color: rgba(212, 163, 83, 0.55) transparent;
      }
      .ccg-message-scroll::-webkit-scrollbar {
        width: 4px;
      }
      .ccg-message-scroll::-webkit-scrollbar-track {
        background: transparent;
      }
      .ccg-message-scroll::-webkit-scrollbar-thumb {
        background: rgba(212, 163, 83, 0.55);
        border-radius: 999px;
      }
    }
    @media (hover: hover) {
      .ccg-flip-scene:hover .ccg-flip-card {
        -webkit-transform: rotateY(180deg);
        transform: rotateY(180deg);
      }
    }
    @media screen and (max-width: 480px) {
      .ccg-flip-scene {
        height: 430px !important;
      }
      .ccg-back {
        padding: 14px !important;
      }
      .ccg-back-frame {
        padding: 16px 14px !important;
      }
    }
  </style>
</head>
<body style="margin:0;padding:24px 12px;background-color:${palette.outerBg};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;">
    <tr>
      <td align="center" style="padding-bottom:16px;">
        <span style="display:inline-block;padding:6px 14px;border-radius:999px;background-color:rgba(255,255,255,0.1);color:#fde68a;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;font-weight:600;">Holiday Card Studio</span>
      </td>
    </tr>
    <tr>
      <td align="center">
        <!--[if !mso]><!-->
        <input type="checkbox" id="ccg-support-probe" class="ccg-support-probe" checked="checked" style="display:none !important;max-height:0;overflow:hidden;mso-hide:all;" />
        <div class="ccg-interactive-wrap" style="display:none;mso-hide:all;width:100%;">
          <label for="ccg-flip-toggle" class="ccg-flip-label" style="cursor:pointer;">
            <input type="checkbox" id="ccg-flip-toggle" class="ccg-flip-input" style="display:none;mso-hide:all;" />
            <span class="ccg-flip-scene">
              <span class="ccg-flip-card">
                <span class="ccg-face ccg-front" style="background-color:${palette.cardBg};border:4px solid rgba(255,255,255,0.92);">
                  ${hasAttachment
                    ? `<img src="cid:card-artwork" alt="Christmas Card Artwork" style="display:block;width:100%;height:100%;object-fit:cover;" />`
                    : `<span style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:32px;box-sizing:border-box;text-align:center;background-color:${palette.cardBg};"><span style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${palette.accent};font-weight:700;">Season's Greetings</span><span style="margin-top:12px;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;color:${palette.heading};font-weight:700;">For ${safeReceiver}</span></span>`}
                  <span style="position:absolute;bottom:14px;left:50%;-webkit-transform:translateX(-50%);transform:translateX(-50%);display:inline-block;padding:6px 14px;border-radius:999px;background-color:rgba(15,23,42,0.78);color:#ffffff;font-size:12px;font-weight:600;letter-spacing:0.3px;white-space:nowrap;">Tap or hover to flip card</span>
                </span>
                <span class="ccg-face ccg-back" style="background-color:${palette.cardBg};border:2px solid ${palette.border};">
                  <span class="ccg-back-frame" style="border:1.5px solid ${palette.border};">
                    <span>
                      <span style="display:block;margin:0 0 6px 0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${palette.accent};font-weight:700;">Season's Greetings</span>
                      <span style="display:block;margin:0 0 14px 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;color:${palette.heading};font-weight:700;">Merry Christmas, ${safeReceiver}!</span>
                    </span>
                    <span class="ccg-message-scroll" style="display:block;font-size:15px;line-height:1.65;color:${palette.text};">${safeMessage}</span>
                    <span>
                      <span style="display:inline-block;padding-top:12px;border-top:1px solid ${palette.border};font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:18px;color:${palette.accent};">With love, ${safeSender}</span>
                      <span style="display:block;margin-top:8px;font-size:11px;color:${palette.muted};">Tap card to flip back</span>
                    </span>
                  </span>
                </span>
              </span>
            </span>
          </label>
        </div>
        <!--<![endif]-->

        <div class="ccg-fallback-wrap">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:${palette.cardBg};border-radius:20px;border:2px solid ${palette.border};overflow:hidden;box-shadow:0 20px 40px rgba(0,0,0,0.35);">
            <tr>
              <td>
                ${hasAttachment ? `<div style="width:100%;background-color:#ffffff;text-align:center;"><img src="cid:card-artwork" alt="Christmas Card Artwork" style="display:block;width:100%;max-height:360px;object-fit:cover;border-bottom:2px solid ${palette.border};" /></div>` : ""}
                <div style="padding:32px 28px;text-align:center;">
                  <p style="margin:0 0 8px 0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${palette.accent};font-weight:700;">Season's Greetings</p>
                  <h1 style="margin:0 0 18px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;color:${palette.heading};">Merry Christmas, ${safeReceiver}!</h1>
                  <p style="margin:0 0 26px 0;font-size:16px;line-height:1.7;color:${palette.text};">${safeMessage}</p>
                  <div style="display:inline-block;padding-top:14px;border-top:1px solid ${palette.border};">
                    <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:18px;color:${palette.accent};">With love, ${safeSender}</p>
                  </div>
                </div>
              </td>
            </tr>
          </table>
        </div>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding-top:24px;">
        <a href="${safeCreateCardUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;border-radius:999px;background-color:${palette.accent};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;letter-spacing:0.3px;">Create Your Card</a>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding-top:16px;color:#cbd5e1;font-size:12px;">Sent with warmth from Christmas Card Generator</td>
    </tr>
  </table>
</body>
</html>`;
}

app.get("/api/health", (_req: Request, res: Response<HealthResponse>): void => {
  res.json({
    ok: true,
    authConfigured: isFirebaseConfigured(),
    deliveryMode: getActiveDeliveryMode()
  });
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

    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      res.status(400).json({ ok: false, error: "Please enter a valid receiver email address." });
      return;
    }
    if (!senderName || !receiverName || !message) {
      res.status(400).json({ ok: false, error: "Sender name, receiver name, and message are required." });
      return;
    }

    let customCover: ValidatedCoverImage | null = null;
    if (body.customCoverDataUrl !== undefined) {
      if (typeof body.customCoverDataUrl !== "string") {
        res.status(400).json({ ok: false, error: "Invalid Polaroid cover image payload." });
        return;
      }
      if (body.customCoverDataUrl.trim() !== "") {
        customCover = parseValidatedCustomCoverDataUrl(body.customCoverDataUrl);
        if (!customCover) {
          res.status(400).json({ ok: false, error: "Uploaded Polaroid cover image must be a valid PNG or JPEG under 2 MB." });
          return;
        }
      }
    }

    const resolvedImg = customCover ? null : resolveCardImage(body.imagePath);
    const hasAttachment = customCover !== null || resolvedImg !== null;
    const emailSubject = subject || `Merry Christmas, ${sanitizeHeaderText(receiverName)}! A card from ${senderName}`;
    const textBody = `Merry Christmas, ${receiverName}!\n\n${message}\n\nWith love,\n${senderName}\n\nCreate Your Card: ${CREATE_CARD_URL}`;
    const html = buildCardEmailHtml({
      senderName,
      receiverName,
      message,
      theme,
      hasAttachment
    });

    const displayFromName = senderName.replace(/["\\]/g, "");
    const resend = getResendConfig();

    if (resend) {
      const fromAddress = resend.from.includes("<")
        ? resend.from
        : `"${displayFromName} via Holiday Card Studio" <${resend.from}>`;
      const resendAttachments = customCover
        ? [
            {
              filename: `polaroid-card.${customCover.ext}`,
              content: customCover.base64,
              content_type: customCover.mimeType,
              content_id: "card-artwork"
            }
          ]
        : resolvedImg
          ? [
              {
                filename: path.basename(resolvedImg),
                content: fs.readFileSync(resolvedImg).toString("base64"),
                content_type: getImageMimeType(resolvedImg),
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

    const attachments = customCover
      ? [
          {
            filename: `polaroid-card.${customCover.ext}`,
            content: customCover.buffer,
            contentType: customCover.mimeType,
            cid: "card-artwork"
          }
        ]
      : resolvedImg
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
  if (process.env.VERCEL) {
    return;
  }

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

if (!process.env.VERCEL) {
  void startServer();
}

export { app };
export default app;
