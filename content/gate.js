/* ═══════════════════════════════════════════════════════════════
   Intervention — gate.js
   Focus-gated delay for Instagram feed posts.

   Flow:
     1. MutationObserver discovers new <article> elements.
     2. Posts are immediately dimmed to 5% opacity. No timer.
     3. Scroll listener (rAF-throttled) finds which pending post
        is closest to viewport center.
     4. Post must dwell in focus for 500ms before timer starts.
     5. 10-second timer runs to completion (survives scroll-away).
     6. On reveal: opacity → 100%, ring fades out. Terminal state.

   State machine: pending → dwelling → active → revealed

   Design decisions:
     - Scroll-based focus detection (not IntersectionObserver) —
       research shows IO misses events during rapid scroll.
     - rAF + passive listener = gold standard for scroll perf.
     - Verdict memo persists state across virtualized DOM recycling.
     - Timestamp-based timer survives mobile tab throttling.
     - Fail-open: unidentifiable posts are never gated.
   ═══════════════════════════════════════════════════════════════ */

(function () {
  "use strict";

  /* ── Constants ──────────────────────────────────────────────── */

  const DELAY_MS = 10000;                          // 10-second delay
  const DWELL_MS = 500;                            // focus dwell before timer
  const POST_SELECTORS = [
    'article[role="presentation"]',
    'article',
    'div[role="presentation"] > article',
  ];
  const FEED_SCOPE = "main";
  const REVEAL_POLL_MS = 200;
  const RING_FADE_MS = 400;
  const CLEANUP_INTERVAL_MS = 5000;

  const TAG = "[Intervention]";

  /* ── State ──────────────────────────────────────────────────── */

  /* verdicts: postId → "pending" | "dwelling" | "active" | "revealed" */
  const verdicts = new Map();

  /* trackedPosts: array of { id, node } for all pending/active posts */
  let trackedPosts = [];

  /* Currently focused post id (the one closest to viewport center) */
  let focusedId = null;

  /* Dwell timeout handle */
  let dwellTimeout = null;

  /* ── Post identification ───────────────────────────────────── */

  function getPostId(node) {
    const link = node.querySelector('a[href*="/p/"]');
    if (link) return link.href;

    const text = node.innerText?.slice(0, 100) ?? "";
    return text || null;
  }

  /* ── Inject dark overlay (if not already present) ───────────── */

  function injectOverlay(node) {
    const media = findMainMedia(node) || node.querySelector("video");
    const target = media ? media.parentElement : node;
    if (target.querySelector(".iv-overlay")) return;
    target.style.position = "relative";
    const overlay = document.createElement("div");
    overlay.className = "iv-overlay";
    target.appendChild(overlay);
  }

  /* ── AI detection helpers ───────────────────────────────────── */

  function findMainMedia(node) {
    const imgs = [...node.querySelectorAll("img[srcset], img[src]")];
    if (imgs.length === 0) return null;
    return imgs.reduce((best, img) => {
      const w = img.naturalWidth || img.width || 0;
      const bw = best.naturalWidth || best.width || 0;
      return w > bw ? img : best;
    });
  }

  function extractImage(node) {
    const img = findMainMedia(node);
    if (!img || !img.src) return null;
    if (img.srcset) {
      const urls = img.srcset.split(",").map((s) => s.trim().split(" "));
      return urls.sort(
        (a, b) => (parseInt(b[1]) || 0) - (parseInt(a[1]) || 0)
      )[0][0];
    }
    return img.src;
  }

  function categorize(score) {
    const pct = score * 100;
    const t = IV_CONFIG.thresholds;
    if (pct <= t[0]) return { cls: "authentic", label: "Likely real" };
    if (pct <= t[1]) return { cls: "uncertain", label: "Possibly AI" };
    if (pct <= t[2]) return { cls: "likely", label: "Likely AI" };
    return { cls: "very-likely", label: "Very likely AI" };
  }

  function showStrip(node, result) {
    const mediaEl = findMainMedia(node) || node.querySelector("video");
    if (!mediaEl) return;
    const container = mediaEl.parentElement;
    container.style.position = "relative";
    if (container.querySelector(".iv-ai-strip")) return;
    const pct = Math.round(result.score * 100);
    const cat = categorize(result.score);
    const gen = result.generator ? ` · ${result.generator}` : "";
    const strip = document.createElement("div");
    strip.className = `iv-ai-strip ${cat.cls}`;
    strip.textContent = `${cat.label}${gen} · ${pct}%`;
    container.appendChild(strip);
  }

  /* ── Register a new post (called by MutationObserver) ───────── */

  function registerPost(node) {
    const id = getPostId(node);
    if (!id) return;

    /* Already seen — restore known state */
    if (verdicts.has(id)) {
      const state = verdicts.get(id);
      if (state === "revealed") {
        node.classList.add("iv-pending", "iv-revealed");
        const imgUrl = extractImage(node);
        const cached = getCached(imgUrl);
        if (cached) showStrip(node, cached);
      } else {
        /* Pending, dwelling, or active — re-apply overlay */
        node.classList.add("iv-pending");
        injectOverlay(node);
        if (state === "active") {
          const revealAt = parseInt(node.dataset.ivRevealAt || "0", 10);
          if (revealAt && Date.now() >= revealAt) {
            revealPost(id, node);
          } else if (revealAt) {
            (function loop() {
              if (!node.isConnected) return;
              if (Date.now() >= revealAt) {
                revealPost(id, node);
              } else {
                setTimeout(loop, REVEAL_POLL_MS);
              }
            })();
          }
        }
      }
      return;
    }

    /* New post — gate it */
    verdicts.set(id, "pending");
    node.classList.add("iv-pending");
    injectOverlay(node);
    trackedPosts.push({ id, node });
    console.log(TAG, "gated:", id);
  }

  /* ── Activate a post (start the 10s timer) ──────────────────── */

  function activatePost(id, node) {
    verdicts.set(id, "active");
    node.dataset.ivRevealAt = String(Date.now() + DELAY_MS);

    /* Inject ring overlay */
    const ring = document.createElement("div");
    ring.className = "iv-ring";
    ring.innerHTML =
      '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="22"/></svg>';
    const ringTarget = findMainMedia(node) || node.querySelector("video");
    (ringTarget ? ringTarget.parentElement : node).appendChild(ring);

    console.log(TAG, "active:", id, "— 10s timer started");

    /* Fire AI detection (async, non-blocking) */
    const imgUrl = extractImage(node);
    console.log(TAG, "extracted image URL:", imgUrl ? imgUrl.slice(0, 80) + "..." : "null");
    if (imgUrl) {
      detect(imgUrl).then((r) => {
        console.log(TAG, "detection result for", id.slice(0, 40), ":", r ? JSON.stringify(r) : "null");
        if (r && node.isConnected && verdicts.get(id) === "active") {
          showStrip(node, r);
          console.log(TAG, "showed strip for", id.slice(0, 40));
        }
      });
    }

    /* Timestamp-based timer (survives mobile throttling) */
    const revealAt = Date.now() + DELAY_MS;

    function checkReveal() {
      if (!node.isConnected) return;               /* DOM recycled — stop */
      if (Date.now() >= revealAt) {
        revealPost(id, node);
      } else {
        setTimeout(checkReveal, REVEAL_POLL_MS);
      }
    }

    checkReveal();
  }

  /* ── Reveal a post (terminal state) ─────────────────────────── */

  function revealPost(id, node) {
    verdicts.set(id, "revealed");
    node.classList.add("iv-revealed");

    /* Remove ring + overlay after fade */
    const revealTarget = findMainMedia(node) || node.querySelector("video");
    const target = revealTarget ? revealTarget.parentElement : node;
    const ring = target.querySelector(".iv-ring");
    if (ring) setTimeout(() => ring.remove(), RING_FADE_MS);
    const overlay = target.querySelector(".iv-overlay");
    if (overlay) setTimeout(() => overlay.remove(), RING_FADE_MS);

    /* Show AI detection strip if result is cached */
    const imgUrl = extractImage(node);
    const cached = getCached(imgUrl);
    console.log(TAG, "reveal — cached result:", cached ? JSON.stringify(cached) : "null");
    if (cached) {
      showStrip(node, cached);
      console.log(TAG, "showed top strip for", id.slice(0, 40));
    }

    console.log(TAG, "revealed:", id);

    detectFocus();
  }

  /* ── Focus detection (scroll-based, rAF-throttled) ──────────── */

  function detectFocus() {
    /* Short-circuit if no pending posts */
    const pending = trackedPosts.filter(
      (p) => p.node.isConnected && verdicts.get(p.id) === "pending"
    );
    if (pending.length === 0) return;

    /* Only one timer at a time — block focus detection while active */
    const hasActive = trackedPosts.some(
      (p) => p.node.isConnected && verdicts.get(p.id) === "active"
    );
    if (hasActive) return;

    const viewportCenter = window.innerHeight / 2;
    let nearestId = null;
    let minDist = Infinity;

    for (const post of pending) {
      try {
        const rect = post.node.getBoundingClientRect();
        const center = rect.top + rect.height / 2;
        const dist = Math.abs(center - viewportCenter);
        if (dist < minDist) {
          minDist = dist;
          nearestId = post.id;
        }
      } catch (e) {
        /* fail-open on any measurement error */
      }
    }

    setFocus(nearestId);
  }

  /* ── Set focus with 500ms dwell debounce ────────────────────── */

  function setFocus(newFocusedId) {
    if (newFocusedId === focusedId) return;        /* no change */

    console.log(TAG, "focus:", focusedId, "→", newFocusedId);

    focusedId = newFocusedId;

    /* Clear previous dwell */
    if (dwellTimeout) {
      clearTimeout(dwellTimeout);
      dwellTimeout = null;
    }

    if (!newFocusedId) return;

    /* Start 500ms dwell */
    const targetId = newFocusedId;
    dwellTimeout = setTimeout(function () {
      dwellTimeout = null;

      /* Verify post is still pending and still focused */
      if (focusedId !== targetId) return;
      if (verdicts.get(targetId) !== "pending") return;

      const entry = trackedPosts.find((p) => p.id === targetId);
      if (!entry || !entry.node.isConnected) return;

      activatePost(targetId, entry.node);
    }, DWELL_MS);
  }

  /* ── Scan for un-gated posts ────────────────────────────────── */

  function scan() {
    let posts = [];
    for (const selector of POST_SELECTORS) {
      posts = document.querySelectorAll(selector);
      if (posts.length > 0) break;
    }
    posts.forEach(function (node) {
      if (node.classList.contains("iv-pending")) return;
      if (node.classList.contains("iv-revealed")) return;
      registerPost(node);
    });
  }

  /* ── Periodic cleanup of disconnected nodes ─────────────────── */

  function cleanup() {
    trackedPosts = trackedPosts.filter((p) => p.node.isConnected);
  }

  /* ── MutationObserver ──────────────────────────────────────── */

  let observer = null;

  function attachObserver() {
    const scope = document.querySelector(FEED_SCOPE) ?? document.body;
    if (observer) observer.disconnect();

    observer = new MutationObserver(function () {
      requestAnimationFrame(scan);
    });

    observer.observe(scope, { childList: true, subtree: true });
  }

  /* ── SPA URL watcher ───────────────────────────────────────── */

  let lastUrl = location.href;
  let urlWatcher = null;

  function setupUrlWatcher() {
    urlWatcher = new MutationObserver(function () {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        console.log(TAG, "SPA navigation:", lastUrl);
        setTimeout(attachObserver, 300);
        setTimeout(scan, 500);
      }
    });

    urlWatcher.observe(document.body, { childList: true, subtree: true });
  }

  /* ── Scroll listener (passive, rAF-throttled) ──────────────── */

  let ticking = false;

  function onScroll() {
    if (!ticking) {
      requestAnimationFrame(function () {
        ticking = false;
        detectFocus();
      });
      ticking = true;
    }
  }

  /* ── Boot ──────────────────────────────────────────────────── */

  function boot() {
    console.log(TAG, "booting — readyState:", document.readyState);
    console.log(TAG, "URL:", location.href);

    scan();
    attachObserver();
    setupUrlWatcher();

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    setInterval(cleanup, CLEANUP_INTERVAL_MS);

    console.log(TAG, "boot complete — observer + scroll listener attached");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
