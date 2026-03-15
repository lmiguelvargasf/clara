import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useAuthSession } from "@/features/auth/useAuthSession";
import DashboardOverview from "@/features/cleaner-workspace/DashboardOverview.client";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCreateConnectOnboardingLink,
  restGetAssignedBookings,
  restGetAvailabilityDisplay,
  restGetMe,
  restGetMyWeeklyAvailability,
  restRefreshConnectAccountStatus,
} from "@/lib/restClient";

const { useSearchParamsMock } = vi.hoisted(() => ({
  useSearchParamsMock: vi.fn(() => new URLSearchParams()),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => useSearchParamsMock(),
}));

vi.mock("@/features/auth/useAuthSession", () => ({
  useAuthSession: vi.fn(),
}));

vi.mock("@/lib/browserRedirect", () => ({
  redirectToUrl: vi.fn(),
}));

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restCreateConnectOnboardingLink: vi.fn(),
    restGetAssignedBookings: vi.fn(),
    restGetAvailabilityDisplay: vi.fn(),
    restGetMe: vi.fn(),
    restGetMyWeeklyAvailability: vi.fn(),
    restRefreshConnectAccountStatus: vi.fn(),
  };
});

const mockedUseAuthSession = vi.mocked(useAuthSession);
const mockedRedirectToUrl = vi.mocked(redirectToUrl);
const mockedRestCreateConnectOnboardingLink = vi.mocked(
  restCreateConnectOnboardingLink,
);
const mockedRestGetAssignedBookings = vi.mocked(restGetAssignedBookings);
const mockedRestGetAvailabilityDisplay = vi.mocked(restGetAvailabilityDisplay);
const mockedRestGetMe = vi.mocked(restGetMe);
const mockedRestGetMyWeeklyAvailability = vi.mocked(
  restGetMyWeeklyAvailability,
);
const mockedRestRefreshConnectAccountStatus = vi.mocked(
  restRefreshConnectAccountStatus,
);

function buildCleanerUser() {
  return {
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner" as const,
    phone_number: "+15555550188",
    profile_picture_url: "https://example.com/photo.jpg",
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified" as const,
      hourly_rate_cents: 6500,
      currency: "USD",
      stripe_account_id: "acct_123",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  };
}

beforeEach(() => {
  useSearchParamsMock.mockReturnValue(new URLSearchParams());
  mockedUseAuthSession.mockReturnValue({
    isReady: true,
    userId: "42",
    userType: "cleaner",
  });
  mockedRedirectToUrl.mockReset();
  mockedRestCreateConnectOnboardingLink.mockReset();
  mockedRestGetAssignedBookings.mockResolvedValue([]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 42,
    schedule: [],
  });
  mockedRestGetMe.mockResolvedValue(buildCleanerUser());
  mockedRestGetMyWeeklyAvailability.mockResolvedValue([]);
  mockedRestRefreshConnectAccountStatus.mockReset();
});

test("shows a calm under-review payout banner after returning from Stripe", async () => {
  useSearchParamsMock.mockReturnValue(new URLSearchParams("stripe=return"));
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: false,
    payouts_enabled: false,
    payout_status: "under_review",
    disabled_reason: "requirements.pending_verification",
  });

  render(<DashboardOverview />);

  expect(
    await screen.findByRole("heading", {
      name: "Stripe is reviewing your payout details",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/No action is needed right now/i),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Continue Stripe setup" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "View payout settings" }),
  ).toHaveAttribute("href", "/cleaner/settings");
});

test("reopens Stripe from the dashboard only when more payout details are required", async () => {
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: false,
    payouts_enabled: false,
    payout_status: "action_required",
    disabled_reason: null,
  });
  mockedRestCreateConnectOnboardingLink.mockResolvedValue({
    url: "https://connect.stripe.com/test-onboarding",
  });

  render(<DashboardOverview />);

  fireEvent.click(
    await screen.findByRole("button", { name: "Continue Stripe setup" }),
  );

  await waitFor(() => {
    expect(mockedRestCreateConnectOnboardingLink).toHaveBeenCalledWith({
      returnPath: "/cleaner/dashboard",
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://connect.stripe.com/test-onboarding",
  );
});

test("shows a success banner when payouts are ready after returning from Stripe", async () => {
  useSearchParamsMock.mockReturnValue(new URLSearchParams("stripe=return"));
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: true,
    payouts_enabled: true,
    payout_status: "ready",
    disabled_reason: null,
  });

  render(<DashboardOverview />);

  expect(
    await screen.findByRole("heading", { name: "Stripe payouts are active" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Open payout settings" }),
  ).toHaveAttribute("href", "/cleaner/settings");
});
