import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import HeaderAuthActions from "@/features/auth/HeaderAuthActions.client";
import {
  getStoredUserType,
  restGetMe,
  storeAuthSession,
} from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restGetMe: vi.fn(),
  };
});

const mockedRestGetMe = vi.mocked(restGetMe);

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMe.mockReset();
});

test("shows logged-out header actions by default", () => {
  render(<HeaderAuthActions />);

  expect(
    screen.getByRole("link", { name: "Apply as Cleaner" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Login" })).toBeInTheDocument();
});

test("shows customer quick actions when a customer session exists", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });

  render(<HeaderAuthActions />);

  await waitFor(() => {
    expect(
      screen.getByRole("link", { name: "Book a cleaning" }),
    ).toBeInTheDocument();
  });
  expect(screen.getByRole("link", { name: "Bookings" })).toHaveAttribute(
    "href",
    "/bookings",
  );
  expect(screen.getByRole("link", { name: "Profile" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
});

test("recovers the user type from the profile endpoint for older sessions", async () => {
  sessionStorage.setItem("token", "jwt-token");
  sessionStorage.setItem("userId", "42");
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "jane@example.com",
    first_name: "Jane",
    last_name: "Doe",
    user_type: "customer",
    phone_number: "+15555550123",
    profile_picture_url: null,
    bio: null,
    cleaner_profile: null,
  });

  render(<HeaderAuthActions />);

  await waitFor(() => {
    expect(
      screen.getByRole("link", { name: "Book a cleaning" }),
    ).toBeInTheDocument();
  });
  expect(screen.getByRole("link", { name: "Bookings" })).toHaveAttribute(
    "href",
    "/bookings",
  );
  expect(getStoredUserType()).toBe("customer");
});

test("clears the session and returns home on logout", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });

  render(<HeaderAuthActions />);

  const logoutButton = await screen.findByRole("button", { name: "Log out" });
  fireEvent.click(logoutButton);

  expect(getStoredUserType()).toBeNull();
  expect(pushMock).toHaveBeenCalledWith("/");
});
