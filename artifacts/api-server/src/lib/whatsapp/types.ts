export type SessionStatus =
  | "connecting"
  | "qr_ready"
  | "connected"
  | "disconnected"
  | "failed";

export interface SessionInfo {
  sessionId: string;
  status: SessionStatus;
  qr?: string; // base64 PNG data URL
  phoneNumber?: string;
  connectedAt?: Date;
}

export interface WebhookConfig {
  url: string;
  secret?: string;
}

export interface SendMessagePayload {
  sessionId: string;
  to: string; // phone number e.g. "15551234567" or JID "15551234567@s.whatsapp.net"
  type: "text" | "image" | "video" | "document";
  text?: string;
  caption?: string;
  mediaUrl?: string;
  filename?: string; // for documents
  mimetype?: string; // for documents
}
