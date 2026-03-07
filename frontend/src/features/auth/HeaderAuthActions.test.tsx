import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import HeaderAuthActions from "@/features/auth/HeaderAuthActions.client";
import { getStoredUserType, storeAuthSession } from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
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
  expect(screen.getByRole("link", { name: "Profile" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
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
