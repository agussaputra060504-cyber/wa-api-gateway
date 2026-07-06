import { Router, type IRouter } from "express";
import {
  createSession,
  deleteSession,
  getSession,
  isValidSessionId,
  listSessions,
} from "../../lib/whatsapp/session-manager.js";

const router: IRouter = Router();

// List all sessions
router.get("/sessions", (_req, res) => {
  res.json({ sessions: listSessions() });
});

// Create / start a session
router.post("/sessions", async (req, res) => {
  const { sessionId } = req.body as { sessionId?: string };
  if (!sessionId || typeof sessionId !== "string") {
    res.status(400).json({ error: "sessionId is required" });
    return;
  }
  if (!isValidSessionId(sessionId)) {
    res.status(400).json({
      error:
        "sessionId must be 1-64 characters and contain only a-z, A-Z, 0-9, _ or -",
    });
    return;
  }

  try {
    const info = await createSession(sessionId);
    res.status(201).json({ session: info });
  } catch (err) {
    req.log.error({ err }, "Failed to create session");
    const message =
      err instanceof Error ? err.message : "Failed to create session";
    res.status(500).json({ error: message });
  }
});

// Get a single session
router.get("/sessions/:sessionId", (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) {
    res.status(400).json({ error: "Invalid sessionId" });
    return;
  }
  const session = getSession(sessionId);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  res.json({ session });
});

// Get QR code for a session
router.get("/sessions/:sessionId/qr", (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) {
    res.status(400).json({ error: "Invalid sessionId" });
    return;
  }
  const session = getSession(sessionId);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  if (session.status !== "qr_ready" || !session.qr) {
    res.status(409).json({
      error: "QR code not available",
      status: session.status,
    });
    return;
  }

  const { format } = req.query;
  if (format === "image") {
    const base64Data = session.qr.replace(/^data:image\/png;base64,/, "");
    const buf = Buffer.from(base64Data, "base64");
    res.setHeader("Content-Type", "image/png");
    res.send(buf);
    return;
  }

  res.json({ sessionId, qr: session.qr });
});

// Delete / disconnect a session
router.delete("/sessions/:sessionId", async (req, res) => {
  const { sessionId } = req.params;
  if (!isValidSessionId(sessionId)) {
    res.status(400).json({ error: "Invalid sessionId" });
    return;
  }
  const session = getSession(sessionId);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  try {
    await deleteSession(sessionId);
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete session");
    res.status(500).json({ error: "Failed to delete session" });
  }
});

export default router;
