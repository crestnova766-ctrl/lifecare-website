// LifeCare API client. All calls go to /api/v1 (CRA dev proxy -> :5001) with the
// httpOnly lc_token cookie. Every call resolves to the raw JSON body ({data,...})
// and rejects with an ApiError {status, code, message, fields}.
import axios from "axios";

export const API_BASE = "/api/v1";
export const UNAUTHORIZED_EVENT = "lifecare:unauthorized";

export class ApiError extends Error {
  constructor({ status = 0, code = "ERROR", message = "Request failed", fields = null, details = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }
}

const http = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: { Accept: "application/json" },
  timeout: 30000,
});

function normalisePath(path = "") {
  let p = String(path || "");
  if (p.startsWith(API_BASE)) p = p.slice(API_BASE.length);
  if (!p.startsWith("/")) p = `/${p}`;
  return p;
}

// Drop undefined / null / '' params; arrays become comma-separated values.
export function cleanParams(params) {
  if (!params || typeof params !== "object") return undefined;
  const out = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    if (Array.isArray(value)) {
      const list = value.filter((v) => v !== undefined && v !== null && v !== "");
      if (list.length) out[key] = list.join(",");
      return;
    }
    if (value instanceof Date) {
      out[key] = value.toISOString();
      return;
    }
    out[key] = value;
  });
  return out;
}

function queryString(params) {
  const cleaned = cleanParams(params) || {};
  const qs = new URLSearchParams();
  Object.entries(cleaned).forEach(([k, v]) => qs.append(k, String(v)));
  const s = qs.toString();
  return s ? `?${s}` : "";
}

// Absolute-path URL for links/downloads, e.g. apiUrl('/analytics/export.csv', {from})
export function apiUrl(path, params) {
  return `${API_BASE}${normalisePath(path)}${queryString(params)}`;
}

function defaultMessage(status) {
  if (status === 400) return "Some of the information entered is not valid.";
  if (status === 401) return "Your session has ended. Please sign in again.";
  if (status === 403) return "You do not have access to this information.";
  if (status === 404) return "The requested record was not found.";
  if (status === 409) return "This conflicts with a change made by someone else. Refresh and try again.";
  if (status === 422) return "This action is not allowed in the current state.";
  if (status >= 500) return "The LifeCare server could not complete the request. Please try again.";
  return "Request failed.";
}

function codeForStatus(status) {
  return (
    {
      400: "VALIDATION_ERROR",
      401: "UNAUTHENTICATED",
      403: "FORBIDDEN",
      404: "NOT_FOUND",
      409: "CONFLICT",
      422: "UNPROCESSABLE",
    }[status] || (status >= 500 ? "SERVER_ERROR" : "ERROR")
  );
}

const UNREACHABLE = "Cannot reach the LifeCare server. Check that the API is running and try again.";

export function toApiError(err) {
  if (err instanceof ApiError) return err;
  const res = err && err.response;
  if (!res) {
    return new ApiError({ status: 0, code: "NETWORK_ERROR", message: UNREACHABLE });
  }
  const status = res.status;
  const body = res.data;
  const e = body && typeof body === "object" ? body.error : null;
  if (e && typeof e === "object") {
    return new ApiError({
      status,
      code: e.code || codeForStatus(status),
      message: e.message || defaultMessage(status),
      fields: e.fields || null,
      details: e.details || null,
    });
  }
  if (typeof body === "string" && /proxy error|ECONNREFUSED|could not proxy/i.test(body)) {
    return new ApiError({ status: 503, code: "NETWORK_ERROR", message: UNREACHABLE });
  }
  if (body && typeof body === "object" && typeof body.message === "string") {
    return new ApiError({ status, code: body.code || codeForStatus(status), message: body.message });
  }
  return new ApiError({ status, code: codeForStatus(status), message: defaultMessage(status) });
}

function notifyUnauthorized(path, error) {
  if (error.status !== 401) return;
  if (normalisePath(path).startsWith("/auth/")) return;
  if (normalisePath(path).startsWith("/customer/")) return; // patient portal has its own session handling
  try {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  } catch (_) {
    /* ignore */
  }
}

async function request(method, path, { params, body, config } = {}) {
  try {
    const res = await http.request({
      method,
      url: normalisePath(path),
      params: cleanParams(params),
      data: body,
      ...(config || {}),
    });
    return res.data;
  } catch (err) {
    const error = toApiError(err);
    notifyUnauthorized(path, error);
    throw error;
  }
}

async function blobErrorToApiError(err) {
  const res = err && err.response;
  if (res && res.data instanceof Blob) {
    try {
      const text = await res.data.text();
      const parsed = JSON.parse(text);
      return toApiError({ response: { status: res.status, data: parsed } });
    } catch (_) {
      return toApiError({ response: { status: res.status, data: null } });
    }
  }
  return toApiError(err);
}

// Download a file (e.g. CSV) through axios so the CRA proxy forwards it.
async function download(path, params, filename) {
  try {
    const res = await http.get(normalisePath(path), {
      params: cleanParams(params),
      responseType: "blob",
      headers: { Accept: "text/csv, application/octet-stream, */*" },
    });
    const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
    let name = filename;
    const disposition = res.headers && res.headers["content-disposition"];
    if (!name && disposition) {
      const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
      if (m) name = decodeURIComponent(m[1]);
    }
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name || "lifecare-export.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    return true;
  } catch (err) {
    const error = await blobErrorToApiError(err);
    notifyUnauthorized(path, error);
    throw error;
  }
}

export const api = {
  get: (path, params, config) => request("get", path, { params, config }),
  post: (path, body, config) => request("post", path, { body, config }),
  patch: (path, body, config) => request("patch", path, { body, config }),
  put: (path, body, config) => request("put", path, { body, config }),
  del: (path, params, config) => request("delete", path, { params, config }),
  download,
  url: apiUrl,
};

// alias for convenience
api.delete = api.del;

export default api;
