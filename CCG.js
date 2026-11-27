import {
  cardDesigns,
  cardDesignMeta,
  cardThemes,
  messagePresets
} from "./card-designs.js";

const EMAILJS_STORAGE_KEY = "ccg_emailjs_config";

const state = {
  senderName: "",
  receiverName: "",
  message: "",
  cardType: "flip-card",
  theme: "classic",
  imageIndex: Math.floor(Math.random() * cardDesigns.length),
  hasGenerated: false
};

let activeApiBase = null; // "" for same-origin, "http://localhost:3000" if cross-origin, or null
let backendHealth = null;

/* ---------------- Utilities ---------------- */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(text) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 2800);
}

function encodeCardPayload(data) {
  const compact = {
    s: data.senderName,
    r: data.receiverName,
    m: data.message,
    f: data.cardType,
    t: data.theme,
    i: data.imageIndex
  };
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeCardPayload(token) {
  try {
    const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((token.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || !parsed.s || !parsed.r || !parsed.m) return null;
    const idx = Number(parsed.i);
    return {
      senderName: String(parsed.s).slice(0, 60),
      receiverName: String(parsed.r).slice(0, 60),
      message: String(parsed.m).slice(0, 400),
      cardType: parsed.f === "horizontal-card" ? "horizontal-card" : "flip-card",
      theme: cardThemes[parsed.t] ? parsed.t : "classic",
      imageIndex: Number.isInteger(idx) && idx >= 0 && idx < cardDesigns.length ? idx : 0
    };
  } catch {
    return null;
  }
}

function buildShareUrl(data) {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("card", encodeCardPayload(data));
  return url.toString();
}

function getCardImageSrc(index) {
  return cardDesigns[index] || cardDesigns[0];
}

/* ---------------- Card Rendering ---------------- */

function renderCardHtml(data) {
  const imgSrc = escapeHtml(getCardImageSrc(data.imageIndex));
  const meta = cardDesignMeta[data.imageIndex] || { title: "Christmas Card" };
  const safeTitle = escapeHtml(meta.title);
  const safeReceiver = escapeHtml(data.receiverName);
  const safeSender = escapeHtml(data.senderName);
  const safeMessage = escapeHtml(data.message).replace(/\n/g, "<br>");
  const themeClass = `theme-${data.theme || "classic"}`;

  if (data.cardType === "horizontal-card") {
    return `
      <article class="horizontal-card ${themeClass}">
        <div class="card-image2">
          <img src="${imgSrc}" alt="${safeTitle}" />
        </div>
        <div class="card-details2">
          <div>
            <p class="card-kicker">Season's Greetings</p>
            <h3 class="card-greeting">Merry Christmas, ${safeReceiver}!</h3>
            <p class="card-body-text">${safeMessage}</p>
          </div>
          <p class="card-signature">Love, ${safeSender}</p>
        </div>
      </article>
    `;
  }

  return `
    <div class="card-container" role="button" tabindex="0" aria-label="Interactive Christmas card. Click or press Enter to flip.">
      <div class="card-container-inner">
        <div class="front-card">
          <img src="${imgSrc}" alt="${safeTitle}" class="card-image" />
          <span class="front-hint">Hover or tap to read</span>
        </div>
        <div class="back-card ${themeClass}">
          <div class="back-card-frame">
            <div>
              <p class="card-kicker">Season's Greetings</p>
              <h3 class="card-greeting">Merry Christmas, ${safeReceiver}!</h3>
            </div>
            <p class="card-body-text">${safeMessage}</p>
            <p class="card-signature">Love, ${safeSender}</p>
          </div>
        </div>
      </div>
    </div>
  `;
}

function wireFlipInteraction(container) {
  const cardEl = container.querySelector(".card-container");
  if (!cardEl) return;
  const toggleFlip = () => cardEl.classList.toggle("is-flipped");
  cardEl.addEventListener("click", toggleFlip);
  cardEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleFlip();
    }
  });
}

function renderStageCard() {
  const stage = document.getElementById("card-stage");
  const toolbar = document.getElementById("stage-toolbar");
  const flipBtn = document.getElementById("flip-toggle-btn");
  if (!stage) return;

  stage.innerHTML = renderCardHtml(state);
  wireFlipInteraction(stage);

  if (toolbar) {
    toolbar.classList.remove("hidden");
  }
  if (flipBtn) {
    flipBtn.classList.toggle("hidden", state.cardType !== "flip-card");
  }
}

/* ---------------- Canvas PNG Export ---------------- */

function wrapCanvasText(ctx, text, maxWidth) {
  const paragraphs = String(text).split(/\r?\n/);
  const lines = [];
  paragraphs.forEach((para) => {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      return;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const testLine = `${current} ${words[i]}`;
      if (ctx.measureText(testLine).width <= maxWidth) {
        current = testLine;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  });
  return lines;
}

async function downloadCardPng(data) {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 600;
    const ctx = canvas.getContext("2d");

    const palettes = {
      classic: { bg: "#fffdf9", border: "#b91c1c", heading: "#7f1d1d", text: "#292524", accent: "#b91c1c" },
      emerald: { bg: "#113529", border: "#d4a353", heading: "#fef3c7", text: "#ecfdf5", accent: "#f3c97a" },
      frost: { bg: "#eff6ff", border: "#1d4ed8", heading: "#1e3a8a", text: "#1e293b", accent: "#1d4ed8" }
    };
    const pal = palettes[data.theme] || palettes.classic;

    // Background card
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Load artwork
    const img = new Image();
    img.src = getCardImageSrc(data.imageIndex);
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
    });

    // Draw left artwork pane (cover crop)
    const artW = 410;
    const artH = 600;
    const scale = Math.max(artW / img.width, artH / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const dx = (artW - drawW) / 2;
    const dy = (artH - drawH) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, artW, artH);
    ctx.clip();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, artW, artH);
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();

    // Inner border on right pane
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 3;
    ctx.strokeRect(artW + 24, 24, canvas.width - artW - 48, canvas.height - 48);

    // Text layout
    const textX = artW + 58;
    const maxTextWidth = canvas.width - textX - 58;

    ctx.fillStyle = pal.accent;
    ctx.font = "700 15px 'Plus Jakarta Sans', sans-serif";
    ctx.fillText("SEASON'S GREETINGS", textX, 88);

    ctx.fillStyle = pal.heading;
    ctx.font = "700 34px 'Playfair Display', Georgia, serif";
    const headingLines = wrapCanvasText(ctx, `Merry Christmas, ${data.receiverName}!`, maxTextWidth);
    let y = 138;
    headingLines.slice(0, 2).forEach((line) => {
      ctx.fillText(line, textX, y);
      y += 42;
    });

    y += 14;
    ctx.fillStyle = pal.text;
    ctx.font = "400 22px 'Plus Jakarta Sans', sans-serif";
    const msgLines = wrapCanvasText(ctx, data.message, maxTextWidth);
    msgLines.slice(0, 8).forEach((line) => {
      ctx.fillText(line, textX, y);
      y += 32;
    });

    ctx.fillStyle = pal.accent;
    ctx.font = "italic 34px 'Playfair Display', Georgia, serif";
    ctx.fillText(`Love, ${data.senderName}`, textX, canvas.height - 72);

    const link = document.createElement("a");
    const safeName = (data.receiverName || "friend").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    link.download = `christmas-card-${safeName}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("Card image downloaded!");
  } catch (err) {
    console.error("PNG export failed:", err);
    showToast("Could not export PNG — try sharing the card link instead.");
  }
}

/* ---------------- Wizard & Controls ---------------- */

function setStep(stepNumber) {
  [1, 2, 3].forEach((n) => {
    const panel = document.getElementById(`step-${n}`);
    const pill = document.querySelector(`.step-pill[data-step="${n}"]`);
    if (panel) panel.classList.toggle("hidden", n !== stepNumber);
    if (pill) pill.classList.toggle("is-active", n === stepNumber);
  });
}

function validateStep1() {
  const senderEl = document.getElementById("sender-name");
  const receiverEl = document.getElementById("receiver-name");
  const messageEl = document.getElementById("card-message");

  state.senderName = senderEl.value.trim();
  state.receiverName = receiverEl.value.trim();
  state.message = messageEl.value.trim();

  if (!state.senderName || !state.receiverName) {
    showToast("Please add both your name and the receiver's name.");
    (!state.senderName ? senderEl : receiverEl).focus();
    return false;
  }
  if (!state.message) {
    showToast("Please write a Christmas message for your card.");
    messageEl.focus();
    return false;
  }
  return true;
}

function populatePresets() {
  const container = document.getElementById("preset-chips");
  const messageEl = document.getElementById("card-message");
  const charCount = document.getElementById("char-count");
  if (!container || !messageEl) return;

  container.innerHTML = "";
  messagePresets.forEach((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-chip";
    btn.textContent = preset.label;
    btn.addEventListener("click", () => {
      messageEl.value = preset.text;
      state.message = preset.text;
      if (charCount) charCount.textContent = `${preset.text.length} / 260`;
      if (state.hasGenerated) renderStageCard();
    });
    container.appendChild(btn);
  });
}

function populateThemes() {
  const container = document.getElementById("theme-picker");
  if (!container) return;

  container.innerHTML = "";
  Object.values(cardThemes).forEach((theme) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `theme-pill${state.theme === theme.id ? " is-selected" : ""}`;
    btn.dataset.theme = theme.id;
    btn.innerHTML = `<span class="theme-swatch" style="background:${theme.swatch}"></span><span>${escapeHtml(theme.label)}</span>`;
    btn.addEventListener("click", () => {
      state.theme = theme.id;
      container.querySelectorAll(".theme-pill").forEach((el) => {
        el.classList.toggle("is-selected", el.dataset.theme === theme.id);
      });
      if (state.hasGenerated) renderStageCard();
    });
    container.appendChild(btn);
  });
}

function populateArtworkGrid() {
  const grid = document.getElementById("artwork-grid");
  if (!grid) return;

  grid.innerHTML = "";
  cardDesignMeta.forEach((item, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `art-thumb${state.imageIndex === idx ? " is-selected" : ""}`;
    btn.title = item.title;
    btn.dataset.index = String(idx);
    btn.innerHTML = `<img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.title)}" />`;
    btn.addEventListener("click", () => {
      selectArtwork(idx);
    });
    grid.appendChild(btn);
  });
}

function selectArtwork(idx) {
  state.imageIndex = idx;
  document.querySelectorAll(".art-thumb").forEach((el) => {
    el.classList.toggle("is-selected", Number(el.dataset.index) === idx);
  });
  if (state.hasGenerated) renderStageCard();
}

function shuffleArtwork() {
  let next = Math.floor(Math.random() * cardDesigns.length);
  if (cardDesigns.length > 1 && next === state.imageIndex) {
    next = (next + 1) % cardDesigns.length;
  }
  selectArtwork(next);
}

function updateReadySummary() {
  const summary = document.getElementById("ready-summary");
  if (!summary) return;
  const formatName = state.cardType === "horizontal-card" ? "Horizontal Postcard" : "3D Flip Card";
  const artTitle = cardDesignMeta[state.imageIndex]?.title || "Holiday Artwork";
  summary.textContent = `${formatName} for ${state.receiverName} • ${artTitle}`;
}

function generateCard() {
  if (!validateStep1()) {
    setStep(1);
    return;
  }
  state.hasGenerated = true;
  renderStageCard();
  updateReadySummary();
  setStep(3);

  if (window.innerWidth <= 960) {
    document.querySelector(".stage-wrapper")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

/* ---------------- Email Detection & Sending ---------------- */

function loadEmailJsConfig() {
  try {
    const raw = localStorage.getItem(EMAILJS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function detectEmailBackend() {
  const candidates = [""];
  if (window.location.origin !== "http://localhost:3000" && window.location.protocol !== "file:") {
    candidates.push("http://localhost:3000");
  }

  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/api/health`, { method: "GET" });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          activeApiBase = base;
          backendHealth = data;
          return;
        }
      }
    } catch {
      // Try next candidate
    }
  }
  activeApiBase = null;
  backendHealth = null;
}

function updateDeliveryBanner() {
  const banner = document.getElementById("delivery-status-banner");
  const drawer = document.getElementById("emailjs-drawer");
  if (!banner) return;

  const emailJs = loadEmailJsConfig();
  banner.classList.remove("is-ready", "is-info");

  if (backendHealth) {
    if (backendHealth.smtpConfigured) {
      banner.classList.add("is-ready");
      banner.textContent = "Direct Email Server Ready — sends straight to the receiver's inbox.";
    } else {
      banner.classList.add("is-info");
      banner.textContent =
        "Local Email Server Ready (Test Preview Mode) — generates a real deliverable email preview link. Add SMTP details in .env for live inbox delivery.";
    }
    if (drawer) drawer.open = false;
  } else if (emailJs && emailJs.serviceId && emailJs.templateId && emailJs.publicKey) {
    banner.classList.add("is-ready");
    banner.textContent = "EmailJS browser delivery is configured and ready to send.";
  } else {
    banner.textContent =
      "Static mode detected. Start the Node server (npm start) for direct email delivery, configure EmailJS below, or use 'Open in Mail App'.";
  }
}

async function openEmailModal() {
  if (!state.hasGenerated && !validateStep1()) return;
  if (!state.hasGenerated) generateCard();

  const modal = document.getElementById("email-modal");
  const subjectInput = document.getElementById("email-subject");
  const feedback = document.getElementById("email-feedback");

  if (subjectInput) {
    subjectInput.value = `Merry Christmas, ${state.receiverName}! A card from ${state.senderName}`;
  }
  if (feedback) {
    feedback.className = "email-feedback hidden";
    feedback.innerHTML = "";
  }

  const saved = loadEmailJsConfig();
  if (saved) {
    document.getElementById("emailjs-service").value = saved.serviceId || "";
    document.getElementById("emailjs-template").value = saved.templateId || "";
    document.getElementById("emailjs-public-key").value = saved.publicKey || "";
  }

  modal.classList.remove("hidden");
  await detectEmailBackend();
  updateDeliveryBanner();
  document.getElementById("email-to")?.focus();
}

function closeEmailModal() {
  document.getElementById("email-modal")?.classList.add("hidden");
}

function openMailAppFallback() {
  const toEmail = document.getElementById("email-to").value.trim();
  const subject =
    document.getElementById("email-subject").value.trim() ||
    `Merry Christmas, ${state.receiverName}!`;
  const shareUrl = buildShareUrl(state);
  const body = [
    `Merry Christmas, ${state.receiverName}!`,
    "",
    state.message,
    "",
    `With love,\n${state.senderName}`,
    "",
    `Open your interactive Christmas card here:\n${shareUrl}`
  ].join("\n");

  const mailtoUrl = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  window.location.href = mailtoUrl;
}

async function sendViaEmailJs(config, payload) {
  const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: config.serviceId,
      template_id: config.templateId,
      user_id: config.publicKey,
      template_params: {
        to_email: payload.toEmail,
        reply_to: payload.replyTo || "",
        subject: payload.subject,
        from_name: payload.senderName,
        to_name: payload.receiverName,
        message: payload.message,
        card_url: payload.shareUrl
      }
    })
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || "EmailJS rejected the request.");
  }
}

async function handleSendEmailSubmit(event) {
  event.preventDefault();
  const toEmail = document.getElementById("email-to").value.trim();
  const replyTo = document.getElementById("email-reply-to").value.trim();
  const subject = document.getElementById("email-subject").value.trim();
  const feedback = document.getElementById("email-feedback");
  const submitBtn = document.getElementById("send-email-submit");

  if (!toEmail) {
    showToast("Please enter the receiver's email address.");
    return;
  }

  const shareUrl = buildShareUrl(state);
  const payload = {
    toEmail,
    replyTo,
    subject,
    senderName: state.senderName,
    receiverName: state.receiverName,
    message: state.message,
    cardType: state.cardType,
    theme: state.theme,
    imagePath: getCardImageSrc(state.imageIndex),
    shareUrl
  };

  submitBtn.disabled = true;
  const originalBtnHtml = submitBtn.innerHTML;
  submitBtn.textContent = "Sending...";
  feedback.className = "email-feedback hidden";

  try {
    if (activeApiBase !== null) {
      const res = await fetch(`${activeApiBase}/api/send-card`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await res.json();
      if (!res.ok || !result.ok) {
        throw new Error(result.error || "Email server error.");
      }

      feedback.className = "email-feedback is-success";
      if (result.previewUrl) {
        feedback.innerHTML = `
          <strong>Test email delivered!</strong> Sent to Ethereal preview inbox for <code>${escapeHtml(toEmail)}</code>.<br>
          <a href="${escapeHtml(result.previewUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;font-weight:700;">
            View Delivered Email Preview &rarr;
          </a>
        `;
      } else {
        feedback.innerHTML = `<strong>Card sent!</strong> Your Christmas card was emailed to <code>${escapeHtml(toEmail)}</code>.`;
      }
      showToast("Card emailed!");
      return;
    }

    const emailJs = loadEmailJsConfig();
    if (emailJs && emailJs.serviceId && emailJs.templateId && emailJs.publicKey) {
      await sendViaEmailJs(emailJs, payload);
      feedback.className = "email-feedback is-success";
      feedback.innerHTML = `<strong>Card sent via EmailJS!</strong> Delivered to <code>${escapeHtml(toEmail)}</code>.`;
      showToast("Card emailed!");
      return;
    }

    // No server and no EmailJS -> guide and trigger mailto
    feedback.className = "email-feedback is-error";
    feedback.innerHTML =
      "No active email server or EmailJS keys detected. Opening your mail app or configure EmailJS above / run <code>npm start</code>.";
    openMailAppFallback();
  } catch (err) {
    feedback.className = "email-feedback is-error";
    feedback.textContent = err?.message || "Failed to send email.";
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalBtnHtml;
  }
}

/* ---------------- Receiver Mode ---------------- */

function initReceiverModeIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("card");
  if (!token) return false;

  const decoded = decodeCardPayload(token);
  if (!decoded) return false;

  const studio = document.getElementById("studio");
  const receiverView = document.getElementById("receiver-view");
  const envelope = document.getElementById("receiver-envelope");
  const revealed = document.getElementById("receiver-revealed");
  const stage = document.getElementById("receiver-card-stage");
  const flipBtn = document.getElementById("receiver-flip-btn");

  studio?.classList.add("hidden");
  receiverView?.classList.remove("hidden");

  document.getElementById("envelope-receiver-name").textContent = decoded.receiverName;
  document.getElementById("envelope-sender-name").textContent = decoded.senderName;

  document.getElementById("open-envelope-btn")?.addEventListener("click", () => {
    envelope?.classList.add("hidden");
    revealed?.classList.remove("hidden");
    stage.innerHTML = renderCardHtml(decoded);
    wireFlipInteraction(stage);

    if (decoded.cardType === "flip-card") {
      flipBtn?.classList.remove("hidden");
      flipBtn?.addEventListener("click", () => {
        stage.querySelector(".card-container")?.classList.toggle("is-flipped");
      });
    }
  });

  document.getElementById("receiver-download-btn")?.addEventListener("click", () => {
    downloadCardPng(decoded);
  });

  document.getElementById("create-own-card-btn")?.addEventListener("click", () => {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.search = "";
    window.history.replaceState({}, "", cleanUrl.toString());
    receiverView?.classList.add("hidden");
    studio?.classList.remove("hidden");
    studio?.scrollIntoView({ behavior: "smooth" });
  });

  receiverView?.scrollIntoView({ behavior: "smooth" });
  return true;
}

/* ---------------- Subtle Snowfall ---------------- */

function initSnowfall() {
  const canvas = document.getElementById("snow-canvas");
  if (!canvas) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const ctx = canvas.getContext("2d");
  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  const flakeCount = Math.min(45, Math.floor(width / 28));
  const flakes = Array.from({ length: flakeCount }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    r: 1.2 + Math.random() * 2.6,
    speedY: 0.4 + Math.random() * 0.9,
    drift: (Math.random() - 0.5) * 0.4,
    alpha: 0.25 + Math.random() * 0.45
  }));

  window.addEventListener("resize", () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  });

  function tick() {
    ctx.clearRect(0, 0, width, height);
    flakes.forEach((f) => {
      f.y += f.speedY;
      f.x += f.drift;
      if (f.y > height + 6) {
        f.y = -6;
        f.x = Math.random() * width;
      }
      if (f.x > width + 6) f.x = -6;
      if (f.x < -6) f.x = width + 6;

      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
      ctx.fill();
    });
    requestAnimationFrame(tick);
  }
  tick();
}

/* ---------------- Reset ---------------- */

function resetAll() {
  state.senderName = "";
  state.receiverName = "";
  state.message = "";
  state.cardType = "flip-card";
  state.theme = "classic";
  state.hasGenerated = false;

  document.getElementById("sender-name").value = "";
  document.getElementById("receiver-name").value = "";
  document.getElementById("card-message").value = "";
  document.getElementById("char-count").textContent = "0 / 260";

  document.querySelectorAll(".format-option").forEach((el) => {
    el.classList.toggle("is-selected", el.dataset.format === "flip-card");
  });
  populateThemes();
  shuffleArtwork();

  const stage = document.getElementById("card-stage");
  stage.innerHTML = `
    <div class="stage-empty">
      <div class="stage-empty-icon" aria-hidden="true">
        <svg class="icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 12v10H4V12" />
          <path d="M2 7h20v5H2z" />
          <path d="M12 22V7" />
          <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
          <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
        </svg>
      </div>
      <p class="indicator">Your generated Christmas card will appear here.</p>
      <span class="indicator-sub">Fill in your names and message to begin.</span>
    </div>
  `;
  document.getElementById("stage-toolbar")?.classList.add("hidden");
  setStep(1);
  document.getElementById("studio")?.scrollIntoView({ behavior: "smooth" });
  showToast("Ready for a brand new card!");
}

/* ---------------- Boot ---------------- */

function init() {
  populatePresets();
  populateThemes();
  populateArtworkGrid();
  initSnowfall();
  detectEmailBackend();

  const senderEl = document.getElementById("sender-name");
  const receiverEl = document.getElementById("receiver-name");
  const messageEl = document.getElementById("card-message");
  const charCount = document.getElementById("char-count");

  messageEl?.addEventListener("input", () => {
    charCount.textContent = `${messageEl.value.length} / 260`;
    state.message = messageEl.value;
    if (state.hasGenerated) renderStageCard();
  });

  [senderEl, receiverEl].forEach((el) => {
    el?.addEventListener("input", () => {
      state.senderName = senderEl.value;
      state.receiverName = receiverEl.value;
      if (state.hasGenerated) {
        renderStageCard();
        updateReadySummary();
      }
    });
  });

  // Stepper pills
  document.querySelectorAll(".step-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      const target = Number(pill.dataset.step);
      if (target >= 2 && !validateStep1()) return;
      if (target === 3 && !state.hasGenerated) {
        generateCard();
        return;
      }
      setStep(target);
    });
  });

  document.getElementById("to-step-2")?.addEventListener("click", () => {
    if (validateStep1()) setStep(2);
  });

  document.getElementById("back-to-1")?.addEventListener("click", () => setStep(1));
  document.getElementById("back-to-2")?.addEventListener("click", () => setStep(2));
  document.getElementById("generate-card-btn")?.addEventListener("click", generateCard);

  // Format selector
  document.querySelectorAll(".format-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.cardType = btn.dataset.format;
      document.querySelectorAll(".format-option").forEach((el) => {
        el.classList.toggle("is-selected", el === btn);
      });
      if (state.hasGenerated) {
        renderStageCard();
        updateReadySummary();
      }
    });
  });

  document.getElementById("shuffle-art-btn")?.addEventListener("click", shuffleArtwork);
  document.getElementById("stage-shuffle-btn")?.addEventListener("click", () => {
    shuffleArtwork();
    updateReadySummary();
  });

  document.getElementById("flip-toggle-btn")?.addEventListener("click", () => {
    document.querySelector("#card-stage .card-container")?.classList.toggle("is-flipped");
  });

  document.getElementById("download-card-btn")?.addEventListener("click", () => {
    downloadCardPng(state);
  });

  document.getElementById("copy-link-btn")?.addEventListener("click", async () => {
    const shareUrl = buildShareUrl(state);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("Card link copied to clipboard!");
    } catch {
      window.prompt("Copy your card link:", shareUrl);
    }
  });

  // Email modal wiring
  document.getElementById("open-email-modal-btn")?.addEventListener("click", openEmailModal);
  document.getElementById("stage-email-btn")?.addEventListener("click", openEmailModal);
  document.getElementById("close-email-modal")?.addEventListener("click", closeEmailModal);
  document.getElementById("email-modal")?.addEventListener("click", (event) => {
    if (event.target.id === "email-modal") closeEmailModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeEmailModal();
  });

  document.getElementById("save-emailjs-btn")?.addEventListener("click", () => {
    const serviceId = document.getElementById("emailjs-service").value.trim();
    const templateId = document.getElementById("emailjs-template").value.trim();
    const publicKey = document.getElementById("emailjs-public-key").value.trim();
    localStorage.setItem(EMAILJS_STORAGE_KEY, JSON.stringify({ serviceId, templateId, publicKey }));
    updateDeliveryBanner();
    showToast("EmailJS configuration saved!");
  });

  document.getElementById("mailto-fallback-btn")?.addEventListener("click", openMailAppFallback);
  document.getElementById("send-email-form")?.addEventListener("submit", handleSendEmailSubmit);

  document.getElementById("reset-wizard-btn")?.addEventListener("click", resetAll);
  document.getElementById("reset-all-btn")?.addEventListener("click", resetAll);

  initReceiverModeIfPresent();
}

init();
