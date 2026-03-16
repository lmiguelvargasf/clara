import {
  type CleaningEstimateRequestError,
  clearStoredAuth,
  getPostAuthRedirect,
  getStoredAuthToken,
  getStoredUserId,
  getStoredUserType,
  hasCompletedCleanerOnboarding,
  hasUnlockedCleanerProfile,
  restCreateCheckoutSession,
  restEstimateCleaning,
  storeAuthSession,
} from "@/lib/restClient";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test("getStoredUserType ignores invalid persisted session values", () => {
  sessionStorage.setItem("userType", "invalid-role");

  expect(getStoredUserType()).toBeNull();
});

test("legacy auth migration skips invalid localStorage user types", () => {
  localStorage.setItem("token", "jwt-token");
  localStorage.setItem("userId", "42");
  localStorage.setItem("userType", "invalid-role");

  expect(getStoredAuthToken()).toBe("jwt-token");
  expect(getStoredUserId()).toBe("42");
  expect(getStoredUserType()).toBeNull();
  expect(sessionStorage.getItem("token")).toBe("jwt-token");
  expect(sessionStorage.getItem("userId")).toBe("42");
  expect(sessionStorage.getItem("userType")).toBeNull();
});

test("storeAuthSession persists only validated user types", () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "cleaner",
  });

  expect(getStoredUserType()).toBe("cleaner");

  clearStoredAuth();

  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "invalid-role" as never,
  });

  expect(getStoredUserType()).toBeNull();
});

test("getPostAuthRedirect routes by signed-in account access", () => {
  expect(
    getPostAuthRedirect({ user_type: "customer", cleaner_profile: null }),
  ).toBe("/bookings");
  expect(
    getPostAuthRedirect({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "pending",
      },
    }),
  ).toBe("/cleaner/application-status");
  expect(
    getPostAuthRedirect({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: null,
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  ).toBe("/cleaner/onboarding");
  expect(
    getPostAuthRedirect({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  ).toBe("/cleaner/dashboard");
  expect(
    getPostAuthRedirect({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_charges_enabled: true,
        stripe_payouts_enabled: true,
      },
    }),
  ).toBe("/cleaner/dashboard");
});

test("hasUnlockedCleanerProfile only requires the saved hourly rate", () => {
  expect(
    hasUnlockedCleanerProfile({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  ).toBe(true);
  expect(
    hasUnlockedCleanerProfile({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: null,
        stripe_charges_enabled: true,
        stripe_payouts_enabled: true,
      },
    }),
  ).toBe(false);
});

test("hasCompletedCleanerOnboarding requires hourly rate and Stripe readiness", () => {
  expect(
    hasCompletedCleanerOnboarding({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_charges_enabled: true,
        stripe_payouts_enabled: true,
      },
    }),
  ).toBe(true);
  expect(
    hasCompletedCleanerOnboarding({
      user_type: "cleaner",
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: null,
        stripe_charges_enabled: true,
        stripe_payouts_enabled: true,
      },
    }),
  ).toBe(false);
});

test("restEstimateCleaning rejects successful non-json responses", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
    })),
  );

  await expect(
    restEstimateCleaning({
      image: new File(["room-image"], "room.jpg", { type: "image/jpeg" }),
    }),
  ).rejects.toEqual(
    expect.objectContaining<Partial<CleaningEstimateRequestError>>({
      message: "Cleaning estimate response was not valid JSON.",
      backendStatusCode: 200,
      geminiStatusCode: null,
    }),
  );
});

test("restEstimateCleaning returns the signed estimate receipt header", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({
        "content-type": "application/json",
        "x-gemini-status-code": "200",
        "x-cleaning-estimate-receipt": "signed-receipt-token",
      }),
      json: async () => ({
        analysis: {
          room_type: "kitchen",
          room_size: "medium",
          dirt_severity: 2,
          clutter_multiplier: 1.2,
          identified_obstacles: ["dishes_in_sink"],
        },
        analyses: [
          {
            room_type: "kitchen",
            room_size: "medium",
            dirt_severity: 2,
            clutter_multiplier: 1.2,
            identified_obstacles: ["dishes_in_sink"],
          },
        ],
        estimation: {
          estimated_time_minutes: 120,
          special_equipment_needed: ["degreaser"],
        },
      }),
    })),
  );

  await expect(
    restEstimateCleaning({
      image: new File(["room-image"], "room.jpg", { type: "image/jpeg" }),
    }),
  ).resolves.toEqual(
    expect.objectContaining({
      estimateReceipt: "signed-receipt-token",
      debug: {
        backendStatusCode: 200,
        geminiStatusCode: 200,
      },
    }),
  );
});

test("restCreateCheckoutSession forwards the estimate receipt with photo uploads", async () => {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, init?: RequestInit) => ({
      ok: true,
      status: 200,
      headers: new Headers({
        "content-type": "application/json",
      }),
      json: async () => ({
        booking_id: 55,
        checkout_url: "https://checkout.stripe.com/test-session",
      }),
      init,
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });

  await restCreateCheckoutSession({
    cleanerId: 7,
    serviceDate: "2026-03-20",
    startHour: 9,
    endHour: 12,
    addressLine1: "999 New St",
    city: "San Francisco",
    state: "CA",
    postalCode: "94110",
    photos: [new File(["img"], "kitchen.jpg", { type: "image/jpeg" })],
    cleaningEstimateReceipt: "signed-receipt-token",
  });

  const requestInit = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
  expect(requestInit?.body).toBeInstanceOf(FormData);
  expect((requestInit?.body as FormData).get("cleaning_estimate_receipt")).toBe(
    "signed-receipt-token",
  );
});
