# Intervention

A Firefox extension that adds a delay gate to Instagram's feed. Every new post appears as a grayscale tile with a circular loading ring that fills over 5 seconds. When the ring completes, the post colorizes and becomes fully visible.

## Why

Friction against doomscroll. The 5-second gate breaks the autopilot scroll loop and gives your prefrontal cortex time to re-engage before the next dopamine hit.

## v0 — What works

- Instagram feed posts (`article[role="presentation"]`) are gated behind a 5-second delay
- Grayscale tile + circular SVG ring animation (pure CSS)
- Works on desktop and Firefox for Android
- No checks, no filtering, no settings — just the delay

## Install

### Desktop

```bash
cd intervention/
web-ext run
```

### Android

```bash
# Enable USB debugging on phone, connect via USB
# In Firefox Android: Settings → Remote debugging via USB
web-ext run -t firefox-android --adb-device <device-id> --firefox-apk org.mozilla.firefox
```

## Roadmap

| Version | Feature |
|---------|---------|
| v0 ✅ | Delay gate + circular ring (Instagram only) |
| v1 | Topic quotas (keyword-based, per-day limit) + settings UI |
| v2 | AI-generated content detection during delay window |
| v3 | YouTube, X/Twitter, LinkedIn adapters |

## Structure

```
intervention/
├── manifest.json          # MV2, content script on instagram.com
├── content/
│   ├── gate.css           # grayscale + circular ring animation
│   └── gate.js            # observer, delay timer, verdict memo
└── icons/
    └── icon-48.png        # placeholder
```
