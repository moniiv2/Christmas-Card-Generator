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

import {
  CAPTION_SUGGESTIONS,
  POLAROID_FRAMES,
  computePhotoCoverPlacement,
  drawPolaroidCoverToCanvas,
  getPolaroidFrame,
  renderPolaroidCoverDataUrl,
  renderPolaroidCoverHtml,
  type PhotoCropState,
  type PolaroidCoverConfig,
  type PolaroidFrameCategory,
  type PolaroidFrameId
} from "./src/polaroid-frames";
import {
  attachCropDragInteraction,
  createDefaultCrop,
  processUploadedPhotoFile,
  revokeProcessedPhoto,
  type ProcessedUserPhoto
} from "./src/photo-editor";

type CardType = "flip-card" | "horizontal-card";
type CoverMode = "artwork" | "photo";
interface CardState {
  senderName: string;
  receiverName: string;
  message: string;
  cardType: CardType;
  theme: ThemeId;
  imageIndex: number;
  hasGenerated: boolean;
  coverMode: CoverMode;
  polaroidFrame: PolaroidFrameId;
  polaroidCaption: string;
  photoCrop: PhotoCropState;
  frameCategory: PolaroidFrameCategory;
  userPhoto: ProcessedUserPhoto | null;
}
interface ApiResult { ok?: boolean; error?: string; mode?: string; replyToEmail?: string; messageId?: string; previewUrl?: string | false | null; }
interface HealthStatus { ok: boolean; deliveryMode?: "resend" | "smtp" | "ethereal"; }
type DecodedCard = Pick<CardState, "senderName" | "receiverName" | "message" | "cardType" | "theme" | "imageIndex">;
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
  customCoverDataUrl?: string;
  shareUrl: string;
}
type Toast = ((text: string, durationMs?: number) => void) & { timer?: ReturnType<typeof setTimeout> };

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
  hasGenerated: false,
  coverMode: "artwork",
  polaroidFrame: "classic-polaroid",
  polaroidCaption: "",
  photoCrop: createDefaultCrop(),
  frameCategory: "all",
  userPhoto: null
};

let currentUser: User | null = null;
let isCheckingAuth = true;
let isReceiverMode = false;
let pendingSendRequest: PendingSendRequest | null = null;
let isSendingEmail = false;
let postSendResetTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPostSendReset: (() => void) | null = null;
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

const showToast: Toast = (text: string, durationMs = 2800): void => {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = text;
  toast.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.classList.add("hidden");
  }, durationMs);
};

let activeScrollAnimationId: number | null = null;
let detachScrollInterruptListeners: (() => void) | null = null;

function cancelActiveSmoothScroll(): void {
  if (activeScrollAnimationId !== null) {
    cancelAnimationFrame(activeScrollAnimationId);
    activeScrollAnimationId = null;
  }
  document.documentElement.style.scrollBehavior = "";
  detachScrollInterruptListeners?.();
  detachScrollInterruptListeners = null;
}

function smoothScrollToElement(
  target: HTMLElement | null,
  options: { block?: "start" | "center"; offsetPx?: number } = {}
): void {
  if (!target) return;
  const { block = "start", offsetPx = 20 } = options;

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    target.scrollIntoView({ block });
    return;
  }

  cancelActiveSmoothScroll();

  const rect = target.getBoundingClientRect();
  const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const rawTargetY =
    block === "center"
      ? rect.top + window.scrollY - Math.max(20, (window.innerHeight - rect.height) / 2)
      : rect.top + window.scrollY - offsetPx;
  const targetY = Math.max(0, Math.min(maxScrollY, rawTargetY));
  const startY = window.scrollY;
  const delta = targetY - startY;

  if (Math.abs(delta) < 2) return;

  const duration = Math.min(920, Math.max(480, Math.abs(delta) * 0.68));
  const startTime = performance.now();
  document.documentElement.style.scrollBehavior = "auto";

  const onUserInterrupt = () => cancelActiveSmoothScroll();
  window.addEventListener("wheel", onUserInterrupt, { passive: true, once: true });
  window.addEventListener("touchstart", onUserInterrupt, { passive: true, once: true });
  detachScrollInterruptListeners = () => {
    window.removeEventListener("wheel", onUserInterrupt);
    window.removeEventListener("touchstart", onUserInterrupt);
  };

  const easeInOutCubic = (t: number): number =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const step = (now: number) => {
    const elapsed = now - startTime;
    const progress = Math.min(1, elapsed / duration);
    const eased = easeInOutCubic(progress);
    window.scrollTo(0, startY + delta * eased);

    if (progress < 1) {
      activeScrollAnimationId = requestAnimationFrame(step);
    } else {
      cancelActiveSmoothScroll();
    }
  };

  activeScrollAnimationId = requestAnimationFrame(step);
}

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

function isCardState(data: CardState | DecodedCard): data is CardState {
  return "coverMode" in data;
}

function getPolaroidConfig(s: CardState): PolaroidCoverConfig {
  return {
    frameId: s.polaroidFrame,
    caption: s.polaroidCaption,
    crop: s.photoCrop,
    cardTheme: s.theme
  };
}

function renderCardCoverHtml(data: CardState | DecodedCard): string {
  if (isCardState(data) && data.coverMode === "photo") {
    if (data.userPhoto) {
      return renderPolaroidCoverHtml(
        data.userPhoto.objectUrl,
        data.userPhoto.naturalWidth,
        data.userPhoto.naturalHeight,
        getPolaroidConfig(data),
        false
      );
    }
    return `
      <div class="scrapbook-cover scrapbook-theme-${escapeHtml(data.theme || "classic")}">
        <div class="scrapbook-sparkles" aria-hidden="true"></div>
        <div class="stage-photo-placeholder">
          <strong>Your Polaroid Photo</strong>
          <span>Upload a photo in Step 2 to see it framed here.</span>
        </div>
      </div>
    `;
  }

  const imgSrc = escapeHtml(getCardImageSrc(data.imageIndex));
  const meta = cardDesignMeta[data.imageIndex] || { title: "Christmas Card" };
  const safeTitle = escapeHtml(meta.title);
  if (data.cardType === "horizontal-card") {
    return `<img src="${imgSrc}" alt="${safeTitle}" />`;
  }
  return `<img src="${imgSrc}" alt="${safeTitle}" class="card-image" />`;
}

/* ---------------- Card Rendering ---------------- */

function renderCardHtml(data: CardState | DecodedCard): string {
  const coverHtml = renderCardCoverHtml(data);
  const safeReceiver = escapeHtml(data.receiverName);
  const safeSender = escapeHtml(data.senderName);
  const safeMessage = escapeHtml(data.message).replace(/\n/g, "<br>");
  const themeClass = `theme-${data.theme || "classic"}`;

  if (data.cardType === "horizontal-card") {
    return `
      <article class="horizontal-card ${themeClass}">
        <div class="card-image2">
          ${coverHtml}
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
    <div class="card-container" role="button" tabindex="0" aria-pressed="false" aria-label="Interactive Christmas card. Hover, click, or tap to flip.">
      <div class="card-container-inner">
        <div class="front-card">
          ${coverHtml}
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

const FLIP_DURATION_MS = 800;
const cardFlipTogglers = new WeakMap<HTMLElement, () => void>();

function triggerCardFlip(container: HTMLElement | null): void {
  const cardEl = container?.querySelector<HTMLElement>(".card-container") ?? null;
  if (!cardEl) return;
  cardFlipTogglers.get(cardEl)?.();
}

function wireFlipInteraction(container: HTMLElement): void {
  const cardEl = container.querySelector<HTMLElement>(".card-container");
  if (!cardEl) return;

  let isAnimating = false;
  let hoverOpened = false;
  let animTimer: ReturnType<typeof setTimeout> | null = null;

  const setFlipped = (nextFlipped: boolean, allowDuringAnim = false): void => {
    const currentlyFlipped = cardEl.classList.contains("is-flipped");
    if (currentlyFlipped === nextFlipped) return;
    if (isAnimating && !allowDuringAnim) return;

    isAnimating = true;
    cardEl.classList.add("is-flipping");
    cardEl.classList.toggle("is-flipped", nextFlipped);
    cardEl.setAttribute("aria-pressed", String(nextFlipped));

    if (animTimer) clearTimeout(animTimer);
    animTimer = setTimeout(() => {
      isAnimating = false;
      cardEl.classList.remove("is-flipping");
      animTimer = null;
    }, FLIP_DURATION_MS);
  };

  const toggleManual = (): void => {
    const selection = window.getSelection()?.toString();
    if (selection) return;
    if (isAnimating) return;
    const currentlyFlipped = cardEl.classList.contains("is-flipped");
    hoverOpened = false;
    setFlipped(!currentlyFlipped);
  };

  cardFlipTogglers.set(cardEl, toggleManual);

  cardEl.addEventListener("pointerenter", (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    if (!cardEl.classList.contains("is-flipped")) {
      hoverOpened = true;
      setFlipped(true, true);
    }
  });

  cardEl.addEventListener("pointerleave", (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    if (hoverOpened) {
      hoverOpened = false;
      setFlipped(false, true);
    }
  });

  cardEl.addEventListener("click", toggleManual);

  cardEl.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleManual();
    }
  });
}

function renderStageCard() {
  const stage = requiredElement<HTMLElement>("card-stage");
  const toolbar = requiredElement<HTMLElement>("stage-toolbar");
  const flipBtn = document.getElementById("flip-toggle-btn");

  stage.innerHTML = renderCardHtml(state);
  wireFlipInteraction(stage);

  toolbar.classList.remove("hidden");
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

    // Draw left artwork or Polaroid cover pane
    const artW = 410;
    const artH = 600;

    if (isCardState(data) && data.coverMode === "photo" && data.userPhoto) {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      drawPolaroidCoverToCanvas(
        ctx,
        data.userPhoto.image,
        data.userPhoto.naturalWidth,
        data.userPhoto.naturalHeight,
        0,
        0,
        artW,
        artH,
        getPolaroidConfig(data)
      );
    } else {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = getCardImageSrc(data.imageIndex);
      });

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
    }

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
    let msgLines = wrapCanvasText(ctx, data.message, maxTextWidth);
    let msgLineHeight = 32;
    let maxMsgLines = 8;
    if (msgLines.length > 8) {
      ctx.font = "400 19px 'Plus Jakarta Sans', sans-serif";
      msgLines = wrapCanvasText(ctx, data.message, maxTextWidth);
      msgLineHeight = 27;
      maxMsgLines = 10;
    }
    msgLines.slice(0, maxMsgLines).forEach((line) => {
      ctx.fillText(line, textX, y);
      y += msgLineHeight;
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
  if (!container) return;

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
      if (state.coverMode === "photo" && state.userPhoto) {
        renderCropStagePreview();
        renderPolaroidFrameGrid();
      }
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

/* ---------------- Polaroid Photo & Frame Controls ---------------- */

function setPhotoUploadError(message: string | null): void {
  const errorEl = document.getElementById("photo-upload-error");
  if (!errorEl) return;
  if (!message) {
    errorEl.classList.add("hidden");
    errorEl.textContent = "";
    return;
  }
  errorEl.textContent = message;
  errorEl.classList.remove("hidden");
}

function updateLiveCropElements(): void {
  const zoomInput = document.getElementById("crop-zoom-input");
  const zoomVal = document.getElementById("crop-zoom-value");
  const panXInput = document.getElementById("crop-pan-x-input");
  const panYInput = document.getElementById("crop-pan-y-input");

  if (zoomInput instanceof HTMLInputElement) zoomInput.value = String(state.photoCrop.zoom);
  if (zoomVal) zoomVal.textContent = `${Math.round(state.photoCrop.zoom * 100)}%`;
  if (panXInput instanceof HTMLInputElement) panXInput.value = String(state.photoCrop.panX);
  if (panYInput instanceof HTMLInputElement) panYInput.value = String(state.photoCrop.panY);

  if (!state.userPhoto) return;
  const placement = computePhotoCoverPlacement(
    state.userPhoto.naturalWidth,
    state.userPhoto.naturalHeight,
    100,
    96,
    state.photoCrop
  );
  const widthPct = `${placement.drawW.toFixed(3)}%`;
  const heightPct = `${((placement.drawH / 96) * 100).toFixed(3)}%`;
  const leftPct = `${placement.dx.toFixed(3)}%`;
  const topPct = `${((placement.dy / 96) * 100).toFixed(3)}%`;

  document
    .querySelectorAll<HTMLImageElement>("#photo-crop-stage .polaroid-photo-window img, #card-stage .polaroid-photo-window img, #polaroid-frame-grid .polaroid-photo-window img")
    .forEach((img) => {
      img.style.width = widthPct;
      img.style.height = heightPct;
      img.style.left = leftPct;
      img.style.top = topPct;
    });
}

function updateLiveCaptionElements(): void {
  const trimmed = state.polaroidCaption.trim();
  document
    .querySelectorAll<HTMLElement>("#photo-crop-stage .polaroid-caption-text, #card-stage .polaroid-caption-text")
    .forEach((el) => {
      el.textContent = trimmed || "\u00a0";
    });
}

function renderCropStagePreview(): void {
  const cropStage = document.getElementById("photo-crop-stage");
  if (!cropStage) return;
  if (!state.userPhoto) {
    cropStage.innerHTML = "";
    return;
  }
  cropStage.innerHTML = renderPolaroidCoverHtml(
    state.userPhoto.objectUrl,
    state.userPhoto.naturalWidth,
    state.userPhoto.naturalHeight,
    getPolaroidConfig(state),
    true
  );
  updateLiveCaptionElements();
}

function renderPolaroidFrameGrid(): void {
  const grid = document.getElementById("polaroid-frame-grid");
  if (!grid) return;

  grid.innerHTML = "";
  if (!state.userPhoto) return;

  const filtered =
    state.frameCategory === "all"
      ? POLAROID_FRAMES
      : POLAROID_FRAMES.filter((f) => f.category === state.frameCategory);

  filtered.forEach((frame) => {
    const isSelected = state.polaroidFrame === frame.id;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `frame-thumb-btn${isSelected ? " is-selected" : ""}`;
    btn.dataset.frameId = frame.id;
    btn.setAttribute("aria-pressed", String(isSelected));
    btn.title = `${frame.name} — ${frame.badge}`;

    const thumbHtml = renderPolaroidCoverHtml(
      state.userPhoto!.objectUrl,
      state.userPhoto!.naturalWidth,
      state.userPhoto!.naturalHeight,
      {
        frameId: frame.id,
        caption: "",
        crop: state.photoCrop,
        cardTheme: state.theme
      },
      true
    );

    btn.innerHTML = `
      <div class="frame-thumb-stage">${thumbHtml}</div>
      <span class="frame-thumb-name">${escapeHtml(frame.name)}</span>
    `;
    btn.addEventListener("click", () => {
      selectPolaroidFrame(frame.id);
    });
    grid.appendChild(btn);
  });
}

function selectPolaroidFrame(frameId: PolaroidFrameId): void {
  state.polaroidFrame = frameId;
  document.querySelectorAll<HTMLElement>(".frame-thumb-btn").forEach((btn) => {
    const selected = btn.dataset.frameId === frameId;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-pressed", String(selected));
  });
  renderCropStagePreview();
  if (state.hasGenerated) {
    renderStageCard();
    updateReadySummary();
  }
}

function shufflePolaroidFrame(): void {
  const pool =
    state.frameCategory === "all"
      ? POLAROID_FRAMES
      : POLAROID_FRAMES.filter((f) => f.category === state.frameCategory);
  const candidates = pool.length > 1 ? pool.filter((f) => f.id !== state.polaroidFrame) : POLAROID_FRAMES.filter((f) => f.id !== state.polaroidFrame);
  const picked = candidates[Math.floor(Math.random() * candidates.length)] ?? POLAROID_FRAMES[0];
  if (picked) {
    selectPolaroidFrame(picked.id);
  }
}

function populateCaptionChips(): void {
  const container = document.getElementById("caption-chips");
  const input = document.getElementById("polaroid-caption-input");
  if (!container || !(input instanceof HTMLInputElement)) return;

  container.innerHTML = "";
  CAPTION_SUGGESTIONS.forEach((suggestion) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-chip";
    btn.textContent = suggestion;
    btn.addEventListener("click", () => {
      input.value = suggestion;
      state.polaroidCaption = suggestion;
      updateLiveCaptionElements();
    });
    container.appendChild(btn);
  });
}

function syncPhotoEditorUi(): void {
  const dropzone = document.getElementById("photo-upload-empty");
  const editorPanel = document.getElementById("photo-editor-panel");
  const fileNameEl = document.getElementById("photo-file-name");

  if (state.userPhoto) {
    dropzone?.classList.add("hidden");
    editorPanel?.classList.remove("hidden");
    if (fileNameEl) fileNameEl.textContent = state.userPhoto.fileName;
    renderCropStagePreview();
    renderPolaroidFrameGrid();
    updateLiveCropElements();
  } else {
    dropzone?.classList.remove("hidden");
    editorPanel?.classList.add("hidden");
    if (fileNameEl) fileNameEl.textContent = "";
    renderCropStagePreview();
    renderPolaroidFrameGrid();
  }
}

function setCoverMode(mode: CoverMode): void {
  state.coverMode = mode;
  document.querySelectorAll<HTMLElement>(".cover-mode-option").forEach((btn) => {
    const selected = btn.dataset.coverMode === mode;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-pressed", String(selected));
  });

  document.getElementById("artwork-cover-panel")?.classList.toggle("hidden", mode !== "artwork");
  document.getElementById("photo-cover-panel")?.classList.toggle("hidden", mode !== "photo");

  const stageShuffleBtn = document.getElementById("stage-shuffle-btn");
  if (stageShuffleBtn) {
    const svg = stageShuffleBtn.querySelector("svg")?.outerHTML ?? "";
    stageShuffleBtn.innerHTML = `${svg}${mode === "photo" ? " Shuffle Frame" : " Shuffle Art"}`;
  }

  if (state.hasGenerated) {
    renderStageCard();
    updateReadySummary();
  }
}

async function handleSelectedPhotoFile(file: File): Promise<void> {
  const fileInput = document.getElementById("photo-file-input");
  setPhotoUploadError(null);

  try {
    const processed = await processUploadedPhotoFile(file);
    revokeProcessedPhoto(state.userPhoto);
    state.userPhoto = processed;
    state.photoCrop = createDefaultCrop();
    if (state.coverMode !== "photo") {
      setCoverMode("photo");
    }
    syncPhotoEditorUi();
    if (state.hasGenerated) {
      renderStageCard();
      updateReadySummary();
    }
    showToast("Photo added to your Polaroid frame!");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not load that photo.";
    setPhotoUploadError(msg);
    showToast(msg);
  } finally {
    if (fileInput instanceof HTMLInputElement) {
      fileInput.value = "";
    }
  }
}

function removeUserPhoto(): void {
  revokeProcessedPhoto(state.userPhoto);
  state.userPhoto = null;
  state.photoCrop = createDefaultCrop();
  setPhotoUploadError(null);
  const fileInput = document.getElementById("photo-file-input");
  if (fileInput instanceof HTMLInputElement) fileInput.value = "";
  syncPhotoEditorUi();
  if (state.hasGenerated) {
    renderStageCard();
    updateReadySummary();
  }
}

function validateStep2BeforeGenerate(): boolean {
  if (state.coverMode === "photo" && !state.userPhoto) {
    const msg = "Please upload a photo or switch back to Christmas Artwork.";
    setPhotoUploadError(msg);
    showToast(msg);
    setStep(2);
    document.getElementById("photo-upload-empty")?.focus();
    return false;
  }
  return true;
}

function updateReadySummary() {
  const summary = document.getElementById("ready-summary");
  if (!summary) return;
  const formatName = state.cardType === "horizontal-card" ? "Horizontal Postcard" : "3D Flip Card";
  if (state.coverMode === "photo") {
    const frameName = getPolaroidFrame(state.polaroidFrame).name;
    summary.textContent = `${formatName} for ${state.receiverName} • ${frameName} Photo Frame`;
    return;
  }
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
  const footerSignOutBtn = document.getElementById("footer-signout-btn");

  if (studioRoot) {
    studioRoot.classList.toggle("hidden", isReceiverMode);
  }
  if (!isReceiverMode) {
    authLoading?.classList.toggle("hidden", !isCheckingAuth);
    authGate?.classList.toggle("hidden", isCheckingAuth || currentUser !== null);
    studio?.classList.toggle("hidden", isCheckingAuth || currentUser === null);
  }

  footerSignOutBtn?.classList.toggle("hidden", currentUser === null);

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
  const footerSignOutBtn = document.getElementById("footer-signout-btn");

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
  footerSignOutBtn?.addEventListener("click", () => {
    void handleSignOutClick();
  });
}

function generateCard(): void {
  if (!validateStep1()) {
    setStep(1);
    return;
  }
  if (!validateStep2BeforeGenerate()) {
    return;
  }
  state.hasGenerated = true;
  renderStageCard();
  updateReadySummary();
  setStep(3);

  if (window.innerWidth <= 960) {
    smoothScrollToElement(document.querySelector<HTMLElement>(".stage-wrapper"), { block: "center" });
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

function clearPendingPostSendReset(): void {
  if (postSendResetTimer !== null) {
    clearTimeout(postSendResetTimer);
    postSendResetTimer = null;
  }
  pendingPostSendReset = null;
}

function openEmailModal(): void {
  if (isSendingEmail) return;
  if (pendingPostSendReset) {
    const flush = pendingPostSendReset;
    clearPendingPostSendReset();
    flush();
  }
  if (!currentUser) {
    showToast("Please sign in with your Google account first.");
    return;
  }
  if (!validateStep1()) {
    setStep(1);
    return;
  }
  if (!validateStep2BeforeGenerate()) {
    return;
  }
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
  if (isSendingEmail) return;
  if (pendingPostSendReset) {
    const flush = pendingPostSendReset;
    clearPendingPostSendReset();
    flush();
    return;
  }
  hideSendConfirmation();
  requiredElement<HTMLElement>("email-modal").classList.add("hidden");
}

async function handleSendEmailSubmit(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  if (isSendingEmail || postSendResetTimer !== null) return;
  if (!currentUser) {
    showToast("Please sign in with Google first.");
    return;
  }
  if (!validateStep2BeforeGenerate()) {
    closeEmailModal();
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
  if (replyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) {
    showToast("Please enter a valid Reply-To email address or leave it blank.");
    requiredElement<HTMLInputElement>("email-reply-to").focus();
    return;
  }

  let customCoverDataUrl: string | undefined;
  if (state.coverMode === "photo" && state.userPhoto) {
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      customCoverDataUrl = renderPolaroidCoverDataUrl(
        state.userPhoto.image,
        state.userPhoto.naturalWidth,
        state.userPhoto.naturalHeight,
        getPolaroidConfig(state)
      );
    } catch (err) {
      feedback.className = "email-feedback is-error";
      feedback.textContent = err instanceof Error ? err.message : "Could not prepare your Polaroid photo cover.";
      return;
    }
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
    imagePath: customCoverDataUrl ? "" : getCardImageSrc(state.imageIndex),
    ...(customCoverDataUrl ? { customCoverDataUrl } : {}),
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
  if (isSendingEmail || postSendResetTimer !== null || !pendingSendRequest || !currentUser) return;

  const payload = pendingSendRequest;
  const feedback = requiredElement<HTMLElement>("email-feedback");
  const confirmBtn = requiredElement<HTMLButtonElement>("confirm-send-email-btn");
  const cancelBtn = requiredElement<HTMLButtonElement>("cancel-send-email-btn");
  const closeModalBtn = document.getElementById("close-email-modal");
  const sendSubmitBtn = document.getElementById("send-email-submit");

  isSendingEmail = true;
  confirmBtn.disabled = true;
  cancelBtn.disabled = true;
  confirmBtn.textContent = "Sending…";
  confirmBtn.setAttribute("aria-busy", "true");
  if (closeModalBtn instanceof HTMLButtonElement) closeModalBtn.disabled = true;
  if (sendSubmitBtn instanceof HTMLButtonElement) sendSubmitBtn.disabled = true;
  feedback.className = "email-feedback hidden";

  let sendSucceeded = false;

  try {
    const idToken = await getFirebaseIdToken();
    if (!idToken) {
      feedback.className = "email-feedback is-error";
      feedback.textContent = "Your Google sign-in session expired. Please sign in again.";
      hideSendConfirmation();
      return;
    }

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

    sendSucceeded = true;
    pendingSendRequest = null;

    feedback.className = "email-feedback is-success";
    if (result.previewUrl) {
      feedback.innerHTML = `
        <strong>Your Christmas card has been sent successfully!</strong><br>
        Delivered to Ethereal preview inbox for <code>${escapeHtml(payload.toEmail)}</code> (Reply-To: <code>${escapeHtml(result.replyToEmail || currentUser.email || "")}</code>).<br>
        <a href="${escapeHtml(result.previewUrl)}" target="_blank" rel="noopener noreferrer" style="color:inherit;font-weight:700;">
          View Delivered Email Preview &rarr;
        </a>
      `;
    } else {
      feedback.innerHTML = `
        <strong>Your Christmas card has been sent successfully!</strong><br>
        Delivered to <code>${escapeHtml(payload.toEmail)}</code> with Reply-To set to <code>${escapeHtml(result.replyToEmail || currentUser.email || "")}</code>. Starting a fresh card…
      `;
    }

    document.getElementById("send-confirm-box")?.classList.add("hidden");
    sendSubmitBtn?.classList.add("hidden");
    showToast("Your Christmas card has been sent successfully!", 4500);

    const finalizePostSendReset = (): void => {
      clearPendingPostSendReset();
      resetCardSession({ toastText: null, scrollToStudio: true });
      showPostSendBanner(payload.toEmail, result.previewUrl);
    };

    pendingPostSendReset = finalizePostSendReset;
    postSendResetTimer = setTimeout(finalizePostSendReset, 1400);
  } catch (err) {
    feedback.className = "email-feedback is-error";
    feedback.textContent = err instanceof Error ? err.message : "Failed to send email.";
    hideSendConfirmation();
  } finally {
    isSendingEmail = false;
    confirmBtn.disabled = false;
    cancelBtn.disabled = false;
    confirmBtn.textContent = "Confirm & Send";
    confirmBtn.removeAttribute("aria-busy");
    if (closeModalBtn instanceof HTMLButtonElement) closeModalBtn.disabled = false;
    if (!sendSucceeded && sendSubmitBtn instanceof HTMLButtonElement) {
      sendSubmitBtn.disabled = !currentUser;
    }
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
    }
    smoothScrollToElement(revealed, { block: "center" });
  });

  if (flipBtn) {
    flipBtn.addEventListener("click", () => {
      triggerCardFlip(stage);
    });
  }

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
    const target =
      document.getElementById(currentUser ? "studio" : "auth-gate") ??
      document.getElementById("studio-root");
    smoothScrollToElement(target, { block: "start", offsetPx: 20 });
  });

  smoothScrollToElement(receiverView, { block: "start", offsetPx: 16 });
  return true;
}

/* ---------------- Subtle Snowfall ---------------- */

function initSnowfall(): void {
  const canvas = requiredElement<HTMLCanvasElement>("snow-canvas");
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

function showPostSendBanner(recipientEmail: string, previewUrl?: string | false | null): void {
  const banner = document.getElementById("post-send-banner");
  const titleEl = document.getElementById("post-send-title");
  const detailEl = document.getElementById("post-send-detail");
  const previewLink = document.getElementById("post-send-preview-link");
  if (!banner) return;

  if (titleEl) {
    titleEl.textContent = "Your Christmas card has been sent successfully!";
  }
  if (detailEl) {
    detailEl.textContent = `Delivered to ${recipientEmail}. Your studio is ready for a brand new card.`;
  }
  if (previewLink instanceof HTMLAnchorElement) {
    if (typeof previewUrl === "string" && previewUrl.trim()) {
      previewLink.href = previewUrl;
      previewLink.classList.remove("hidden");
    } else {
      previewLink.href = "#";
      previewLink.classList.add("hidden");
    }
  }

  banner.classList.remove("hidden");
}

function hidePostSendBanner(): void {
  document.getElementById("post-send-banner")?.classList.add("hidden");
}

function resetCardSession(
  options: { toastText?: string | null; scrollToStudio?: boolean } = {}
): void {
  const { toastText = null, scrollToStudio = true } = options;

  clearPendingPostSendReset();
  pendingSendRequest = null;

  state.senderName = "";
  state.receiverName = "";
  state.message = "";
  state.cardType = "flip-card";
  state.theme = "classic";
  state.imageIndex = 0;
  state.hasGenerated = false;
  state.coverMode = "artwork";
  state.polaroidFrame = "classic-polaroid";
  state.polaroidCaption = "";
  state.frameCategory = "all";
  state.photoCrop = createDefaultCrop();
  revokeProcessedPhoto(state.userPhoto);
  state.userPhoto = null;

  requiredElement<HTMLInputElement>("sender-name").value = "";
  requiredElement<HTMLInputElement>("receiver-name").value = "";
  requiredElement<HTMLTextAreaElement>("card-message").value = "";
  requiredElement<HTMLElement>("char-count").textContent = "0 / 260";

  const captionInput = document.getElementById("polaroid-caption-input");
  if (captionInput instanceof HTMLInputElement) captionInput.value = "";
  const fileInput = document.getElementById("photo-file-input");
  if (fileInput instanceof HTMLInputElement) fileInput.value = "";
  setPhotoUploadError(null);

  const zoomInput = document.getElementById("crop-zoom-input");
  const zoomVal = document.getElementById("crop-zoom-value");
  const panXInput = document.getElementById("crop-pan-x-input");
  const panYInput = document.getElementById("crop-pan-y-input");
  if (zoomInput instanceof HTMLInputElement) zoomInput.value = "1";
  if (zoomVal) zoomVal.textContent = "100%";
  if (panXInput instanceof HTMLInputElement) panXInput.value = "0";
  if (panYInput instanceof HTMLInputElement) panYInput.value = "0";

  document.querySelectorAll<HTMLElement>(".frame-cat-pill").forEach((pill) => {
    pill.classList.toggle("is-active", pill.dataset.frameCat === "all");
  });
  document.querySelectorAll<HTMLElement>(".format-option").forEach((el) => {
    el.classList.toggle("is-selected", el.dataset.format === "flip-card");
  });

  populateThemes();
  selectArtwork(0);
  syncPhotoEditorUi();
  setCoverMode("artwork");

  const readySummary = document.getElementById("ready-summary");
  if (readySummary) readySummary.textContent = "Prepared with love.";

  // Reset email modal fields and close dialog cleanly while keeping auth intact
  const emailToInput = document.getElementById("email-to");
  const emailReplyToInput = document.getElementById("email-reply-to");
  const emailSubjectInput = document.getElementById("email-subject");
  const emailFeedback = document.getElementById("email-feedback");
  const confirmSummary = document.getElementById("send-confirm-summary");
  const sendSubmitBtn = document.getElementById("send-email-submit");

  if (emailToInput instanceof HTMLInputElement) emailToInput.value = "";
  if (emailReplyToInput instanceof HTMLInputElement) emailReplyToInput.value = "";
  if (emailSubjectInput instanceof HTMLInputElement) emailSubjectInput.value = "";
  if (emailFeedback) {
    emailFeedback.className = "email-feedback hidden";
    emailFeedback.innerHTML = "";
  }
  if (confirmSummary) confirmSummary.textContent = "";
  hideSendConfirmation();
  if (sendSubmitBtn instanceof HTMLButtonElement) {
    sendSubmitBtn.disabled = !currentUser;
  }
  document.getElementById("email-modal")?.classList.add("hidden");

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
  document.getElementById("stage-toolbar")?.classList.add("hidden");
  document.getElementById("flip-toggle-btn")?.classList.add("hidden");

  setStep(1);
  if (scrollToStudio) {
    smoothScrollToElement(document.getElementById("studio"), { block: "start", offsetPx: 20 });
  }
  if (toastText) {
    showToast(toastText);
  }
}

function resetAll(): void {
  hidePostSendBanner();
  resetCardSession({ toastText: "Ready for a brand new card!", scrollToStudio: true });
}

/* ---------------- Boot ---------------- */

function init(): void {
  initReceiverModeIfPresent();
  populatePresets();
  populateThemes();
  populateArtworkGrid();
  populateCaptionChips();
  syncPhotoEditorUi();
  setCoverMode("artwork");
  initSnowfall();
  initAuthControls();

  // Smooth gliding scroll for all in-page anchor buttons/links
  document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener("click", (event: MouseEvent) => {
      const hash = anchor.getAttribute("href");
      if (!hash || hash === "#") return;
      const targetEl = document.getElementById(hash.slice(1));
      if (!targetEl) return;
      event.preventDefault();
      smoothScrollToElement(targetEl, { block: "start", offsetPx: 20 });
    });
  });

  const senderEl = requiredElement<HTMLInputElement>("sender-name");
  const receiverEl = requiredElement<HTMLInputElement>("receiver-name");
  const messageEl = requiredElement<HTMLTextAreaElement>("card-message");
  const charCount = requiredElement<HTMLElement>("char-count");

  messageEl.addEventListener("input", () => {
    hidePostSendBanner();
    charCount.textContent = `${messageEl.value.length} / 260`;
    state.message = messageEl.value;
    if (state.hasGenerated) renderStageCard();
  });

  [senderEl, receiverEl].forEach((el) => {
    el.addEventListener("input", () => {
      hidePostSendBanner();
      state.senderName = senderEl.value;
      state.receiverName = receiverEl.value;
      if (state.hasGenerated) {
        renderStageCard();
        updateReadySummary();
      }
    });
  });

  const glideBuilderIntoViewIfNeeded = (): void => {
    const builder = document.querySelector<HTMLElement>(".builder-card");
    if (!builder) return;
    const top = builder.getBoundingClientRect().top;
    if (top < 12 || top > window.innerHeight * 0.55) {
      smoothScrollToElement(builder, { block: "start", offsetPx: 18 });
    }
  };

  // Stepper pills
  document.querySelectorAll<HTMLElement>(".step-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      const target = Number(pill.dataset.step);
      if (target >= 2 && !validateStep1()) return;
      if (target === 3) {
        if (!validateStep2BeforeGenerate()) return;
        if (!state.hasGenerated) {
          generateCard();
          return;
        }
      }
      setStep(target);
      glideBuilderIntoViewIfNeeded();
    });
  });

  document.getElementById("to-step-2")?.addEventListener("click", () => {
    if (validateStep1()) {
      setStep(2);
      glideBuilderIntoViewIfNeeded();
    }
  });

  document.getElementById("back-to-1")?.addEventListener("click", () => {
    setStep(1);
    glideBuilderIntoViewIfNeeded();
  });
  document.getElementById("back-to-2")?.addEventListener("click", () => {
    setStep(2);
    glideBuilderIntoViewIfNeeded();
  });
  document.getElementById("generate-card-btn")?.addEventListener("click", generateCard);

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

  // Cover mode toggle (Artwork vs My Photo Polaroid)
  document.querySelectorAll<HTMLElement>(".cover-mode-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode: CoverMode = btn.dataset.coverMode === "photo" ? "photo" : "artwork";
      setCoverMode(mode);
    });
  });

  // Photo upload, drag/drop, replace, remove
  const photoInput = document.getElementById("photo-file-input");
  const photoDropzone = document.getElementById("photo-upload-empty");
  if (photoInput instanceof HTMLInputElement) {
    photoInput.addEventListener("change", () => {
      const file = photoInput.files?.[0];
      if (file) {
        void handleSelectedPhotoFile(file);
      }
    });

    photoDropzone?.addEventListener("click", () => photoInput.click());
    photoDropzone?.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        photoInput.click();
      }
    });
    photoDropzone?.addEventListener("dragover", (event: DragEvent) => {
      event.preventDefault();
      photoDropzone.classList.add("is-dragover");
    });
    photoDropzone?.addEventListener("dragleave", () => {
      photoDropzone.classList.remove("is-dragover");
    });
    photoDropzone?.addEventListener("drop", (event: DragEvent) => {
      event.preventDefault();
      photoDropzone.classList.remove("is-dragover");
      const file = event.dataTransfer?.files?.[0];
      if (file) {
        void handleSelectedPhotoFile(file);
      }
    });

    document.getElementById("replace-photo-btn")?.addEventListener("click", () => photoInput.click());
  }
  document.getElementById("remove-photo-btn")?.addEventListener("click", removeUserPhoto);

  // Crop & Zoom controls
  const cropStage = document.getElementById("photo-crop-stage");
  if (cropStage) {
    attachCropDragInteraction(
      cropStage,
      () => state.photoCrop,
      (nextCrop) => {
        state.photoCrop = nextCrop;
        updateLiveCropElements();
      }
    );
  }

  const zoomInput = document.getElementById("crop-zoom-input");
  if (zoomInput instanceof HTMLInputElement) {
    zoomInput.addEventListener("input", () => {
      state.photoCrop = { ...state.photoCrop, zoom: Number(zoomInput.value) || 1 };
      updateLiveCropElements();
    });
  }
  document.getElementById("crop-zoom-in")?.addEventListener("click", () => {
    state.photoCrop = {
      ...state.photoCrop,
      zoom: Math.min(2.6, Number((state.photoCrop.zoom + 0.15).toFixed(2)))
    };
    updateLiveCropElements();
  });
  document.getElementById("crop-zoom-out")?.addEventListener("click", () => {
    state.photoCrop = {
      ...state.photoCrop,
      zoom: Math.max(1, Number((state.photoCrop.zoom - 0.15).toFixed(2)))
    };
    updateLiveCropElements();
  });

  const panXInput = document.getElementById("crop-pan-x-input");
  if (panXInput instanceof HTMLInputElement) {
    panXInput.addEventListener("input", () => {
      state.photoCrop = { ...state.photoCrop, panX: Number(panXInput.value) || 0 };
      updateLiveCropElements();
    });
  }
  const panYInput = document.getElementById("crop-pan-y-input");
  if (panYInput instanceof HTMLInputElement) {
    panYInput.addEventListener("input", () => {
      state.photoCrop = { ...state.photoCrop, panY: Number(panYInput.value) || 0 };
      updateLiveCropElements();
    });
  }
  document.getElementById("reset-crop-btn")?.addEventListener("click", () => {
    state.photoCrop = createDefaultCrop();
    updateLiveCropElements();
  });

  // Caption input & clear
  const captionInput = document.getElementById("polaroid-caption-input");
  if (captionInput instanceof HTMLInputElement) {
    captionInput.addEventListener("input", () => {
      state.polaroidCaption = captionInput.value.slice(0, 42);
      updateLiveCaptionElements();
    });
  }
  document.getElementById("clear-caption-btn")?.addEventListener("click", () => {
    if (captionInput instanceof HTMLInputElement) captionInput.value = "";
    state.polaroidCaption = "";
    updateLiveCaptionElements();
  });

  // Polaroid Frame Category Tabs & Shuffle
  document.querySelectorAll<HTMLElement>(".frame-cat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      const cat = pill.dataset.frameCat;
      state.frameCategory =
        cat === "festive" || cat === "cute" || cat === "nostalgic" ? cat : "all";
      document.querySelectorAll<HTMLElement>(".frame-cat-pill").forEach((el) => {
        el.classList.toggle("is-active", el === pill);
      });
      renderPolaroidFrameGrid();
    });
  });

  document.getElementById("shuffle-frame-btn")?.addEventListener("click", shufflePolaroidFrame);
  document.getElementById("shuffle-art-btn")?.addEventListener("click", shuffleArtwork);
  document.getElementById("stage-shuffle-btn")?.addEventListener("click", () => {
    if (state.coverMode === "photo") {
      shufflePolaroidFrame();
    } else {
      shuffleArtwork();
    }
    updateReadySummary();
  });

  document.getElementById("flip-toggle-btn")?.addEventListener("click", () => {
    triggerCardFlip(document.getElementById("card-stage"));
  });

  document.getElementById("download-card-btn")?.addEventListener("click", () => {
    void downloadCardPng(state);
  });

  document.getElementById("copy-link-btn")?.addEventListener("click", async () => {
    const shareUrl = buildShareUrl(state);
    try {
      await navigator.clipboard.writeText(shareUrl);
      if (state.coverMode === "photo") {
        showToast("Card link copied! Personal photos are embedded in emailed cards & PNG downloads.");
      } else {
        showToast("Card link copied to clipboard!");
      }
    } catch {
      window.prompt("Copy your card link:", shareUrl);
    }
  });

  // Email modal wiring
  document.getElementById("open-email-modal-btn")?.addEventListener("click", openEmailModal);
  document.getElementById("stage-email-btn")?.addEventListener("click", openEmailModal);
  document.getElementById("close-email-modal")?.addEventListener("click", closeEmailModal);
  requiredElement<HTMLElement>("email-modal").addEventListener("click", (event) => {
    if (event.target instanceof HTMLElement && event.target.id === "email-modal") closeEmailModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !requiredElement<HTMLElement>("email-modal").classList.contains("hidden")) {
      closeEmailModal();
    }
  });

  ["email-to", "email-reply-to", "email-subject"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", hideSendConfirmation);
  });
  document.getElementById("send-email-form")?.addEventListener("submit", (event) => {
    void handleSendEmailSubmit(event);
  });
  document.getElementById("cancel-send-email-btn")?.addEventListener("click", hideSendConfirmation);
  document.getElementById("confirm-send-email-btn")?.addEventListener("click", () => {
    void executeConfirmedEmailSend();
  });

  document.getElementById("dismiss-post-send-btn")?.addEventListener("click", hidePostSendBanner);
  document.getElementById("reset-wizard-btn")?.addEventListener("click", resetAll);
  document.getElementById("reset-all-btn")?.addEventListener("click", resetAll);
}

init();
