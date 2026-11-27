const express = require("express");
const nodemailer = require("nodemailer");
const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "1mb" }));

// Allow static Live Server origins (e.g., port 5500/5501) to talk to the local email server
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.use(express.static(__dirname));

function hasSmtpConfig() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveCardImage(imagePath) {
  if (!imagePath || typeof imagePath !== "string") return null;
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

function getEmailThemePalette(themeId) {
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

function buildCardEmailHtml({ senderName, receiverName, message, theme, hasAttachment, shareUrl }) {
  const palette = getEmailThemePalette(theme);
  const safeSender = escapeHtml(senderName);
  const safeReceiver = escapeHtml(receiverName);
  const safeMessage = escapeHtml(message).replace(/\n/g, "<br>");
  const safeShareUrl =
    typeof shareUrl === "string" && /^https?:\/\//i.test(shareUrl) ? escapeHtml(shareUrl) : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>A Christmas Card for ${safeReceiver}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:${palette.outerBg};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;">
    <tr>
      <td align="center" style="padding-bottom:16px;">
        <span style="display:inline-block;padding:6px 14px;border-radius:999px;background-color:rgba(255,255,255,0.1);color:#fde68a;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;font-weight:600;">
          Holiday Card Studio
        </span>
      </td>
    </tr>
    <tr>
      <td style="background-color:${palette.cardBg};border-radius:20px;border:2px solid ${palette.border};overflow:hidden;box-shadow:0 20px 40px rgba(0,0,0,0.35);">
        ${
          hasAttachment
            ? `<div style="width:100%;background-color:#ffffff;text-align:center;">
                 <img src="cid:card-artwork" alt="Christmas Card Artwork" style="display:block;width:100%;max-height:360px;object-fit:cover;border-bottom:2px solid ${palette.border};" />
               </div>`
            : ""
        }
        <div style="padding:32px 28px;text-align:center;">
          <p style="margin:0 0 8px 0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:${palette.accent};font-weight:700;">
            Season's Greetings
          </p>
          <h1 style="margin:0 0 18px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;color:${palette.heading};">
            Merry Christmas, ${safeReceiver}!
          </h1>
          <p style="margin:0 0 26px 0;font-size:16px;line-height:1.7;color:${palette.text};">
            ${safeMessage}
          </p>
          <div style="display:inline-block;padding-top:14px;border-top:1px solid ${palette.border};">
            <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:18px;color:${palette.accent};">
              With love, ${safeSender}
            </p>
          </div>
          ${
            safeShareUrl
              ? `<div style="margin-top:28px;">
                   <a href="${safeShareUrl}" target="_blank" rel="noopener noreferrer"
                      style="display:inline-block;padding:13px 26px;border-radius:999px;background-color:${palette.accent};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;letter-spacing:0.3px;">
                     Open Interactive Card
                   </a>
                 </div>`
              : ""
          }
        </div>
      </td>
    </tr>
    <tr>
      <td align="center" style="padding-top:16px;color:#cbd5e1;font-size:12px;">
        Sent with warmth from Christmas Card Generator
      </td>
    </tr>
  </table>
</body>
</html>`;
}

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    smtpConfigured: hasSmtpConfig(),
    mode: hasSmtpConfig() ? "smtp" : "ethereal"
  });
});

app.post("/api/send-card", async (req, res) => {
  try {
    const {
      toEmail,
      replyTo,
      subject,
      senderName,
      receiverName,
      message,
      theme,
      imagePath,
      shareUrl
    } = req.body || {};

    if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(toEmail).trim())) {
      return res.status(400).json({ ok: false, error: "Please enter a valid receiver email address." });
    }
    if (!senderName || !receiverName || !message) {
      return res.status(400).json({ ok: false, error: "Sender name, receiver name, and message are required." });
    }

    let transporter;
    let mode = "smtp";
    let fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER;

    if (hasSmtpConfig()) {
      const port = Number(process.env.SMTP_PORT) || 465;
      const secure =
        process.env.SMTP_SECURE !== undefined
          ? process.env.SMTP_SECURE === "true"
          : port === 465;

      transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS
        }
      });
    } else {
      mode = "ethereal";
      const testAccount = await nodemailer.createTestAccount();
      transporter = nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass
        }
      });
      fromAddress = `"${String(senderName).replace(/"/g, "")}" <${testAccount.user}>`;
    }

    const resolvedImg = resolveCardImage(imagePath);
    const attachments = resolvedImg
      ? [
          {
            filename: path.basename(resolvedImg),
            path: resolvedImg,
            cid: "card-artwork"
          }
        ]
      : [];

    const html = buildCardEmailHtml({
      senderName,
      receiverName,
      message,
      theme,
      hasAttachment: attachments.length > 0,
      shareUrl
    });

    const mailOptions = {
      from: fromAddress,
      to: String(toEmail).trim(),
      subject:
        (subject && String(subject).trim()) ||
        `Merry Christmas, ${String(receiverName).trim()}! A card from ${String(senderName).trim()}`,
      text: `Merry Christmas, ${receiverName}!\n\n${message}\n\nWith love,\n${senderName}${
        shareUrl ? `\n\nOpen your interactive card: ${shareUrl}` : ""
      }`,
      html,
      attachments
    };

    if (replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(replyTo).trim())) {
      mailOptions.replyTo = String(replyTo).trim();
    }

    const info = await transporter.sendMail(mailOptions);
    const previewUrl = mode === "ethereal" ? nodemailer.getTestMessageUrl(info) : null;

    res.json({
      ok: true,
      mode,
      messageId: info.messageId,
      previewUrl
    });
  } catch (error) {
    console.error("Failed to send card email:", error);
    res.status(500).json({
      ok: false,
      error: error?.message || "Failed to send email. Check your SMTP configuration."
    });
  }
});

app.listen(PORT, () => {
  console.log(`Christmas Card Generator running at http://localhost:${PORT}`);
  console.log(
    hasSmtpConfig()
      ? "Email delivery: Real SMTP configured."
      : "Email delivery: Ethereal preview mode (configure .env for real inbox delivery)."
  );
});
