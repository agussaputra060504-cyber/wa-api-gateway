import { Router, type IRouter } from "express";
import { sendMessage } from "../../lib/whatsapp/session-manager.js";
import type { SendMessagePayload } from "../../lib/whatsapp/types.js";

const router: IRouter = Router();

// Send a message
router.post("/messages/send", async (req, res) => {
  const body = req.body as Partial<SendMessagePayload>;
  const { sessionId, to, type } = body;

  if (!sessionId) {
    res.status(400).json({ error: "sessionId is required" });
    return;
  }
  if (!to) {
    res.status(400).json({ error: "to is required" });
    return;
  }
  if (!type || !["text", "image", "video", "document"].includes(type)) {
    res.status(400).json({
      error: "type must be one of: text, image, video, document",
    });
    return;
  }
  if (type === "text" && !body.text) {
    res.status(400).json({ error: "text is required when type=text" });
    return;
  }
  if (["image", "video", "document"].includes(type) && !body.mediaUrl) {
    res.status(400).json({ error: "mediaUrl is required for media messages" });
    return;
  }

  try {
    const result = await sendMessage({
      sessionId,
      to,
      type,
      text: body.text,
      caption: body.caption,
      mediaUrl: body.mediaUrl,
      filename: body.filename,
      mimetype: body.mimetype,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    req.log.error({ err }, "Failed to send message");
    const message =
      err instanceof Error ? err.message : "Failed to send message";
    const statusCode =
      (err as Error & { statusCode?: number }).statusCode ?? 500;
    res.status(statusCode).json({ error: message });
  }
});

export default router;
