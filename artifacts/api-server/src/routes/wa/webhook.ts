import { Router, type IRouter } from "express";
import {
  getWebhookConfig,
  isValidWebhookUrl,
  setWebhookConfig,
} from "../../lib/whatsapp/session-manager.js";

const router: IRouter = Router();

// Get current webhook config
router.get("/webhook", (_req, res) => {
  const config = getWebhookConfig();
  if (!config) {
    res.json({ configured: false });
    return;
  }
  res.json({
    configured: true,
    url: config.url,
    hasSecret: !!config.secret,
  });
});

// Set webhook config
router.post("/webhook", (req, res) => {
  const { url, secret } = req.body as { url?: string; secret?: string };
  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "url is required" });
    return;
  }
  if (!isValidWebhookUrl(url)) {
    res.status(400).json({
      error:
        "Invalid webhook URL. Must be a public http/https URL (private/loopback addresses are not allowed).",
    });
    return;
  }
  setWebhookConfig({ url, secret });
  res.json({ success: true, url });
});

export default router;
