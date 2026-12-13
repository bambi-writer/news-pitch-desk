import { test } from "node:test";
import assert from "node:assert/strict";
import { installHint, COPY } from "../../../src/pwa/install-hint.js";

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

test("installed shows nothing", () => assert.equal(installHint({ userAgent: SAFARI, standalone: true }), "none"));
test("Android with prompt shows button", () => assert.equal(installHint({ userAgent: ANDROID, standalone: false, hasDeferredPrompt: true }), "button"));
test("iPhone Safari shows Share hint", () => assert.equal(installHint({ userAgent: SAFARI, standalone: false }), "ios-share-add-to-home"));
for (const app of ["LinkedInApp", "FBAN", "Instagram", "GSA/1"])
  test("iPhone in-app browser " + app, () => assert.equal(installHint({ userAgent: SAFARI + " " + app, standalone: false }), "open-in-safari"));
test("desktop without prompt shows nothing", () => assert.equal(installHint({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", standalone: false }), "none"));
test("copy has no send wording", () => { for (const v of Object.values(COPY)) assert.doesNotMatch(v, /\bsend|sent\b/i); });

test("Android without a captured prompt points at the browser menu (D-10)", () => assert.equal(installHint({ userAgent: ANDROID, standalone: false, hasDeferredPrompt: false }), "android-menu"));
test("copy matches the spec", () => {
  assert.equal(COPY["ios-share-add-to-home"], "Put Pitch Desk on your Home Screen. Tap Share, then Add to Home Screen.");
  assert.equal(COPY["android-menu"], "Open the browser menu and choose Install app or Add to Home screen.");
  assert.equal(COPY["button-desktop"], "Install Pitch Desk as an app.");
});
