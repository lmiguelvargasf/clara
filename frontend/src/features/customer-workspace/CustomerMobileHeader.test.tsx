import { fireEvent, render, screen } from "@testing-library/react";

import CustomerMobileHeader from "@/features/customer-workspace/CustomerMobileHeader";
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

test("renders a logout button for customer mobile navigation", () => {
  render(<CustomerMobileHeader onMenuOpen={() => {}} />);

  expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
});

test("clears the session and returns home on mobile logout", () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });

  render(<CustomerMobileHeader onMenuOpen={() => {}} />);

  fireEvent.click(screen.getByRole("button", { name: "Log out" }));

  expect(getStoredUserType()).toBeNull();
  expect(pushMock).toHaveBeenCalledWith("/");
});
