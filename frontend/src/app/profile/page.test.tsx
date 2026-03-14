import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import ProfilePage from "@/app/profile/page";
import {
  restGetMe,
  restGetMyProfilePicture,
  restUpdateMe,
  storeAuthSession,
} from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: pushMock,
  }),
}));

vi.mock("@/features/availability/CleanerAvailabilitySection.client", () => ({
  default: ({ cleanerProfileId }: { cleanerProfileId: number }) => (
    <div data-testid="availability-section">
      Availability section {cleanerProfileId}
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
    restGetMyProfilePicture: vi.fn(),
    restUpdateMe: vi.fn(),
    restSoftDeleteMe: vi.fn(),
  };
});

const mockedRestGetMe = vi.mocked(restGetMe);
const mockedRestGetMyProfilePicture = vi.mocked(restGetMyProfilePicture);
const mockedRestUpdateMe = vi.mocked(restUpdateMe);
const originalMediaDevices = navigator.mediaDevices;

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMe.mockReset();
  mockedRestGetMyProfilePicture.mockReset();
  mockedRestUpdateMe.mockReset();
});

afterEach(() => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: originalMediaDevices,
  });
});

test("renders the customer profile with a focused summary rail", async () => {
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

  render(<ProfilePage />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", { level: 1, name: "Your Clara profile" }),
    ).toBeInTheDocument();
  });
  expect(screen.getAllByText("Your Clara profile")).toHaveLength(1);
  expect(screen.getByText("Jane Doe")).toBeInTheDocument();
  expect(screen.getByText("Account summary")).toBeInTheDocument();
  expect(screen.getByLabelText("Upload photo")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Take photo" }),
  ).toBeInTheDocument();
  expect(screen.getByText("+15555550123")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Book a cleaning" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
}, 10000);

test("opens the camera dialog when live camera capture is available", async () => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn(() => new Promise<MediaStream>(() => {})),
    },
  });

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

  render(<ProfilePage />);

  await screen.findByRole("heading", {
    level: 1,
    name: "Your Clara profile",
  });

  fireEvent.click(screen.getByRole("button", { name: "Take photo" }));

  expect(
    await screen.findByRole("heading", { name: "Take your profile photo" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Opening camera...")).toBeInTheDocument();
});

test("omits a blank phone number when the profile has none on file", async () => {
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
    phone_number: null,
    profile_picture_url: null,
    bio: null,
    cleaner_profile: null,
  });
  mockedRestUpdateMe.mockResolvedValue({
    id: 42,
    email: "jane@example.com",
    first_name: "Jane",
    last_name: "Doe",
    user_type: "customer",
    phone_number: null,
    profile_picture_url: null,
    bio: null,
    cleaner_profile: null,
  });

  render(<ProfilePage />);

  await screen.findByDisplayValue("jane@example.com");

  fireEvent.click(screen.getByRole("button", { name: "Save account changes" }));

  await waitFor(() => {
    expect(mockedRestUpdateMe).toHaveBeenCalledWith({
      email: "jane@example.com",
      firstName: "Jane",
      lastName: "Doe",
    });
  });
});

test("submits cleaner phone number and bio updates", async () => {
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
      background_check_status: "pending",
      hourly_rate_cents: null,
      currency: "USD",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });
  mockedRestUpdateMe.mockResolvedValue({
    id: 7,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550190",
    profile_picture_url: null,
    bio: "Punctual and thorough.",
    cleaner_profile: {
      id: 7,
      background_check_status: "pending",
      hourly_rate_cents: 6500,
      currency: "USD",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });

  render(<ProfilePage />);

  await screen.findByDisplayValue("Reliable and detail-oriented.");

  fireEvent.change(screen.getByLabelText("Phone number"), {
    target: { value: "+15555550190" },
  });
  fireEvent.change(screen.getByLabelText("Short bio"), {
    target: { value: "Punctual and thorough." },
  });
  fireEvent.change(
    screen.getByRole("spinbutton", { name: /Hourly rate \(USD\)/i }),
    {
      target: { value: "65" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Save account changes" }));

  await waitFor(() => {
    expect(mockedRestUpdateMe).toHaveBeenCalledWith({
      email: "cleaner@example.com",
      firstName: "Casey",
      lastName: "Cleaner",
      phoneNumber: "+15555550190",
      bio: "Punctual and thorough.",
      hourlyRateCents: 6500,
    });
  });
  expect(screen.getByTestId("cleaner-payments-section")).toHaveTextContent(
    "Cleaner payments 7",
  );
});

test("hides the application-status shortcut once a cleaner is approved", async () => {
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

  render(<ProfilePage />);

  await screen.findByRole("heading", {
    level: 1,
    name: "Your Clara profile",
  });

  expect(screen.queryByText("Application approved")).not.toBeInTheDocument();
  expect(screen.queryByText("Background check")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Application status" }),
  ).not.toBeInTheDocument();
});

test("redirects verified cleaners with incomplete setup into cleaner onboarding", async () => {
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
      hourly_rate_cents: null,
      currency: "USD",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });

  render(<ProfilePage />);

  await waitFor(() => {
    expect(pushMock).toHaveBeenCalledWith("/cleaner/onboarding");
  });
  expect(screen.getByText("Opening cleaner onboarding...")).toBeInTheDocument();
});

test("keeps verified cleaners on the profile while Stripe setup is still pending", async () => {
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
      stripe_account_id: "acct_123",
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });

  render(<ProfilePage />);

  await screen.findByRole("heading", {
    level: 1,
    name: "Your Clara profile",
  });

  expect(pushMock).not.toHaveBeenCalledWith("/cleaner/onboarding");
  expect(screen.getByTestId("cleaner-payments-section")).toHaveTextContent(
    "Cleaner payments 7",
  );
});
