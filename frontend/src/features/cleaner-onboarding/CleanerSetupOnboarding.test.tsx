import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import CleanerSetupOnboarding from "@/features/cleaner-onboarding/CleanerSetupOnboarding.client";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCreateConnectOnboardingLink,
  restGetMe,
  restRefreshConnectAccountStatus,
  restUpdateMe,
} from "@/lib/restClient";

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
  useSearchParams: () => new URLSearchParams(),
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
    restGetMe: vi.fn(),
    restRefreshConnectAccountStatus: vi.fn(),
    restUpdateMe: vi.fn(),
  };
});

const mockedRedirectToUrl = vi.mocked(redirectToUrl);
const mockedRestCreateConnectOnboardingLink = vi.mocked(
  restCreateConnectOnboardingLink,
);
const mockedRestGetMe = vi.mocked(restGetMe);
const mockedRestRefreshConnectAccountStatus = vi.mocked(
  restRefreshConnectAccountStatus,
);
const mockedRestUpdateMe = vi.mocked(restUpdateMe);

beforeEach(() => {
  replaceMock.mockReset();
  mockedRedirectToUrl.mockReset();
  mockedRestCreateConnectOnboardingLink.mockReset();
  mockedRestGetMe.mockReset();
  mockedRestRefreshConnectAccountStatus.mockReset();
  mockedRestUpdateMe.mockReset();
});

test("redirects pending cleaners back to application status", async () => {
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "pending",
      hourly_rate_cents: null,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/application-status");
  });
});

test("redirects fully onboarded cleaners to the profile", async () => {
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified",
      hourly_rate_cents: 6500,
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
    },
  });

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/profile");
  });
});

test("saves the hourly rate and starts Stripe onboarding for verified cleaners", async () => {
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified",
      hourly_rate_cents: null,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });
  mockedRestUpdateMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified",
      hourly_rate_cents: 6500,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });
  mockedRestCreateConnectOnboardingLink.mockResolvedValue({
    url: "https://connect.stripe.com/test-onboarding",
  });

  render(<CleanerSetupOnboarding />);

  await screen.findByRole("heading", { name: "Finish your cleaner setup" });

  fireEvent.change(screen.getByRole("spinbutton", { name: /Hourly rate/i }), {
    target: { value: "65" },
  });
  fireEvent.change(screen.getByLabelText("Date of birth"), {
    target: { value: "1992-04-18" },
  });
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "123 Main St" },
  });
  fireEvent.change(screen.getByLabelText("City"), {
    target: { value: "San Francisco" },
  });
  fireEvent.change(screen.getByLabelText("State"), {
    target: { value: "CA" },
  });
  fireEvent.change(screen.getByLabelText("Postal code"), {
    target: { value: "94110" },
  });

  fireEvent.click(
    screen.getByRole("button", { name: "Save and continue to Stripe" }),
  );

  await waitFor(() => {
    expect(mockedRestUpdateMe).toHaveBeenCalledWith({
      email: "cleaner@example.com",
      firstName: "Casey",
      lastName: "Cleaner",
      phoneNumber: "+15555550188",
      bio: "Reliable and detail-oriented.",
      hourlyRateCents: 6500,
    });
  });
  expect(mockedRestCreateConnectOnboardingLink).toHaveBeenCalledWith({
    returnPath: "/cleaner/onboarding",
    dateOfBirth: "1992-04-18",
    addressLine1: "123 Main St",
    city: "San Francisco",
    state: "CA",
    postalCode: "94110",
    countryCode: "US",
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://connect.stripe.com/test-onboarding",
  );
});

test("restarts Stripe onboarding without asking for prefill again once the account exists", async () => {
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified",
      hourly_rate_cents: 6500,
      stripe_account_id: "acct_123",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: false,
    payouts_enabled: false,
  });
  mockedRestUpdateMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified",
      hourly_rate_cents: 6500,
      stripe_account_id: "acct_123",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });
  mockedRestCreateConnectOnboardingLink.mockResolvedValue({
    url: "https://connect.stripe.com/test-onboarding",
  });

  render(<CleanerSetupOnboarding />);

  await screen.findByRole("heading", { name: "Finish your cleaner setup" });

  expect(screen.queryByLabelText("Date of birth")).not.toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", { name: "Save and continue to Stripe" }),
  );

  await waitFor(() => {
    expect(mockedRestUpdateMe).toHaveBeenCalledWith({
      email: "cleaner@example.com",
      firstName: "Casey",
      lastName: "Cleaner",
      phoneNumber: "+15555550188",
      bio: "Reliable and detail-oriented.",
      hourlyRateCents: 6500,
    });
  });
  expect(mockedRestCreateConnectOnboardingLink).toHaveBeenCalledWith({
    returnPath: "/cleaner/onboarding",
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://connect.stripe.com/test-onboarding",
  );
});

test("refreshes Stripe status and redirects to the profile once payouts are ready", async () => {
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: {
      id: 42,
      background_check_status: "verified",
      hourly_rate_cents: 6500,
      stripe_account_id: "acct_123",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: true,
    payouts_enabled: true,
  });

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(mockedRestRefreshConnectAccountStatus).toHaveBeenCalledTimes(1);
  });
  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/profile");
  });
});
