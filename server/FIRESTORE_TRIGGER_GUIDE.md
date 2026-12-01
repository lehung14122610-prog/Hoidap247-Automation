# Firestore trigger → Worker realtime bridge

The Worker endpoint is `POST /api/internal/firestore-event`. It accepts only a body whose `X-Hoidap-Signature` is the base64url HMAC-SHA256 of the exact UTF-8 body using the Wrangler secret `FIRESTORE_WEBHOOK_SECRET`.

Deploy a Firestore-trigger Cloud Function in the Firebase project. It must post a minimal event, for example:

```json
{"collection":"changeRequests","operation":"updated","id":"abc"}
```

Do not post document contents, key data, prompts, profiles, answers or images. The Worker fans this out as an SSE invalidation event to authenticated Admin/Contributor dashboards, which reload a cursor-paginated Worker API.
