// Which install help to show. Inputs come from navigator.userAgent, matchMedia and whether
// a beforeinstallprompt event was captured. Pure for testing.
export function installHint({ userAgent, standalone, hasDeferredPrompt }) {
  if (standalone) return "none";                                    // already installed
  if (hasDeferredPrompt) return "button";                           // Android/desktop Chromium
  const iOS = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && /Mobile/.test(userAgent));
  if (iOS) {
    if (/FBAN|FBAV|Instagram|LinkedInApp|GSA\//.test(userAgent)) return "open-in-safari"; // in-app browsers can't install
    return "ios-share-add-to-home";
  }
  return "none";
}

export const COPY = {
  "button": "Install News Pitch Desk",
  "ios-share-add-to-home": "To install: tap Share, then Add to Home Screen.",
  "open-in-safari": "Open this page in Safari to install it.",
};
