import { render, screen, waitFor } from "@testing-library/react";

import CleanerApplicationStatus from "@/features/cleaner-onboarding/CleanerApplicationStatus.client";
import { restGetMe } from "@/lib/restClient";

vi.mock("@/lib/restClient", () => ({
  clearStoredAuth: vi.fn(),
  restGetMe: vi.fn(),
}));

const mockedRestGetMe = vi.mocked(restGetMe);

beforeEach(() => {
  mockedRestGetMe.mockReset();
});

test("renders the pending cleaner application state", async () => {
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    cleaner_profile: {
      background_check_status: "pending",
    },
  });

  render(<CleanerApplicationStatus />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", {
        name: "Your cleaner profile is waiting for approval",
      }),
    ).toBeInTheDocument();
  });
  expect(screen.getByText("cleaner@example.com")).toBeInTheDocument();
});
