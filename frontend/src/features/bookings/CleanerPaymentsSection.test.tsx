import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import CleanerPaymentsSection from "@/features/bookings/CleanerPaymentsSection.client";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCompleteAssignedBooking,
  restCreateConnectOnboardingLink,
  restGetAssignedBookings,
} from "@/lib/restClient";

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restCompleteAssignedBooking: vi.fn(),
    restCreateConnectOnboardingLink: vi.fn(),
    restGetAssignedBookings: vi.fn(),
  };
});

vi.mock("@/lib/browserRedirect", () => ({
  redirectToUrl: vi.fn(),
}));

const mockedRedirectToUrl = vi.mocked(redirectToUrl);
const mockedRestCompleteAssignedBooking = vi.mocked(
  restCompleteAssignedBooking,
);
const mockedRestCreateConnectOnboardingLink = vi.mocked(
  restCreateConnectOnboardingLink,
);
const mockedRestGetAssignedBookings = vi.mocked(restGetAssignedBookings);

beforeEach(() => {
  mockedRedirectToUrl.mockReset();
  mockedRestCompleteAssignedBooking.mockReset();
  mockedRestCreateConnectOnboardingLink.mockReset();
  mockedRestGetAssignedBookings.mockReset();
});

test("loads assigned bookings and marks a confirmed booking completed", async () => {
  mockedRestGetAssignedBookings.mockResolvedValue([
    {
      id: 55,
      status: "confirmed",
      service_date: "2026-03-20",
      start_hour: 9,
      end_hour: 12,
      duration_hours: 3,
      currency: "USD",
      quoted_hourly_rate_cents: 5000,
      gross_amount_cents: 15000,
      platform_fee_cents: 3000,
      cleaner_payout_cents: 12000,
      notes: "Please focus on the kitchen.",
      mission_brief: null,
      address: {
        address_line1: "123 Main St",
        address_line2: null,
        city: "San Francisco",
        state: "CA",
        postal_code: "94110",
        country_code: "US",
        formatted: null,
        address_instructions: null,
      },
      customer: {
        customer_id: 42,
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        profile_picture_url: null,
      },
      payment_status: "succeeded",
      payout_status: null,
    },
  ]);
  mockedRestCompleteAssignedBooking.mockResolvedValue({
    id: 55,
    status: "completed",
    service_date: "2026-03-20",
    start_hour: 9,
    end_hour: 12,
    duration_hours: 3,
    currency: "USD",
    quoted_hourly_rate_cents: 5000,
    gross_amount_cents: 15000,
    platform_fee_cents: 3000,
    cleaner_payout_cents: 12000,
    notes: "Please focus on the kitchen.",
    mission_brief: null,
    address: {
      address_line1: "123 Main St",
      address_line2: null,
      city: "San Francisco",
      state: "CA",
      postal_code: "94110",
      country_code: "US",
      formatted: null,
      address_instructions: null,
    },
    customer: {
      customer_id: 42,
      first_name: "Jane",
      last_name: "Doe",
      email: "jane@example.com",
      profile_picture_url: null,
    },
    payment_status: "succeeded",
    payout_status: "succeeded",
  });

  render(
    <CleanerPaymentsSection
      cleanerProfile={{
        id: 7,
        background_check_status: "verified",
        hourly_rate_cents: 5000,
        currency: "USD",
        stripe_charges_enabled: true,
        stripe_payouts_enabled: true,
      }}
    />,
  );

  await screen.findByText("Jane Doe");
  expect(screen.getByText("Please focus on the kitchen.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute(
    "href",
    "/cleaner/bookings/assigned/55",
  );

  fireEvent.click(screen.getByRole("button", { name: "Mark completed" }));

  await waitFor(() => {
    expect(mockedRestCompleteAssignedBooking).toHaveBeenCalledWith(55);
  });
  expect(screen.getByText("Booking status: completed")).toBeInTheDocument();
}, 10000);

test("routes verified cleaners without a Stripe account back to onboarding", async () => {
  mockedRestGetAssignedBookings.mockResolvedValue([]);

  render(
    <CleanerPaymentsSection
      cleanerProfile={{
        id: 7,
        background_check_status: "verified",
        hourly_rate_cents: 5000,
        currency: "USD",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      }}
    />,
  );

  expect(screen.getByText("Stripe setup not started")).toBeInTheDocument();
  expect(
    screen.getByText(/profile stays available while Stripe is pending/i),
  ).toBeInTheDocument();
  await screen.findByText("No confirmed bookings are assigned to you yet.");

  fireEvent.click(screen.getByRole("button", { name: "Start Stripe setup" }));

  expect(mockedRestCreateConnectOnboardingLink).not.toHaveBeenCalled();
  expect(mockedRedirectToUrl).toHaveBeenCalledWith("/cleaner/onboarding");
});

test("keeps Stripe onboarding disabled until the cleaner is verified", async () => {
  render(
    <CleanerPaymentsSection
      cleanerProfile={{
        id: 7,
        background_check_status: "pending",
        hourly_rate_cents: 5000,
        currency: "USD",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      }}
    />,
  );

  const connectButton = screen.getByRole("button", {
    name: "Start Stripe setup",
  });
  expect(connectButton).toBeDisabled();
  expect(mockedRestCreateConnectOnboardingLink).not.toHaveBeenCalled();
});

test("re-enables Stripe onboarding if redirect fails", async () => {
  mockedRestGetAssignedBookings.mockResolvedValue([]);
  mockedRestCreateConnectOnboardingLink.mockResolvedValue({
    url: "https://connect.stripe.com/test-onboarding",
  });
  mockedRedirectToUrl.mockImplementation(() => {
    throw new Error("Navigation blocked");
  });

  render(
    <CleanerPaymentsSection
      cleanerProfile={{
        id: 7,
        background_check_status: "verified",
        hourly_rate_cents: 5000,
        currency: "USD",
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      }}
    />,
  );

  const connectButton = screen.getByRole("button", {
    name: "Continue Stripe setup",
  });
  await screen.findByText("No confirmed bookings are assigned to you yet.");
  fireEvent.click(connectButton);

  await screen.findByText(/Navigation blocked/);
  await waitFor(() => {
    expect(connectButton).not.toBeDisabled();
  });
});

test("shows a continuation state when the Stripe account already exists", async () => {
  mockedRestGetAssignedBookings.mockResolvedValue([]);

  render(
    <CleanerPaymentsSection
      cleanerProfile={{
        id: 7,
        background_check_status: "verified",
        hourly_rate_cents: 5000,
        currency: "USD",
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      }}
    />,
  );

  await screen.findByText("No confirmed bookings are assigned to you yet.");
  expect(screen.getByText("Stripe setup in progress")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Continue Stripe setup" }),
  ).toBeInTheDocument();
});

test("continues Stripe onboarding from the profile when the Stripe account already exists", async () => {
  mockedRestGetAssignedBookings.mockResolvedValue([]);
  mockedRestCreateConnectOnboardingLink.mockResolvedValue({
    url: "https://connect.stripe.com/test-onboarding",
  });

  render(
    <CleanerPaymentsSection
      cleanerProfile={{
        id: 7,
        background_check_status: "verified",
        hourly_rate_cents: 5000,
        currency: "USD",
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      }}
    />,
  );

  await screen.findByText("No confirmed bookings are assigned to you yet.");
  fireEvent.click(
    screen.getByRole("button", { name: "Continue Stripe setup" }),
  );

  await waitFor(() => {
    expect(mockedRestCreateConnectOnboardingLink).toHaveBeenCalledWith({
      returnPath: "/cleaner/bookings",
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://connect.stripe.com/test-onboarding",
  );
});
