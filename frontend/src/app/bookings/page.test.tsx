import { render, screen, waitFor } from "@testing-library/react";

import BookingsPage from "@/app/bookings/page";
import { restGetMe, storeAuthSession } from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("@/features/bookings/CustomerBookingsSection.client", () => ({
  default: ({
    limit,
    showViewAllLink,
  }: {
    limit?: number;
    showViewAllLink?: boolean;
  }) => (
    <div data-testid="customer-bookings-section">
      Customer bookings {String(limit)} {String(showViewAllLink)}
    </div>
  ),
}));

vi.mock("@/features/bookings/CleanerPaymentsSection.client", () => ({
  default: ({ cleanerProfile }: { cleanerProfile: { id: number } }) => (
    <div data-testid="cleaner-payments-section">
      Cleaner payments {cleanerProfile.id}
    </div>
  ),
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
  sessionStorage.clear();
  localStorage.clear();
  pushMock.mockReset();
  mockedRestGetMe.mockReset();
});

test("shows the customer bookings workspace for signed-in customers", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });

  render(<BookingsPage />);

  expect(
    await screen.findByRole("heading", { name: "Your booking workspace" }),
  ).toBeInTheDocument();
  expect(screen.getByTestId("customer-bookings-section")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Book a cleaning" })).toHaveLength(
    2,
  );
});

test("loads the cleaner profile and shows assigned bookings for cleaners", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "7",
    userType: "cleaner",
  });
  mockedRestGetMe.mockResolvedValue({
    id: 7,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 7,
      background_check_status: "verified",
      hourly_rate_cents: 6500,
      currency: "USD",
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
    },
  });

  render(<BookingsPage />);

  await waitFor(() => {
    expect(mockedRestGetMe).toHaveBeenCalled();
  });
  expect(
    await screen.findByTestId("cleaner-payments-section"),
  ).toHaveTextContent("Cleaner payments 7");
  expect(screen.getByRole("link", { name: "Open profile" })).toHaveAttribute(
    "href",
    "/profile",
  );
});

test("asks signed-out users to log in before showing bookings", async () => {
  render(<BookingsPage />);

  expect(
    await screen.findByText("Sign in to see your bookings"),
  ).toBeInTheDocument();
});
