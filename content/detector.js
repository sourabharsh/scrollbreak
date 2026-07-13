const cache = new Map();

const adapters = {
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
  if (cache.has(imageUrl)) return cache.get(imageUrl);
  const cfg = IV_CONFIG.sightengine;
  try {
    const result = await Promise.race([
      adapters[IV_CONFIG.adapter](imageUrl, cfg),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error("timeout")), IV_CONFIG.timeoutMs)
      ),
    ]);
    if (result) cache.set(imageUrl, result);
    return result;
  } catch {
    return null;
  }
}

function getCached(imageUrl) {
  return cache.get(imageUrl) || null;
}
