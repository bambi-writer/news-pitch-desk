# 02 · Calendly API: auth, endpoints, limits, webhooks

Evidence legend: **[V]** verified in official docs, **[R]** recommendation, **[U]** unverified. Sources in doc 10.

## 1. Do we need an API key?

**Yes, if we use the REST API; no, if we only embed.**

| Approach | Credential |
|---|---|
| Calendly **embed** (inline / popup / button) | None **[V]** |
| REST API v2 for our own organization | **Personal access token (PAT)**, created in Calendly → Developer tools → Personal access tokens **[V]** |
| REST API on behalf of *other* Calendly users | OAuth 2.1 app **[V]** |

Calendly's own guidance: PATs are for "an internal or private application that only your team will use"; OAuth is for "a public application that many Calendly users will use". The scheduling guide adds: "To use the API on behalf of other users, you need an OAuth app… An owner or admin of a Calendly organization can instead use a personal access token to use the API for their organization." **[V]**

**Recommendation [R]:** a PAT owned by an org owner/admin (ideally a shared service identity, not the Dean's personal login), stored as a Netlify env var, used **only from Netlify Functions**. Reasons: one organization, internal app, and no OAuth redirect plumbing.

**Ops risks [V]:** both PATs and OAuth tokens are **revoked** when the account's login email, password or login method changes, and can be revoked manually. A rotated password silently breaks the app, so monitor 401s and alert.

## 2. Plan requirements (the real constraint)

- API access works on **any** plan including Free, except a few Enterprise-only endpoints (activity log, delete invitee data, delete scheduled event data). **[V]**
- Webhooks are on all plans, but you can subscribe only to events whose feature your plan includes; otherwise `403`. Organization-scope subscriptions require org admin/owner. **[V]**
- **But the booking endpoint is rate-limited by plan [V]:**

| Endpoint | Tier | Limit |
|---|---|---|
| Create Event Invitee | Free / Trial | **5 per user per day** |
| Create Event Invitee | Paid, non-Enterprise | 10/min, 50/hour, **100/day** per user |
| Create Event Invitee | Enterprise | 500/min per user |
| All other endpoints | Free | 50 requests/user/min |
| All other endpoints | Paid | 500 requests/user/min |
| OAuth token requests | any | 8 per user per minute |

Rate limits are per *user* (the token's owner). On `429`, wait for `X-RateLimit-Reset` seconds and use exponential backoff; every response carries `X-RateLimit-Limit/Remaining/Reset`. A podcast app will rarely exceed 100 bookings/day, so a **paid plan is fine; Free (5/day) is a hard blocker for anything beyond a pilot.** Ask which plan the college has (doc 10).

## 3. Endpoints we need **[V]**

Base URL `https://api.calendly.com`. Header `Authorization: Bearer <token>`.

| Purpose | Endpoint | Scope / notes |
|---|---|---|
| Current user + org URIs | `GET /users/me` | `uri`, `current_organization` |
| List event types | `GET /event_types?user=…` | Map shows → event type URI |
| Availability | `GET /event_type_available_times` | `start_time`+`end_time` required, ≤ 31 days |
| **Book** | `POST /invitees` | `scheduled_events:write` |
| Read invitee | `GET /scheduled_events/{uuid}/invitees/{uuid}` | Full details not in webhook payload |
| Cancel event | `POST /scheduled_events/{uuid}/cancellation` | Cancels the *event*, not one invitee of a group event |
| Webhooks | `POST/GET/DELETE /webhook_subscriptions` | See §5 |

**`POST /invitees` body (minimum, per the guide's QA checklist):** `event_type` (URI), `start_time` (UTC ISO-8601, `…Z`), `invitee { name, email, timezone }` (IANA zone). Optional: `location{kind,…}`, `questions_and_answers[]`, `tracking{utm_*, salesforce_uuid}`, `event_guests[]` (max 10). Response: scheduled event URI, `status`, `timezone`, `cancel_url`, `reschedule_url`, Q&A, timestamps.

**Gotchas [V]:**
- Location: "required unless the Event Type does not specify a location, in which case it must be omitted"; must include `location.kind`; if the host's kind needs invitee input (`ask_invitee`, `outbound_call`, multiple custom/physical locations) the invitee supplies `location.location`; **do not send location for round-robin event types.**
- **No API endpoint reschedules** an event. Use the `reschedule_url` (also in webhook payloads). A reschedule produces a *new* invitee with a new URI.
- Single-use scheduling links expire after 90 days.
- Errors: 400 validation → re-collect; 401 → token invalid/revoked; 403 → scope/policy; 404 → event type or slot gone, re-query availability; 5xx → retry with backoff.
- Logs must redact PII (Calendly's own QA checklist).

**Fields [U]:** the invitee object's six sub-properties and the 25-property response were collapsed in the docs page we scraped; the field list above comes from the guide text. The build team should read the OpenAPI/reference page directly before coding the types.

## 4. Booking sequence **[R]**

```
producer clicks Confirm
 → server loads request, picks event type URI
 → GET /event_type_available_times (narrow window around chosen slot)
 → if slot missing: return "slot taken", status stays slot_proposed
 → POST /invitees { event_type, start_time, invitee, questions_and_answers, event_guests, tracking.utm_content = requestId }
 → store scheduledEvent/invitee URIs + cancel/reschedule URLs
 → status = booked
```

Idempotency: our request ID in `tracking.utm_content` lets a retry detect an already-created booking by listing event invitees before re-posting. **[U]** untested whether `POST /invitees` dedupes on its own; assume it does not.

## 5. Webhooks **[V]**

- Create with `POST /webhook_subscriptions` (`url`, `events[]`, `organization`, `scope`: `organization|user|group`, optional `user`, `signing_key`). `signing_key` is **write-only**: store it when you create the subscription.
- Events we want: `invitee.created`, `invitee.canceled` (auth scope `scheduled_events:read`). Others exist (no-shows, event type changes, meeting recaps, routing forms, contacts).
- Callback must be public; **one subscription per callback URL per user per org**, so put all events on one subscription.
- Signature header `Calendly-Webhook-Signature: t=<unix>,v1=<hex>`; verify `HMAC-SHA256(key, "<t>." + raw_body)`.
- Respond `2xx` fast. Timeouts: 10 s connect, 15 s read. Redirects and non-2xx count as failures. `410 Gone` deletes the subscription. Retries with exponential backoff for up to **24 h**, then the subscription is **disabled** (delete and recreate it).
- Expect **duplicates and out-of-order delivery**. Idempotency key for `invitee.*`: `payload.uri` + `event`.
- Webhook payloads omit some invitee details; fetch the invitee URI for the rest.

```ts
// netlify/functions/calendly-webhook.mts  (sketch [R])
import { createHmac, timingSafeEqual } from "node:crypto";

export default async (req: Request) => {
  const raw = await req.text();                       // raw body, not re-serialized JSON
  const header = req.headers.get("Calendly-Webhook-Signature") ?? "";
  const { t, v1 } = Object.fromEntries(header.split(",").map(p => p.split("=")));
  const expected = createHmac("sha256", process.env.CALENDLY_WEBHOOK_KEY!).update(`${t}.${raw}`).digest("hex");
  const ok = v1 && v1.length === expected.length &&
             timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
  if (!ok || Math.abs(Date.now() / 1000 - Number(t)) > 300) return new Response("bad signature", { status: 401 });
  // dedupe on payload.uri + event, enqueue work, return fast
  return new Response(null, { status: 200 });
};
export const config = { path: "/api/calendly-webhook", method: "POST" };
```

(The 300-second replay tolerance is our choice **[R]**, not a Calendly requirement.)

## 6. OAuth, if we ever need it **[V]**

Create an OAuth app in Developer tools. Access tokens last **2 hours**; refresh tokens don't expire until used; 8 token requests/user/minute. The client secret and (for OAuth apps) the webhook signing key are shown **once** at app creation.

## 7. Other Calendly surfaces

- **Calendly MCP server** for AI apps was announced on the developer site **[V]**; not needed here (our server calls REST directly) but relevant if agents should read availability conversationally later.
- **Buzzword CRM** (github.com/calendly/buzzwordcrm) is Calendly's working reference app for scheduling use cases. **[V]**

## 8. Env vars

`CALENDLY_PAT`, `CALENDLY_WEBHOOK_KEY`, `CALENDLY_ORG_URI`, `CALENDLY_EVENT_TYPE_OFFICE_HOURS`, `CALENDLY_EVENT_TYPE_MATTERS` (all Functions scope; see doc 05 on env-var handling).
