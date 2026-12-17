import type { ThemeId } from "../card-designs";

export type PolaroidFrameCategory = "all" | "festive" | "cute" | "nostalgic";

export type PolaroidFrameId =
  | "classic-polaroid"
  | "christmas-doodle"
  | "red-pink-merry"
  | "scrapbook-washi"
  | "coquette-bow"
  | "snowy-frost"
  | "vintage-heirloom"
  | "festive-stickers"
  | "gingerbread-cozy";

export interface PolaroidFrameSpec {
  id: PolaroidFrameId;
  name: string;
  category: Exclude<PolaroidFrameCategory, "all">;
  badge: string;
  frameBg: string;
  frameBorder: string;
  captionColor: string;
  accentColor: string;
  secondaryColor: string;
  tiltDeg: number;
}

export interface PhotoCropState {
  zoom: number; // 1.0 to 2.6
  panX: number; // -1.0 to 1.0
  panY: number; // -1.0 to 1.0
}

export interface PolaroidCoverConfig {
  frameId: PolaroidFrameId;
  caption: string;
  crop: PhotoCropState;
  cardTheme: ThemeId;
}

export const CAPTION_SUGGESTIONS: string[] = [
  "Our Christmas Memories",
  "December 2026",
  "A Little Moment of Joy",
  "Merry Christmas, With Love"
];

export const POLAROID_FRAMES: PolaroidFrameSpec[] = [
  {
    id: "classic-polaroid",
    name: "Classic Polaroid",
    category: "nostalgic",
    badge: "Timeless",
    frameBg: "#fffefb",
    frameBorder: "#e7dfd3",
    captionColor: "#3f2e26",
    accentColor: "#b91c1c",
    secondaryColor: "#d4a353",
    tiltDeg: -1.6
  },
  {
    id: "christmas-doodle",
    name: "Christmas Doodle",
    category: "festive",
    badge: "Hand-drawn",
    frameBg: "#ffffff",
    frameBorder: "#e5e7eb",
    captionColor: "#14532d",
    accentColor: "#dc2626",
    secondaryColor: "#15803d",
    tiltDeg: 1.5
  },
  {
    id: "red-pink-merry",
    name: "Red & Pink",
    category: "cute",
    badge: "Sweet",
    frameBg: "#fff1f2",
    frameBorder: "#fecdd3",
    captionColor: "#9f1239",
    accentColor: "#e11d48",
    secondaryColor: "#fb7185",
    tiltDeg: -1.8
  },
  {
    id: "scrapbook-washi",
    name: "Scrapbook",
    category: "nostalgic",
    badge: "Washi Tape",
    frameBg: "#fdf6e9",
    frameBorder: "#dfd0b8",
    captionColor: "#4a3525",
    accentColor: "#b91c1c",
    secondaryColor: "#166534",
    tiltDeg: -2.2
  },
  {
    id: "coquette-bow",
    name: "Coquette Bow",
    category: "cute",
    badge: "Ribbons",
    frameBg: "#fff8fa",
    frameBorder: "#f9d5e0",
    captionColor: "#881337",
    accentColor: "#be123c",
    secondaryColor: "#f472b6",
    tiltDeg: 1.8
  },
  {
    id: "snowy-frost",
    name: "Snowy Frost",
    category: "festive",
    badge: "Winter",
    frameBg: "#f4faff",
    frameBorder: "#bae6fd",
    captionColor: "#1e3a8a",
    accentColor: "#0284c7",
    secondaryColor: "#7dd3fc",
    tiltDeg: -1.4
  },
  {
    id: "vintage-heirloom",
    name: "Vintage Holiday",
    category: "nostalgic",
    badge: "Heirloom",
    frameBg: "#f6ebd4",
    frameBorder: "#d6c29d",
    captionColor: "#4d3824",
    accentColor: "#991b1b",
    secondaryColor: "#b45309",
    tiltDeg: 1.6
  },
  {
    id: "festive-stickers",
    name: "Festive Stickers",
    category: "festive",
    badge: "Playful",
    frameBg: "#ffffff",
    frameBorder: "#fde68a",
    captionColor: "#7f1d1d",
    accentColor: "#dc2626",
    secondaryColor: "#16a34a",
    tiltDeg: -2.0
  },
  {
    id: "gingerbread-cozy",
    name: "Cozy Cocoa",
    category: "cute",
    badge: "Icing Dots",
    frameBg: "#f5e3cc",
    frameBorder: "#d6b087",
    captionColor: "#5c3317",
    accentColor: "#b91c1c",
    secondaryColor: "#ffffff",
    tiltDeg: 1.4
  }
];

export function getPolaroidFrame(frameId: string): PolaroidFrameSpec {
  return POLAROID_FRAMES.find((f) => f.id === frameId) ?? POLAROID_FRAMES[0]!;
}

export function computePhotoCoverPlacement(
  imgWidth: number,
  imgHeight: number,
  slotWidth: number,
  slotHeight: number,
  crop: PhotoCropState
): { drawW: number; drawH: number; dx: number; dy: number } {
  const safeImgW = Math.max(1, imgWidth);
  const safeImgH = Math.max(1, imgHeight);
  const zoom = Math.min(2.6, Math.max(1, crop.zoom));
  const panX = Math.min(1, Math.max(-1, crop.panX));
  const panY = Math.min(1, Math.max(-1, crop.panY));

  const baseScale = Math.max(slotWidth / safeImgW, slotHeight / safeImgH);
  const scale = baseScale * zoom;
  const drawW = safeImgW * scale;
  const drawH = safeImgH * scale;
  const maxShiftX = Math.max(0, (drawW - slotWidth) / 2);
  const maxShiftY = Math.max(0, (drawH - slotHeight) / 2);

  return {
    drawW,
    drawH,
    dx: (slotWidth - drawW) / 2 + panX * maxShiftX,
    dy: (slotHeight - drawH) / 2 + panY * maxShiftY
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderFrameOverlaySvg(frameId: PolaroidFrameId): string {
  switch (frameId) {
    case "classic-polaroid":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <rect x="88" y="-4" width="64" height="18" rx="2" fill="rgba(245, 229, 190, 0.72)" stroke="rgba(180,155,110,0.35)" stroke-width="0.8" transform="rotate(-2 120 6)" />
          <path d="M206 238 l3.5 7 7.5 1 -5.5 5.2 1.3 7.4 -6.8-3.6 -6.8 3.6 1.3-7.4 -5.5-5.2 7.5-1z" fill="#d4a353" opacity="0.85" />
          <circle cx="34" cy="249" r="3" fill="#b91c1c" opacity="0.7" />
        </svg>`;
    case "christmas-doodle":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <!-- Doodle tree top left -->
          <g transform="translate(12,6)">
            <polygon points="10,2 2,16 18,16" fill="none" stroke="#15803d" stroke-width="1.8" stroke-linejoin="round" />
            <polygon points="10,9 1,22 19,22" fill="none" stroke="#15803d" stroke-width="1.8" stroke-linejoin="round" />
            <line x1="10" y1="22" x2="10" y2="26" stroke="#78350f" stroke-width="2" stroke-linecap="round" />
            <circle cx="10" cy="2" r="1.8" fill="#d4a353" />
          </g>
          <!-- Candy cane top right -->
          <g transform="translate(208,6) rotate(16)">
            <path d="M8,22 L8,8 A5,5 0 0 1 18,8" fill="none" stroke="#dc2626" stroke-width="3.5" stroke-linecap="round" />
            <path d="M8,17 L8,13 M10,5 L14,4" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" />
          </g>
          <!-- Doodle stars & snowflakes -->
          <path d="M210 236 l2.5 5 5.5 0.8 -4 3.8 1 5.4 -5-2.6 -5 2.6 1-5.4 -4-3.8 5.5-0.8z" fill="#d4a353" />
          <g stroke="#0284c7" stroke-width="1.4" stroke-linecap="round" transform="translate(26,244)">
            <line x1="-6" y1="0" x2="6" y2="0" />
            <line x1="0" y1="-6" x2="0" y2="6" />
            <line x1="-4" y1="-4" x2="4" y2="4" />
            <line x1="-4" y1="4" x2="4" y2="-4" />
          </g>
          <!-- Holly doodle -->
          <g transform="translate(182,258)">
            <circle cx="0" cy="0" r="2.6" fill="#dc2626" />
            <circle cx="5" cy="1.5" r="2.6" fill="#dc2626" />
            <path d="M-4,-3 Q-10,-6 -7,2 Q-2,2 0,0" fill="#15803d" />
          </g>
        </svg>`;
    case "red-pink-merry":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <rect x="8" y="8" width="224" height="264" rx="8" fill="none" stroke="#f43f5e" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.7" />
          <!-- Top tape -->
          <rect x="84" y="-3" width="72" height="16" rx="3" fill="#fda4af" opacity="0.88" transform="rotate(-1.5 120 5)" />
          <line x1="94" y1="0" x2="104" y2="12" stroke="#e11d48" stroke-width="2" opacity="0.65" />
          <line x1="112" y1="0" x2="122" y2="12" stroke="#e11d48" stroke-width="2" opacity="0.65" />
          <line x1="130" y1="0" x2="140" y2="12" stroke="#e11d48" stroke-width="2" opacity="0.65" />
          <!-- Cute hearts -->
          <path d="M28 242 c-2-4 -8-3 -8 1.5 c0 4 8 8.5 8 8.5 s8-4.5 8-8.5 c0-4.5 -6-5.5 -8-1.5z" fill="#e11d48" />
          <path d="M210 244 c-1.5-3 -6-2.2 -6 1.2 c0 3 6 6.3 6 6.3 s6-3.3 6-6.3 c0-3.4 -4.5-4.2 -6-1.2z" fill="#fb7185" />
        </svg>`;
    case "scrapbook-washi":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <!-- Top-left patterned washi tape -->
          <g transform="translate(8,8) rotate(-28)">
            <rect x="-10" y="-6" width="54" height="16" rx="1" fill="#b91c1c" opacity="0.86" />
            <circle cx="4" cy="2" r="2" fill="#fde68a" opacity="0.9" />
            <circle cx="16" cy="2" r="2" fill="#fde68a" opacity="0.9" />
            <circle cx="28" cy="2" r="2" fill="#fde68a" opacity="0.9" />
          </g>
          <!-- Top-right green washi tape -->
          <g transform="translate(216,12) rotate(26)">
            <rect x="-24" y="-6" width="54" height="16" rx="1" fill="#166534" opacity="0.86" />
            <line x1="-18" y1="-6" x2="-12" y2="10" stroke="#bbf7d0" stroke-width="1.5" opacity="0.7" />
            <line x1="-4" y1="-6" x2="2" y2="10" stroke="#bbf7d0" stroke-width="1.5" opacity="0.7" />
            <line x1="10" y1="-6" x2="16" y2="10" stroke="#bbf7d0" stroke-width="1.5" opacity="0.7" />
          </g>
          <!-- Stamp sticker bottom right -->
          <g transform="translate(186,232) rotate(-6)">
            <rect x="0" y="0" width="40" height="32" rx="3" fill="#fffaf0" stroke="#b91c1c" stroke-width="1.2" stroke-dasharray="3 2" />
            <text x="20" y="14" text-anchor="middle" font-size="6.5" font-weight="700" fill="#b91c1c" font-family="sans-serif">DEC 25</text>
            <text x="20" y="24" text-anchor="middle" font-size="6" font-weight="700" fill="#166534" font-family="sans-serif">JOY MAIL</text>
          </g>
        </svg>`;
    case "coquette-bow":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <rect x="10" y="10" width="220" height="260" rx="10" fill="none" stroke="#f9a8d4" stroke-width="1.3" />
          <!-- Top center coquette satin bow -->
          <g transform="translate(120,12)">
            <path d="M0,0 C-14,-12 -24,-2 -16,6 C-10,11 -2,4 0,1 Z" fill="#e11d48" />
            <path d="M0,0 C14,-12 24,-2 16,6 C10,11 2,4 0,1 Z" fill="#e11d48" />
            <path d="M-2,2 L-11,17 L-5,15 L0,4 Z" fill="#be123c" />
            <path d="M2,2 L11,17 L5,15 L0,4 Z" fill="#be123c" />
            <circle cx="0" cy="1" r="3.8" fill="#fda4af" stroke="#be123c" stroke-width="1" />
          </g>
          <!-- Mini side bows & pearls -->
          <g transform="translate(28,244) scale(0.75)">
            <path d="M0,0 C-10,-8 -18,-1 -12,5 C-7,8 -2,3 0,1 Z" fill="#f472b6" />
            <path d="M0,0 C10,-8 18,-1 12,5 C7,8 2,3 0,1 Z" fill="#f472b6" />
            <circle cx="0" cy="1" r="2.8" fill="#be123c" />
          </g>
          <circle cx="212" cy="244" r="3" fill="#f472b6" />
          <circle cx="203" cy="252" r="2.2" fill="#be123c" />
        </svg>`;
    case "snowy-frost":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <!-- Snowflakes corners -->
          <g stroke="#0284c7" stroke-width="1.5" stroke-linecap="round" opacity="0.85">
            <g transform="translate(22,18)">
              <line x1="-8" y1="0" x2="8" y2="0" /><line x1="0" y1="-8" x2="0" y2="8" />
              <line x1="-5.5" y1="-5.5" x2="5.5" y2="5.5" /><line x1="-5.5" y1="5.5" x2="5.5" y2="-5.5" />
            </g>
            <g transform="translate(218,20) scale(0.8)">
              <line x1="-8" y1="0" x2="8" y2="0" /><line x1="0" y1="-8" x2="0" y2="8" />
              <line x1="-5.5" y1="-5.5" x2="5.5" y2="5.5" /><line x1="-5.5" y1="5.5" x2="5.5" y2="-5.5" />
            </g>
            <g transform="translate(28,248) scale(0.85)">
              <line x1="-8" y1="0" x2="8" y2="0" /><line x1="0" y1="-8" x2="0" y2="8" />
              <line x1="-5.5" y1="-5.5" x2="5.5" y2="5.5" /><line x1="-5.5" y1="5.5" x2="5.5" y2="-5.5" />
            </g>
            <g transform="translate(212,246) scale(0.75)">
              <line x1="-8" y1="0" x2="8" y2="0" /><line x1="0" y1="-8" x2="0" y2="8" />
              <line x1="-5.5" y1="-5.5" x2="5.5" y2="5.5" /><line x1="-5.5" y1="5.5" x2="5.5" y2="-5.5" />
            </g>
          </g>
          <circle cx="62" cy="14" r="2" fill="#7dd3fc" />
          <circle cx="178" cy="12" r="2.5" fill="#bae6fd" />
        </svg>`;
    case "vintage-heirloom":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <rect x="8" y="8" width="224" height="264" rx="4" fill="none" stroke="#b45309" stroke-width="1" opacity="0.45" />
          <!-- Vintage black/gold corner photo mounts -->
          <polygon points="15,18 33,18 15,36" fill="#5c4028" opacity="0.82" />
          <polygon points="225,18 207,18 225,36" fill="#5c4028" opacity="0.82" />
          <polygon points="15,212 33,212 15,194" fill="#5c4028" opacity="0.82" />
          <polygon points="225,212 207,212 225,194" fill="#5c4028" opacity="0.82" />
          <!-- Wax seal dot -->
          <circle cx="206" cy="248" r="9" fill="#991b1b" opacity="0.88" />
          <circle cx="206" cy="248" r="6" fill="none" stroke="#fde68a" stroke-width="0.9" opacity="0.8" />
        </svg>`;
    case "festive-stickers":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <!-- Ornament sticker top left -->
          <g transform="translate(22,20)">
            <circle cx="0" cy="4" r="9" fill="#dc2626" stroke="#ffffff" stroke-width="2" />
            <rect x="-3" y="-6" width="6" height="3" fill="#d4a353" />
            <circle cx="-3" cy="2" r="1.5" fill="#fde68a" />
          </g>
          <!-- Gift box sticker top right -->
          <g transform="translate(206,12)">
            <rect x="0" y="2" width="18" height="16" rx="2" fill="#16a34a" stroke="#ffffff" stroke-width="2" />
            <line x1="9" y1="2" x2="9" y2="18" stroke="#fde68a" stroke-width="2.5" />
            <line x1="0" y1="10" x2="18" y2="10" stroke="#fde68a" stroke-width="2.5" />
          </g>
          <!-- Holly sticker bottom left -->
          <g transform="translate(26,246)">
            <ellipse cx="-6" cy="0" rx="7" ry="4" fill="#16a34a" transform="rotate(-24 -6 0)" />
            <ellipse cx="6" cy="0" rx="7" ry="4" fill="#15803d" transform="rotate(24 6 0)" />
            <circle cx="0" cy="1" r="3" fill="#dc2626" />
          </g>
          <!-- Gold star sticker bottom right -->
          <path d="M210 236 l3 6 6.8 1 -5 4.8 1.2 6.8 -6-3.2 -6 3.2 1.2-6.8 -5-4.8 6.8-1z" fill="#eab308" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round" />
        </svg>`;
    case "gingerbread-cozy":
      return `
        <svg class="polaroid-svg-overlay" viewBox="0 0 240 280" aria-hidden="true">
          <!-- White icing scalloped dots -->
          <rect x="8" y="8" width="224" height="264" rx="8" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-dasharray="1 8" stroke-linecap="round" opacity="0.92" />
          <!-- Peppermint swirl sticker -->
          <g transform="translate(28,248)">
            <circle cx="0" cy="0" r="8" fill="#ffffff" stroke="#b91c1c" stroke-width="1.6" />
            <path d="M0,0 Q4,-4 6,0 M0,0 Q-4,4 -6,0 M0,0 Q4,4 0,6 M0,0 Q-4,-4 0,-6" fill="none" stroke="#dc2626" stroke-width="1.5" stroke-linecap="round" />
          </g>
          <!-- Heart cookie bottom right -->
          <path d="M210 243 c-2-4 -7.5-3 -7.5 1.5 c0 3.8 7.5 8 7.5 8 s7.5-4.2 7.5-8 c0-4.5 -5.5-5.5 -7.5-1.5z" fill="#b91c1c" stroke="#ffffff" stroke-width="1.2" />
        </svg>`;
  }
}

export function renderPolaroidCoverHtml(
  photoSrc: string,
  photoNaturalWidth: number,
  photoNaturalHeight: number,
  config: PolaroidCoverConfig,
  compact = false
): string {
  const frame = getPolaroidFrame(config.frameId);
  const slotW = 100;
  const slotH = 96;
  const placement = computePhotoCoverPlacement(
    photoNaturalWidth,
    photoNaturalHeight,
    slotW,
    slotH,
    config.crop
  );
  const widthPct = (placement.drawW / slotW) * 100;
  const heightPct = (placement.drawH / slotH) * 100;
  const leftPct = (placement.dx / slotW) * 100;
  const topPct = (placement.dy / slotH) * 100;
  const safeCaption = escapeHtml(config.caption.trim());
  const overlaySvg = renderFrameOverlaySvg(frame.id);

  return `
    <div class="scrapbook-cover scrapbook-theme-${escapeHtml(config.cardTheme)}${compact ? " is-compact" : ""}">
      <div class="scrapbook-sparkles" aria-hidden="true"></div>
      <div
        class="polaroid-card polaroid-frame-${escapeHtml(frame.id)}"
        style="--polaroid-bg:${frame.frameBg};--polaroid-border:${frame.frameBorder};--polaroid-caption:${frame.captionColor};--polaroid-tilt:${compact ? 0 : frame.tiltDeg}deg;"
      >
        <div class="polaroid-photo-window">
          <img
            src="${escapeHtml(photoSrc)}"
            alt="Personalized holiday photo"
            draggable="false"
            style="width:${widthPct.toFixed(3)}%;height:${heightPct.toFixed(3)}%;left:${leftPct.toFixed(3)}%;top:${topPct.toFixed(3)}%;"
          />
          <div class="polaroid-photo-gloss" aria-hidden="true"></div>
        </div>
        <div class="polaroid-chin">
          <span class="polaroid-caption-text">${safeCaption || (compact ? "" : "&nbsp;")}</span>
        </div>
        ${overlaySvg}
      </div>
    </div>
  `;
}

/* ---------------- Canvas 2D Renderer (PNG Export & Email Embed) ---------------- */

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
  stroke?: string
): void {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawSnowflake(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, r * 0.18);
  ctx.lineCap = "round";
  for (let i = 0; i < 4; i += 1) {
    const angle = (Math.PI / 4) * i;
    const dx = Math.cos(angle) * r;
    const dy = Math.sin(angle) * r;
    ctx.beginPath();
    ctx.moveTo(cx - dx, cy - dy);
    ctx.lineTo(cx + dx, cy + dy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  stroke?: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, size * 0.35);
  ctx.bezierCurveTo(-size * 0.9, -size * 0.35, -size * 0.45, -size * 1.05, 0, -size * 0.4);
  ctx.bezierCurveTo(size * 0.45, -size * 1.05, size * 0.9, -size * 0.35, 0, size * 0.35);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  ctx.restore();
}

function drawBow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  ribbonColor: string,
  tailColor: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Tails
  ctx.fillStyle = tailColor;
  ctx.beginPath();
  ctx.moveTo(-2, 2);
  ctx.lineTo(-14, 21);
  ctx.lineTo(-5, 18);
  ctx.lineTo(0, 4);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(2, 2);
  ctx.lineTo(14, 21);
  ctx.lineTo(5, 18);
  ctx.lineTo(0, 4);
  ctx.closePath();
  ctx.fill();

  // Loops
  ctx.fillStyle = ribbonColor;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-18, -14, -28, 0, -18, 8);
  ctx.bezierCurveTo(-11, 13, -2, 5, 0, 1);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(18, -14, 28, 0, 18, 8);
  ctx.bezierCurveTo(11, 13, 2, 5, 0, 1);
  ctx.closePath();
  ctx.fill();

  // Knot
  ctx.beginPath();
  ctx.arc(0, 1, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#fda4af";
  ctx.fill();
  ctx.strokeStyle = tailColor;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawFrameCanvasDecorations(
  ctx: CanvasRenderingContext2D,
  frameId: PolaroidFrameId,
  fw: number,
  fh: number
): void {
  const sx = fw / 240;
  const sy = fh / 280;

  ctx.save();
  ctx.scale(sx, sy);

  switch (frameId) {
    case "classic-polaroid": {
      ctx.save();
      ctx.translate(120, 5);
      ctx.rotate(-0.035);
      ctx.fillStyle = "rgba(245, 229, 190, 0.76)";
      ctx.fillRect(-32, -8, 64, 17);
      ctx.strokeStyle = "rgba(180, 155, 110, 0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(-32, -8, 64, 17);
      ctx.restore();
      drawStar(ctx, 206, 248, 9, 4, "#d4a353");
      ctx.beginPath();
      ctx.arc(34, 249, 3, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(185, 28, 28, 0.72)";
      ctx.fill();
      break;
    }
    case "christmas-doodle": {
      // Doodle pine tree top-left
      ctx.strokeStyle = "#15803d";
      ctx.lineWidth = 1.8;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(22, 8);
      ctx.lineTo(14, 22);
      ctx.lineTo(30, 22);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(22, 15);
      ctx.lineTo(13, 28);
      ctx.lineTo(31, 28);
      ctx.closePath();
      ctx.stroke();
      ctx.strokeStyle = "#78350f";
      ctx.beginPath();
      ctx.moveTo(22, 28);
      ctx.lineTo(22, 32);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(22, 8, 2, 0, Math.PI * 2);
      ctx.fillStyle = "#d4a353";
      ctx.fill();

      // Candy cane top-right
      ctx.save();
      ctx.translate(214, 16);
      ctx.rotate(0.28);
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(0, -2);
      ctx.arc(5, -2, 5, Math.PI, 0, false);
      ctx.stroke();
      ctx.restore();

      drawStar(ctx, 210, 244, 7.5, 3.3, "#d4a353");
      drawSnowflake(ctx, 26, 244, 6.5, "#0284c7");

      // Holly doodle
      ctx.fillStyle = "#15803d";
      ctx.beginPath();
      ctx.ellipse(180, 258, 6, 3.2, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#dc2626";
      ctx.beginPath();
      ctx.arc(185, 258, 2.7, 0, Math.PI * 2);
      ctx.arc(190, 259.5, 2.7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "red-pink-merry": {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "rgba(244, 63, 94, 0.72)";
      ctx.lineWidth = 1.4;
      drawRoundedRectPath(ctx, 8, 8, 224, 264, 8);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(120, 5);
      ctx.rotate(-0.025);
      ctx.fillStyle = "rgba(253, 164, 175, 0.9)";
      drawRoundedRectPath(ctx, -36, -8, 72, 16, 3);
      ctx.fill();
      ctx.restore();

      drawHeart(ctx, 28, 247, 8, "#e11d48");
      drawHeart(ctx, 210, 248, 6, "#fb7185");
      break;
    }
    case "scrapbook-washi": {
      // Top-left red polka dot washi tape
      ctx.save();
      ctx.translate(22, 12);
      ctx.rotate(-0.48);
      ctx.fillStyle = "rgba(185, 28, 28, 0.88)";
      ctx.fillRect(-24, -8, 52, 16);
      ctx.fillStyle = "#fde68a";
      [-12, 0, 12].forEach((cx) => {
        ctx.beginPath();
        ctx.arc(cx, 0, 2, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      // Top-right green striped washi tape
      ctx.save();
      ctx.translate(216, 12);
      ctx.rotate(0.45);
      ctx.fillStyle = "rgba(22, 101, 52, 0.88)";
      ctx.fillRect(-26, -8, 52, 16);
      ctx.strokeStyle = "rgba(187, 247, 208, 0.75)";
      ctx.lineWidth = 1.5;
      [-16, -4, 8].forEach((lx) => {
        ctx.beginPath();
        ctx.moveTo(lx, -8);
        ctx.lineTo(lx + 6, 8);
        ctx.stroke();
      });
      ctx.restore();

      // Bottom-right stamp sticker
      ctx.save();
      ctx.translate(206, 248);
      ctx.rotate(-0.1);
      ctx.fillStyle = "#fffaf0";
      ctx.fillRect(-20, -16, 40, 32);
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = "#b91c1c";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-20, -16, 40, 32);
      ctx.setLineDash([]);
      ctx.fillStyle = "#b91c1c";
      ctx.font = "700 6.5px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("DEC 25", 0, -2);
      ctx.fillStyle = "#166534";
      ctx.font = "700 6px sans-serif";
      ctx.fillText("JOY MAIL", 0, 8);
      ctx.restore();
      break;
    }
    case "coquette-bow": {
      ctx.strokeStyle = "#f9a8d4";
      ctx.lineWidth = 1.3;
      drawRoundedRectPath(ctx, 10, 10, 220, 260, 10);
      ctx.stroke();
      drawBow(ctx, 120, 12, 0.95, "#e11d48", "#be123c");
      drawBow(ctx, 28, 244, 0.65, "#f472b6", "#be123c");
      ctx.fillStyle = "#f472b6";
      ctx.beginPath();
      ctx.arc(212, 244, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#be123c";
      ctx.beginPath();
      ctx.arc(203, 252, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "snowy-frost": {
      drawSnowflake(ctx, 22, 18, 8, "rgba(2, 132, 199, 0.85)");
      drawSnowflake(ctx, 218, 20, 6.5, "rgba(2, 132, 199, 0.85)");
      drawSnowflake(ctx, 28, 248, 7, "rgba(2, 132, 199, 0.85)");
      drawSnowflake(ctx, 212, 246, 6, "rgba(2, 132, 199, 0.85)");
      ctx.fillStyle = "#7dd3fc";
      ctx.beginPath();
      ctx.arc(62, 14, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#bae6fd";
      ctx.beginPath();
      ctx.arc(178, 12, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "vintage-heirloom": {
      ctx.strokeStyle = "rgba(180, 83, 9, 0.45)";
      ctx.lineWidth = 1;
      drawRoundedRectPath(ctx, 8, 8, 224, 264, 4);
      ctx.stroke();

      ctx.fillStyle = "rgba(92, 64, 40, 0.84)";
      [
        [15, 18, 33, 18, 15, 36],
        [225, 18, 207, 18, 225, 36],
        [15, 212, 33, 212, 15, 194],
        [225, 212, 207, 212, 225, 194]
      ].forEach(([x1, y1, x2, y2, x3, y3]) => {
        ctx.beginPath();
        ctx.moveTo(x1!, y1!);
        ctx.lineTo(x2!, y2!);
        ctx.lineTo(x3!, y3!);
        ctx.closePath();
        ctx.fill();
      });

      ctx.beginPath();
      ctx.arc(206, 248, 9, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(153, 27, 27, 0.9)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(206, 248, 6, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(253, 230, 138, 0.82)";
      ctx.lineWidth = 0.9;
      ctx.stroke();
      break;
    }
    case "festive-stickers": {
      // Ornament
      ctx.beginPath();
      ctx.arc(22, 24, 9, 0, Math.PI * 2);
      ctx.fillStyle = "#dc2626";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#d4a353";
      ctx.fillRect(19, 14, 6, 3);

      // Gift box
      ctx.fillStyle = "#16a34a";
      ctx.fillRect(206, 14, 18, 16);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.strokeRect(206, 14, 18, 16);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(214, 14, 2.5, 16);
      ctx.fillRect(206, 21, 18, 2.5);

      // Holly bottom left
      ctx.fillStyle = "#16a34a";
      ctx.beginPath();
      ctx.ellipse(20, 246, 7, 4, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#15803d";
      ctx.beginPath();
      ctx.ellipse(32, 246, 7, 4, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#dc2626";
      ctx.beginPath();
      ctx.arc(26, 247, 3, 0, Math.PI * 2);
      ctx.fill();

      drawStar(ctx, 210, 246, 9, 4, "#eab308", "#ffffff");
      break;
    }
    case "gingerbread-cozy": {
      ctx.save();
      ctx.setLineDash([1, 8]);
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
      ctx.lineWidth = 2.8;
      drawRoundedRectPath(ctx, 8, 8, 224, 264, 8);
      ctx.stroke();
      ctx.restore();

      // Peppermint swirl
      ctx.beginPath();
      ctx.arc(28, 248, 8, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#b91c1c";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].forEach((angle) => {
        ctx.beginPath();
        ctx.moveTo(28, 248);
        ctx.quadraticCurveTo(
          28 + Math.cos(angle + 0.5) * 4.5,
          248 + Math.sin(angle + 0.5) * 4.5,
          28 + Math.cos(angle) * 6.5,
          248 + Math.sin(angle) * 6.5
        );
        ctx.stroke();
      });

      drawHeart(ctx, 210, 248, 7.5, "#b91c1c", "#ffffff");
      break;
    }
  }

  ctx.restore();
}

export function drawPolaroidCoverToCanvas(
  ctx: CanvasRenderingContext2D,
  photo: CanvasImageSource,
  photoWidth: number,
  photoHeight: number,
  x: number,
  y: number,
  width: number,
  height: number,
  config: PolaroidCoverConfig
): void {
  const frame = getPolaroidFrame(config.frameId);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();

  // Cozy scrapbook backdrop matching selected card theme
  const backdropColors: Record<ThemeId, { top: string; bottom: string; dot: string }> = {
    classic: { top: "#8c1d24", bottom: "#5c1118", dot: "rgba(253, 230, 138, 0.22)" },
    emerald: { top: "#164e3b", bottom: "#0b291f", dot: "rgba(253, 230, 138, 0.25)" },
    frost: { top: "#1e3a8a", bottom: "#0f2352", dot: "rgba(224, 242, 254, 0.3)" }
  };
  const bg = backdropColors[config.cardTheme] ?? backdropColors.classic;
  const grad = ctx.createLinearGradient(x, y, x + width, y + height);
  grad.addColorStop(0, bg.top);
  grad.addColorStop(1, bg.bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, width, height);

  // Subtle festive twinkle dots on scrapbook paper
  ctx.fillStyle = bg.dot;
  const step = Math.max(26, Math.round(width / 11));
  for (let py = y + step * 0.5; py < y + height; py += step) {
    for (let px = x + step * 0.5; px < x + width; px += step) {
      ctx.beginPath();
      ctx.arc(px + ((Math.round(py) % 2) * step) / 2, py, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Polaroid card dimensions centered in pane
  const padRatio = 0.82;
  const targetRatio = 240 / 280;
  let fw = width * padRatio;
  let fh = fw / targetRatio;
  if (fh > height * 0.84) {
    fh = height * 0.84;
    fw = fh * targetRatio;
  }

  ctx.translate(x + width / 2, y + height / 2);
  ctx.rotate((frame.tiltDeg * Math.PI) / 180);

  const fx = -fw / 2;
  const fy = -fh / 2;

  // Drop shadow
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.38)";
  ctx.shadowBlur = Math.max(18, fw * 0.08);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(8, fh * 0.03);
  ctx.fillStyle = frame.frameBg;
  drawRoundedRectPath(ctx, fx, fy, fw, fh, Math.max(8, fw * 0.045));
  ctx.fill();
  ctx.restore();

  // Frame border
  ctx.strokeStyle = frame.frameBorder;
  ctx.lineWidth = Math.max(1.5, fw * 0.008);
  drawRoundedRectPath(ctx, fx, fy, fw, fh, Math.max(8, fw * 0.045));
  ctx.stroke();

  // Photo window opening (matches CSS 100:96 photo window & 7.5% top/side mat)
  const sidePad = fw * 0.075;
  const topPad = fw * 0.075;
  const slotW = fw - sidePad * 2;
  const slotH = slotW * 0.96;
  const slotX = fx + sidePad;
  const slotY = fy + topPad;

  const placement = computePhotoCoverPlacement(
    photoWidth,
    photoHeight,
    slotW,
    slotH,
    config.crop
  );

  ctx.save();
  drawRoundedRectPath(ctx, slotX, slotY, slotW, slotH, Math.max(4, fw * 0.02));
  ctx.clip();
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(slotX, slotY, slotW, slotH);
  ctx.drawImage(
    photo,
    slotX + placement.dx,
    slotY + placement.dy,
    placement.drawW,
    placement.drawH
  );
  ctx.restore();

  // Subtle inset photo border
  ctx.strokeStyle = "rgba(15, 23, 42, 0.1)";
  ctx.lineWidth = 1;
  drawRoundedRectPath(ctx, slotX, slotY, slotW, slotH, Math.max(4, fw * 0.02));
  ctx.stroke();

  // Decorative stickers, tape, bows, doodles on top of frame & photo corner edge
  ctx.save();
  ctx.translate(fx, fy);
  drawFrameCanvasDecorations(ctx, frame.id, fw, fh);
  ctx.restore();

  // Caption in Polaroid bottom chin
  const caption = config.caption.trim();
  if (caption) {
    ctx.fillStyle = frame.captionColor;
    const fontSize = Math.max(16, Math.round(fw * 0.088));
    ctx.font = `400 ${fontSize}px 'Great Vibes', 'Playfair Display', Georgia, cursive`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const chinCenterY = slotY + slotH + (fy + fh - (slotY + slotH)) * 0.5;
    ctx.fillText(caption, 0, chinCenterY, fw * 0.8);
  }

  ctx.restore();
}

export function renderPolaroidCoverDataUrl(
  photo: CanvasImageSource,
  photoWidth: number,
  photoHeight: number,
  config: PolaroidCoverConfig
): string {
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 840;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable.");
  }
  drawPolaroidCoverToCanvas(ctx, photo, photoWidth, photoHeight, 0, 0, canvas.width, canvas.height, config);
  return canvas.toDataURL("image/jpeg", 0.9);
}
