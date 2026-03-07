import { render, screen, waitFor } from "@testing-library/react";

import NewBookingPage from "@/app/bookings/new/page";
import { restGetMe, storeAuthSession } from "@/lib/restClient";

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

test("renders the booking placeholder with the signed-in profile hub", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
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

  render(<NewBookingPage />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", {
        name: /Welcome back, Jane/i,
      }),
    ).toBeInTheDocument();
  });
  expect(
    screen.getByRole("button", { name: "Book a cleaning" }),
  ).toBeDisabled();
  expect(screen.getByText("Your profile")).toBeInTheDocument();
  expect(screen.getByText("+15555550123")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Login" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
}, 10000);
