var IV_CACHE = new Map();

async function detect(imageUrl) {
  if (IV_CACHE.has(imageUrl)) {
    console.log("[Intervention][detector] cache hit:", imageUrl.slice(0, 60));
    return IV_CACHE.get(imageUrl);
  }
  console.log("[Intervention][detector] sending URL to background:", imageUrl.slice(0, 60));
  try {
    const result = await browser.runtime.sendMessage({ type: "detect", url: imageUrl });
    console.log("[Intervention][detector] result:", JSON.stringify(result));
    if (result) IV_CACHE.set(imageUrl, result);
    return result;
  } catch (e) {
    console.warn("[Intervention][detector] messaging failed:", e.message);
    return null;
  }
}

function getCached(imageUrl) {
  return IV_CACHE.get(imageUrl) || null;
}
