browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type !== "detect") return;
  const cfg = IV_CONFIG.sightengine;
  console.log("[Scrollbreak][background] fetching image:", msg.url.slice(0, 60));
  return fetch(msg.url)
    .then((r) => r.blob())
    .then((blob) => {
      console.log("[Scrollbreak][background] blob size:", blob.size, "type:", blob.type);
      const fd = new FormData();
      fd.append("media", blob, "image.jpg");
      fd.append("models", "genai");
      fd.append("api_user", cfg.api_user);
      fd.append("api_secret", cfg.api_secret);
      return fetch("https://api.sightengine.com/1.0/check.json", {
        method: "POST",
        body: fd,
      });
    })
    .then((r) => r.json())
    .then((j) => {
      console.log("[Scrollbreak][background] Sightengine response:", JSON.stringify(j));
      if (j.status !== "success") return null;
      const score = j.type?.ai_generated ?? null;
      if (score === null) return null;
      return { score, generator: null };
    })
    .catch((e) => {
      console.warn("[Scrollbreak][background] failed:", e.message);
      return null;
    });
});
