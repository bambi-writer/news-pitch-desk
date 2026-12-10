# 03 · Google Forms API: is it a good fit?

Evidence legend: **[V]** verified in Google's docs, **[R]** recommendation, **[U]** unverified.

## Verdict **[R]**

**Skip Google Forms for v1.** Build the intake and questions form inside the PWA. The Forms API is built to *create and manage forms and read their responses*; it is not a way for our own UI to submit answers. If the team still wants Google Forms as an intake channel (for example, so staff can edit questions without code), use it **read-only**: the PWA links to the form, and a function reads responses.

## 1. What the API does **[V]**

"The Google Forms API is a RESTful interface that lets you create and modify forms and quizzes, retrieve form responses and quiz grades, set up quiz answer keys with automatic feedback, and receive push notifications."

Resources: `forms` (create, get, batchUpdate, setPublishSettings), `forms.responses` (get, list), `forms.watches` (create, delete, list, renew).

**We did not find a method that submits a response** in the guides and reference index we read **[U]**. Treat "can't submit via API" as likely but confirm in the REST reference before ruling it out finally.

## 2. Authentication: no API key

The Forms API is called with **OAuth 2.0 access tokens**, not an API key. Scopes **[V]**:

| Scope | Grants |
|---|---|
| `https://www.googleapis.com/auth/forms.body` | See, edit, create, delete forms |
| `https://www.googleapis.com/auth/forms.body.readonly` | Read forms |
| `https://www.googleapis.com/auth/forms.responses.readonly` | Read responses |

- Use the narrowest scope (`forms.responses.readonly` for reading answers). Google: "Scopes… should be narrowly defined." **[V]**
- The OAuth consent screen shows "This app isn't verified" for sensitive scopes until the app passes verification **[V]**; whether an *internal* Workspace app avoids that for our domain is **[U]**.
- A server-side function has no human to click "allow", so it needs a stored refresh token or a service account. The limits page notes "API calls by a service account are considered to be using a single account", so service accounts are supported **[V]**, but the exact sharing steps (share the form with the service account's email) are **[U]**. Verify with a prototype.

## 3. Behavior changes to know about **[V]**

- Forms created by the API **after June 30, 2026** are **unpublished by default** and accept no responses until you call `forms.setPublishSettings()`. (Today is after that date, so this applies.)
- To restrict who can respond, share with specific users via the Drive `permissions.create` method.

## 4. Quotas **[V]**

| Quota | Per minute per project | Per minute per user per project |
|---|---|---|
| Reads | 975 | 390 |
| "Expensive" reads (`forms.responses.list`) | 450 | 180 |
| Writes | 375 | 150 |

No daily cap if per-minute limits are respected; exceeding returns `429` → exponential backoff. The API is free.

## 5. Push notifications (watches) **[V]**

- Delivered through **Cloud Pub/Sub**, so you need a Google Cloud project and a topic.
- A watch lasts **one week**; you must **renew** it (a Netlify scheduled function could do that; scheduled functions are capped at 30 s, doc 05).
- Max **50 watches per event type per form** across all projects. A watch is suspended if the user who created it loses access or revokes the app.
- Pub/Sub → our function requires a push subscription to an HTTPS endpoint; setup detail **[U]**.

Simpler alternative: poll `forms.responses.list` on a schedule with a `filter` on timestamp. At our volume that is far inside quota.

## 6. When Google Forms *would* be worth it

| Situation | Use Forms? |
|---|---|
| Non-developers must edit questions often | Maybe, read-only |
| Responses must land in a Google Sheet for staff | Yes, but then skip the API; Sheets linking is built into Forms |
| We need conditional logic, validation and slot picking tied to Calendly availability | **No**, build in the PWA |
| External partners shouldn't need a Google login | PWA (Forms can be set to require sign-in) |

## 7. Build-team notes

- If Forms is used at all, keep it behind an adapter (`getIntakeResponses()`) so the PWA form can replace it without touching the rest.
- Never embed a Google Form in an iframe inside the PWA for accessibility reasons we can't control (see doc 09).
