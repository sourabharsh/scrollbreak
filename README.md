# Intervention

A Firefox extension that adds a 10-second delay gate to Instagram's feed. Each post is hidden behind a dark overlay with a circular timer ring. When the timer completes, the post is revealed with an AI-generated content detection strip showing the probability and category.

## Why

Friction against doomscroll. The 10-second gate breaks the autopilot scroll loop and gives your prefrontal cortex time to re-engage before the next dopamine hit. AI detection adds a second layer — knowing whether content is AI-generated helps you decide if it's worth your attention.

## What works

- Instagram feed posts are gated behind a 10-second delay
- Dark overlay with circular SVG ring timer (pure CSS animation)
- AI-generated content detection via Sightengine API during the delay
- Detection strip shows probability (Likely real / Possibly AI / Likely AI / Very likely AI)
- Works on desktop and Firefox for Android
- Handles Instagram DOM virtualization and React hydration

## Setup

1. Copy `content/config.example.js` to `content/config.js`
2. Add your Sightengine API credentials to `content/config.js`
   - Get a free key at [sightengine.com](https://sightengine.com/)
3. `content/config.js` is gitignored — never commit real credentials

## Install

### Desktop

```bash
cp content/config.example.js content/config.js
# Edit config.js with your API credentials
cd intervention/
web-ext run
```

### Android (signed XPI)

```bash
web-ext sign --source-dir . --artifacts-dir dist --channel unlisted \
  --api-key YOUR_AMO_KEY --api-secret YOUR_AMO_SECRET
```
Transfer the signed `.xpi` to your phone and open it in Firefox for Android.

## Roadmap

| Version | Feature |
|---------|---------|
| v0 ✅ | Delay gate + circular ring (Instagram only) |
| v1 ✅ | AI-generated content detection (Sightengine) |
| v2 | Topic quotas (keyword-based, per-day limit) + settings UI |
| v3 | YouTube, X/Twitter, LinkedIn adapters |

## Structure

```
intervention/
├── manifest.json              # MV2, content script on instagram.com
├── background.js              # Sightengine API calls (bypasses CSP)
├── content/
│   ├── config.example.js      # Template — copy to config.js with your keys
│   ├── config.js              # Your API keys (gitignored)
│   ├── detector.js            # Detection cache + messaging
│   ├── gate.css               # Overlay, ring, AI strip styles
│   └── gate.js                # Observer, delay timer, AI strip, verdict memo
└── icons/
    └── icon-48.png            # Extension icon
```
