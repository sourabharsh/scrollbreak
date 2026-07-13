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
        and surgical .iv-fade/.iv-hide classes on its internal
        elements (media area faded, engagement metrics hidden).
     3. Posts are processed ONE AT A TIME via a FIFO queue.
        Only the active post gets the ring animation + countdown.
        All other pending posts remain faded indefinitely.
     4. When the active post's delay elapses, it reveals (opacity
        restored, metrics unhidden) and the next pending post
        in the queue becomes active.

   Design decisions:
     - Manifest V2 (Mozilla recommends MV2 for Firefox Android).
     - run_at: document_start — CSS loads before React renders.
     - Boot on window 'load' — avoids React hydration conflict (#418).
     - Ring appended to article (our node), not inner React divs.
     - article[role="presentation"] — most stable Instagram selector.
     - Verdict memo prevents re-delaying posts that React re-renders.
     - Timestamp polling (not setTimeout) survives mobile throttling.
     - Fail-open: if we can't identify a post, we don't gate it.
     - Sequential queue: only one ring at a time, top-to-bottom order.
   ═══════════════════════════════════════════════════════════════ */

(function () {
  "use strict";

  /* ── Constants ──────────────────────────────────────────────── */

  const DELAY_MS = 10000;                         // 10-second delay
  const POST_SELECTORS = [
    'article[role="presentation"]',              // historical feed post
    'article',                                     // fallback: any article
    'div[role="presentation"] > article',         // nested variant
  ];
  const FEED_SCOPE = "main";                      // observer target
  const REVEAL_POLL_MS = 200;                     // timer check interval
  const RING_FADE_MS = 400;                       // ring cleanup delay
  const SCAN_DEBOUNCE_MS = 300;                   // debounce for observer scans

  const TAG = "[Intervention]";

  /* ── Verdict memo ────────────────────────────────────────────
     Maps post ID → "pending" | "revealed".
     Prevents re-delaying a post that Instagram's React
     re-renders or that re-enters the viewport on scroll-up. */

  const verdicts = new Map();

  /* ── Sequential queue ────────────────────────────────────────
     Pending posts are added to this queue. Only one post at a
     time is "active" (has the ring + countdown). When it
     reveals, the next entry in the queue is activated.
     Queue entries are { id, node } pairs. */

  const queue = [];
  let activeEntry = null;                        // null = idle, process next

  /* ── Post identification ─────────────────────────────────────
     Uses the /p/ permalink (stable across redesigns).
     Falls back to first 100 chars of text if no link found. */

  function getPostId(node) {
    const link = node.querySelector('a[href*="/p/"]');
    if (link) return link.href;

    const text = node.innerText?.slice(0, 100) ?? "";
    return text || null;                           // null = fail-open
  }

  /* ── Apply tile: fade media + hide engagement metrics ────────
     Surgically targets specific children of the article:
       - Media container (div containing img/video) → .iv-fade
       - All <section> elements (actions + likes)      → .iv-hide
       - Comment links (a[href*="/p/"] with comment text) → .iv-hide
     Uses content/structure detection, not Instagram's obfuscated
     class names. Fail-open: if an element isn't found, skip it. */

  function applyTile(node) {
    /* 1. Fade the media container (div wrapping img/video) */
    const media =
      node.querySelector("img, video")?.closest("div") ??
      node.querySelector("div");
    if (media) media.classList.add("iv-fade");

    /* 2. Hide all sections (action buttons + like counts) */
    node.querySelectorAll("section").forEach(function (sec) {
      sec.classList.add("iv-hide");
    });

    /* 3. Hide "View all N comments" links */
    node.querySelectorAll('a[href*="/p/"]').forEach(function (a) {
      if (a.textContent.toLowerCase().includes("comment")) {
        a.classList.add("iv-hide");
      }
    });
  }

  /* ── Remove tile: restore full opacity on all gated elements ── */

  function removeTile(node) {
    node
      .querySelectorAll(".iv-fade, .iv-hide")
      .forEach(function (el) {
        el.classList.remove("iv-fade", "iv-hide");
      });
  }

  /* ── Add post to queue (does not start processing) ─────────── */

  function enqueuePost(node) {
    const id = getPostId(node);
    if (!id) {
      console.log(TAG, "skipped post — no ID found");
      return false;                              // can't identify → don't gate
    }

      /* If we've seen this post before, re-apply the known state
       without starting a new delay. React virtualization may have
       replaced the DOM node — re-apply tile classes to the new node. */
    if (verdicts.has(id)) {
      if (verdicts.get(id) === "revealed") {
        node.classList.add("iv-pending", "iv-revealed");
      } else {
        // Pending post re-inserted by virtualization — re-apply tile
        node.classList.add("iv-pending");
        applyTile(node);
      }
      return false;
    }

    verdicts.set(id, "pending");
    node.classList.add("iv-pending");
    applyTile(node);                               // fade media + hide metrics
    queue.push({ id: id, node: node });
    console.log(TAG, `enqueued post (queue size: ${queue.length})`);
    return true;
  }

  /* ── Process the next pending post in the queue ──────────────
     Activates the top-most pending post: injects the ring,
     starts the countdown, and reveals when the delay elapses.
     When revealed, automatically calls processNext() for the
     next entry. */

  function processNext() {
    if (activeEntry) return;                     // already processing one
    if (queue.length === 0) return;              // nothing to process

    activeEntry = queue.shift();                 // FIFO: top to bottom
    const { id, node } = activeEntry;

    node.classList.add("iv-active");
    console.log(TAG, `activating post ${id.slice(-20)} — 10s countdown starts`);

    /* Inject the SVG ring as a child of the article (we own .iv-pending
       on it). Do NOT inject into React-managed inner divs — React may
       remove our element during re-render. The article node is stable. */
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
        node.classList.remove("iv-active");
        removeTile(node);                           // restore opacity + unhide
        setTimeout(() => ring.remove(), RING_FADE_MS);

        console.log(TAG, `revealed post ${id.slice(-20)}`);

        /* Free the active slot and process the next pending post */
        activeEntry = null;
        processNext();
      } else {
        setTimeout(checkReveal, REVEAL_POLL_MS);
      }
    }

    checkReveal();
  }

  /* ── Scan for un-gated posts ────────────────────────────────── */

  let scanTimer = null;

  function scan() {
    let posts = [];
    for (const selector of POST_SELECTORS) {
      posts = document.querySelectorAll(selector);
      if (posts.length > 0) break;
    }
    posts.forEach(function (node) {
      const id = getPostId(node);
      if (!id) return;
      if (node.classList.contains("iv-pending") && verdicts.get(id) === "pending") return;
      enqueuePost(node);
    });

    processNext();
  }

  function debouncedScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, SCAN_DEBOUNCE_MS);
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
      debouncedScan();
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
     Critical: do NOT scan or mutate DOM before React finishes
     hydrating. We attach the observer at DOMContentLoaded (safe —
     just listening), but delay scan() until window 'load' event
     (fires after all resources + React hydration). Fallback
     timeout in case 'load' already fired or never fires. */

  let booted = false;

  function boot() {
    if (booted) return;
    booted = true;
    console.log(TAG, "booting — readyState:", document.readyState);
    console.log(TAG, "URL:", location.href);
    attachObserver();                           // safe: just listening
    setupUrlWatcher();
    scan();                                     // safe: React hydrated by now
    console.log(TAG, "boot complete — observer attached");
  }

  if (document.readyState === "complete") {
    boot();                                     // load already fired
  } else {
    window.addEventListener("load", boot);      // wait for React hydration
  }
})();
