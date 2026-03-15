import { render, screen, waitFor } from "@testing-library/react";

import BookingsPage from "@/app/bookings/page";
import { restGetMe, storeAuthSession } from "@/lib/restClient";

const { pushMock, replaceMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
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
  replaceMock.mockReset();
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

test("redirects cleaners to the cleaner workspace bookings page", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "7",
    userType: "cleaner",
  });

  render(<BookingsPage />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/bookings");
  });
});

test("asks signed-out users to log in before showing bookings", async () => {
  render(<BookingsPage />);

  expect(
    await screen.findByText("Sign in to see your bookings"),
  ).toBeInTheDocument();
});
