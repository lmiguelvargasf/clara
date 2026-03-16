export type RestUserType = "admin" | "customer" | "cleaner";
export type RestAddressLabel = "home" | "work" | "other";

export type RestCleanerProfileSummary = {
  id: number;
  background_check_status: "verified" | "pending" | "rejected";
  hourly_rate_cents?: number | null;
  currency?: string;
  stripe_account_id?: string | null;
  stripe_charges_enabled?: boolean;
  stripe_payouts_enabled?: boolean;
};

export type RestBookableCleaner = {
  cleaner_id: number;
  first_name: string;
  last_name: string;
  bio: string | null;
  profile_picture_url: string | null;
  hourly_rate_cents: number;
  currency: string;
  average_rating: number | null;
};

export type RestBookingStatus =
  | "pending_payment"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "refunded";

export type RestPaymentStatus =
  | "pending"
  | "succeeded"
  | "expired"
  | "refunded";

export type RestPayoutStatus = "succeeded" | "failed";
export type RestConnectPayoutStatus =
  | "not_started"
  | "action_required"
  | "under_review"
  | "restricted"
  | "ready";
export type RestConnectAccountStatus = {
  stripe_account_id: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  payout_status: RestConnectPayoutStatus;
  disabled_reason: string | null;
};

export type RestBookingAddress = {
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  postal_code: string;
  country_code: string;
  formatted: string | null;
  address_instructions: string | null;
};

export type RestSavedAddress = {
  assignment_id: number;
  label: RestAddressLabel;
  is_default: boolean;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string | null;
  postal_code: string | null;
  country_code: string;
  formatted: string | null;
  address_instructions: string | null;
};

export type RestBookingCleanerSummary = {
  cleaner_id: number;
  first_name: string;
  last_name: string;
  profile_picture_url: string | null;
};

export type RestBookingCustomerSummary = {
  customer_id: number;
  first_name: string;
  last_name: string;
  email: string;
  profile_picture_url: string | null;
};

export type RestBookingSummary = {
  id: number;
  status: RestBookingStatus;
  service_date: string;
  start_hour: number;
  end_hour: number;
  duration_hours: number;
  currency: string;
  quoted_hourly_rate_cents: number;
  gross_amount_cents: number;
  platform_fee_cents: number;
  cleaner_payout_cents: number;
  notes: string | null;
  mission_brief: string | null;
  cleaning_estimate: CleaningEstimateResponse | null;
  has_private_photo: boolean;
  address: RestBookingAddress;
  cleaner: RestBookingCleanerSummary;
  payment_status: RestPaymentStatus | null;
  payout_status: RestPayoutStatus | null;
};

export type RestAssignedBooking = {
  id: number;
  status: RestBookingStatus;
  service_date: string;
  start_hour: number;
  end_hour: number;
  duration_hours: number;
  currency: string;
  quoted_hourly_rate_cents: number;
  gross_amount_cents: number;
  platform_fee_cents: number;
  cleaner_payout_cents: number;
  notes: string | null;
  mission_brief: string | null;
  address: RestBookingAddress;
  customer: RestBookingCustomerSummary;
  payment_status: RestPaymentStatus | null;
  payout_status: RestPayoutStatus | null;
};

export type RestWeeklyAvailabilityDay = {
  day_of_week: number;
  day_name: string;
  is_active: boolean;
  start_hour: number | null;
  end_hour: number | null;
};

export type RestWeeklyAvailabilityInput =
  | {
      dayOfWeek: number;
      isActive: true;
      startHour: number;
      endHour: number;
    }
  | {
      dayOfWeek: number;
      isActive: false;
      startHour?: never;
      endHour?: never;
    };

export type RestAvailabilityOverride = {
  id: number;
  date: string;
  day_name: string;
  is_working: boolean;
  start_hour: number | null;
  end_hour: number | null;
};

export type RestAvailabilityOverrideInput =
  | {
      date: string;
      isWorking: true;
      startHour: number;
      endHour: number;
    }
  | {
      date: string;
      isWorking: false;
      startHour?: never;
      endHour?: never;
    };

export type RestAvailabilityDisplaySlot = {
  hour: number;
  label: string;
};

export type RestAvailabilityDisplayDay = {
  date: string;
  day_name: string;
  is_working: boolean;
  source: "weekly" | "override";
  start_hour: number | null;
  end_hour: number | null;
  slots: RestAvailabilityDisplaySlot[];
};

export type RestAvailabilityDisplay = {
  cleaner_id: number;
  schedule: RestAvailabilityDisplayDay[];
};

export type User = {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  user_type: RestUserType;
  phone_number: string | null;
  profile_picture_url: string | null;
  bio: string | null;
  cleaner_profile: RestCleanerProfileSummary | null;
};

type RestLoginResponse = {
  token: string;
  user: User;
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
  analyses: CleaningEstimateAnalysis[];
  estimation: CleaningEstimateEstimation;
};

export type CleaningEstimateDebugInfo = {
  backendStatusCode: number;
  geminiStatusCode: number | null;
};

export type CleaningEstimateResult = {
  estimate: CleaningEstimateResponse;
  debug: CleaningEstimateDebugInfo;
  estimateReceipt?: string | null;
};

export const AUTH_STATE_CHANGED_EVENT = "auth-state-changed";

const restEndpoint =
  process.env.NEXT_PUBLIC_REST_ENDPOINT ?? "http://localhost:8000/api";
const normalizedRestEndpoint = restEndpoint.replace(/\/+$/, "");
const AUTH_TOKEN_STORAGE_KEY = "token";
const AUTH_USER_ID_STORAGE_KEY = "userId";
const AUTH_USER_TYPE_STORAGE_KEY = "userType";
const VALID_USER_TYPES = new Set<RestUserType>([
  "admin",
  "customer",
  "cleaner",
]);

function canUseWebStorage(): boolean {
  return typeof window !== "undefined";
}

function isRestUserType(value: string): value is RestUserType {
  return VALID_USER_TYPES.has(value as RestUserType);
}

function parseStoredUserType(value: string | null): RestUserType | null {
  if (!value || !isRestUserType(value)) {
    return null;
  }
  return value;
}

function readLegacyAuthFromLocalStorage(): {
  token: string;
  userId: string | null;
  userType: RestUserType | null;
} | null {
  if (!canUseWebStorage()) {
    return null;
  }

  const token = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  if (!token) {
    return null;
  }

  const userId = localStorage.getItem(AUTH_USER_ID_STORAGE_KEY);
  const userType = parseStoredUserType(
    localStorage.getItem(AUTH_USER_TYPE_STORAGE_KEY),
  );
  sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  if (userId) {
    sessionStorage.setItem(AUTH_USER_ID_STORAGE_KEY, userId);
  }
  if (userType) {
    sessionStorage.setItem(AUTH_USER_TYPE_STORAGE_KEY, userType);
  }
  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_TYPE_STORAGE_KEY);

  return { token, userId, userType };
}

export function storeAuthSession(input: {
  token: string;
  userId: string;
  userType?: RestUserType | null;
}): void {
  if (!canUseWebStorage()) {
    return;
  }

  // Use sessionStorage to reduce long-lived token persistence on shared devices.
  sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, input.token);
  sessionStorage.setItem(AUTH_USER_ID_STORAGE_KEY, input.userId);
  const userType = parseStoredUserType(input.userType ?? null);
  if (userType) {
    sessionStorage.setItem(AUTH_USER_TYPE_STORAGE_KEY, userType);
  } else {
    sessionStorage.removeItem(AUTH_USER_TYPE_STORAGE_KEY);
  }
  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_TYPE_STORAGE_KEY);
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

export function getStoredUserType(): RestUserType | null {
  if (!canUseWebStorage()) {
    return null;
  }

  const sessionUserType = parseStoredUserType(
    sessionStorage.getItem(AUTH_USER_TYPE_STORAGE_KEY),
  );
  if (sessionUserType) {
    return sessionUserType;
  }

  const legacyAuth = readLegacyAuthFromLocalStorage();
  return legacyAuth?.userType ?? null;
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
  sessionStorage.removeItem(AUTH_USER_TYPE_STORAGE_KEY);
  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_ID_STORAGE_KEY);
  localStorage.removeItem(AUTH_USER_TYPE_STORAGE_KEY);
  window.dispatchEvent(new Event(AUTH_STATE_CHANGED_EVENT));
}

function parseOptionalIntegerHeader(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export class RestRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "RestRequestError";
    this.status = status;
  }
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
    throw new RestRequestError(message, response.status);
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

export async function restCheckEmailAvailability(
  email: string,
): Promise<{ available: boolean }> {
  return restRequest(
    `/cleaner-onboarding/check-email?email=${encodeURIComponent(email)}`,
  );
}

export async function restApplyCleaner(input: {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  password: string;
  passwordConfirmation: string;
  identityDocumentNumber: string;
  identityDocumentPicture: File;
  profilePicture?: File | null;
  backgroundCheckConsent: boolean;
  bio?: string;
}): Promise<RestLoginResponse> {
  const formData = new FormData();
  formData.set("first_name", input.firstName);
  formData.set("last_name", input.lastName);
  formData.set("email", input.email);
  formData.set("phone_number", input.phoneNumber);
  formData.set("password", input.password);
  formData.set("password_confirmation", input.passwordConfirmation);
  formData.set("identity_document_number", input.identityDocumentNumber);
  formData.set(
    "background_check_consent",
    input.backgroundCheckConsent ? "true" : "false",
  );
  formData.set("identity_document_picture", input.identityDocumentPicture);
  if (input.profilePicture) {
    formData.set("profile_picture", input.profilePicture);
  }
  if (input.bio?.trim()) {
    formData.set("bio", input.bio.trim());
  }
  return restRequest("/cleaner-onboarding/apply", {
    method: "POST",
    body: formData,
  });
}

export async function restGetMe(): Promise<User> {
  return restRequest("/users/me");
}

export async function restGetMySavedAddresses(): Promise<RestSavedAddress[]> {
  return restRequest("/addresses/me");
}

export async function restGetMyWeeklyAvailability(): Promise<
  RestWeeklyAvailabilityDay[]
> {
  return restRequest("/availability/weekly");
}

export async function restUpsertMyWeeklyAvailability(
  input: ReadonlyArray<RestWeeklyAvailabilityInput>,
): Promise<RestWeeklyAvailabilityDay[]> {
  return restRequest("/availability/weekly", {
    method: "POST",
    body: JSON.stringify(
      input.map((day) => ({
        day_of_week: day.dayOfWeek,
        is_active: day.isActive,
        ...(day.startHour !== undefined ? { start_hour: day.startHour } : {}),
        ...(day.endHour !== undefined ? { end_hour: day.endHour } : {}),
      })),
    ),
  });
}

export async function restGetMyAvailabilityOverrides(params?: {
  startDate?: string;
  endDate?: string;
}): Promise<RestAvailabilityOverride[]> {
  const searchParams = new URLSearchParams();
  if (params?.startDate) {
    searchParams.set("start_date", params.startDate);
  }
  if (params?.endDate) {
    searchParams.set("end_date", params.endDate);
  }
  const suffix = searchParams.toString();
  return restRequest(`/availability/override${suffix ? `?${suffix}` : ""}`);
}

export async function restUpsertMyAvailabilityOverride(
  input: RestAvailabilityOverrideInput,
): Promise<RestAvailabilityOverride> {
  return restRequest("/availability/override", {
    method: "POST",
    body: JSON.stringify({
      date: input.date,
      is_working: input.isWorking,
      ...(input.startHour !== undefined ? { start_hour: input.startHour } : {}),
      ...(input.endHour !== undefined ? { end_hour: input.endHour } : {}),
    }),
  });
}

export async function restDeleteMyAvailabilityOverride(
  overrideId: number,
): Promise<{ deleted: boolean }> {
  return restRequest(`/availability/override/${overrideId}`, {
    method: "DELETE",
  });
}

export async function restGetAvailabilityDisplay(
  cleanerId: number,
  params?: {
    startDate?: string;
    endDate?: string;
  },
): Promise<RestAvailabilityDisplay> {
  const searchParams = new URLSearchParams();
  if (params?.startDate) {
    searchParams.set("start_date", params.startDate);
  }
  if (params?.endDate) {
    searchParams.set("end_date", params.endDate);
  }
  const suffix = searchParams.toString();
  return restRequest(
    `/availability/display/${encodeURIComponent(String(cleanerId))}${suffix ? `?${suffix}` : ""}`,
  );
}

export async function restGetBookableCleaners(): Promise<
  RestBookableCleaner[]
> {
  return restRequest("/bookings/bookable-cleaners");
}

export async function restCreateCheckoutSession(input: {
  cleanerId: number;
  serviceDate: string;
  startHour: number;
  endHour: number;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  countryCode?: string;
  formatted?: string;
  addressInstructions?: string;
  notes?: string;
  photo?: File | null;
  photos?: ReadonlyArray<File>;
  cleaningEstimateReceipt?: string;
}): Promise<{ booking_id: number; checkout_url: string }> {
  const photoFiles =
    input.photos?.filter((file) => file instanceof File) ??
    (input.photo ? [input.photo] : []);

  if (photoFiles.length > 0) {
    const formData = new FormData();
    formData.set("cleaner_id", String(input.cleanerId));
    formData.set("service_date", input.serviceDate);
    formData.set("start_hour", String(input.startHour));
    formData.set("end_hour", String(input.endHour));
    formData.set("address_line1", input.addressLine1);
    if (input.addressLine2) {
      formData.set("address_line2", input.addressLine2);
    }
    formData.set("city", input.city);
    formData.set("state", input.state);
    formData.set("postal_code", input.postalCode);
    if (input.countryCode) {
      formData.set("country_code", input.countryCode);
    }
    if (input.formatted) {
      formData.set("formatted", input.formatted);
    }
    if (input.addressInstructions) {
      formData.set("address_instructions", input.addressInstructions);
    }
    if (input.notes) {
      formData.set("notes", input.notes);
    }
    if (input.cleaningEstimateReceipt) {
      formData.set("cleaning_estimate_receipt", input.cleaningEstimateReceipt);
    }
    if (photoFiles.length === 1) {
      formData.set("photo", photoFiles[0]);
    } else {
      photoFiles.forEach((photo, index) => {
        formData.set(`photo_${index}`, photo);
      });
    }
    return restRequest("/bookings/checkout-session", {
      method: "POST",
      body: formData,
    });
  }

  return restRequest("/bookings/checkout-session", {
    method: "POST",
    body: JSON.stringify({
      cleaner_id: input.cleanerId,
      service_date: input.serviceDate,
      start_hour: input.startHour,
      end_hour: input.endHour,
      address_line1: input.addressLine1,
      ...(input.addressLine2 ? { address_line2: input.addressLine2 } : {}),
      city: input.city,
      state: input.state,
      postal_code: input.postalCode,
      ...(input.countryCode ? { country_code: input.countryCode } : {}),
      ...(input.formatted ? { formatted: input.formatted } : {}),
      ...(input.addressInstructions
        ? { address_instructions: input.addressInstructions }
        : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      ...(input.cleaningEstimateReceipt
        ? { cleaning_estimate_receipt: input.cleaningEstimateReceipt }
        : {}),
    }),
  });
}

export async function restGetMyBookings(): Promise<RestBookingSummary[]> {
  return restRequest("/bookings/me");
}

export async function restGetMyBooking(
  bookingId: number,
): Promise<RestBookingSummary> {
  return restRequest(`/bookings/me/${encodeURIComponent(String(bookingId))}`);
}

export async function restGetMyBookingPhoto(bookingId: number): Promise<Blob> {
  const headers = new Headers();
  const token = getStoredAuthToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(
    `${normalizedRestEndpoint}/bookings/me/${encodeURIComponent(String(bookingId))}/photo`,
    {
      headers,
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      clearStoredAuth();
      throw new Error("Session expired. Please log in again.");
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const payload = (await response.json()) as { detail?: unknown };
      if (typeof payload.detail === "string") {
        throw new Error(payload.detail);
      }
    }

    throw new Error("Unable to load booking photo.");
  }

  return response.blob();
}

export async function restGetAssignedBookings(): Promise<
  RestAssignedBooking[]
> {
  return restRequest("/bookings/assigned");
}

export async function restGetAssignedBooking(
  bookingId: number,
): Promise<RestAssignedBooking> {
  return restRequest(
    `/bookings/assigned/${encodeURIComponent(String(bookingId))}`,
  );
}

export async function restCompleteAssignedBooking(
  bookingId: number,
): Promise<RestAssignedBooking> {
  return restRequest(
    `/bookings/${encodeURIComponent(String(bookingId))}/complete`,
    {
      method: "POST",
    },
  );
}

export async function restCreateConnectOnboardingLink(input?: {
  returnPath?: string;
  dateOfBirth?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  countryCode?: string;
}): Promise<{
  url: string;
}> {
  return restRequest("/payments/connect/onboarding-link", {
    method: "POST",
    body: JSON.stringify({
      ...(input?.returnPath ? { return_path: input.returnPath } : {}),
      ...(input?.dateOfBirth ? { date_of_birth: input.dateOfBirth } : {}),
      ...(input?.addressLine1 ? { address_line1: input.addressLine1 } : {}),
      ...(input?.addressLine2 ? { address_line2: input.addressLine2 } : {}),
      ...(input?.city ? { city: input.city } : {}),
      ...(input?.state ? { state: input.state } : {}),
      ...(input?.postalCode ? { postal_code: input.postalCode } : {}),
      ...(input?.countryCode ? { country_code: input.countryCode } : {}),
    }),
  });
}

export async function restRefreshConnectAccountStatus(): Promise<RestConnectAccountStatus> {
  return restRequest("/payments/connect/status", {
    method: "POST",
  });
}

export async function restUpdateMe(input: {
  email: string;
  firstName: string;
  lastName: string;
  phoneNumber?: string;
  password?: string;
  bio?: string;
  hourlyRateCents?: number;
}): Promise<User> {
  return restRequest("/users/me", {
    method: "PATCH",
    body: JSON.stringify({
      email: input.email,
      first_name: input.firstName,
      last_name: input.lastName,
      ...(input.phoneNumber !== undefined
        ? { phone_number: input.phoneNumber }
        : {}),
      ...(input.password ? { password: input.password } : {}),
      ...(input.bio !== undefined ? { bio: input.bio } : {}),
      ...(input.hourlyRateCents !== undefined
        ? { hourly_rate_cents: input.hourlyRateCents }
        : {}),
    }),
  });
}

export async function restCreateMySavedAddress(input: {
  label: RestAddressLabel;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  countryCode?: string;
  formatted?: string;
  addressInstructions?: string;
  isDefault?: boolean;
}): Promise<RestSavedAddress> {
  return restRequest("/addresses/me", {
    method: "POST",
    body: JSON.stringify({
      label: input.label,
      address_line1: input.addressLine1,
      ...(input.addressLine2 ? { address_line2: input.addressLine2 } : {}),
      city: input.city,
      state: input.state,
      postal_code: input.postalCode,
      ...(input.countryCode ? { country_code: input.countryCode } : {}),
      ...(input.formatted ? { formatted: input.formatted } : {}),
      ...(input.addressInstructions
        ? { address_instructions: input.addressInstructions }
        : {}),
      ...(input.isDefault !== undefined ? { is_default: input.isDefault } : {}),
    }),
  });
}

export async function restUpdateMySavedAddress(input: {
  assignmentId: number;
  label: RestAddressLabel;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  postalCode: string;
  countryCode?: string;
  formatted?: string;
  addressInstructions?: string;
  isDefault?: boolean;
}): Promise<RestSavedAddress> {
  return restRequest(
    `/addresses/me/${encodeURIComponent(String(input.assignmentId))}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        label: input.label,
        address_line1: input.addressLine1,
        ...(input.addressLine2 ? { address_line2: input.addressLine2 } : {}),
        city: input.city,
        state: input.state,
        postal_code: input.postalCode,
        ...(input.countryCode ? { country_code: input.countryCode } : {}),
        ...(input.formatted ? { formatted: input.formatted } : {}),
        ...(input.addressInstructions
          ? { address_instructions: input.addressInstructions }
          : {}),
        ...(input.isDefault !== undefined
          ? { is_default: input.isDefault }
          : {}),
      }),
    },
  );
}

export async function restUploadMyProfilePicture(input: {
  file: File;
}): Promise<User> {
  const formData = new FormData();
  formData.set("profile_picture", input.file);

  return restRequest("/users/me/profile-picture", {
    method: "POST",
    body: formData,
  });
}

export async function restGetMyProfilePicture(): Promise<Blob> {
  const headers = new Headers();
  const token = getStoredAuthToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(
    `${normalizedRestEndpoint}/users/me/profile-picture`,
    {
      headers,
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      clearStoredAuth();
      throw new Error("Session expired. Please log in again.");
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const payload = (await response.json()) as { detail?: unknown };
      if (typeof payload.detail === "string") {
        throw new Error(payload.detail);
      }
    }

    throw new Error("Unable to load profile picture.");
  }

  return response.blob();
}

export async function restSoftDeleteMe(): Promise<RestDeleteResponse> {
  return restRequest("/users/me", {
    method: "DELETE",
  });
}

export async function restGetUserById(userId: string): Promise<User> {
  return restRequest(`/users/${encodeURIComponent(userId)}`);
}

export async function restGetUsersPage(params: {
  limit?: number;
  cursor?: string | null;
}): Promise<RestCursorPage<User>> {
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
  image?: File | null;
  images?: ReadonlyArray<File>;
}): Promise<CleaningEstimateResult> {
  const imageFiles =
    input.images?.filter((file) => file instanceof File) ??
    (input.image ? [input.image] : []);
  if (imageFiles.length === 0) {
    throw new CleaningEstimateRequestError("Image file is required.", {
      backendStatusCode: 400,
      geminiStatusCode: null,
    });
  }

  const formData = new FormData();
  if (imageFiles.length === 1) {
    formData.append("image", imageFiles[0]);
  } else {
    imageFiles.forEach((image, index) => {
      formData.append(`image_${index}`, image);
    });
  }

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

  if (!payload || typeof payload !== "object") {
    throw new CleaningEstimateRequestError(
      "Cleaning estimate response was not valid JSON.",
      debug,
    );
  }

  return {
    estimate: payload as CleaningEstimateResponse,
    debug,
    estimateReceipt: response.headers.get("x-cleaning-estimate-receipt"),
  };
}

export function getCleanerApprovalStatus(
  user: Pick<User, "user_type" | "cleaner_profile">,
): RestCleanerProfileSummary["background_check_status"] | null {
  if (user.user_type !== "cleaner") {
    return null;
  }

  return user.cleaner_profile?.background_check_status ?? "pending";
}

export function hasCompletedCleanerOnboarding(
  user: Pick<User, "user_type" | "cleaner_profile">,
): boolean {
  if (user.user_type !== "cleaner") {
    return false;
  }

  const cleanerProfile = user.cleaner_profile;
  return Boolean(
    cleanerProfile?.hourly_rate_cents &&
      cleanerProfile.stripe_charges_enabled &&
      cleanerProfile.stripe_payouts_enabled,
  );
}

export function hasUnlockedCleanerProfile(
  user: Pick<User, "user_type" | "cleaner_profile">,
): boolean {
  if (user.user_type !== "cleaner") {
    return false;
  }

  return Boolean(user.cleaner_profile?.hourly_rate_cents);
}

export function getPostAuthRedirect(
  user: Pick<User, "user_type" | "cleaner_profile">,
): string {
  if (user.user_type === "cleaner") {
    return getCleanerApprovalStatus(user) === "verified"
      ? hasUnlockedCleanerProfile(user)
        ? "/cleaner/dashboard"
        : "/cleaner/onboarding"
      : "/cleaner/application-status";
  }
  return "/bookings";
}
