/**
 * Authenticated API client for the unified ARYAN.OS Companion backend.
 * Reads the per-session token injected into <meta name="companion-token"> when served by FastAPI.
 */

export function getApiBase() {
  if (typeof window === "undefined") return "http://127.0.0.1:8000";
  if (process.env.REACT_APP_API_BASE) {
    return process.env.REACT_APP_API_BASE.replace(/\/+$/, "");
  }
  // When running via CRA dev server on :3000, talk to local FastAPI on :8000.
  if (window.location.port === "3000") {
    return "http://127.0.0.1:8000";
  }
  // When served directly by FastAPI (production), use same-origin relative URLs.
  return "";
}

export function getSessionToken() {
  if (typeof document !== "undefined") {
    const meta = document.querySelector('meta[name="companion-token"]');
    const content = meta?.getAttribute("content")?.trim();
    if (content) return content;
  }
  return (process.env.REACT_APP_API_TOKEN || "").trim();
}

export function apiUrl(path) {
  const base = getApiBase();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${cleanPath}`;
}

export async function apiFetch(path, options = {}) {
  const token = getSessionToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("X-Companion-Token", token);
  }
  return fetch(apiUrl(path), {
    ...options,
    headers,
  });
}
