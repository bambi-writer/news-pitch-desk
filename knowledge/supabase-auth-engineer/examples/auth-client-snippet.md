# Browser auth client: PKCE, email + password, Google, callback (example)

Sources: see `../docs/supabase-js-auth-methods.md` and `../docs/google-sign-in.md` (retrieved 2026-12-13).
Not executed here (needs a live project); the logic it relies on is tested in `verify-supabase-jwt.test.mjs`.

**No secrets.** Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, injected at build time. Both are public by design. Never `sb_secret_...`, never the legacy `service_role` JWT, never the Google client secret (that lives only in the Supabase dashboard).

## `src/auth/client.ts`

```ts
import { createClient } from '@supabase/supabase-js';

// Build-time constants (e.g. Vite define / esbuild --define). Not secrets.
declare const __SUPABASE_URL__: string;
declare const __SUPABASE_PUBLISHABLE_KEY__: string;

export const supabase = createClient(__SUPABASE_URL__, __SUPABASE_PUBLISHABLE_KEY__, {
  auth: {
    flowType: 'pkce',          // auth-js default is 'implicit': set it explicitly
    detectSessionInUrl: false, // we exchange the code ourselves on /auth/callback [design choice]
    persistSession: true,      // localStorage by default; Ruby decides vs memory-only + strict CSP
    autoRefreshToken: true,
  },
});

// Register right after createClient (docs). Keep the callback synchronous.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') location.assign('/auth/reset');
  if (event === 'SIGNED_OUT') location.assign('/login');
});

const CALLBACK = `${location.origin}/auth/callback`; // exact entry in Supabase "Additional Redirect URLs"

export const signUp = (email: string, password: string) =>
  supabase.auth.signUp({ email, password, options: { emailRedirectTo: CALLBACK } }); // never pass a role in options.data

export const logIn = (email: string, password: string) =>
  supabase.auth.signInWithPassword({ email, password });

export const continueWithGoogle = () =>
  supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: CALLBACK, queryParams: { prompt: 'select_account' } },
  });

export const forgotPassword = (email: string) =>
  supabase.auth.resetPasswordForEmail(email, { redirectTo: CALLBACK }); // recovery arrives as PASSWORD_RECOVERY

export const setNewPassword = (password: string) => supabase.auth.updateUser({ password });

export const logOut = () => supabase.auth.signOut({ scope: 'local' });      // this device
export const logOutEverywhere = () => supabase.auth.signOut({ scope: 'global' }); // the default if no scope given

// Calling our own Netlify Functions: send the access token as a bearer. The function verifies it.
export async function api(path: string, init: RequestInit = {}) {
  const { data } = await supabase.auth.getSession(); // fine in the browser; never trusted on the server
  const token = data.session?.access_token;
  if (!token) throw new Error('signed-out');
  const res = await fetch(path, {
    ...init,
    credentials: 'omit',
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) await supabase.auth.signOut({ scope: 'local' });
  return res;
}
```

## `/auth/callback` page (`src/auth/callback.ts`)

```ts
import { supabase } from './client';

const params = new URLSearchParams(location.search);
const code = params.get('code');
const providerError = params.get('error_description') ?? params.get('error');

// Remove the code from the address bar and history straight away.
history.replaceState(null, '', '/auth/callback');

if (providerError || !code) {
  location.replace('/login?e=callback'); // generic message; don't echo provider text into the page
} else {
  // Valid 5 minutes, once, and only in the same browser that started the flow.
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  location.replace(error ? '/login?e=callback' : '/'); // fixed targets only: no ?next= open redirect
}
```

## Google button (`index.html` fragment)

```html
<button type="button" id="google" class="btn btn-secondary">
  <img src="/icons/google-g.svg" alt="" width="18" height="18"> Continue with Google
</button>
<script type="module" src="/assets/login.js"></script> <!-- no inline script: works with script-src 'self' -->
```

```ts
// login.ts
import { continueWithGoogle } from './auth/client';
document.getElementById('google')!.addEventListener('click', async () => {
  const { error } = await continueWithGoogle();
  if (error) showError('Google sign-in is unavailable right now.');
});
```

## CSP needs

- `connect-src 'self' https://<ref>.supabase.co`; no third-party script. Google's page is a top-level redirect, so no Google origin is needed in CSP **[U: confirm in QA]**.
- Follow Google's button branding guidelines (developers.google.com, Sign in with Google branding) **[not fetched]**.
