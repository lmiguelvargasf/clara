import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import NewBookingPage from "@/app/(customer)/bookings/new/page";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCreateCheckoutSession,
  restEstimateCleaning,
  restGetAvailabilityDisplay,
  restGetBookableCleaners,
  restGetMe,
  restGetMySavedAddresses,
  storeAuthSession,
} from "@/lib/restClient";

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
    restCreateCheckoutSession: vi.fn(),
    restEstimateCleaning: vi.fn(),
    restGetAvailabilityDisplay: vi.fn(),
    restGetBookableCleaners: vi.fn(),
    restGetMe: vi.fn(),
    restGetMySavedAddresses: vi.fn(),
  };
});

vi.mock("@/lib/browserRedirect", () => ({
  redirectToUrl: vi.fn(),
}));

const mockedRedirectToUrl = vi.mocked(redirectToUrl);
const mockedRestCreateCheckoutSession = vi.mocked(restCreateCheckoutSession);
const mockedRestEstimateCleaning = vi.mocked(restEstimateCleaning);
const mockedRestGetAvailabilityDisplay = vi.mocked(restGetAvailabilityDisplay);
const mockedRestGetBookableCleaners = vi.mocked(restGetBookableCleaners);
const mockedRestGetMe = vi.mocked(restGetMe);
const mockedRestGetMySavedAddresses = vi.mocked(restGetMySavedAddresses);

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static instances: MockWebSocket[] = [];

  readonly url: string;
  readonly protocols: string[];
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  private readonly listeners = new Map<
    string,
    Array<(event: MockWebSocketEvent) => void>
  >();

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = Array.isArray(protocols)
      ? protocols
      : protocols
        ? [protocols]
        : [];
    MockWebSocket.instances.push(this);
  }

  addEventListener(
    type: string,
    listener: (event: MockWebSocketEvent) => void,
  ) {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  removeEventListener(
    type: string,
    listener: (event: MockWebSocketEvent) => void,
  ) {
    const existing = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      existing.filter((item) => item !== listener),
    );
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.emit("close", {});
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.emit("open", {});
  }

  message(payload: unknown) {
    this.emit("message", { data: JSON.stringify(payload) });
  }

  private emit(type: string, event: MockWebSocketEvent) {
    const callbacks = this.listeners.get(type) ?? [];
    callbacks.forEach((callback) => {
      callback(event);
    });
  }
}

type MockWebSocketEvent = Record<string, never> | { data: string };

function openAssistantSocket(): MockWebSocket {
  const ws = MockWebSocket.instances[0];
  if (!ws) {
    throw new Error("Expected booking assistant websocket to be created.");
  }
  act(() => {
    ws.open();
  });
  return ws;
}

async function switchToManualFormTab() {
  const manualFormTab = await screen.findByRole("tab", {
    name: "Manual form",
  });
  fireEvent.click(manualFormTab);
  await waitFor(() => {
    expect(manualFormTab).toHaveAttribute("aria-selected", "true");
  });
}

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  MockWebSocket.instances = [];
  mockedRedirectToUrl.mockReset();
  mockedRestCreateCheckoutSession.mockReset();
  mockedRestEstimateCleaning.mockReset();
  mockedRestGetAvailabilityDisplay.mockReset();
  mockedRestGetBookableCleaners.mockReset();
  mockedRestGetMe.mockReset();
  mockedRestGetMySavedAddresses.mockReset();
  mockedRestGetMySavedAddresses.mockResolvedValue([]);
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("renders the customer booking flow and redirects to Stripe Checkout", async () => {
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
  mockedRestGetBookableCleaners.mockResolvedValue([
    {
      cleaner_id: 7,
      first_name: "Casey",
      last_name: "Cleaner",
      bio: "Reliable and detail-oriented.",
      profile_picture_url: null,
      hourly_rate_cents: 5000,
      currency: "USD",
      average_rating: null,
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [
      {
        date: "2026-03-20",
        day_name: "Friday",
        is_working: true,
        source: "weekly",
        start_hour: 9,
        end_hour: 13,
        slots: [
          { hour: 9, label: "9:00 AM" },
          { hour: 10, label: "10:00 AM" },
          { hour: 11, label: "11:00 AM" },
          { hour: 12, label: "12:00 PM" },
        ],
      },
    ],
  });
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 55,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<NewBookingPage />);
  openAssistantSocket();

  const assistantTab = await screen.findByRole("tab", {
    name: "Assistant",
  });
  expect(assistantTab).toHaveAttribute("aria-selected", "true");
  expect(
    await screen.findByRole("heading", {
      level: 2,
      name: "Clara can help narrow the booking.",
    }),
  ).toBeInTheDocument();
  expect(screen.getByText("Add a room photo for Clara")).toBeInTheDocument();
  expect(screen.getByText("Conversation off")).toBeInTheDocument();

  await switchToManualFormTab();

  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
  expect(
    screen.getByRole("heading", { level: 3, name: "Casey Cleaner" }),
  ).toBeInTheDocument();

  await waitFor(() => {
    expect(mockedRestGetAvailabilityDisplay).toHaveBeenCalledWith(7, {
      endDate: expect.any(String),
      startDate: expect.any(String),
    });
  });
  const endTimeSelect = await screen.findByLabelText("End time");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });

  fireEvent.change(endTimeSelect, { target: { value: "12" } });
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
  fireEvent.change(screen.getByLabelText("Entry or parking notes"), {
    target: { value: "Gate code 1234" },
  });
  fireEvent.change(screen.getByLabelText("Booking notes"), {
    target: { value: "Please focus on the kitchen." },
  });

  fireEvent.click(
    screen.getByRole("button", { name: "Continue to secure checkout" }),
  );

  await waitFor(() => {
    expect(mockedRestCreateCheckoutSession).toHaveBeenCalledWith({
      cleanerId: 7,
      serviceDate: "2026-03-20",
      startHour: 9,
      endHour: 12,
      addressLine1: "123 Main St",
      city: "San Francisco",
      state: "CA",
      postalCode: "94110",
      countryCode: "US",
      addressInstructions: "Gate code 1234",
      notes: "Please focus on the kitchen.",
      photos: [],
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://checkout.stripe.com/test-session",
  );
}, 10000);

test("uses the default saved address when the customer has one on file", async () => {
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
  mockedRestGetBookableCleaners.mockResolvedValue([
    {
      cleaner_id: 7,
      first_name: "Casey",
      last_name: "Cleaner",
      bio: "Reliable and detail-oriented.",
      profile_picture_url: null,
      hourly_rate_cents: 5000,
      currency: "USD",
      average_rating: null,
    },
  ]);
  mockedRestGetMySavedAddresses.mockResolvedValue([
    {
      assignment_id: 10,
      label: "home",
      is_default: true,
      address_line1: "123 Main St",
      address_line2: "Apt 5B",
      city: "San Francisco",
      state: "CA",
      postal_code: "94110",
      country_code: "US",
      formatted: null,
      address_instructions: "Gate code 1234",
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [
      {
        date: "2026-03-20",
        day_name: "Friday",
        is_working: true,
        source: "weekly",
        start_hour: 9,
        end_hour: 13,
        slots: [
          { hour: 9, label: "9:00 AM" },
          { hour: 10, label: "10:00 AM" },
          { hour: 11, label: "11:00 AM" },
          { hour: 12, label: "12:00 PM" },
        ],
      },
    ],
  });
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 56,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<NewBookingPage />);
  openAssistantSocket();

  await switchToManualFormTab();

  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
  expect(await screen.findByText("Gate code 1234")).toBeInTheDocument();

  const endTimeSelect = await screen.findByLabelText("End time");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });
  fireEvent.change(endTimeSelect, {
    target: { value: "12" },
  });
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("12");
  });
  fireEvent.change(screen.getByLabelText("Booking notes"), {
    target: { value: "Please focus on the kitchen." },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue to secure checkout" }),
  );

  await waitFor(() => {
    expect(mockedRestCreateCheckoutSession).toHaveBeenCalledWith({
      cleanerId: 7,
      serviceDate: "2026-03-20",
      startHour: 9,
      endHour: 12,
      addressLine1: "123 Main St",
      addressLine2: "Apt 5B",
      city: "San Francisco",
      state: "CA",
      postalCode: "94110",
      countryCode: "US",
      addressInstructions: "Gate code 1234",
      notes: "Please focus on the kitchen.",
      photos: [],
    });
  });
});

test("skips saved address loading for non-customer sessions", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "77",
    userType: "cleaner",
  });
  mockedRestGetMe.mockResolvedValue({
    id: 77,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550124",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: null,
  });
  mockedRestGetBookableCleaners.mockResolvedValue([
    {
      cleaner_id: 7,
      first_name: "Casey",
      last_name: "Cleaner",
      bio: "Reliable and detail-oriented.",
      profile_picture_url: null,
      hourly_rate_cents: 5000,
      currency: "USD",
      average_rating: null,
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [
      {
        date: "2026-03-20",
        day_name: "Friday",
        is_working: true,
        source: "weekly",
        start_hour: 9,
        end_hour: 13,
        slots: [
          { hour: 9, label: "9:00 AM" },
          { hour: 10, label: "10:00 AM" },
          { hour: 11, label: "11:00 AM" },
          { hour: 12, label: "12:00 PM" },
        ],
      },
    ],
  });

  render(<NewBookingPage />);
  openAssistantSocket();

  await screen.findByRole("heading", {
    level: 2,
    name: "Booking is only available to customers",
  });

  expect(mockedRestGetMySavedAddresses).not.toHaveBeenCalled();
  expect(
    screen.getByText(
      "Cleaner accounts manage rates, Stripe onboarding, availability, and assigned jobs from the profile area instead.",
    ),
  ).toBeInTheDocument();
});
