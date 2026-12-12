# WebKit: web push for Home Screen web apps on iOS and iPadOS (for Pearl)

Source (retrieved 2026-12-12): https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ (published February 2023, for iOS/iPadOS 16.4)

- Web push on iPhone and iPad works **only for web apps added to the Home Screen**. The manifest's `display` must be `standalone` or `fullscreen`.
- It uses the standard Push API, Notifications API and service workers. Detect features, not browsers.
- The permission request **must come from a direct user action** (e.g. tapping a "Get alerts" button). The person then manages it per app in iOS Settings → Notifications, and Focus modes apply.
- Pushes go through Apple Push Notification service; an Apple Developer Program membership is not needed. If you control server push endpoints, allow `*.push.apple.com`.
- Home Screen web apps can also use the **Badging API** (`setAppBadge` / `clearAppBadge`).
- The manifest `id` identifies the app, and iOS uses it to sync Focus settings across devices.
- Icons:
  - Without icons, iOS 16.4+ shows a monogram fallback.
  - Provide manifest `icons` or `apple-touch-icon`; if you do both, `apple-touch-icon` wins.
- Third-party iOS browsers can also offer Add to Home Screen.

## For News Pitch Desk
- Push stays **optional**. Email digests remain the main channel.
- Show "Add to Home Screen first" guidance before the "Get alerts" button on iPhone, and request permission only from that tap.
- Set a stable manifest `id` (e.g. `/`) and ship an `apple-touch-icon`.
- Push payloads must carry no faculty or reporter details: just "3 new angles" plus a link that opens the app behind the login.
