import type { User } from "firebase/auth";
import {
  cardDesigns,
  cardDesignMeta,
  cardThemes,
  messagePresets,
  type ThemeId
} from "./card-designs";
import {
  getAuthServiceState,
  getFirebaseIdToken,
  signInWithGoogle,
  signOutUser,
  subscribeToAuthState
} from "./src/auth";
import { generateCardMessage } from "./src/gemini-client";

type CardType = "flip-card" | "horizontal-card";
interface CardState { senderName: string; receiverName: string; message: string; cardType: CardType; theme: ThemeId; imageIndex: number; hasGenerated: boolean; }
interface ApiResult { ok?: boolean; error?: string; mode?: string; replyToEmail?: string; messageId?: string; previewUrl?: string | false | null; }
interface HealthStatus { ok: boolean; deliveryMode?: "resend" | "smtp" | "ethereal"; }
interface DecodedCard extends Omit<CardState, "hasGenerated"> {}
interface PendingSendRequest {
  toEmail: string;
  replyTo: string;
  subject: string;
  senderName: string;
  receiverName: string;
  message: string;
  cardType: CardType;
  theme: ThemeId;
  imagePath: string;
  shareUrl: string;
}
type Toast = ((text: string) => void) & { timer?: ReturnType<typeof setTimeout> };

function requiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required element: ${id}`);
  return element as T;
}
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null; }
function isThemeId(value: unknown): value is ThemeId { return value === "classic" || value === "emerald" || value === "frost"; }

const state: CardState = {
  senderName: "",
  receiverName: "",
  message: "",
  cardType: "flip-card",
  theme: "classic",
  imageIndex: Math.floor(Math.random() * cardDesigns.length),
  hasGenerated: false
};

let currentUser: User | null = null;
let isCheckingAuth = true;
let isReceiverMode = false;
let pendingSendRequest: PendingSendRequest | null = null;
let deliveryMode: "resend" | "smtp" | "ethereal" = "ethereal";

/* ---------------- Utilities ---------------- */

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const showToast: Toast = (text: string): void => {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 2800);
};

function encodeCardPayload(data: CardState): string {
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

function decodeCardPayload(token: string): DecodedCard | null {
  try {
    const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((token.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isRecord(parsed) || typeof parsed.s !== "string" || typeof parsed.r !== "string" || typeof parsed.m !== "string") return null;
    const idx = Number(parsed.i);
    const parsedTheme = parsed.t;
    return {
      senderName: String(parsed.s).slice(0, 60),
      receiverName: String(parsed.r).slice(0, 60),
      message: String(parsed.m).slice(0, 400),
      cardType: parsed.f === "horizontal-card" ? "horizontal-card" : "flip-card",
      theme: isThemeId(parsedTheme) ? parsedTheme : "classic",
      imageIndex: Number.isInteger(idx) && idx >= 0 && idx < cardDesigns.length ? idx : 0
    };
  } catch {
    return null;
  }
}

function buildShareUrl(data: CardState): string {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("card", encodeCardPayload(data));
  return url.toString();
}

function getCardImageSrc(index: number): string {
  return cardDesigns[index] ?? cardDesigns[0] ?? "";
}

/* ---------------- Card Rendering ---------------- */

function renderCardHtml(data: CardState | DecodedCard): string {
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

function wireFlipInteraction(container: HTMLElement): void {
  const cardEl = container.querySelector<HTMLElement>(".card-container");
  if (!cardEl) return;
  const toggleFlip = () => cardEl.classList.toggle("is-flipped");
  cardEl.addEventListener("click", toggleFlip);
  cardEl.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleFlip();
    }
  });
}

function renderStageCard() {
  const stage = requiredElement<HTMLElement>("card-stage");
  const toolbar = requiredElement<HTMLElement>("stage-toolbar");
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

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = String(text).split(/\r?\n/);
  const lines: string[] = [];
  paragraphs.forEach((para) => {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      return;
    }
    let current = words[0] ?? "";
    for (let i = 1; i < words.length; i += 1) {
      const testLine = `${current} ${words[i]}`;
      if (ctx.measureText(testLine).width <= maxWidth) {
        current = testLine;
      } else {
        lines.push(current);
        current = words[i] ?? "";
      }
    }
    lines.push(current);
  });
  return lines;
}

async function downloadCardPng(data: CardState | DecodedCard): Promise<void> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 600;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context is unavailable.");

    const palettes: Record<ThemeId, { bg: string; border: string; heading: string; text: string; accent: string }> = {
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

function setStep(stepNumber: number): void {
  [1, 2, 3].forEach((n) => {
    const panel = document.getElementById(`step-${n}`);
    const pill = document.querySelector(`.step-pill[data-step="${n}"]`);
    if (panel) panel.classList.toggle("hidden", n !== stepNumber);
    if (pill) pill.classList.toggle("is-active", n === stepNumber);
  });
}

function validateStep1(): boolean {
  const senderEl = requiredElement<HTMLInputElement>("sender-name");
  const receiverEl = requiredElement<HTMLInputElement>("receiver-name");
  const messageEl = requiredElement<HTMLTextAreaElement>("card-message");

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
  const messageEl = requiredElement<HTMLTextAreaElement>("card-message");
  const charCount = requiredElement<HTMLElement>("char-count");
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
      container.querySelectorAll<HTMLElement>(".theme-pill").forEach((el) => {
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

function selectArtwork(idx: number): void {
  state.imageIndex = idx;
  document.querySelectorAll<HTMLElement>(".art-thumb").forEach((el) => {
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

function makeFallbackAvatar(nameOrEmail: string): string {
  const initial = (nameOrEmail.trim()[0] || "G").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="100%" height="100%" rx="32" fill="#991b1b"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#fffaf4" font-family="sans-serif" font-size="28" font-weight="700">${escapeHtml(initial)}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function setAuthStatus(text: string, statusState: "loading" | "ready" | "error" = "ready"): void {
  const status = document.getElementById("auth-status");
  if (!status) return;
  status.textContent = text;
  status.dataset.state = statusState;
}

function setGateFeedback(message: string | null): void {
  const feedback = document.getElementById("auth-gate-feedback");
  if (!feedback) return;
  if (!message) {
    feedback.classList.add("hidden");
    feedback.textContent = "";
    return;
  }
  feedback.textContent = message;
  feedback.classList.remove("hidden");
}

function renderAuthView(): void {
  const studioRoot = document.getElementById("studio-root");
  const authLoading = document.getElementById("auth-loading");
  const authGate = document.getElementById("auth-gate");
  const studio = document.getElementById("studio");
  const heroCtaLink = document.getElementById("hero-cta-link");
  const heroUserPill = document.getElementById("hero-user-pill");
  const heroSignInBtn = document.getElementById("auth-button");

  if (studioRoot) {
    studioRoot.classList.toggle("hidden", isReceiverMode);
  }
  if (!isReceiverMode) {
    authLoading?.classList.toggle("hidden", !isCheckingAuth);
    authGate?.classList.toggle("hidden", isCheckingAuth || currentUser !== null);
    studio?.classList.toggle("hidden", isCheckingAuth || currentUser === null);
  }

  if (heroCtaLink instanceof HTMLAnchorElement) {
    heroCtaLink.href = currentUser ? "#studio" : "#auth-gate";
  }

  if (currentUser) {
    const displayName = currentUser.displayName || currentUser.email || "Google User";
    const email = currentUser.email || "";
    const avatarUrl = currentUser.photoURL || makeFallbackAvatar(displayName);

    heroUserPill?.classList.remove("hidden");
    heroSignInBtn?.classList.add("hidden");

    const heroAvatar = document.getElementById("hero-user-avatar");
    const heroName = document.getElementById("hero-user-name");
    const heroEmail = document.getElementById("hero-user-email");
    if (heroAvatar instanceof HTMLImageElement) {
      heroAvatar.src = avatarUrl;
      heroAvatar.alt = `${displayName} profile picture`;
    }
    if (heroName) heroName.textContent = displayName;
    if (heroEmail) heroEmail.textContent = email;

    const studioAvatar = document.getElementById("studio-user-avatar");
    const studioName = document.getElementById("studio-user-name");
    const studioEmail = document.getElementById("studio-user-email");
    if (studioAvatar instanceof HTMLImageElement) {
      studioAvatar.src = avatarUrl;
      studioAvatar.alt = `${displayName} profile picture`;
    }
    if (studioName) studioName.textContent = displayName;
    if (studioEmail) studioEmail.textContent = email;

    const modalAvatar = document.getElementById("modal-sender-avatar");
    const modalEmail = document.getElementById("modal-sender-email");
    if (modalAvatar instanceof HTMLImageElement) {
      modalAvatar.src = avatarUrl;
      modalAvatar.alt = `${displayName} profile picture`;
    }
    if (modalEmail) modalEmail.textContent = email || displayName;

    const senderEl = document.getElementById("sender-name");
    if (senderEl instanceof HTMLInputElement && !senderEl.value.trim() && currentUser.displayName) {
      senderEl.value = currentUser.displayName.slice(0, 40);
      state.senderName = senderEl.value;
    }

    setAuthStatus(`Signed in as ${email || displayName}`, "ready");
    setGateFeedback(null);
    updateDeliveryBanner();
  } else {
    heroUserPill?.classList.add("hidden");
    if (isCheckingAuth) {
      heroSignInBtn?.classList.add("hidden");
      setAuthStatus("Checking sign-in status…", "loading");
    } else {
      heroSignInBtn?.classList.remove("hidden");
      setAuthStatus("Sign in with Google to create & send cards.", "ready");
    }
  }
}

async function handleGoogleSignInClick(): Promise<void> {
  const heroBtn = document.getElementById("auth-button");
  const gateBtn = document.getElementById("gate-signin-btn");
  [heroBtn, gateBtn].forEach((btn) => {
    if (btn instanceof HTMLButtonElement) {
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
    }
  });
  setAuthStatus("Opening Google sign-in…", "loading");
  setGateFeedback(null);

  const result = await signInWithGoogle();

  [heroBtn, gateBtn].forEach((btn) => {
    if (btn instanceof HTMLButtonElement) {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
    }
  });

  if (result.error) {
    setAuthStatus(result.error, result.cancelled ? "ready" : "error");
    setGateFeedback(result.error);
    return;
  }

  if (result.user) {
    showToast(`Signed in as ${result.user.displayName || result.user.email}`);
  }
}

async function handleSignOutClick(): Promise<void> {
  const result = await signOutUser();
  if (result.error) {
    showToast(result.error);
    return;
  }
  closeEmailModal();
  showToast("Signed out.");
}

function initAuthControls(): void {
  const heroSignInBtn = document.getElementById("auth-button");
  const gateSignInBtn = document.getElementById("gate-signin-btn");
  const heroSignOutBtn = document.getElementById("hero-signout-btn");
  const studioSignOutBtn = document.getElementById("studio-signout-btn");

  const serviceState = getAuthServiceState();
  if (!serviceState.configured) {
    isCheckingAuth = false;
    renderAuthView();
    if (heroSignInBtn instanceof HTMLButtonElement) heroSignInBtn.disabled = true;
    if (gateSignInBtn instanceof HTMLButtonElement) gateSignInBtn.disabled = true;
    setAuthStatus(serviceState.error || "Google sign-in is not configured.", "error");
    setGateFeedback(serviceState.error || "Google sign-in is not configured.");
    return;
  }

  renderAuthView();

  const subscription = subscribeToAuthState((user) => {
    currentUser = user;
    isCheckingAuth = false;
    renderAuthView();
  });

  if (!subscription.configured) {
    isCheckingAuth = false;
    renderAuthView();
    setAuthStatus(subscription.error || "Google sign-in is unavailable.", "error");
    setGateFeedback(subscription.error || "Google sign-in is unavailable.");
    return;
  }

  heroSignInBtn?.addEventListener("click", () => {
    void handleGoogleSignInClick();
  });
  gateSignInBtn?.addEventListener("click", () => {
    void handleGoogleSignInClick();
  });
  heroSignOutBtn?.addEventListener("click", () => {
    void handleSignOutClick();
  });
  studioSignOutBtn?.addEventListener("click", () => {
    void handleSignOutClick();
  });
}

async function generateMessageWithAi(): Promise<void> {
  const senderEl = requiredElement<HTMLInputElement>("sender-name");
  const receiverEl = requiredElement<HTMLInputElement>("receiver-name");
  const messageEl = requiredElement<HTMLTextAreaElement>("card-message");
  const charCount = requiredElement<HTMLElement>("char-count");
  const button = document.getElementById("ai-generate-btn");
  const feedback = document.getElementById("ai-feedback");
  if (!(button instanceof HTMLButtonElement) || !feedback) return;

  const senderName = senderEl.value.trim();
  const receiverName = receiverEl.value.trim();
  const context = messageEl.value.trim();
  state.senderName = senderName;
  state.receiverName = receiverName;
  state.message = context;
  if (!senderName || !receiverName || !context) {
    feedback.textContent = "Add your name, the receiver’s name, and a little message context first.";
    feedback.className = "ai-feedback is-error";
    if (!senderName) senderEl.focus();
    else if (!receiverName) receiverEl.focus();
    else messageEl.focus();
    return;
  }

  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.textContent = "Generating…";
  feedback.textContent = "Creating a message…";
  feedback.className = "ai-feedback is-loading";
  try {
    const message = await generateCardMessage({ senderName, receiverName, occasion: "Christmas", tone: "warm and heartfelt", details: context });
    messageEl.value = message;
    state.message = message;
    charCount.textContent = `${message.length} / 260`;
    if (state.hasGenerated) renderStageCard();
    feedback.textContent = "Message generated. You can edit it before creating your card.";
    feedback.className = "ai-feedback is-success";
  } catch (error: unknown) {
    feedback.textContent = `${error instanceof Error ? error.message : "Could not generate a message."} Try again when you’re ready.`;
    feedback.className = "ai-feedback is-error";
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.textContent = "Generate with AI";
  }
}

function generateCard(): void {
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

/* ---------------- Email Delivery ---------------- */

async function refreshDeliveryStatus(): Promise<void> {
  try {
    const res = await fetch("/api/health");
    if (res.ok) {
      const data = (await res.json()) as HealthStatus;
      if (data.deliveryMode === "resend" || data.deliveryMode === "smtp" || data.deliveryMode === "ethereal") {
        deliveryMode = data.deliveryMode;
      }
    }
  } catch {
    // Keep existing deliveryMode
  }
  updateDeliveryBanner();
}

function updateDeliveryBanner(): void {
  const banner = document.getElementById("delivery-status-banner");
  const submitBtn = document.getElementById("send-email-submit");
  if (!banner) return;

  banner.classList.remove("is-ready", "is-info");
  const email = currentUser?.email || "your Google email";

  if (!currentUser) {
    banner.textContent = "Please sign in with Google to send cards.";
    if (submitBtn instanceof HTMLButtonElement) submitBtn.disabled = true;
    return;
  }

  if (submitBtn instanceof HTMLButtonElement) submitBtn.disabled = false;

  if (deliveryMode === "resend" || deliveryMode === "smtp") {
    banner.classList.add("is-ready");
    banner.textContent = `Direct Email Delivery Ready — sends with Reply-To set to ${email}.`;
  } else {
    banner.classList.add("is-info");
    banner.textContent = `Preview Delivery Mode Ready — generates a real email preview link with Reply-To set to ${email}. Add RESEND_API_KEY or SMTP secrets for live inbox delivery.`;
  }
}

function hideSendConfirmation(): void {
  pendingSendRequest = null;
  document.getElementById("send-confirm-box")?.classList.add("hidden");
  document.getElementById("send-email-submit")?.classList.remove("hidden");
}

function openEmailModal(): void {
  if (!currentUser) {
    showToast("Please sign in with your Google account first.");
    return;
  }
  if (!state.hasGenerated && !validateStep1()) return;
  if (!state.hasGenerated) generateCard();

  const modal = requiredElement<HTMLElement>("email-modal");
  const subjectInput = requiredElement<HTMLInputElement>("email-subject");
  const replyToInput = requiredElement<HTMLInputElement>("email-reply-to");
  const feedback = requiredElement<HTMLElement>("email-feedback");

  subjectInput.value = `Merry Christmas, ${state.receiverName}! A card from ${state.senderName}`;
  if (!replyToInput.value.trim() && currentUser.email) {
    replyToInput.value = currentUser.email;
  }
  feedback.className = "email-feedback hidden";
  feedback.innerHTML = "";

  hideSendConfirmation();
  updateDeliveryBanner();
  modal.classList.remove("hidden");
  void refreshDeliveryStatus();
  requiredElement<HTMLInputElement>("email-to").focus();
}

function closeEmailModal(): void {
  hideSendConfirmation();
  requiredElement<HTMLElement>("email-modal")?.classList.add("hidden");
}

function handleSendEmailSubmit(event: SubmitEvent): void {
  event.preventDefault();
  if (!currentUser) {
    showToast("Please sign in with Google first.");
    return;
  }

  const toEmail = requiredElement<HTMLInputElement>("email-to").value.trim();
  const replyTo = requiredElement<HTMLInputElement>("email-reply-to").value.trim();
  const subject =
    requiredElement<HTMLInputElement>("email-subject").value.trim() ||
    `Merry Christmas, ${state.receiverName}! A card from ${state.senderName}`;
  const feedback = requiredElement<HTMLElement>("email-feedback");

  if (!toEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    showToast("Please enter a valid receiver email address.");
    requiredElement<HTMLInputElement>("email-to").focus();
    return;
  }

  pendingSendRequest = {
    toEmail,
    replyTo,
    subject,
    senderName: state.senderName,
    receiverName: state.receiverName,
    message: state.message,
    cardType: state.cardType,
    theme: state.theme,
    imagePath: getCardImageSrc(state.imageIndex),
    shareUrl: buildShareUrl(state)
  };

  const replyDisplay = replyTo || currentUser.email || "your email";
  feedback.className = "email-feedback hidden";
  const summaryEl = requiredElement<HTMLElement>("send-confirm-summary");
  summaryEl.textContent = `Send this Christmas card to ${toEmail} (Reply-To: ${replyDisplay}) with subject "${subject}"?`;
  requiredElement<HTMLElement>("send-confirm-box").classList.remove("hidden");
  requiredElement<HTMLElement>("send-email-submit").classList.add("hidden");
}

async function executeConfirmedEmailSend(): Promise<void> {
  if (!pendingSendRequest || !currentUser) return;

  const payload = pendingSendRequest;
  const feedback = requiredElement<HTMLElement>("email-feedback");
  const confirmBtn = requiredElement<HTMLButtonElement>("confirm-send-email-btn");
  const cancelBtn = requiredElement<HTMLButtonElement>("cancel-send-email-btn");

  const idToken = await getFirebaseIdToken();
  if (!idToken) {
    feedback.className = "email-feedback is-error";
    feedback.textContent = "Your Google sign-in session expired. Please sign in again.";
    hideSendConfirmation();
    return;
  }

  confirmBtn.disabled = true;
  cancelBtn.disabled = true;
  confirmBtn.textContent = "Sending…";
  feedback.className = "email-feedback hidden";

  try {
    const res = await fetch("/api/send-card", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify(payload)
    });

    const rawResult: unknown = await res.json().catch(() => ({}));
    const result: ApiResult = isRecord(rawResult) ? (rawResult as ApiResult) : {};

    if (!res.ok || !result.ok) {
      throw new Error(result.error || "Could not send card email.");
    }

    feedback.className = "email-feedback is-success";
    if (result.previewUrl) {
      feedback.innerHTML = `
        <strong>Test email delivered!</strong> Sent to Ethereal preview inbox for <code>${escapeHtml(payload.toEmail)}</code> (Reply-To: <code>${escapeHtml(result.replyToEmail || currentUser.email || "")}</code>).<br>
        <a href="${escapeHtml(result.previewUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;font-weight:700;">
          View Delivered Email Preview &rarr;
        </a>
      `;
    } else {
      feedback.innerHTML = `<strong>Card sent!</strong> Delivered to <code>${escapeHtml(payload.toEmail)}</code> with Reply-To set to <code>${escapeHtml(result.replyToEmail || currentUser.email || "")}</code>.`;
    }
    hideSendConfirmation();
    showToast("Card emailed!");
  } catch (err) {
    feedback.className = "email-feedback is-error";
    feedback.textContent = err instanceof Error ? err.message : "Failed to send email.";
    hideSendConfirmation();
  } finally {
    confirmBtn.disabled = false;
    cancelBtn.disabled = false;
    confirmBtn.textContent = "Confirm & Send";
  }
}

/* ---------------- Receiver Mode ---------------- */

function initReceiverModeIfPresent(): boolean {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("card");
  if (!token) return false;

  const decoded = decodeCardPayload(token);
  if (!decoded) return false;

  isReceiverMode = true;
  const receiverView = document.getElementById("receiver-view");
  const envelope = document.getElementById("receiver-envelope");
  const revealed = document.getElementById("receiver-revealed");
  const stage = requiredElement<HTMLElement>("receiver-card-stage");
  const flipBtn = document.getElementById("receiver-flip-btn");

  renderAuthView();
  receiverView?.classList.remove("hidden");

  requiredElement<HTMLElement>("envelope-receiver-name").textContent = decoded.receiverName;
  requiredElement<HTMLElement>("envelope-sender-name").textContent = decoded.senderName;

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
    isReceiverMode = false;
    receiverView?.classList.add("hidden");
    renderAuthView();
    document.getElementById("studio-root")?.scrollIntoView({ behavior: "smooth" });
  });

  receiverView?.scrollIntoView({ behavior: "smooth" });
  return true;
}

/* ---------------- Subtle Snowfall ---------------- */

function initSnowfall(): void {
  const canvas = requiredElement<HTMLCanvasElement>("snow-canvas");
  if (!canvas) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const snowCtx = canvas.getContext("2d");
  if (!snowCtx) return;
  const context: CanvasRenderingContext2D = snowCtx;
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
    context.clearRect(0, 0, width, height);
    flakes.forEach((f) => {
      f.y += f.speedY;
      f.x += f.drift;
      if (f.y > height + 6) {
        f.y = -6;
        f.x = Math.random() * width;
      }
      if (f.x > width + 6) f.x = -6;
      if (f.x < -6) f.x = width + 6;

      context.beginPath();
      context.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      context.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
      context.fill();
    });
    requestAnimationFrame(tick);
  }
  tick();
}

/* ---------------- Reset ---------------- */

function resetAll(): void {
  state.senderName = "";
  state.receiverName = "";
  state.message = "";
  state.cardType = "flip-card";
  state.theme = "classic";
  state.hasGenerated = false;

  requiredElement<HTMLInputElement>("sender-name").value = "";
  requiredElement<HTMLInputElement>("receiver-name").value = "";
  requiredElement<HTMLTextAreaElement>("card-message").value = "";
  requiredElement<HTMLElement>("char-count").textContent = "0 / 260";

  document.querySelectorAll<HTMLElement>(".format-option").forEach((el) => {
    el.classList.toggle("is-selected", el.dataset.format === "flip-card");
  });
  populateThemes();
  shuffleArtwork();

  const stage = requiredElement<HTMLElement>("card-stage");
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
  requiredElement<HTMLElement>("stage-toolbar")?.classList.add("hidden");
  setStep(1);
  document.getElementById("studio")?.scrollIntoView({ behavior: "smooth" });
  showToast("Ready for a brand new card!");
}

/* ---------------- Boot ---------------- */

function init(): void {
  initReceiverModeIfPresent();
  populatePresets();
  populateThemes();
  populateArtworkGrid();
  initSnowfall();
  initAuthControls();

  const senderEl = requiredElement<HTMLInputElement>("sender-name");
  const receiverEl = requiredElement<HTMLInputElement>("receiver-name");
  const messageEl = requiredElement<HTMLTextAreaElement>("card-message");
  const charCount = requiredElement<HTMLElement>("char-count");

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
  document.querySelectorAll<HTMLElement>(".step-pill").forEach((pill) => {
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
  document.getElementById("ai-generate-btn")?.addEventListener("click", () => {
    void generateMessageWithAi();
  });

  // Format selector
  document.querySelectorAll<HTMLElement>(".format-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.cardType = btn.dataset.format === "horizontal-card" ? "horizontal-card" : "flip-card";
      document.querySelectorAll<HTMLElement>(".format-option").forEach((el) => {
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
  requiredElement<HTMLElement>("email-modal")?.addEventListener("click", (event) => {
    if (event.target instanceof HTMLElement && event.target.id === "email-modal") closeEmailModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeEmailModal();
  });

  document.getElementById("send-email-form")?.addEventListener("submit", handleSendEmailSubmit);
  document.getElementById("cancel-send-email-btn")?.addEventListener("click", hideSendConfirmation);
  document.getElementById("confirm-send-email-btn")?.addEventListener("click", () => {
    void executeConfirmedEmailSend();
  });

  document.getElementById("reset-wizard-btn")?.addEventListener("click", resetAll);
  document.getElementById("reset-all-btn")?.addEventListener("click", resetAll);
}

init();
