window.IV_CACHE = new Map();

window.IV_ADAPTERS = {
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

window.detect = async function (imageUrl) {
  if (window.IV_CACHE.has(imageUrl)) return window.IV_CACHE.get(imageUrl);
  const cfg = window.IV_CONFIG.sightengine;
  try {
    const result = await Promise.race([
      window.IV_ADAPTERS[window.IV_CONFIG.adapter](imageUrl, cfg),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("timeout")), window.IV_CONFIG.timeoutMs)
      ),
    ]);
    if (result) window.IV_CACHE.set(imageUrl, result);
    return result;
  } catch {
    return null;
  }
};

window.getCached = function (imageUrl) {
  return window.IV_CACHE.get(imageUrl) || null;
};
