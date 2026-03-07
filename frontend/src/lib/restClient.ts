type RestUser = {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
};

type RestLoginResponse = {
  token: string;
  user: RestUser;
  reactivated: boolean;
};

type RestDeleteResponse = {
  deleted: boolean;
};

type RestCursorPage<T> = {
  items: T[];
  page: {
    next_cursor: string | null;
    limit: number;
    has_next: boolean;
  };
};

export type CleaningEstimateAnalysis = {
  room_type: string;
  room_size: "small" | "medium" | "large";
  dirt_severity: 1 | 2 | 3;
  clutter_multiplier: 1 | 1.2 | 1.5;
  identified_obstacles: string[];
};

export type CleaningEstimateEstimation = {
  estimated_time_minutes: number;
  special_equipment_needed: string[];
};

export type CleaningEstimateResponse = {
  analysis: CleaningEstimateAnalysis;
  estimation: CleaningEstimateEstimation;
};

export type CleaningEstimateDebugInfo = {
  backendStatusCode: number;
  geminiStatusCode: number | null;
};

export type CleaningEstimateResult = {
  estimate: CleaningEstimateResponse;
  debug: CleaningEstimateDebugInfo;
};

export const AUTH_STATE_CHANGED_EVENT = "auth-state-changed";

const restEndpoint =
  process.env.NEXT_PUBLIC_REST_ENDPOINT ?? "http://localhost:8000/api";
const normalizedRestEndpoint = restEndpoint.replace(/\/+$/, "");
const AUTH_TOKEN_STORAGE_KEY = "token";
const AUTH_USER_ID_STORAGE_KEY = "userId";

function canUseWebStorage(): boolean {
  return typeof window !== "undefined";
}

function readLegacyAuthFromLocalStorage(): {
  token: string;
  userId: string | null;
} | null {
  if (!canUseWebStorage()) {
    return null;
  }

  const token = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  if (!token) {
    return null;
  }

  const userId = localStorage.getItem(AUTH_USER_ID_STORAGE_KEY);
  sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  if (userId) {
    sessionStorage.setItem(AUTH_USER_ID_STORAGE_KEY, userId);
  }
  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);

  return { token, userId };
}

export function storeAuthSession(input: {
  token: string;
  userId: string;
}): void {
  if (!canUseWebStorage()) {
    return;
  }

  // Use sessionStorage to reduce long-lived token persistence on shared devices.
  sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, input.token);
  sessionStorage.setItem(AUTH_USER_ID_STORAGE_KEY, input.userId);
  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
  window.dispatchEvent(new Event(AUTH_STATE_CHANGED_EVENT));
}

export function getStoredUserId(): string | null {
  if (!canUseWebStorage()) {
    return null;
  }

  const sessionUserId = sessionStorage.getItem(AUTH_USER_ID_STORAGE_KEY);
  if (sessionUserId) {
    return sessionUserId;
  }

  const legacyAuth = readLegacyAuthFromLocalStorage();
  return legacyAuth?.userId ?? null;
}

export function getStoredAuthToken(): string | null {
  if (!canUseWebStorage()) {
    return null;
  }

  const sessionToken = sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  if (sessionToken) {
    return sessionToken;
  }

  const legacyAuth = readLegacyAuthFromLocalStorage();
  return legacyAuth?.token ?? null;
}

function isAuthPath(path: string): boolean {
  return path === "/auth" || path.startsWith("/auth/");
}

function isProtectedPath(path: string): boolean {
  return !isAuthPath(path);
}

export function clearStoredAuth(): void {
  if (!canUseWebStorage()) {
    return;
  }

  sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
  window.dispatchEvent(new Event(AUTH_STATE_CHANGED_EVENT));
}

function parseOptionalIntegerHeader(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export class CleaningEstimateRequestError extends Error {
  backendStatusCode: number;
  geminiStatusCode: number | null;

  constructor(message: string, debug: CleaningEstimateDebugInfo) {
    super(message);
    this.name = "CleaningEstimateRequestError";
    this.backendStatusCode = debug.backendStatusCode;
    this.geminiStatusCode = debug.geminiStatusCode;
  }
}

async function restRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  const isFormDataBody =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body && !isFormDataBody && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = getStoredAuthToken();
  if (token && !isAuthPath(path)) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${normalizedRestEndpoint}${path}`, {
    ...options,
    headers,
  });

  const contentType = response.headers.get("content-type") ?? "";
  const hasJson = contentType.includes("application/json");
  const payload = hasJson ? await response.json() : null;

  if (!response.ok) {
    if (response.status === 401 && isProtectedPath(path)) {
      clearStoredAuth();
      throw new Error("Session expired. Please log in again.");
    }

    const detail =
      payload && typeof payload === "object" && "detail" in payload
        ? (payload as { detail?: unknown }).detail
        : null;
    const message = typeof detail === "string" ? detail : "Request failed.";
    throw new Error(message);
  }

  return payload as T;
}

export async function restLogin(input: {
  email: string;
  password: string;
}): Promise<RestLoginResponse> {
  return restRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function restRegister(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}): Promise<RestLoginResponse> {
  return restRequest("/auth/register", {
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      password: input.password,
      first_name: input.firstName,
      last_name: input.lastName,
    }),
  });
}

export async function restGetMe(): Promise<RestUser> {
  return restRequest("/users/me");
}

export async function restUpdateMe(input: {
  email: string;
  firstName: string;
  lastName: string;
  password?: string;
}): Promise<RestUser> {
  return restRequest("/users/me", {
    method: "PATCH",
    body: JSON.stringify({
      email: input.email,
      first_name: input.firstName,
      last_name: input.lastName,
      ...(input.password ? { password: input.password } : {}),
    }),
  });
}

export async function restSoftDeleteMe(): Promise<RestDeleteResponse> {
  return restRequest("/users/me", {
    method: "DELETE",
  });
}

export async function restGetUserById(userId: string): Promise<RestUser> {
  return restRequest(`/users/${encodeURIComponent(userId)}`);
}

export async function restGetUsersPage(params: {
  limit?: number;
  cursor?: string | null;
}): Promise<RestCursorPage<RestUser>> {
  const searchParams = new URLSearchParams();
  if (params.limit) {
    searchParams.set("limit", String(params.limit));
  }
  if (params.cursor) {
    searchParams.set("cursor", params.cursor);
  }
  const suffix = searchParams.toString();
  return restRequest(`/users${suffix ? `?${suffix}` : ""}`);
}

export async function restEstimateCleaning(input: {
  image: File;
}): Promise<CleaningEstimateResult> {
  const formData = new FormData();
  formData.append("image", input.image);

  const response = await fetch(`${normalizedRestEndpoint}/estimate-cleaning`, {
    method: "POST",
    body: formData,
  });

  const contentType = response.headers.get("content-type") ?? "";
  const hasJson = contentType.includes("application/json");
  const payload = hasJson ? await response.json() : null;
  const debug = {
    backendStatusCode: response.status,
    geminiStatusCode: parseOptionalIntegerHeader(
      response.headers.get("x-gemini-status-code"),
    ),
  } satisfies CleaningEstimateDebugInfo;

  if (!response.ok) {
    const detail =
      payload && typeof payload === "object" && "detail" in payload
        ? (payload as { detail?: unknown }).detail
        : null;
    const message = typeof detail === "string" ? detail : "Request failed.";
    throw new CleaningEstimateRequestError(message, debug);
  }

  return {
    estimate: payload as CleaningEstimateResponse,
    debug,
  };
}
