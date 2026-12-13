// Auth screens (Garnet), copy from docs/auth-screens.md. Each render(container) builds DOM with textContent only.
// Mounted by Pearl's router through `authRoutes` (src/auth/index.js).
import { getClient } from "./client.js";
import { AUTH_PATHS, SIGNUPS_OPEN, PASSWORD_MIN, RESEND_COOLDOWN_S, callbackUrl } from "./config.js";
import { h, authPage, banner, offlineBanner, field, passwordField, codeField, busy, isOffline, EMAIL_RE } from "./dom.js";
import { navigate, routeAfterSignIn, takeFlash, setFlash, getRole, signOut, getSignedInEmail, getTwoStepStatus } from "./session.js";
import { takeReturnPath, rememberReturnPath, safeReturnPath } from "./paths.js";
import { parseQrSvg, buildQrSvg, safeOtpauthUri, groupSecret, QR_ALT } from "./qr.js";

const T = {
  badLogin: "Email or password didn't work. Check them and try again.",
  notConfirmed: "Haven't confirmed your email? Check your inbox.",
  tooMany: "Too many tries. Wait a minute, then try again.",
  unreachable: "Can't reach sign-in right now. Try again in a few minutes.",
  badEmail: "Enter an email like name@fau.edu.",
  noEmail: "Enter your email.",
  noPassword: "Enter your password.",
  weak: `Use at least ${PASSWORD_MIN} characters.`,
  wrongCode: "That code didn't work. Enter the current code from your app.",
  codeFormat: "Enter the 6-digit code from your authenticator app.",
};
const offlineText = (verb) => `You're offline. Connect to ${verb}.`;
const status = (e) => Number(e?.status ?? 0);
const isRate = (e) => status(e) === 429 || /rate.?limit/i.test(String(e?.code ?? ""));
const isDown = (e) => status(e) >= 500 || e?.name === "AuthRetryableFetchError" || status(e) === 0;

// A-4: the email typed on Log in pre-fills Forgot password. Memory only (never a URL, storage or log).
let lastEmail = "";
const rememberEmail = (v) => { const t = String(v ?? "").trim(); lastEmail = EMAIL_RE.test(t) && t.length <= 254 ? t : ""; };

function flashBanner(card) {
  const f = takeFlash();
  if (f) card.append(banner(f.kind === "error" ? "error" : "info", f.text));
}

/** Best-effort in-app browser detection (auth-screens §12) [U: UA list]. */
export function isInAppBrowser(ua = navigator.userAgent) {
  return /\b(FBAN|FBAV|Instagram|LinkedInApp|GSA\/|Line\/|Twitter|MicroMessenger)\b/i.test(ua) || /; wv\)/.test(ua) || /Outlook-iOS|ms-office/i.test(ua);
}

function googleButton(card, { describedBy } = {}) {
  const b = h("button", { type: "button", class: "btn btn-secondary btn-block btn-google", "aria-describedby": describedBy }, "Continue with Google");
  b.addEventListener("click", async () => {
    if (isInAppBrowser()) { const ban = card.querySelector("#inapp"); ban?.scrollIntoView({ block: "nearest" }); ban?.focus(); return; }
    if (isOffline()) return;
    busy(b, true, "Opening Google…");
    const { error } = await getClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: callbackUrl(), queryParams: { prompt: "select_account" } } });
    if (error) { busy(b, false); setFlash("error", "Couldn't sign in with Google. Try again, or log in with your email."); renderLogin(card.closest("main").parentElement); }
  });
  return b;
}

function inAppBanner() {
  const copy = h("button", { type: "button", class: "btn btn-secondary" }, "Copy link");
  const st = h("p", { role: "status", class: "field-hint" });
  copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(location.origin + "/login"); st.textContent = "Link copied. Paste it in Safari."; } catch { /* ignore */ } });
  const open = h("a", { class: "btn btn-primary", href: location.origin + "/login", rel: "noopener" }, "Open Browser");
  return h("div", { class: "banner banner-info", id: "inapp", tabindex: "-1" },
    h("p", { class: "state-title" }, "Open in your browser"),
    h("p", { id: "inapp-text" }, /Android/i.test(navigator.userAgent) ? "Open this page in your browser to sign in with Google." : "Open this page in Safari to sign in with Google."),
    open, copy, st);
}

// ---------------------------------------------------------------- Log in (§4)
export function renderLogin(container) {
  const { card, alert, alertRegion } = authPage(container, "Log in");
  flashBanner(card);
  card.append(offlineBanner(offlineText("sign in")));
  const inApp = isInAppBrowser();
  if (inApp) card.append(inAppBanner());
  card.append(googleButton(card, { describedBy: inApp ? "inapp-text" : undefined }), h("p", { class: "auth-divider" }, "or"));
  const email = field({ label: "Email", type: "email", name: "email", attrs: { autocomplete: "username", inputmode: "email", autocapitalize: "none", autocorrect: "off", spellcheck: "false", placeholder: "name@fau.edu" } });
  const pw = passwordField({ autocomplete: "current-password" });
  // N-8: the page's single role=alert region sits in the form, above the fields, and the fields point at it.
  alertRegion.id = "login-error";
  const submit = h("button", { type: "submit", class: "btn btn-primary btn-block" }, "Log in");
  const form = h("form", { novalidate: true, "aria-describedby": "login-error" }, alertRegion, email.wrap, pw.wrap, submit);
  const forgot = h("a", { href: AUTH_PATHS.forgot, "data-link": "" }, "Forgot password?");
  forgot.addEventListener("click", () => rememberEmail(email.input.value));
  card.append(form,
    h("p", {}, forgot),
    h("p", {}, "New here? ", h("a", { href: AUTH_PATHS.signup, "data-link": "" }, "Create account")),
    h("p", {}, h("a", { href: "/demo/" }, "See a demo"), " with made-up data. No sign-in needed."));
  const describe = (on) => {
    for (const f of [email, pw]) {
      const ids = (f.input.getAttribute("aria-describedby") ?? "").split(" ").filter((x) => x && x !== "login-error");
      if (on) ids.push("login-error");
      f.input.setAttribute("aria-describedby", ids.join(" "));
      if (on) f.input.setAttribute("aria-invalid", "true"); else f.input.removeAttribute("aria-invalid");
    }
  };
  // Credential failures: same text for every case (no enumeration), announced once in the alert region; focus stays
  // in the form on the (cleared) password field; the email is kept.
  const showSummary = (lines) => { alert(lines); describe(true); pw.input.focus(); };
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    email.setError(null); pw.setError(null); describe(false); alert("");
    const e = email.input.value.trim(), p = pw.input.value;
    if (!e) return email.setError(T.noEmail), email.input.focus();
    if (!EMAIL_RE.test(e)) return email.setError(T.badEmail), email.input.focus();
    if (!p) return pw.setError(T.noPassword), pw.input.focus();
    if (isOffline()) return alert(offlineText("sign in"));
    busy(submit, true, "Logging in…");
    let res;
    try { res = await getClient().auth.signInWithPassword({ email: e, password: p }); } catch (err) { res = { error: err }; }
    busy(submit, false);
    if (res.error) {
      pw.input.value = "";
      if (isRate(res.error)) { submit.disabled = true; setTimeout(() => { submit.disabled = false; }, 60000); return showSummary([T.tooMany]); }
      if (isDown(res.error)) return showSummary([T.unreachable]);
      return showSummary([T.badLogin, T.notConfirmed]); // same text for every credential failure (no enumeration)
    }
    await routeAfterSignIn({ takeReturn: takeReturnPath });
  });
}

// ---------------------------------------------------------------- Create account (§5)
export function renderSignup(container) {
  if (!SIGNUPS_OPEN) return renderSignupClosed(container);
  const { card, alert } = authPage(container, "Create account");
  card.append(offlineBanner(offlineText("create an account")));
  card.append(googleButton(card), h("p", { class: "auth-divider" }, "or"));
  const email = field({ label: "Email", type: "email", name: "email", attrs: { autocomplete: "email", inputmode: "email", autocapitalize: "none", autocorrect: "off", spellcheck: "false", placeholder: "name@fau.edu" } });
  const pw = passwordField({ autocomplete: "new-password", hint: `At least ${PASSWORD_MIN} characters` });
  const check = h("p", { class: "field-hint" }, `${PASSWORD_MIN} or more characters: Not yet`);
  pw.input.addEventListener("input", () => { check.textContent = `${PASSWORD_MIN} or more characters: ${pw.input.value.length >= PASSWORD_MIN ? "Met" : "Not yet"}`; });
  const submit = h("button", { type: "submit", class: "btn btn-primary btn-block" }, "Create account");
  const form = h("form", { novalidate: true }, email.wrap, pw.wrap, check, submit);
  card.append(form, h("p", {}, "Already have an account? ", h("a", { href: AUTH_PATHS.login, "data-link": "" }, "Log in")),
    h("p", { class: "field-hint" }, "New accounts need approval before they can see anything."));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault(); email.setError(null); pw.setError(null); alert("");
    const e = email.input.value.trim(), p = pw.input.value;
    if (!EMAIL_RE.test(e)) return email.setError(T.badEmail), email.input.focus();
    if (p.length < PASSWORD_MIN) return pw.setError(T.weak), pw.input.focus();
    if (isOffline()) return alert(offlineText("create an account"));
    busy(submit, true, "Creating…");
    let res;
    try { res = await getClient().auth.signUp({ email: e, password: p, options: { emailRedirectTo: callbackUrl() } }); } catch (err) { res = { error: err }; }
    busy(submit, false);
    const err = res.error;
    if (err && /signup_disabled/i.test(String(err.code ?? err.message))) return renderSignupClosed(container);
    if (err && isRate(err)) return alert(T.tooMany);
    if (err && status(err) === 0 && isOffline()) return alert(offlineText("create an account"));
    if (err && /weak_password/i.test(String(err.code))) return pw.setError(T.weak);
    // Every other outcome (new, existing, send failure) → the same screen (no enumeration, R6).
    renderCheckEmail(container, { email: e, kind: "signup" });
  });
}

function renderSignupClosed(container) {
  const { card } = authPage(container, "Create account");
  card.append(h("p", {}, "Sign-ups are closed. This app is private to one person in FAU media relations."),
    h("a", { class: "btn btn-primary btn-block", href: AUTH_PATHS.login, "data-link": "" }, "Log in"));
}

function renderCheckEmail(container, { email, kind }) {
  const { card, announce, alert } = authPage(container, "Check your email");
  card.append(h("p", {}, kind === "signup"
    ? `If this email can be used, we sent a link to ${email}. Open it on this device to finish.`
    : "If that email has an account, we sent a link to reset your password."), h("p", { class: "field-hint" }, "Can't find it? Check spam."));
  const resend = h("button", { type: "button", class: "btn btn-secondary btn-block" }, "Resend email");
  const back = h("a", { class: "btn btn-plain", href: kind === "signup" ? AUTH_PATHS.signup : AUTH_PATHS.login, "data-link": "" }, kind === "signup" ? "Use another" : "Back");
  let left = RESEND_COOLDOWN_S;
  const tick = () => {
    if (!resend.isConnected) return;
    if (left <= 0) { resend.disabled = false; resend.textContent = "Resend email"; resend.removeAttribute("aria-description"); announce("You can resend now."); return; }
    resend.disabled = true; resend.textContent = `Resend in 0:${String(left).padStart(2, "0")}`; left--; setTimeout(tick, 1000);
  };
  tick();
  resend.addEventListener("click", async () => {
    if (isOffline()) return alert(offlineText("resend the email"));
    alert("");
    try {
      if (kind === "signup") await getClient().auth.resend({ type: "signup", email, options: { emailRedirectTo: callbackUrl() } });
      else await getClient().auth.resetPasswordForEmail(email, { redirectTo: callbackUrl() });
    } catch { /* same answer regardless */ }
    announce("Sent again."); left = RESEND_COOLDOWN_S; tick();
  });
  card.append(resend, back);
}

// ---------------------------------------------------------------- Forgot (§6a) and Set new password (§6b)
export function renderForgot(container) {
  const { card, alert } = authPage(container, "Forgot password", { lede: "Enter your email. We'll send a link to reset it." });
  card.append(offlineBanner(offlineText("reset your password")));
  const email = field({ label: "Email", type: "email", name: "email", attrs: { autocomplete: "username", inputmode: "email", autocapitalize: "none", spellcheck: "false" } });
  if (lastEmail) email.input.value = lastEmail; // A-4
  const submit = h("button", { type: "submit", class: "btn btn-primary btn-block" }, "Send link");
  const form = h("form", { novalidate: true }, email.wrap, submit);
  card.append(form, h("p", {}, h("a", { href: AUTH_PATHS.login, "data-link": "" }, "Back to log in")));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault(); email.setError(null); alert("");
    const e = email.input.value.trim();
    if (!EMAIL_RE.test(e)) return email.setError(T.badEmail), email.input.focus();
    if (isOffline()) return alert(offlineText("reset your password"));
    busy(submit, true, "Sending…");
    let res;
    // The link comes back to the one allow-listed callback; supabase-js emits PASSWORD_RECOVERY → /reset.
    try { res = await getClient().auth.resetPasswordForEmail(e, { redirectTo: callbackUrl() }); } catch (err) { res = { error: err }; }
    busy(submit, false);
    if (res?.error && isRate(res.error)) return alert(T.tooMany);
    renderCheckEmail(container, { email: e, kind: "recover" });
  });
}

export async function renderReset(container) {
  const checking = authPage(container, "Checking your link…"); // A-5: visible state while the recovery session loads
  checking.card.setAttribute("aria-busy", "true");
  checking.card.append(h("p", { role: "status" }, "One moment."));
  const { data } = await getClient().auth.getSession().catch(() => ({ data: null }));
  if (!data?.session) return renderLinkExpired(container, { reset: true });
  const { card, alert } = authPage(container, "Set new password");
  const pw = passwordField({ label: "New password", autocomplete: "new-password", hint: `At least ${PASSWORD_MIN} characters` });
  const submit = h("button", { type: "submit", class: "btn btn-primary btn-block" }, "Save password");
  const form = h("form", { novalidate: true }, pw.wrap, submit);
  card.append(form);
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault(); pw.setError(null); alert("");
    if (pw.input.value.length < PASSWORD_MIN) return pw.setError(T.weak), pw.input.focus();
    if (isOffline()) return alert(offlineText("save your password"));
    busy(submit, true, "Saving…");
    const { error } = await getClient().auth.updateUser({ password: pw.input.value }).catch((e) => ({ error: e }));
    busy(submit, false);
    if (error) {
      if (/same_password/i.test(String(error.code))) return pw.setError("Choose a password you haven't used here.");
      if (/weak_password/i.test(String(error.code))) return pw.setError(T.weak);
      return alert("We couldn't save your password. Try again.");
    }
    try { await getClient().auth.signOut({ scope: "global" }); } catch { /* ignore */ } // log in fresh (recovery sessions are not app sessions)
    setFlash("success", "Password updated. Log in with your new password.");
    navigate(AUTH_PATHS.login);
  });
}

function renderLinkExpired(container, { reset = false, sameBrowser = false } = {}) {
  const { card } = authPage(container, "Link expired");
  card.append(h("p", {}, reset ? "Reset links work once and expire. Ask for a new one." : "This sign-in link has expired or was already used."));
  if (sameBrowser) card.append(h("p", {}, "Open the link in the same browser where you started."));
  card.append(reset ? h("a", { class: "btn btn-primary btn-block", href: AUTH_PATHS.forgot, "data-link": "" }, "Send new link")
    : h("a", { class: "btn btn-primary btn-block", href: AUTH_PATHS.login, "data-link": "" }, "Log in"));
}

// ---------------------------------------------------------------- /auth/callback (§8)
export async function renderCallback(container) {
  const q = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const code = q.get("code");
  const err = q.get("error") ?? hash.get("error");
  const errText = `${q.get("error_code") ?? ""} ${q.get("error_description") ?? hash.get("error_description") ?? ""}`;
  history.replaceState(null, "", AUTH_PATHS.callback); // B9: strip code, state and errors from the address bar at once
  const { card } = authPage(container, "Signing you in…");
  card.setAttribute("aria-busy", "true");
  const slow = setTimeout(() => {
    card.append(h("p", { role: "status" }, "Still working. This is taking longer than usual."),
      h("a", { class: "btn btn-secondary", href: AUTH_PATHS.login, "data-link": "" }, "Cancel"));
  }, 8000);
  const done = () => { clearTimeout(slow); card.removeAttribute("aria-busy"); };
  if (err) {
    done();
    if (err === "access_denied" && !/disallowed_useragent/i.test(errText)) { setFlash("info", "Sign-in was cancelled. You can try again."); return navigate(AUTH_PATHS.login); }
    if (/disallowed_useragent/i.test(errText)) {
      const p = authPage(container, "Open in Safari to sign in");
      p.card.append(h("p", {}, "Google doesn't allow sign-in inside some apps. Open this page in your browser."), inAppBanner());
      return;
    }
    const p = authPage(container, "Couldn't sign in with Google");
    p.card.append(h("p", {}, "Something went wrong. Try again, or log in with your email."),
      h("a", { class: "btn btn-primary btn-block", href: AUTH_PATHS.login, "data-link": "" }, "Log in"));
    return;
  }
  if (!code || !/^[A-Za-z0-9_-]{8,200}$/.test(code)) { done(); return renderLinkExpired(container); }
  const res = await exchangeOnce(container, card, code, done);
  if (res !== null) await finishCallback(container, res); // null: the retry screen is showing
}

async function finishCallback(container, res) {
  if (res?.error) return renderLinkExpired(container, { sameBrowser: /verifier|flow_state/i.test(String(res.error.code ?? res.error.message)) });
  if (res?.data?.redirectType === "recovery") return navigate(AUTH_PATHS.reset);
  await routeAfterSignIn({ takeReturn: takeReturnPath });
}

/**
 * A-6: exchange the one-time code. Offline or sign-in unreachable → a "Try Again" screen that retries the SAME code
 * (kept only in this closure; the address bar was already cleaned). Returns the result, or null while the retry
 * screen is showing (the retry continues the flow itself).
 */
async function exchangeOnce(container, card, code, done) {
  const retryScreen = (title, text) => {
    const p = authPage(container, title);
    const again = h("button", { type: "button", class: "btn btn-primary btn-block" }, "Try Again");
    p.card.append(offlineBanner(offlineText("sign in")), h("p", {}, text), again,
      h("a", { class: "btn btn-secondary btn-block", href: AUTH_PATHS.login, "data-link": "" }, "Log in"));
    again.addEventListener("click", async () => {
      if (isOffline()) return p.alert(offlineText("sign in"));
      busy(again, true, "Trying…");
      // [U] supabase-js may drop the PKCE verifier after a failed exchange; then this lands on "Link expired" (fail closed).
      const r = await exchangeOnce(container, p.card, code, () => {});
      if (r !== null) await finishCallback(container, r);
    });
  };
  if (isOffline()) { done(); retryScreen("You're offline", "Connect to the internet, then try again."); return null; }
  let res;
  try { res = await getClient().auth.exchangeCodeForSession(code); } catch (e) { res = { error: e }; }
  history.replaceState(null, "", AUTH_PATHS.callback); // B9 again after the exchange
  done();
  if (res?.error && isDown(res.error)) { retryScreen("Can't reach sign-in", isOffline() ? "Connect to the internet, then try again." : "Try again in a few minutes."); return null; }
  return res;
}

// ---------------------------------------------------------------- No access yet (§7) and Can't check your access
export async function renderNoAccess(container) {
  const { card } = authPage(container, "No access yet");
  const email = await getSignedInEmail();
  if (!email) { setFlash("info", "You were signed out. Log in to continue."); return navigate(AUTH_PATHS.login); }
  card.append(offlineBanner("You're offline."));
  card.append(h("p", {}, `You're signed in as ${email}, but this account hasn't been approved. Ask the site owner to turn on access.`));
  const out = h("button", { type: "button", class: "btn btn-primary btn-block" }, "Sign out");
  const again = h("button", { type: "button", class: "btn btn-secondary btn-block" }, "Check again");
  const result = h("p", { role: "status", class: "field-hint" }); // A-1: visible result after Check again
  out.addEventListener("click", () => signOut());
  again.addEventListener("click", async () => {
    result.textContent = "";
    if (isOffline()) { result.textContent = "You're offline. Connect to check again."; return; }
    busy(again, true, "Checking…");
    const r = await getRole();
    busy(again, false);
    if (r.role === "super_admin") return routeAfterSignIn({ takeReturn: takeReturnPath });
    if (r.error === "signed_out") { setFlash("info", "You were signed out. Log in to continue."); return navigate(AUTH_PATHS.login); }
    if (r.error) return navigate(AUTH_PATHS.accessError);
    const at = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    result.textContent = `Still no access (checked at ${at}). Try again later.`;
  });
  const setup = h("a", { href: AUTH_PATHS.twoStep, "data-link": "" }, "Set up two-step login");
  setup.addEventListener("click", () => { twoStepReturn = AUTH_PATHS.noAccess; });
  card.append(out, again, result, h("p", {}, setup));
}

export function renderAccessError(container) {
  const { card } = authPage(container, "Can't check your access", { lede: "Something went wrong. Try again." });
  const again = h("button", { type: "button", class: "btn btn-primary btn-block" }, "Try Again");
  const out = h("button", { type: "button", class: "btn btn-secondary btn-block" }, "Sign out");
  again.addEventListener("click", () => routeAfterSignIn({ takeReturn: takeReturnPath }));
  out.addEventListener("click", () => signOut());
  card.append(again, out);
}

// ---------------------------------------------------------------- Session expired (§9)
export function renderSessionExpired(container) {
  const { card } = authPage(container, "You were signed out", { lede: "For your security, sessions end after 30 minutes of no activity, or 12 hours after you log in." });
  card.append(h("a", { class: "btn btn-primary btn-block", href: AUTH_PATHS.login, "data-link": "" }, "Log in"));
}

// ---------------------------------------------------------------- Two-step login (§10b-§10d)
let twoStepReturn = null; // where Continue goes after setup (memory only)
/** Pearl's Approve sheet / More page: remember where to come back to, then navigate to /two-step. */
export function openTwoStepSetup(returnPath) { twoStepReturn = safeReturnPath(returnPath) ?? (returnPath === AUTH_PATHS.noAccess ? returnPath : null); navigate(AUTH_PATHS.twoStep); }

export async function renderTwoStep(container) {
  const client = getClient();
  const { card, alert } = authPage(container, "Set up two-step login");
  const st = await getTwoStepStatus();
  if (st === "on") {
    card.replaceChildren(card.firstChild, card.querySelector("h1"));
    card.querySelector("h1").textContent = "Two-step login is on";
    card.append(h("p", {}, "Log in and Approve ask for a 6-digit code from your authenticator app. It can't be removed from this app."),
      h("p", {}, h("a", { href: AUTH_PATHS.lostPhone, "data-link": "" }, "Lost your phone?")),
      h("a", { class: "btn btn-secondary btn-block", href: twoStepReturn ?? "/", "data-link": "" }, "Back"));
    return;
  }
  const required = (await getRole()).role === "super_admin";

  // Remove our own UNVERIFIED leftovers first (a friendly-name conflict would block enrol) [U at aal1].
  try {
    const { data } = await client.auth.mfa.listFactors();
    for (const f of data?.all ?? []) if (f.factor_type === "totp" && f.status !== "verified") await client.auth.mfa.unenroll({ factorId: f.id });
  } catch { /* enrol below reports failure */ }
  let enrol;
  try {
    const rnd = Math.random().toString(36).slice(2, 6);
    enrol = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: `News Pitch Desk ${rnd}`, issuer: "News Pitch Desk" });
  } catch (e) { enrol = { error: e }; }
  if (enrol?.error || !enrol?.data?.totp?.secret) {
    alert(isOffline() ? offlineText("finish setup") : "We couldn't finish setup. Try again.");
    card.append(h("a", { class: "btn btn-secondary", href: twoStepReturn ?? AUTH_PATHS.noAccess, "data-link": "" }, "Cancel"));
    return;
  }
  // Secret and URI live only in this closure (no storage, URL, console, audit, toast or title). Cleared on leave.
  let secret = enrol.data.totp.secret;
  let uri = enrol.data.totp.uri;
  const factorId = enrol.data.id;
  const leave = () => { secret = null; uri = null; };
  addEventListener("popstate", leave, { once: true });

  const step1 = () => {
    card.replaceChildren(card.firstChild, card.querySelector("h1"));
    card.append(h("p", { class: "field-hint" }, "Step 1 of 3"));
    if (required) card.append(h("p", {}, "Two-step login is required to continue."));
    card.append(h("p", {}, "Open an authenticator app on your phone and add News Pitch Desk."));
    const link = safeOtpauthUri(uri, secret);
    const linkEl = link ? h("a", { class: "btn btn-secondary btn-block", href: link }, "Add to an authenticator on this phone") : null;
    const model = parseQrSvg(enrol.data.totp.qr_code, (t) => new DOMParser().parseFromString(t, "image/svg+xml"));
    const qr = model ? h("figure", { class: "totp-qr-wrap" }, buildQrSvg(document, model, QR_ALT)) : h("p", {}, "Can't show the QR code here. Enter this key instead.");
    const touch = matchMedia("(pointer: coarse)").matches;
    if (touch && linkEl) card.append(linkEl, qr); else card.append(qr, ...(linkEl ? [linkEl] : []));
    const copy = h("button", { type: "button", class: "btn btn-secondary" }, "Copy key");
    const copied = h("p", { role: "status", class: "field-hint" });
    copy.addEventListener("click", async () => { try { await navigator.clipboard.writeText(secret ?? ""); copied.textContent = "Key copied"; } catch { /* ignore */ } });
    const next = h("button", { type: "button", class: "btn btn-primary btn-block" }, "Next");
    const cancel = h("a", { class: "btn btn-plain btn-block", href: twoStepReturn ?? AUTH_PATHS.noAccess, "data-link": "" }, "Cancel");
    cancel.addEventListener("click", leave);
    next.addEventListener("click", step2);
    card.append(h("p", {}, "Can't scan? Enter this key instead:"),
      h("p", { class: "totp-secret" }, groupSecret(secret)), copy, copied,
      h("p", { class: "field-hint" }, "Save this key in your password manager. It lets you set up a new phone."), next, cancel);
    card.querySelector("h1").focus();
  };
  const step2 = () => {
    card.replaceChildren(card.firstChild, card.querySelector("h1"));
    card.querySelector("h1").textContent = "Confirm the code";
    const code = codeField({ hint: "Enter the 6-digit code now showing in your app." });
    const confirm = h("button", { type: "submit", class: "btn btn-primary" }, "Confirm");
    const back = h("button", { type: "button", class: "btn btn-secondary" }, "Back");
    back.addEventListener("click", () => { card.querySelector("h1").textContent = "Set up two-step login"; step1(); });
    const form = h("form", { novalidate: true }, code.wrap, confirm, back);
    card.append(h("p", { class: "field-hint" }, "Step 2 of 3"), form);
    card.querySelector("h1").focus();
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault(); alert("");
      const v = code.input.value.replace(/\s+/g, "");
      if (!/^\d{6}$/.test(v)) { code.setError(T.codeFormat); return code.input.focus(); }
      if (isOffline()) return alert(offlineText("finish setup"));
      busy(confirm, true, "Confirming…");
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code: v }).catch((e) => ({ error: e }));
      busy(confirm, false);
      if (error) { code.input.value = ""; code.input.focus(); return alert(isRate(error) ? T.tooMany : T.wrongCode); }
      leave();
      step3();
    });
  };
  const step3 = () => {
    card.replaceChildren(card.firstChild, card.querySelector("h1"));
    card.querySelector("h1").textContent = "Two-step login is on";
    const cont = h("button", { type: "button", class: "btn btn-primary btn-block" }, "Continue");
    cont.addEventListener("click", async () => {
      const back = twoStepReturn; twoStepReturn = null;
      if (back) return navigate(back);
      await routeAfterSignIn({ takeReturn: takeReturnPath });
    });
    card.append(h("p", { class: "field-hint" }, "Step 3 of 3"), h("p", {}, "From now on, log in asks for a 6-digit code, and so does Approve."), cont);
    card.querySelector("h1").focus();
  };
  step1();
}

export function renderEnterCode(container) {
  const { card, alert } = authPage(container, "Enter your code", { lede: "Open your authenticator app and enter the 6-digit code." });
  card.append(offlineBanner(offlineText("sign in")));
  const code = codeField();
  const submit = h("button", { type: "submit", class: "btn btn-primary btn-block" }, "Continue");
  const form = h("form", { novalidate: true }, code.wrap, submit);
  card.append(form, h("p", {}, h("a", { href: AUTH_PATHS.lostPhone, "data-link": "" }, "Lost your phone?")));
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault(); alert(""); code.setError(null);
    const v = code.input.value.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(v)) { code.setError(T.codeFormat); return code.input.focus(); }
    if (isOffline()) return alert(offlineText("sign in"));
    busy(submit, true, "Checking…");
    const client = getClient();
    let error = null;
    try {
      const { data } = await client.auth.mfa.listFactors();
      const f = (data?.totp ?? []).find((x) => x.status === "verified");
      if (!f) { busy(submit, false); return navigate(AUTH_PATHS.twoStep); }
      ({ error } = await client.auth.mfa.challengeAndVerify({ factorId: f.id, code: v }));
    } catch (e) { error = e; }
    busy(submit, false);
    if (error) { code.input.value = ""; code.input.focus(); return alert(isRate(error) ? T.tooMany : isDown(error) ? T.unreachable : T.wrongCode); }
    await routeAfterSignIn({ takeReturn: takeReturnPath });
  });
}

export function renderLostPhone(container) {
  const { card } = authPage(container, "Lost your phone?");
  card.append(h("p", {}, "Two-step login can't be reset from this app."),
    h("p", {}, "The site owner removes the old authenticator in the Supabase dashboard, then you set up a new one. The setup guide has the steps."),
    h("p", {}, "Tip: if you saved your setup key in a password manager, you can add it to a new phone and log in right away."),
    h("button", { type: "button", class: "btn btn-secondary btn-block", onClick: () => history.back() }, "Back"));
}

// ---------------------------------------------------------------- Sign out confirmation (§11)
/**
 * Pearl's More page: `await confirmAndSignOut(triggerButton, {unsaved})`. An alertdialog with focus on Cancel;
 * Escape cancels; focus returns to the trigger on cancel. Sign out always ends every session (global, R2).
 */
export function confirmAndSignOut(trigger, { unsaved = false } = {}) {
  return new Promise((resolve) => {
    const cancel = h("button", { type: "button", class: "btn btn-secondary" }, "Cancel");
    const ok = h("button", { type: "button", class: "btn btn-danger" }, "Sign out");
    const dialog = h("div", { class: "sheet", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "so-title", "aria-describedby": "so-body" },
      h("div", { class: "sheet-body" },
        h("h2", { id: "so-title", class: "state-title" }, "Sign out?"),
        h("p", { id: "so-body" }, `You'll be signed out on all your devices.${unsaved ? " Drafts you haven't copied will be lost." : ""}`)),
      h("div", { class: "sheet-footer" }, cancel, ok));
    const scrim = h("div", { class: "sheet-scrim" }, dialog);
    const close = (signedOut) => { scrim.remove(); removeEventListener("keydown", onKey, true); if (!signedOut) trigger?.focus?.(); resolve(signedOut); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(false); }
      if (e.key === "Tab") { const els = [cancel, ok]; const i = els.indexOf(document.activeElement); e.preventDefault(); els[i === 0 ? 1 : 0].focus(); }
    };
    cancel.addEventListener("click", () => close(false));
    ok.addEventListener("click", async () => { busy(ok, true, "Signing out…"); await signOut(); close(true); });
    addEventListener("keydown", onKey, true);
    document.body.append(scrim);
    cancel.focus();
  });
}

export { rememberReturnPath };
