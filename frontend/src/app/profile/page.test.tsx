import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import ProfilePage from "@/app/profile/page";
import {
  restCreateMySavedAddress,
  restGetMe,
  restGetMyProfilePicture,
  restGetMySavedAddresses,
  restUpdateMe,
  restUpdateMySavedAddress,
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

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restCreateMySavedAddress: vi.fn(),
    restGetMe: vi.fn(),
    restGetMySavedAddresses: vi.fn(),
    restGetMyProfilePicture: vi.fn(),
    restUpdateMySavedAddress: vi.fn(),
    restUpdateMe: vi.fn(),
    restSoftDeleteMe: vi.fn(),
  };
});

const mockedRestCreateMySavedAddress = vi.mocked(restCreateMySavedAddress);
const mockedRestGetMe = vi.mocked(restGetMe);
const mockedRestGetMySavedAddresses = vi.mocked(restGetMySavedAddresses);
const mockedRestGetMyProfilePicture = vi.mocked(restGetMyProfilePicture);
const mockedRestUpdateMySavedAddress = vi.mocked(restUpdateMySavedAddress);
const mockedRestUpdateMe = vi.mocked(restUpdateMe);
const originalMediaDevices = navigator.mediaDevices;

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestCreateMySavedAddress.mockReset();
  mockedRestGetMe.mockReset();
  mockedRestGetMySavedAddresses.mockReset();
  mockedRestGetMyProfilePicture.mockReset();
  mockedRestUpdateMySavedAddress.mockReset();
  mockedRestUpdateMe.mockReset();
  mockedRestGetMySavedAddresses.mockResolvedValue([]);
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
  expect(screen.getByTestId("customer-bookings-section")).toHaveTextContent(
    "Customer bookings 3 true",
  );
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

test("shows customer saved addresses and lets the user add one", async () => {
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
  mockedRestGetMySavedAddresses.mockResolvedValue([
    {
      assignment_id: 10,
      label: "home",
      is_default: true,
      address_line1: "123 Main St",
      address_line2: null,
      city: "New York",
      state: "NY",
      postal_code: "10001",
      country_code: "US",
      formatted: null,
      address_instructions: "Buzz apartment 5B.",
    },
  ]);
  mockedRestCreateMySavedAddress.mockResolvedValue({
    assignment_id: 11,
    label: "work",
    is_default: false,
    address_line1: "500 Market St",
    address_line2: "Suite 200",
    city: "New York",
    state: "NY",
    postal_code: "10002",
    country_code: "US",
    formatted: null,
    address_instructions: "Front desk can let cleaners in.",
  });

  render(<ProfilePage />);

  await screen.findByRole("heading", {
    level: 1,
    name: "Your Clara profile",
  });

  expect(
    screen.getByRole("heading", {
      name: "Keep a booking-ready address on file",
    }),
  ).toBeInTheDocument();
  expect(await screen.findByText("Buzz apartment 5B.")).toBeInTheDocument();
  expect(screen.getByText("Default")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Address label"), {
    target: { value: "work" },
  });
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "500 Market St" },
  });
  fireEvent.change(screen.getByLabelText("Address line 2"), {
    target: { value: "Suite 200" },
  });
  fireEvent.change(screen.getByLabelText("City"), {
    target: { value: "New York" },
  });
  fireEvent.change(screen.getByLabelText("State"), {
    target: { value: "NY" },
  });
  fireEvent.change(screen.getByLabelText("Postal code"), {
    target: { value: "10002" },
  });
  fireEvent.change(screen.getByLabelText("Entry or parking notes"), {
    target: { value: "Front desk can let cleaners in." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save address" }));

  await waitFor(() => {
    expect(mockedRestCreateMySavedAddress).toHaveBeenCalledWith({
      label: "work",
      addressLine1: "500 Market St",
      addressLine2: "Suite 200",
      city: "New York",
      state: "NY",
      postalCode: "10002",
      countryCode: "US",
      addressInstructions: "Front desk can let cleaners in.",
      isDefault: false,
    });
  });

  expect(await screen.findByText("Address saved.")).toBeInTheDocument();
  expect(
    screen.getByText("Front desk can let cleaners in."),
  ).toBeInTheDocument();
});

test("lets the customer edit an existing saved address", async () => {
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
  mockedRestGetMySavedAddresses.mockResolvedValue([
    {
      assignment_id: 10,
      label: "home",
      is_default: true,
      address_line1: "123 Main St",
      address_line2: null,
      city: "New York",
      state: "NY",
      postal_code: "10001",
      country_code: "US",
      formatted: null,
      address_instructions: "Buzz apartment 5B.",
    },
  ]);
  mockedRestUpdateMySavedAddress.mockResolvedValue({
    assignment_id: 10,
    label: "work",
    is_default: true,
    address_line1: "456 Park Ave",
    address_line2: "Floor 8",
    city: "Brooklyn",
    state: "NY",
    postal_code: "11201",
    country_code: "US",
    formatted: null,
    address_instructions: "Check in at the front desk.",
  });

  render(<ProfilePage />);

  const originalInstructions = await screen.findByText("Buzz apartment 5B.");
  const addressCard = originalInstructions.closest("article");
  if (!addressCard) {
    throw new Error("Expected the saved address card to render.");
  }

  fireEvent.click(
    within(addressCard).getByRole("button", { name: "Edit address" }),
  );
  fireEvent.change(within(addressCard).getByLabelText("Address label"), {
    target: { value: "work" },
  });
  fireEvent.change(within(addressCard).getByLabelText("Address line 1"), {
    target: { value: "456 Park Ave" },
  });
  fireEvent.change(within(addressCard).getByLabelText("Address line 2"), {
    target: { value: "Floor 8" },
  });
  fireEvent.change(within(addressCard).getByLabelText("City"), {
    target: { value: "Brooklyn" },
  });
  fireEvent.change(within(addressCard).getByLabelText("Postal code"), {
    target: { value: "11201" },
  });
  fireEvent.change(
    within(addressCard).getByLabelText("Entry or parking notes"),
    {
      target: { value: "Check in at the front desk." },
    },
  );
  fireEvent.click(
    within(addressCard).getByRole("button", { name: "Save changes" }),
  );

  await waitFor(() => {
    expect(mockedRestUpdateMySavedAddress).toHaveBeenCalledWith({
      assignmentId: 10,
      label: "work",
      addressLine1: "456 Park Ave",
      addressLine2: "Floor 8",
      city: "Brooklyn",
      state: "NY",
      postalCode: "11201",
      countryCode: "US",
      addressInstructions: "Check in at the front desk.",
      isDefault: true,
    });
  });

  expect(await screen.findByText("Address updated.")).toBeInTheDocument();
  expect(screen.getByText("Check in at the front desk.")).toBeInTheDocument();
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
