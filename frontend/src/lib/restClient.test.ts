import {
  clearStoredAuth,
  getPostAuthRedirect,
  getStoredAuthToken,
  getStoredUserId,
  getStoredUserType,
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

test("getPostAuthRedirect sends customers to the booking placeholder", () => {
  expect(getPostAuthRedirect({ user_type: "customer" })).toBe("/bookings/new");
  expect(getPostAuthRedirect({ user_type: "cleaner" })).toBe(
    "/cleaner/application-status",
  );
});
