# Continue with Google (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/guides/auth/social-login/auth-google
- https://supabase.com/docs/guides/auth/redirect-urls
- https://developers.google.com/identity/openid-connect/openid-connect (Authentication URI parameters)
- https://developers.google.com/identity/protocols/oauth2/web-server (Redirect URI validation rules)
- https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification

(WebFetch could not resolve developers.google.com in this session; the three Google pages were fetched with `curl` through the proxy and read as text.)

## Google Cloud side (owner does this once)

1. Create or pick a Google Cloud project.
2. **Google Auth Platform**: set **Audience** (who can sign in), **Data Access (Scopes)** and **Branding**. Scopes: `openid` (add manually), `userinfo.email`, `userinfo.profile` (added by default). Do not add sensitive scopes: they need verification that "may take a long time".
3. **Create OAuth client ID → Web application.**
   - **Authorized JavaScript origins**: the app's origin, no path (`https://<site>`); `http://localhost:<port>` only while developing, "remove it before production" (Supabase guide).
   - **Authorized redirect URIs**: the Supabase callback shown on the Google provider page in the Supabase Dashboard: `https://<ref>.supabase.co/auth/v1/callback`. Not our `/auth/callback` page: Google returns to Supabase, Supabase returns to us.
4. Copy Client ID and Client Secret into Supabase → Authentication → Providers → Google. The Google client secret lives only in Supabase, never in Netlify or the repo.

Google's redirect URI validation rules (web-server page): HTTPS required (localhost exempt); no raw IP hosts (localhost exempt); no userinfo; no path traversal; no open redirects in the query; no fragment; **no wildcard `*`**; no invalid percent encodings or null characters.

### Publishing status and verification (Google)

- While the app is in **Testing**, only listed test users can sign in, there is "a tester warning screen", "a user cap is in effect, and the refresh token lifetime is limited" (exact cap/lifetime not on this page **[U]**).
- "Your app requires verification if configured for external users and displays a logo or display name on the OAuth consent screen." Brand verification "typically takes 2-3 business days" (Supabase page says "a few business days"). Internal-only (Workspace org) and personal use are exempt.
- Supabase recommends a custom domain (e.g. `auth.example.com`) so the consent screen doesn't show `<ref>.supabase.co` (custom domains are a paid add-on **[U]**).

## Supabase side

- Site URL = production URL (fallback redirect target).
- Additional Redirect URLs: exact entries only, e.g. `https://<site>/auth/callback`, `http://localhost:8888/auth/callback`. Wildcards exist (`*`, `**`, `?`) but Supabase recommends "setting the exact redirect URL path for your site URL in production."
- If `redirectTo` is missing or not allowed, Supabase falls back to the requesting site's root (if allowed) or the Site URL.

## Client call

```js
await supabase.auth.signInWithOAuth({
  provider: 'google',
  options: {
    redirectTo: `${location.origin}/auth/callback`,
    queryParams: { prompt: 'select_account' }, // optional
  },
});
```

- Callback page: read `code` from the URL → `exchangeCodeForSession(code)` → go to app or error page.
- `queryParams: { access_type: 'offline', prompt: 'consent' }` is only to get a **Google** refresh token (`provider_refresh_token`). We do not call Google APIs, so we don't need it and must not store provider tokens.

### Google `prompt` and `max_age`

- Google's documented `prompt` values: `none`, `consent`, `select_account` (space-delimited). **No `login` value is documented.**
- **`max_age` is not listed** in Google's Authentication URI parameters table **[U: whether Google honours it]**. Google documents requesting `auth_time` via `claims={"id_token":{"auth_time":{"essential":true}}}` and it "Must be enabled in settings". Supabase doesn't expose Google's `auth_time` to our JWT **[U]**.
- So "fresh Google sign-in" can't be forced reliably through Google. **Step-up is TOTP only (Ruby R1)**; a fresh `oauth` entry never counts. See mfa-and-reauthentication.md.
- **Ruby R6:** the Google Audience stays in **Testing** with only the owner as test user.
- `hd=fau.edu` only optimizes the account picker; Google: "Don't rely on this UI optimization to control who can access your app". Authorization is our `profiles.role`, never the email domain.
