var IV_CACHE = new Map();

var IV_ADAPTERS = {
  sightengine: async (url, cfg) => {
    const r = await fetch(
      `https://api.sightengine.com/1.0/check.json?models=genai` +
        `&api_user=${cfg.api_user}&api_secret=${cfg.api_secret}` +
        `&url=${encodeURIComponent(url)}`
    );
    const j = await r.json();
    const score = j?.type?.ai_generated?.score ?? null;
    if (score === null) return null;
    const gen = j?.type?.ai_generated?.classes || {};
    const generator =
      Object.entries(gen).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    return { score, generator };
  },
};

async function detect(imageUrl) {
  if (IV_CACHE.has(imageUrl)) {
    console.log("[Intervention][detector] cache hit:", imageUrl.slice(0, 60));
    return IV_CACHE.get(imageUrl);
  }
  const cfg = IV_CONFIG.sightengine;
  console.log("[Intervention][detector] calling API for:", imageUrl.slice(0, 60));
  try {
    const result = await Promise.race([
      IV_ADAPTERS[IV_CONFIG.adapter](imageUrl, cfg),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("timeout")), IV_CONFIG.timeoutMs)
      ),
    ]);
    console.log("[Intervention][detector] API result:", JSON.stringify(result));
    if (result) IV_CACHE.set(imageUrl, result);
    return result;
  } catch (e) {
    console.warn("[Intervention][detector] API failed:", e.message);
    return null;
  }
}

function getCached(imageUrl) {
  return IV_CACHE.get(imageUrl) || null;
}
