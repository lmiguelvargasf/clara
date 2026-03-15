import { render, screen } from "@testing-library/react";

import BookingsHomePage from "@/app/(customer)/bookings/page";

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

test("shows the customer bookings home page with stats and bookings section", async () => {
  render(<BookingsHomePage />);

  expect(
    screen.getByRole("heading", { name: "Your bookings" }),
  ).toBeInTheDocument();
  expect(screen.getByTestId("customer-bookings-section")).toBeInTheDocument();
});
