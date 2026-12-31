const pairAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function pairBytes(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}
async function wrappingKey(code, salt) {
  const input = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(code),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    input,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function makePairing(access) {
  if (!access.token.startsWith("github_pat_"))
    throw Error(
      "Connect with a fine-grained GitHub token before pairing another device.",
    );
  const code = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (v) => pairAlphabet[v % 32],
  ).join("");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await wrappingKey(code, salt);
  const payload = new TextEncoder().encode(
    JSON.stringify({
      repo: access.repo,
      token: access.token,
      until: Date.now() + 600000,
    }),
  );
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, payload),
  );
  const packed = new Uint8Array(28 + cipher.length);
  packed.set(salt);
  packed.set(iv, 16);
  packed.set(cipher, 28);
  return { code: code.match(/.{4}/g).join("-"), packet: pairBytes(packed) };
}
async function openPairing(packet, input) {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== 12 || [...code].some((c) => !pairAlphabet.includes(c)))
    throw Error("Enter the 12-character code shown on the other device.");
  if (!/^[A-Za-z0-9_-]{60,2000}$/.test(packet))
    throw Error(
      "Invalid pairing link. Scan a new code from the connected device.",
    );
  const data = Uint8Array.from(
    atob(packet.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
  const key = await wrappingKey(code, data.slice(0, 16));
  let raw;
  try {
    raw = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: data.slice(16, 28) },
      key,
      data.slice(28),
    );
  } catch {
    throw Error(
      "The code or link did not match. Check the code on the connected device.",
    );
  }
  const value = JSON.parse(new TextDecoder().decode(raw));
  if (!Number.isFinite(value.until) || Date.now() > value.until)
    throw Error("This setup has expired. Choose Pair another device again.");
  if (
    typeof value.token !== "string" ||
    !value.token.startsWith("github_pat_") ||
    typeof value.repo !== "string"
  )
    throw Error("Invalid device setup.");
  return { repo: value.repo, token: value.token };
}
