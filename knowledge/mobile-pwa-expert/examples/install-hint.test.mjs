import { test } from "node:test";
import assert from "node:assert/strict";
import { installHint } from "./install-hint.mjs";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPHONE_LINKEDIN = IPHONE_SAFARI + " LinkedInApp";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

test("installed app shows nothing", () => assert.equal(installHint({ userAgent: IPHONE_SAFARI, standalone: true }), "none"));
test("Android with captured beforeinstallprompt shows our button", () => assert.equal(installHint({ userAgent: ANDROID_CHROME, standalone: false, hasDeferredPrompt: true }), "button"));
test("iPhone Safari shows Share → Add to Home Screen", () => assert.equal(installHint({ userAgent: IPHONE_SAFARI, standalone: false }), "ios-share-add-to-home"));
test("iPhone LinkedIn in-app browser says open in Safari", () => assert.equal(installHint({ userAgent: IPHONE_LINKEDIN, standalone: false }), "open-in-safari"));
