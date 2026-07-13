var IV_CACHE = new Map();

async function detect(imageUrl) {
  if (IV_CACHE.has(imageUrl)) {
    console.log("[Intervention][detector] cache hit:", imageUrl.slice(0, 60));
    return IV_CACHE.get(imageUrl);
  }
  console.log("[Intervention][detector] fetching image blob:", imageUrl.slice(0, 60));
  try {
    const resp = await fetch(imageUrl);
    const blob = await resp.blob();
    console.log("[Intervention][detector] blob size:", blob.size, "type:", blob.type);
    const result = await browser.runtime.sendMessage({ type: "detect", blob });
    console.log("[Intervention][detector] API result:", JSON.stringify(result));
    if (result) IV_CACHE.set(imageUrl, result);
    return result;
  } catch (e) {
    console.warn("[Intervention][detector] failed:", e.message);
    return null;
  }
}

function getCached(imageUrl) {
  return IV_CACHE.get(imageUrl) || null;
}
