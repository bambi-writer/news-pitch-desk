// Public browser auth interface (Garnet). Pearl imports only from here.
//
//   initAuth({navigate?, onSignedOut?}) → Promise<{signedIn, error?}>
//       navigate(path): Pearl's router push; default history.pushState + popstate.
//       onSignedOut(): drop faculty/reporter/pitch data from memory (also fired as window "npd:signed-out").
//   authFetch(url, init) → Promise<Response>      same-origin "/api/..." only; Bearer added; 401 → /session-expired
//                                                  (return path kept); 403 need_totp → code/setup; 403 no_access → /no-access
//   getRole() → Promise<{role:"user"|"super_admin"|null, needsTotp?, error?:"signed_out"|"unavailable"|"offline"|"error"}>
//   signOut({everywhere}) → Promise<void>          POST /api/auth/logout then supabase signOut({scope:"global"}); → /login
//   stepUp(proposalId, code) → Promise<string>     step-up token; throws StepUpError {code, message} (copy from auth-screens §10a)
//   consoleSwitch(enabled, code?) → Promise<{enabled, effective}>   Agent Console on/off. Off: no code. On: needs the
//                                                  current 6-digit code (fresh TOTP). Throws StepUpError like stepUp.
//   getConsoleSwitch() → Promise<{enabled, effective, envEnabled}>  toggle state (effective = flag AND CONSOLE_ENABLED)
//   getTwoStepStatus() → Promise<"on"|"off"|"unknown">   More row "Two-step login: On / Not set up" (same call as setup)
//   openTwoStepSetup(returnPath)                   Approve sheet "Set Up" / More row → /two-step, Continue returns there
//   confirmAndSignOut(trigger, {unsaved}) → Promise<boolean>   More → Sign out (action-sheet confirm, then signOut())
//   authRoutes: { [path]: (container: HTMLElement) => void|Promise<void> }   Pearl's router mounts these
//   isAuthPath(pathname) → boolean                 router: auth screens render without app chrome / tab bar
//   rememberReturnPath(path)                        before sending a signed-out person to /login
export { initAuth, authFetch, getRole, signOut, getTwoStepStatus, getSignedInEmail, onAuthEvent, navigate } from "./session.js";
export { stepUp, consoleSwitch, getConsoleSwitch, StepUpError, STEP_UP_MESSAGES } from "./stepup.js";
export { isAuthPath, rememberReturnPath, safeReturnPath } from "./paths.js";
export { AUTH_PATHS, SIGNUPS_OPEN } from "./config.js";
import { AUTH_PATHS } from "./config.js";
import {
  renderLogin, renderSignup, renderForgot, renderReset, renderCallback, renderNoAccess, renderAccessError,
  renderSessionExpired, renderTwoStep, renderEnterCode, renderLostPhone, openTwoStepSetup, confirmAndSignOut,
} from "./screens.js";
export { openTwoStepSetup, confirmAndSignOut };

export const authRoutes = Object.freeze({
  [AUTH_PATHS.login]: renderLogin,
  [AUTH_PATHS.signup]: renderSignup,
  [AUTH_PATHS.forgot]: renderForgot,
  [AUTH_PATHS.reset]: renderReset,
  [AUTH_PATHS.callback]: renderCallback,
  [AUTH_PATHS.noAccess]: renderNoAccess,
  [AUTH_PATHS.accessError]: renderAccessError,
  [AUTH_PATHS.sessionExpired]: renderSessionExpired,
  [AUTH_PATHS.twoStep]: renderTwoStep,
  [AUTH_PATHS.twoStepCode]: renderEnterCode,
  [AUTH_PATHS.lostPhone]: renderLostPhone,
});
