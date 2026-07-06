import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  type WASocket,
  type ConnectionState,
  isJidBroadcast,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import QRCode from "qrcode";
import path from "path";
import fs from "fs/promises";
import { logger } from "../logger.js";
import type { SessionInfo, SessionStatus, WebhookConfig } from "./types.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SESSIONS_DIR = path.resolve("./data/sessions");

/** Maximum number of concurrent sessions. Prevents resource exhaustion. */
const MAX_SESSIONS = 20;

/** Reconnect back-off: base ms, factor, max ms, max attempts. */
const RECONNECT_BASE_MS = 2_000;
const RECONNECT_FACTOR = 2;
const RECONNECT_MAX_MS = 60_000;
const RECONNECT_MAX_ATTEMPTS = 8;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Only allow safe, filesystem-neutral session IDs. */
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidSessionId(id: string): boolean {
  return SESSION_ID_RE.test(id) && !id.includes("..");
}

/** Allow only http/https webhook URLs with public (non-private) hosts. */
export function isValidWebhookUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  // Block private/loopback ranges
  const blocked =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.startsWith("10.") ||
    host.startsWith("169.254.") || // link-local / cloud metadata
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.endsWith(".internal") ||
    host.endsWith(".local");
  return !blocked;
}

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

interface SessionEntry {
  info: SessionInfo;
  socket?: WASocket;
  reconnectAttempts: number;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  reconnecting: boolean;
}

let webhookConfig: WebhookConfig | null = null;
const sessions = new Map<string, SessionEntry>();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function ensureDir(dir: string) {
  await fs.mkdir(dir, { recursive: true });
}

/** Deliver a webhook event. Retries once on non-2xx or network error. */
async function deliverWebhook(event: string, payload: unknown) {
  if (!webhookConfig) return;
  const body = JSON.stringify({ event, ...(payload as object) });
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (webhookConfig.secret) headers["X-WA-Secret"] = webhookConfig.secret;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(webhookConfig.url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return;
      logger.warn(
        { event, status: res.status, attempt },
        "Webhook returned non-2xx",
      );
    } catch (err) {
      logger.error({ err, event, attempt }, "Webhook delivery error");
    }
    if (attempt < 2) await sleep(1_500);
  }
}

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function normalizeJid(to: string): string {
  if (to.includes("@")) return to;
  const digits = to.replace(/\D/g, "");
  return `${digits}@s.whatsapp.net`;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function getWebhookConfig(): WebhookConfig | null {
  return webhookConfig;
}

export function setWebhookConfig(config: WebhookConfig) {
  webhookConfig = config;
}

export function listSessions(): SessionInfo[] {
  return Array.from(sessions.values()).map((s) => ({ ...s.info }));
}

export function getSession(sessionId: string): SessionInfo | null {
  const entry = sessions.get(sessionId);
  return entry ? { ...entry.info } : null;
}

// ---------------------------------------------------------------------------
// Session lifecycle
// ---------------------------------------------------------------------------

/** Detach the socket without logging out (for reconnect / graceful stop). */
async function detachSocket(entry: SessionEntry, logout = false) {
  if (entry.reconnectTimer) {
    clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = undefined;
  }
  const sock = entry.socket;
  if (!sock) return;
  entry.socket = undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (sock.ev as any)?.removeAllListeners?.();
  try {
    if (logout) {
      await sock.logout();
    } else {
      sock.end(undefined);
    }
  } catch {
    // ignore errors during teardown
  }
}

export async function deleteSession(sessionId: string) {
  const entry = sessions.get(sessionId);
  if (!entry) return;
  entry.reconnecting = false;
  await detachSocket(entry, /* logout= */ true);
  sessions.delete(sessionId);
  const authDir = path.join(SESSIONS_DIR, sessionId, "auth");
  await fs.rm(authDir, { recursive: true, force: true }).catch(() => null);
}

function scheduleReconnect(sessionId: string) {
  const entry = sessions.get(sessionId);
  if (!entry || !entry.reconnecting) return;

  entry.reconnectAttempts += 1;
  if (entry.reconnectAttempts > RECONNECT_MAX_ATTEMPTS) {
    logger.warn({ sessionId }, "Max reconnect attempts reached");
    entry.info.status = "failed";
    entry.reconnecting = false;
    return;
  }

  const delay = Math.min(
    RECONNECT_BASE_MS * Math.pow(RECONNECT_FACTOR, entry.reconnectAttempts - 1),
    RECONNECT_MAX_MS,
  );

  logger.info(
    { sessionId, attempt: entry.reconnectAttempts, delayMs: delay },
    "Scheduling reconnect",
  );

  entry.reconnectTimer = setTimeout(() => {
    if (!sessions.has(sessionId)) return;
    startSocket(sessionId).catch((err) => {
      logger.error({ err, sessionId }, "Reconnect attempt failed");
    });
  }, delay);
}

async function startSocket(sessionId: string) {
  const entry = sessions.get(sessionId);
  if (!entry) return;

  await detachSocket(entry, /* logout= */ false);

  const authDir = path.join(SESSIONS_DIR, sessionId, "auth");
  await ensureDir(authDir);

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  entry.info.status = "connecting";
  entry.info.qr = undefined;

  const socket = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    browser: ["WA Gateway", "Chrome", "1.0.0"],
    logger: logger.child({ module: "baileys" }) as never,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
  });

  entry.socket = socket;

  socket.ev.on("creds.update", saveCreds);

  socket.ev.on(
    "connection.update",
    async (update: Partial<ConnectionState>) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const dataUrl = await QRCode.toDataURL(qr);
          entry.info.qr = dataUrl;
          entry.info.status = "qr_ready";
          logger.info({ sessionId }, "QR code ready");
          await deliverWebhook("qr_ready", { sessionId, qr: dataUrl });
        } catch (err) {
          logger.error({ err, sessionId }, "Failed to generate QR code");
        }
      }

      if (connection === "close") {
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
        const isLoggedOut =
          statusCode === DisconnectReason.loggedOut ||
          statusCode === DisconnectReason.forbidden;

        logger.info({ sessionId, statusCode, isLoggedOut }, "Connection closed");

        if (isLoggedOut) {
          entry.info.status = "disconnected";
          entry.info.qr = undefined;
          entry.reconnecting = false;
          entry.socket = undefined;
          await deliverWebhook("disconnected", { sessionId, statusCode });
        } else if (entry.reconnecting) {
          entry.info.status = "connecting";
          entry.info.qr = undefined;
          scheduleReconnect(sessionId);
        }
      }

      if (connection === "open") {
        entry.info.status = "connected";
        entry.info.qr = undefined;
        entry.info.connectedAt = new Date();
        entry.info.phoneNumber = socket.user?.id?.split(":")[0];
        entry.reconnectAttempts = 0; // reset on successful connection
        logger.info(
          { sessionId, phoneNumber: entry.info.phoneNumber },
          "Connected",
        );
        await deliverWebhook("connected", {
          sessionId,
          phoneNumber: entry.info.phoneNumber,
        });
      }
    },
  );

  socket.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      if (isJidBroadcast(msg.key.remoteJid ?? "")) continue;

      const payload = {
        sessionId,
        from: msg.key.remoteJid,
        messageId: msg.key.id,
        timestamp: msg.messageTimestamp,
        message: msg.message,
      };

      logger.info({ sessionId, from: msg.key.remoteJid }, "Incoming message");
      await deliverWebhook("message", payload);
    }
  });
}

export async function createSession(sessionId: string): Promise<SessionInfo> {
  if (sessions.size >= MAX_SESSIONS) {
    throw new Error(`Session limit reached (max ${MAX_SESSIONS})`);
  }

  const existing = sessions.get(sessionId);
  if (existing) {
    // Already connected or waiting for QR — return current state
    if (
      existing.info.status === "connected" ||
      existing.info.status === "qr_ready" ||
      existing.info.status === "connecting"
    ) {
      return { ...existing.info };
    }
    // Restart a failed/disconnected session
    existing.reconnectAttempts = 0;
    existing.reconnecting = true;
    await startSocket(sessionId);
    return { ...existing.info };
  }

  const info: SessionInfo = {
    sessionId,
    status: "connecting",
  };
  const entry: SessionEntry = {
    info,
    reconnectAttempts: 0,
    reconnecting: true,
  };
  sessions.set(sessionId, entry);

  await startSocket(sessionId);
  return { ...info };
}

// ---------------------------------------------------------------------------
// Messaging
// ---------------------------------------------------------------------------

export async function sendMessage(params: {
  sessionId: string;
  to: string;
  type: "text" | "image" | "video" | "document";
  text?: string;
  caption?: string;
  mediaUrl?: string;
  filename?: string;
  mimetype?: string;
}) {
  const entry = sessions.get(params.sessionId);
  if (!entry) {
    const err = new Error(`Session "${params.sessionId}" not found`);
    (err as Error & { statusCode: number }).statusCode = 404;
    throw err;
  }
  if (entry.info.status !== "connected" || !entry.socket) {
    const err = new Error(
      `Session "${params.sessionId}" is not connected (status: ${entry.info.status})`,
    );
    (err as Error & { statusCode: number }).statusCode = 409;
    throw err;
  }

  const jid = normalizeJid(params.to);

  let content: Parameters<WASocket["sendMessage"]>[1];

  switch (params.type) {
    case "text":
      if (!params.text) throw new Error("text is required for type=text");
      content = { text: params.text };
      break;
    case "image":
      if (!params.mediaUrl)
        throw new Error("mediaUrl is required for type=image");
      content = { image: { url: params.mediaUrl }, caption: params.caption };
      break;
    case "video":
      if (!params.mediaUrl)
        throw new Error("mediaUrl is required for type=video");
      content = { video: { url: params.mediaUrl }, caption: params.caption };
      break;
    case "document":
      if (!params.mediaUrl)
        throw new Error("mediaUrl is required for type=document");
      content = {
        document: { url: params.mediaUrl },
        caption: params.caption,
        fileName: params.filename ?? "file",
        mimetype: params.mimetype ?? "application/octet-stream",
      };
      break;
    default:
      throw new Error(`Unknown message type: ${params.type}`);
  }

  const result = await entry.socket.sendMessage(jid, content);
  return {
    messageId: result?.key?.id,
    to: jid,
    timestamp: Date.now(),
  };
}
