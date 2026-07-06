# WA API Gateway

A WhatsApp API Gateway built on Baileys (multi-device). Exposes a REST API for sending messages (text/media/document), managing sessions, and forwarding incoming messages to a webhook URL.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server
- `pnpm run typecheck` — full typecheck across all packages
- Session auth state is persisted to `./data/sessions/<sessionId>/auth/` (relative to the server's working directory)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + pino logging
- WhatsApp: `@whiskeysockets/baileys` (multi-device, open source)
- Build: esbuild (ESM bundle); Baileys is externalized

## Where things live

- `artifacts/api-server/src/lib/whatsapp/session-manager.ts` — session lifecycle, QR generation, webhook delivery, message sending
- `artifacts/api-server/src/lib/whatsapp/types.ts` — shared TypeScript types
- `artifacts/api-server/src/routes/wa/` — REST routes: sessions, messages, webhook
- `artifacts/api-server/build.mjs` — esbuild config; `@whiskeysockets/baileys` and `@hapi/boom` are externalized

## API Reference

All routes are prefixed with `/api/wa`.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/wa/sessions` | List all sessions |
| POST | `/api/wa/sessions` | Create/start a session `{ sessionId }` |
| GET | `/api/wa/sessions/:id` | Get session status |
| GET | `/api/wa/sessions/:id/qr` | Get QR code (JSON or `?format=image` for PNG) |
| DELETE | `/api/wa/sessions/:id` | Disconnect & delete session |
| POST | `/api/wa/messages/send` | Send message (see types below) |
| GET | `/api/wa/webhook` | Get webhook config |
| POST | `/api/wa/webhook` | Set webhook `{ url, secret? }` |

**Send message body:**
```json
{
  "sessionId": "my-session",
  "to": "15551234567",
  "type": "text",
  "text": "Hello!"
}
```
For `type=image/video/document` replace `text` with `mediaUrl` (public URL). Documents also accept `filename` and `mimetype`.

**Webhook events** (POSTed to your configured URL):
- `qr_ready` — `{ sessionId, qr }` (base64 PNG)
- `connected` — `{ sessionId, phoneNumber }`
- `disconnected` — `{ sessionId, statusCode }`
- `message` — `{ sessionId, from, messageId, timestamp, message }`

## Architecture decisions

- Sessions are in-memory (`Map`) with auth state persisted to disk — sessions survive server restarts.
- Baileys is externalized from the esbuild bundle (avoids bundling issues with its complex dep tree).
- Webhook delivery is fire-and-forget with a 10 s timeout; errors are logged but don't fail the incoming message handler.
- Reconnect logic: auto-reconnects on non-logout disconnects; marks session `failed`/`disconnected` on `loggedOut` or `forbidden`.

## Gotchas

- After creating a session, poll `GET /api/wa/sessions/:id` or use the webhook `qr_ready` event to get the QR code, then scan with the WhatsApp app.
- The `to` field accepts plain phone numbers (`15551234567`) or full JIDs (`15551234567@s.whatsapp.net`).
- Baileys and `@hapi/boom` must remain in the esbuild `external` array in `build.mjs`.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
