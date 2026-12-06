# SILK BUMDesa — PWA Asset and Responsive UI Notes

## Architecture decision

SILK is maintained as a Progressive Web App (PWA) delivered through the existing Google Apps Script web application. This branch does not add an Android Gradle project, APK, TWA, Capacitor wrapper, or native Android resources. Android Studio Image Asset Studio is therefore not part of this PWA-only delivery.

## PWA icon assets

`AppPwa.js.html` now creates PNG data-URL assets at runtime using Canvas:

- 32×32 PNG favicon
- 192×192 PNG standard install icon
- 512×512 PNG standard install icon
- 512×512 PNG maskable install icon, with a full-bleed background and centered safe-area mark
- 180×180 PNG Apple touch icon
- 96×96 PNG notification icon
- 72×72 monochrome notification badge

The manifest now declares separate `any` and `maskable` icons, relative `id`, `start_url` and `scope`, standalone display metadata, and the Indonesian application language. The viewport declaration includes `viewport-fit=cover` for device safe areas.

Notification assets are exposed by `getPwaNotificationAssetUrls_()` for a future Web Notifications integration. This change does **not** enable notification permission prompts, push subscriptions, a push server, or notification delivery.

## Responsive UI refinements

The stylesheet keeps the existing DOM and application contracts intact and adds:
- mobile viewport and safe-area handling;
- responsive form controls and horizontal table scrolling;
- sticky table headers inside scroll containers;
- more compact bottom navigation in landscape phones;
- keyboard/focus and reduced-motion safeguards retained from prior responsive work.

## Important deployment and validation limitations

1. The manifest is still created as a `data:application/manifest+json` URL and icon sources are PNG data URLs. This avoids requiring a separate static asset host in the current Apps Script architecture, but browser installability must be verified on the actual deployed Apps Script URL and supported browsers. Do not infer successful PWA installation from static code inspection alone.
2. No service worker registration was found in the inspected `AppPwa.js.html` module. IndexedDB/localStorage offline queues are not equivalent to service-worker caching; cold-start loading while fully offline is not guaranteed.
3. The repository has not been tested on physical Android/iOS devices, Chrome install flow, Safari Add to Home Screen, Lighthouse PWA audits, or real push-notification delivery.
4. The icon generator uses browser Canvas. If a future deployment policy blocks data URLs or requires static icon URLs, publish the PNG assets on a same-origin/static HTTPS host and update the manifest references.

## Validation status

Code-level validation should cover JavaScript syntax, manifest object shape, generated PNG MIME types and dimensions, CSS brace balance, and the presence of viewport/safe-area rules. Device/browser acceptance testing remains a separate release gate.
