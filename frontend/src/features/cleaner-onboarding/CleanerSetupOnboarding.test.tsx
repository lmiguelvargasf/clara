import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import CleanerSetupOnboarding from "@/features/cleaner-onboarding/CleanerSetupOnboarding.client";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCreateConnectOnboardingLink,
  restGetMe,
  restRefreshConnectAccountStatus,
  restUpdateMe,
  restUploadMyProfilePicture,
} from "@/lib/restClient";

const { replaceMock, routerMock } = vi.hoisted(() => {
  const replace = vi.fn();
  return {
    replaceMock: replace,
    routerMock: { replace },
  };
});

vi.mock("motion/react", async () => {
  const React = await vi.importActual<typeof import("react")>("react");

  function createMotionComponent(tag: string) {
    return React.forwardRef<HTMLElement, Record<string, unknown>>(
      function MotionComponent(props, ref) {
        const {
          animate: _animate,
          custom: _custom,
          exit: _exit,
          initial: _initial,
          layout: _layout,
          transition: _transition,
          variants: _variants,
          whileHover: _whileHover,
          whileTap: _whileTap,
          ...rest
        } = props;
        const children = props.children as ReactNode;

        return React.createElement(tag, { ...rest, ref }, children);
      },
    );
  }

  return {
    AnimatePresence: ({ children }: { children: ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    motion: new Proxy(
      {},
      {
        get: (_target, property) => createMotionComponent(String(property)),
      },
    ),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/browserRedirect", () => ({
  redirectToUrl: vi.fn(),
}));

vi.mock("@/features/auth/useProfilePicture", () => ({
  useProfilePicture: () => ({
    imageUrl: "blob:http://localhost/fake-photo",
    loading: false,
    errorMessage: null,
  }),
}));

vi.mock("canvas-confetti", () => ({
  default: vi.fn(),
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
    restUploadMyProfilePicture: vi.fn(),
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
const mockedRestUploadMyProfilePicture = vi.mocked(restUploadMyProfilePicture);
const scrollToMock = vi.fn();

Object.defineProperty(window, "scrollTo", {
  value: scrollToMock,
  writable: true,
});

beforeEach(() => {
  replaceMock.mockReset();
  mockedRedirectToUrl.mockReset();
  mockedRestCreateConnectOnboardingLink.mockReset();
  mockedRestGetMe.mockReset();
  mockedRestRefreshConnectAccountStatus.mockReset();
  mockedRestUpdateMe.mockReset();
  mockedRestUploadMyProfilePicture.mockReset();
  scrollToMock.mockReset();
});

function verifiedCleanerUser(overrides = {}) {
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
      hourly_rate_cents: null,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
    ...overrides,
  };
}

async function navigateToStep(stepHeading: string) {
  await screen.findByRole("heading", { name: "Show your best smile" });

  if (stepHeading === "Show your best smile") return;

  fireEvent.click(
    screen.getByRole("button", { name: "Continue to next step" }),
  );
  await screen.findByRole("heading", { name: "Tell customers about yourself" });

  if (stepHeading === "Tell customers about yourself") return;

  fireEvent.change(screen.getByRole("textbox", { name: /Short bio/i }), {
    target: {
      value: "I am a wonderful professional cleaner with years of experience.",
    },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to next step" }),
  );
  await screen.findByRole("heading", { name: "Name your price" });

  if (stepHeading === "Name your price") return;

  fireEvent.change(screen.getByRole("spinbutton", { name: /Hourly rate/i }), {
    target: { value: "65" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to next step" }),
  );
  await screen.findByRole("heading", { name: "Get paid" });
}

function fillDateOfBirth(month: string, day: string, year: string) {
  fireEvent.change(screen.getByRole("combobox", { name: "Month" }), {
    target: { value: month },
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Day" }), {
    target: { value: day },
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Year" }), {
    target: { value: year },
  });
}

function getUnderageDobForStripe(): {
  day: string;
  month: string;
  year: string;
} {
  const today = new Date();
  const underageDob = new Date(
    today.getFullYear() - 18,
    today.getMonth(),
    today.getDate() + 1,
  );

  return {
    month: String(underageDob.getMonth() + 1).padStart(2, "0"),
    day: String(underageDob.getDate()).padStart(2, "0"),
    year: String(underageDob.getFullYear()),
  };
}

test("redirects pending cleaners back to application status", async () => {
  mockedRestGetMe.mockResolvedValue(
    verifiedCleanerUser({
      cleaner_profile: {
        id: 42,
        background_check_status: "pending",
        hourly_rate_cents: null,
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  );

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/application-status");
  });
});

test("redirects fully onboarded cleaners to the profile", async () => {
  mockedRestGetMe.mockResolvedValue(
    verifiedCleanerUser({
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_charges_enabled: true,
        stripe_payouts_enabled: true,
      },
    }),
  );

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/dashboard");
  });
});

test("shows photo step as the first wizard step", async () => {
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());

  render(<CleanerSetupOnboarding />);

  expect(
    await screen.findByRole("heading", { name: "Show your best smile" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Continue to next step" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/Upload photo|Change photo/)).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Take photo" }),
  ).toBeInTheDocument();
});

test("navigates through all wizard steps", async () => {
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());
  render(<CleanerSetupOnboarding />);

  await navigateToStep("Get paid");

  expect(
    screen.getByRole("button", { name: "Continue to Stripe" }),
  ).toBeInTheDocument();
}, 15000);

test("saves the hourly rate and starts Stripe onboarding for verified cleaners", async () => {
  let resolveConnectOnboarding: ((value: { url: string }) => void) | undefined;

  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());
  mockedRestUpdateMe.mockResolvedValue(
    verifiedCleanerUser({
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  );
  mockedRestCreateConnectOnboardingLink.mockReturnValue(
    new Promise((resolve) => {
      resolveConnectOnboarding = resolve;
    }),
  );

  render(<CleanerSetupOnboarding />);

  await navigateToStep("Get paid");

  fillDateOfBirth("04", "18", "1992");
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

  fireEvent.click(screen.getByRole("button", { name: "Continue to Stripe" }));

  await waitFor(() => {
    expect(mockedRestUpdateMe).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "cleaner@example.com",
        firstName: "Casey",
        lastName: "Cleaner",
        phoneNumber: "+15555550188",
        hourlyRateCents: 6500,
      }),
    );
  });
  expect(mockedRestCreateConnectOnboardingLink).toHaveBeenCalledWith({
    returnPath: "/cleaner/dashboard",
    dateOfBirth: "1992-04-18",
    addressLine1: "123 Main St",
    city: "San Francisco",
    state: "CA",
    postalCode: "94110",
    countryCode: "US",
  });

  expect(
    await screen.findByRole("heading", { name: "Redirecting you to Stripe" }),
  ).toBeInTheDocument();
  expect(scrollToMock).toHaveBeenCalledWith({
    top: 0,
    behavior: "smooth",
  });
  expect(replaceMock).not.toHaveBeenCalledWith("/cleaner/dashboard");
  expect(
    screen.queryByRole("button", { name: "Continue to Stripe" }),
  ).not.toBeInTheDocument();

  resolveConnectOnboarding?.({
    url: "https://connect.stripe.com/test-onboarding",
  });

  await waitFor(() => {
    expect(mockedRedirectToUrl).toHaveBeenCalledWith(
      "https://connect.stripe.com/test-onboarding",
    );
  });
}, 15000);

test("shows inline hourly-rate validation and focuses the rate field", async () => {
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());
  render(<CleanerSetupOnboarding />);

  await navigateToStep("Name your price");

  fireEvent.click(
    screen.getByRole("button", { name: "Continue to next step" }),
  );

  const hourlyRateInput = screen.getByRole("spinbutton", {
    name: /Hourly rate/i,
  });
  await waitFor(() => {
    expect(hourlyRateInput).toHaveFocus();
  });
  expect(hourlyRateInput).toHaveAttribute("aria-invalid", "true");
  expect(
    await screen.findByText("Hourly rate is required."),
  ).toBeInTheDocument();
  expect(mockedRestUpdateMe).not.toHaveBeenCalled();
  expect(mockedRestCreateConnectOnboardingLink).not.toHaveBeenCalled();
});

test("shows inline Stripe field validation and focuses the first missing payout field", async () => {
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());
  render(<CleanerSetupOnboarding />);

  await navigateToStep("Get paid");

  fireEvent.click(screen.getByRole("button", { name: "Continue to Stripe" }));

  const monthSelect = screen.getByRole("combobox", { name: "Month" });
  await waitFor(() => {
    expect(monthSelect).toHaveFocus();
  });
  expect(monthSelect).toHaveAttribute("aria-invalid", "true");
  expect(
    await screen.findByText(
      "Add the missing payout details below to continue to Stripe.",
    ),
  ).toBeInTheDocument();
  expect(screen.getAllByText("Date of birth is required.")).toHaveLength(2);
  expect(screen.getAllByText("Address line 1 is required.")).toHaveLength(2);
  expect(screen.getAllByText("City is required.")).toHaveLength(2);
  expect(screen.getAllByText("State is required.")).toHaveLength(2);
  expect(screen.getAllByText("Postal code is required.")).toHaveLength(2);
  expect(mockedRestUpdateMe).not.toHaveBeenCalled();
  expect(mockedRestCreateConnectOnboardingLink).not.toHaveBeenCalled();
}, 15000);

test("blocks underage date of birth before calling Stripe onboarding", async () => {
  const underageDob = getUnderageDobForStripe();
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());
  render(<CleanerSetupOnboarding />);

  await navigateToStep("Get paid");

  fillDateOfBirth(underageDob.month, underageDob.day, underageDob.year);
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

  fireEvent.click(screen.getByRole("button", { name: "Continue to Stripe" }));

  expect(
    await screen.findAllByText(
      /at least 18 years old to set up Stripe payouts/i,
    ),
  ).toHaveLength(2);
  expect(mockedRestUpdateMe).not.toHaveBeenCalled();
  expect(mockedRestCreateConnectOnboardingLink).not.toHaveBeenCalled();
}, 15000);

test("redirects cleaners with a saved rate back to the profile even if Stripe is still pending", async () => {
  mockedRestGetMe.mockResolvedValue(
    verifiedCleanerUser({
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  );
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: false,
    payouts_enabled: false,
    payout_status: "under_review",
    disabled_reason: "requirements.pending_verification",
  });

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/dashboard");
  });
  await waitFor(() => {
    expect(mockedRestRefreshConnectAccountStatus).toHaveBeenCalledTimes(1);
  });
  expect(
    screen.queryByRole("combobox", { name: "Month" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Continue to Stripe" }),
  ).not.toBeInTheDocument();
});

test("refreshes Stripe status and redirects to the profile once payouts are ready", async () => {
  mockedRestGetMe.mockResolvedValue(
    verifiedCleanerUser({
      cleaner_profile: {
        id: 42,
        background_check_status: "verified",
        hourly_rate_cents: 6500,
        stripe_account_id: "acct_123",
        stripe_charges_enabled: false,
        stripe_payouts_enabled: false,
      },
    }),
  );
  mockedRestRefreshConnectAccountStatus.mockResolvedValue({
    stripe_account_id: "acct_123",
    charges_enabled: true,
    payouts_enabled: true,
    payout_status: "ready",
    disabled_reason: null,
  });

  render(<CleanerSetupOnboarding />);

  await waitFor(() => {
    expect(mockedRestRefreshConnectAccountStatus).toHaveBeenCalledTimes(1);
  });
  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/dashboard");
  });
});

test("back button navigates to the previous step", async () => {
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser());
  render(<CleanerSetupOnboarding />);

  await navigateToStep("Tell customers about yourself");

  fireEvent.click(screen.getByRole("button", { name: "Go back" }));

  expect(
    await screen.findByRole("heading", { name: "Show your best smile" }),
  ).toBeInTheDocument();
});

test("bio step requires minimum character length", async () => {
  mockedRestGetMe.mockResolvedValue(verifiedCleanerUser({ bio: null }));
  render(<CleanerSetupOnboarding />);

  await navigateToStep("Tell customers about yourself");

  fireEvent.change(screen.getByRole("textbox", { name: /Short bio/i }), {
    target: { value: "Too short" },
  });

  expect(
    screen.getByRole("button", { name: "Continue to next step" }),
  ).toBeDisabled();
});
