# 01 · Use case and booking workflow

> **Evidence legend** used across these docs: **[V]** = read in the official documentation on 2026-12-10 (URL in [10-sources-and-open-questions.md](../10-sources-and-open-questions.md)); **[R]** = our recommendation or design judgment; **[U]** = unverified, needs confirmation before anyone builds on it.

## 1. The problem

Booking a podcast recording today is a long email thread among at least four parties:

| Party | Needs |
|---|---|
| **Guest** (faculty, staff, alumni, external partner) | Pick a time, know what to prepare, suggest/see topics, get a script ahead of time |
| **Host** (Dean Gropper, for *Office Hours with Dean Gropper* and *Matters of Business*) | Calendar integrity, a script that sounds like the show, no scheduling admin |
| **Room holder / producer** | Room is free, equipment set, nothing double-booked |
| **Media relations** (the user) | Theme chosen early, guest prepped, content usable for press and LinkedIn |

The time sink is the *back and forth*: offering times → checking the room → checking the host → confirming → brainstorming a topic → writing questions → writing a script. The app should collapse that into one intake and one confirmation, with a generated draft script as the payoff for the guest.

## 2. Target flow (recommended design **[R]**)

```mermaid
stateDiagram-v2
  [*] --> Requested: guest submits intake
  Requested --> SlotProposed: producer shortlists 1-3 of guest's slots
  Requested --> NeedsNewTimes: none work
  NeedsNewTimes --> Requested: guest sends new slots
  SlotProposed --> Booked: producer confirms, app calls Calendly
  Booked --> ThemeLocked: theme agreed
  ThemeLocked --> ScriptDrafting: background job (Claude)
  ScriptDrafting --> ScriptInReview: draft saved
  ScriptInReview --> ScriptShared: producer approves
  Booked --> Cancelled: invitee.canceled webhook
  ScriptShared --> Recorded
  Recorded --> [*]
```

Step by step:

1. **Choose the show.** The app maps *Office Hours with Dean Gropper* / *Matters of Business* to a Calendly **event type URI** (`GET /event_types`). **[V]**
2. **Intake form (in the PWA, not Google Forms; see doc 03).** Name, email, affiliation type (faculty / staff / alumni / external), short bio, topic ideas, optional questions, accessibility needs, and **up to three preferred time slots** pulled live from `GET /event_type_available_times`. **[V]** (the endpoint requires `start_time` and `end_time`, max **31 days** per request).
3. **Store the request** (Netlify Blobs, doc 05) with status `requested`; notify the producer.
4. **Producer picks the slot** (checks the room holder out-of-band or via a room calendar; see §5) and clicks *Confirm*. The server re-checks availability, then books with `POST /invitees`. **[V]** Calendly's guidance: `start_time` "must correspond to a valid open slot at booking time", so slots offered earlier may be stale.
5. **Calendly does the rest** (confirmation email, calendar invites, reminders per event-type settings): "Standard notifications, calendar invites, reschedules, and workflows run as if booked via the Calendly UI." **[V]** The response returns `cancel_url` and `reschedule_url`, which we store and surface to the guest. **[V]**
6. **Webhook** `invitee.created` / `invitee.canceled` keeps our record in sync if someone cancels or reschedules inside Calendly. **[V]** (doc 02)
7. **Theme lock → script draft.** Once the theme is agreed, a **background function** calls Claude with the guest's bio, the theme, their questions and the show's format, and saves a **draft script** (doc 08 for timing). A human reviews it. **[R]**
8. **Share a script preview** with the guest through an unguessable, expiring link. **[R]**

### Why not just embed Calendly?

Calendly's embed (inline/popup/button) is the least work and needs **no API key** **[V]**, but it cannot (a) carry our custom intake, (b) let a guest submit *several candidate times*, (c) feed the script generator. It remains the **fallback** if the API path is blocked by plan limits (doc 02).

| Option | Effort | Collects topics/questions | Multiple candidate times | Script generation | Needs paid Calendly plan |
|---|---|---|---|---|---|
| A. Calendly embed only | Low | Only via Calendly invitee questions | No | Manual | No |
| **B. Own PWA intake + Calendly Scheduling API (recommended)** | Medium | Yes | Yes (stored by us) | Yes | Practically yes (rate limits, doc 02) |
| C. Fully custom availability from Google Calendar | High | Yes | Yes | Yes | No, but we re-implement what Calendly gives for free |

## 3. Mapping app needs to API fields **[V]** unless marked

| App need | Calendly call / field | Notes |
|---|---|---|
| List shows | `GET /event_types` (or `/event_types/{uuid}`) | Map show → event type URI once; cache |
| Offer real slots | `GET /event_type_available_times?event_type=…&start_time=…&end_time=…` | Window ≤ 31 days; UTC |
| Book | `POST /invitees` with `event_type`, `start_time` (UTC, trailing `Z`), `invitee{name,email,timezone}` | Scope `scheduled_events:write` |
| Topic / bio / questions into the booking | `questions_and_answers[] {question, answer, position}` | Only meaningful if matching questions exist on the event type **[U]**: confirm how unmatched Q&A is treated |
| Add producer / room holder to the invite | `event_guests[]` (emails, **max 10**) | Guests are CC'd on the event |
| Tie booking back to our request | `tracking.utm_*` (e.g. request ID in `utm_content`) | FAQ confirms UTM values flow to webhook payload and List Event Invitees |
| Guest self-service | response `cancel_url`, `reschedule_url` | **No reschedule API endpoint exists**; cancel is `POST` on the cancel-event endpoint |
| Sync changes | webhooks `invitee.created`, `invitee.canceled` | HMAC-signed, retried 24 h |
| Location | `location{kind, location}` | Required unless event type has no location; must not be sent for round-robin event types |
| SMS reminder | `invitee.text_reminder_number` (E.164) | Only if configured as a question on the event type |

**Not found in the docs we read [U]:** an API for Calendly "meeting polls" or for proposing multiple candidate times to an invitee. That is why candidate-time handling lives in *our* store.

## 4. Data model (starting point **[R]**)

```jsonc
// Blobs store "requests", key = request id (ULID)
{
  "id": "01J…",
  "status": "requested|slot_proposed|booked|theme_locked|script_drafting|script_in_review|script_shared|cancelled",
  "show": "office-hours | matters-of-business",
  "guest": { "name": "", "email": "", "type": "faculty|staff|alumni|external", "bio": "" },
  "preferredSlots": ["2026-12-14T15:00:00Z"],
  "topicIdeas": [""],
  "guestQuestions": [""],
  "theme": null,
  "room": { "number": null, "confirmedBy": null },   // README promises room number in the confirmation
  "calendly": { "eventTypeUri": "", "scheduledEventUri": null, "inviteeUri": null, "cancelUrl": null, "rescheduleUrl": null },
  "script": { "version": 0, "blobKey": null, "reviewedBy": null, "shareToken": null, "shareExpires": null },
  "audit": [{ "at": "", "who": "", "what": "" }]
}
```

## 5. The room problem (needs a decision)

Calendly books *people's calendars*, not rooms. Options **[R]**, none verified against Calendly docs:

1. Treat the room holder as a required host/co-host of the event type so a booking only exists if they are free. **[U]**: whether the university's plan supports collective/multi-host event types and how the API handles them.
2. Keep the room on a shared calendar that the producer's Calendly account reads for conflicts. **[U]**
3. Keep the room check manual: producer verifies before pressing *Confirm* (works in v1; the app's "slot proposed" state exists for this).

Recommend (3) for v1, with (1) investigated in parallel.

## 6. Script generation pipeline **[R]**

- **Inputs:** show format notes (segments, length), host voice guide, guest bio, theme, guest questions, any guest-provided links or facts.
- **Model choice (pricing from Anthropic's models page [V]):** Sonnet 5.5 ($2 / $10 per million input/output tokens) for the draft; Haiku 5.5 ($0.10 / $0.50) for topic triage or classification; Opus 5.5 ($4 / $20) only for a polish pass. A 6K-in / 3K-out script costs roughly **$0.04** on Sonnet.
- **Output:** intro, 5-8 questions with follow-ups, transition lines, close; plus a "facts to verify" list. The model must not invent biographical facts; anything not supplied by the guest is marked `[confirm]`.
- **Human gate:** the producer approves before the guest sees it.
- **Execution:** background function + Blobs job record (doc 08).

## 7. Privacy and governance flags **[U]**

- **Florida public records:** submissions held by a public university may be public records. Confirm retention and disclosure rules with the university records officer / counsel before storing guest data.
- **AI vendor policy:** confirm the university permits sending guest-supplied text to the Claude API and what data classification is allowed.
- **Minimize data:** collect only what the script needs; don't store phone numbers unless SMS reminders are used.
- **Calendly itself** stores invitee data; webhooks carry names/emails/answers, so use HTTPS callbacks (Calendly accepts plain HTTP, but advises against it). **[V]**
