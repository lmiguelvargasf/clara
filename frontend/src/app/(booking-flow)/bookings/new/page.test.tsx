import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
} from "@testing-library/react";

import BookingFlow from "@/features/bookings/BookingFlow.client";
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

const { pushMock, replaceMock, routerMock } = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  return {
    pushMock: push,
    replaceMock: replace,
    routerMock: {
      push,
      replace,
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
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
    for (const callback of callbacks) {
      callback(event);
    }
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

async function switchToManualForm() {
  const manualLink = await screen.findByRole("button", {
    name: "Prefer to book manually?",
  });
  fireEvent.click(manualLink);
  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
}

const customerUser = {
  id: 42,
  email: "jane@example.com",
  first_name: "Jane",
  last_name: "Doe",
  user_type: "customer" as const,
  phone_number: "+15555550123",
  profile_picture_url: null,
  bio: null,
  cleaner_profile: null,
};

const singleCleaner = [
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
];

const defaultSchedule = {
  cleaner_id: 7,
  schedule: [
    {
      date: "2026-03-20",
      day_name: "Friday",
      is_working: true,
      source: "weekly" as const,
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
};

const defaultSavedAddress = {
  assignment_id: 10,
  label: "home" as const,
  is_default: true,
  address_line1: "123 Main St",
  address_line2: "Apt 5B",
  city: "San Francisco",
  state: "CA",
  postal_code: "94110",
  country_code: "US",
  formatted: null,
  address_instructions: "Gate code 1234",
};

beforeEach(() => {
  pushMock.mockReset();
  replaceMock.mockReset();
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
  mockedRestGetMySavedAddresses.mockResolvedValue([defaultSavedAddress]);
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
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 55,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<BookingFlow />);
  openAssistantSocket();

  await switchToManualForm();

  await waitFor(() => {
    expect(mockedRestGetAvailabilityDisplay).toHaveBeenCalled();
  });
  const endTimeSelect = await screen.findByLabelText("End");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });

  fireEvent.change(endTimeSelect, { target: { value: "12" } });
  const addNewAddressInput = await screen.findByLabelText("Add a new address");
  fireEvent.click(addNewAddressInput);
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "999 New St" },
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
    target: { value: "Ring bell" },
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
      addressLine1: "999 New St",
      city: "San Francisco",
      state: "CA",
      postalCode: "94110",
      countryCode: "US",
      addressInstructions: "Ring bell",
      notes: "Please focus on the kitchen.",
      photos: [],
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://checkout.stripe.com/test-session",
  );
}, 15000);

test("uses the default saved address when the customer has one on file", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 56,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<BookingFlow />);
  openAssistantSocket();

  await switchToManualForm();

  expect(await screen.findByText("Gate code 1234")).toBeInTheDocument();

  const endTimeSelect = await screen.findByLabelText("End");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });
  fireEvent.change(endTimeSelect, { target: { value: "12" } });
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
}, 15000);

test("redirects customers without saved addresses to onboarding", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetMySavedAddresses.mockResolvedValue([]);

  render(<BookingFlow />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/onboarding/customer");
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
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);

  render(<BookingFlow />);

  await screen.findByText("Booking is only available to customers");
  expect(mockedRestGetMySavedAddresses).not.toHaveBeenCalled();
});

test("uploads photos, calls restEstimateCleaning, and reveals estimate results", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [],
  });
  const analysisEntry = {
    room_type: "kitchen",
    room_size: "medium" as const,
    dirt_severity: 2 as const,
    clutter_multiplier: 1.2 as const,
    identified_obstacles: ["grease buildup"],
  };
  mockedRestEstimateCleaning.mockResolvedValue({
    estimate: {
      analysis: analysisEntry,
      analyses: [analysisEntry],
      estimation: {
        estimated_time_minutes: 45,
        special_equipment_needed: ["degreaser"],
      },
    },
    debug: { backendStatusCode: 200, geminiStatusCode: 200 },
  });

  render(<BookingFlow />);
  openAssistantSocket();

  await screen.findByText("Room photos");

  const fileInput = document.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  expect(fileInput).not.toBeNull();

  const testFile = new File(["img"], "kitchen.jpg", { type: "image/jpeg" });
  fireEvent.change(fileInput, { target: { files: [testFile] } });

  await waitFor(() => {
    expect(mockedRestEstimateCleaning).toHaveBeenCalledWith({
      images: [testFile],
    });
  });

  expect(await screen.findByText("45 min")).toBeInTheDocument();
  expect(screen.getByText("degreaser")).toBeInTheDocument();
  expect(await screen.findByText("Service address")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Clear" }));

  await waitForElementToBeRemoved(() => screen.queryByText("45 min"));
  await waitFor(() => {
    expect(screen.queryByText("Service address")).not.toBeInTheDocument();
  });
}, 15000);
