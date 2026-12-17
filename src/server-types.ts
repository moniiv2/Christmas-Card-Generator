export type EmailTheme = "classic" | "emerald" | "frost" | string;

export interface SendCardRequest {
  toEmail?: unknown;
  replyTo?: unknown;
  subject?: unknown;
  senderName?: unknown;
  receiverName?: unknown;
  message?: unknown;
  cardType?: unknown;
  theme?: unknown;
  imagePath?: unknown;
  customCoverDataUrl?: unknown;
  shareUrl?: unknown;
}

export type DeliveryMode = "resend" | "smtp" | "ethereal";

export interface SendCardResponse {
  ok: true;
  mode: DeliveryMode;
  messageId: string;
  replyToEmail: string;
  previewUrl?: string | false | null;
}

export interface ErrorResponse {
  ok: false;
  error: string;
  code?: string;
}

export interface HealthResponse {
  ok: true;
  authConfigured: boolean;
  deliveryMode: DeliveryMode;
}

export interface CardEmailTemplateInput {
  senderName: string;
  receiverName: string;
  message: string;
  theme: EmailTheme;
  hasAttachment: boolean;
}

export interface EmailThemePalette {
  outerBg: string;
  cardBg: string;
  accent: string;
  heading: string;
  text: string;
  muted: string;
  border: string;
}
