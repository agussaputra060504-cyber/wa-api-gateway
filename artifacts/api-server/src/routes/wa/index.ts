import { Router, type IRouter } from "express";
import sessionsRouter from "./sessions.js";
import messagesRouter from "./messages.js";
import webhookRouter from "./webhook.js";

const router: IRouter = Router();

router.use(sessionsRouter);
router.use(messagesRouter);
router.use(webhookRouter);

export default router;
