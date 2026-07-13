/* ═══════════════════════════════════════════════════════════════
   Intervention — gate.js
   Watches the Instagram feed for new posts, gates each one behind
   a configurable delay, and reveals it once the delay elapses.

   v0: No checks — every post passes after the delay.
   v1 will add a pipeline of checks (topic quotas, AI detection)
   that run during the delay window.

   Architecture:
     1. MutationObserver catches new <article> elements injected by
        Instagram's infinite scroll.
     2. Each new post is immediately given the .iv-pending class
        (grayscale) and an SVG ring overlay (circular fill animation).
     3. A timestamp-based timer waits for the delay to elapse.
     4. On reveal, .iv-revealed is added (grayscale fades to color)
        and the ring fades out.

   Design decisions:
     - Manifest V2 (Mozilla recommends MV2 for Firefox Android).
     - run_at: document_start — CSS loads before React renders.
     - article[role="presentation"] — most stable Instagram selector.
     - Verdict memo prevents re-delaying posts that React re-renders.
     - Timestamp polling (not setTimeout) survives mobile throttling.
     - Fail-open: if we can't identify a post, we don't gate it.
   ═══════════════════════════════════════════════════════════════ */

(function () {
  "use strict";

  /* ── Constants ──────────────────────────────────────────────── */

  const DELAY_MS = 5000;                          // 5-second delay
  const POST_SELECTORS = [
    'article[role="presentation"]',              // historical feed post
    'article',                                     // fallback: any article
    'div[role="presentation"] > article',         // nested variant
  ];
  const FEED_SCOPE = "main";                      // observer target
  const REVEAL_POLL_MS = 200;                     // timer check interval
  const RING_FADE_MS = 400;                       // ring cleanup delay

  const TAG = "[Intervention]";

  /* ── Verdict memo ────────────────────────────────────────────
     Maps post ID → "pending" | "revealed".
     Prevents re-delaying a post that Instagram's React
     re-renders or that re-enters the viewport on scroll-up. */

  const verdicts = new Map();

  /* ── Post identification ─────────────────────────────────────
     Uses the /p/ permalink (stable across redesigns).
     Falls back to first 100 chars of text if no link found. */

  function getPostId(node) {
    const link = node.querySelector('a[href*="/p/"]');
    if (link) return link.href;

    const text = node.innerText?.slice(0, 100) ?? "";
    return text || null;                           // null = fail-open
  }

  /* ── Gate a single post ────────────────────────────────────── */

  function gatePost(node) {
    const id = getPostId(node);
    if (!id) {
      console.log(TAG, "skipped post — no ID found");
      return;                               // can't identify → don't gate
    }

    /* If we've seen this post before, re-apply the known state
       without starting a new delay. */
    if (verdicts.has(id)) {
      if (verdicts.get(id) === "revealed") {
        node.classList.add("iv-pending", "iv-revealed");
      }
      return;
    }

    verdicts.set(id, "pending");
    node.classList.add("iv-pending");
    node.style.setProperty("opacity", "0.1", "important");
    console.log(TAG, "gated post:", id, "classes:", node.className);

    /* Inject the SVG ring overlay */
    const ring = document.createElement("div");
    ring.className = "iv-ring";
    ring.innerHTML =
      '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="22"/></svg>';
    node.appendChild(ring);

    /* Schedule the reveal using timestamp math.
       This survives mobile tab throttling that would
       corrupt a single setTimeout(DELAY_MS). */
    const revealAt = Date.now() + DELAY_MS;

    function checkReveal() {
      if (Date.now() >= revealAt) {
        verdicts.set(id, "revealed");
        node.classList.add("iv-revealed");
        node.style.setProperty("opacity", "1", "important");
        console.log(TAG, "revealed post:", id);
        setTimeout(() => ring.remove(), RING_FADE_MS);
      } else {
        setTimeout(checkReveal, REVEAL_POLL_MS);
      }
    }

    checkReveal();
  }

  /* ── Scan for un-gated posts ────────────────────────────────── */

  function scan() {
    let posts = [];
    for (const selector of POST_SELECTORS) {
      posts = document.querySelectorAll(selector);
      if (posts.length > 0) {
        console.log(TAG, `found ${posts.length} posts via selector: ${selector}`);
        break;
      }
    }
    if (posts.length === 0) {
      console.log(TAG, "no posts found with any selector");
      console.log(TAG, "document articles:", document.querySelectorAll("article").length);
      console.log(TAG, "document role=presentation:", document.querySelectorAll('[role="presentation"]').length);
      console.log(TAG, "main exists:", !!document.querySelector("main"));
    }
    posts.forEach(function (node) {
      const id = getPostId(node);
      if (!id) return;
      if (verdicts.has(id)) return;                // already processed
      if (node.classList.contains("iv-pending")) return;
      gatePost(node);
    });
  }

  /* ── MutationObserver ────────────────────────────────────────
     Watches the feed container for new posts injected by
     Instagram's infinite scroll. Batches mutations into a
     single requestAnimationFrame to avoid redundant scans. */

  let observer = null;

  function attachObserver() {
    const scope = document.querySelector(FEED_SCOPE) ?? document.body;
    if (observer) observer.disconnect();

    observer = new MutationObserver(function () {
      requestAnimationFrame(scan);
    });

    observer.observe(scope, { childList: true, subtree: true });
  }

  /* ── SPA URL watcher ─────────────────────────────────────────
     Instagram is a React SPA — navigating between pages
     changes the URL without a full page reload. When this
     happens we re-attach the observer to the new <main> element
     and re-scan for posts. */

  let lastUrl = location.href;
  let urlWatcher = null;

  function setupUrlWatcher() {
    urlWatcher = new MutationObserver(function () {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        setTimeout(attachObserver, 300);           // wait for React render
        setTimeout(scan, 500);
      }
    });

    urlWatcher.observe(document.body, { childList: true, subtree: true });
  }

  /* ── Boot ────────────────────────────────────────────────────
     document_start means the DOM may not be ready yet.
     Wait for DOMContentLoaded before scanning. */

  function boot() {
    console.log(TAG, "booting — readyState:", document.readyState);
    console.log(TAG, "URL:", location.href);
    scan();
    attachObserver();
    setupUrlWatcher();
    console.log(TAG, "boot complete — observer attached");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
