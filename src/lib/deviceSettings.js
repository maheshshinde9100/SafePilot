export const CAMERA_URL_KEY = "esp8266_camera_url";
export const CONTROL_IP_KEY = "esp8266_ip";
export const SPEED_KEY = "esp8266_speed";
export const DEFAULT_CAMERA_URL = "http://192.168.233.18";

export function normalizeHttpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
}

export function loadCameraUrl() {
  try {
    return localStorage.getItem(CAMERA_URL_KEY) || DEFAULT_CAMERA_URL;
  } catch {
    return DEFAULT_CAMERA_URL;
  }
}

export function saveCameraUrl(value) {
  const url = normalizeHttpUrl(value);
  if (url) {
    try {
      localStorage.setItem(CAMERA_URL_KEY, url);
    } catch {
      /* private mode — keep the in-memory value */
    }
  }
  return url;
}

export function loadControlIp() {
  try {
    return localStorage.getItem(CONTROL_IP_KEY) || "";
  } catch {
    return "";
  }
}

export function saveControlIp(value) {
  const host = String(value ?? "")
    .trim()
    .replace(/^wss?:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  if (host) {
    try {
      localStorage.setItem(CONTROL_IP_KEY, host);
    } catch {
      /* private mode — keep the in-memory value */
    }
  }
  return host;
}

export function loadTargetSpeed() {
  const raw = parseFloat(localStorage.getItem(SPEED_KEY));
  if (!Number.isFinite(raw)) return 0;
  return Math.min(20, Math.max(0, raw));
}

export function saveTargetSpeed(value) {
  try {
    localStorage.setItem(SPEED_KEY, String(value));
  } catch {
    /* private mode — keep the in-memory value */
  }
}