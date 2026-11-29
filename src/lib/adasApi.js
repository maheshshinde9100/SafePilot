// The Flask ADAS service is proxied through /adas-api by Vite (see vite.config.js).
// The prefix is distinct from the /adas page route so the SPA still loads there.
export const ADAS_BASE = "/adas-api";
export const ADAS_STANDALONE = "http://localhost:5000";

async function parse(res) {
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

export function adasUrl(path) {
  return `${ADAS_BASE}${path}`;
}

export async function adasGet(path) {
  const res = await fetch(adasUrl(path), { cache: "no-store" });
  return parse(res);
}

export async function adasPost(path, body = {}) {
  const res = await fetch(adasUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parse(res);
}

export async function adasUpload(file) {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(adasUrl("/api/upload"), { method: "POST", body: fd });
  return parse(res);
}