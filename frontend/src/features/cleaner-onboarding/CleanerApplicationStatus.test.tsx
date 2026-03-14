import { render, screen, waitFor } from "@testing-library/react";

import CleanerApplicationStatus from "@/features/cleaner-onboarding/CleanerApplicationStatus.client";
import { restGetMe, storeAuthSession } from "@/lib/restClient";

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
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
  replaceMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMe.mockReset();
});

test("renders the pending cleaner application state with logout access", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "cleaner",
  });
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
  expect(screen.getAllByText("Application received")).toHaveLength(1);
  expect(screen.getByText("cleaner@example.com")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Log out" }),
  ).toBeInTheDocument();
}, 10000);

test("redirects approved cleaners into the post-approval onboarding flow", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "cleaner",
  });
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

  render(<CleanerApplicationStatus />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/onboarding");
  });
  expect(
    screen.queryByRole("heading", {
      name: "Your cleaner account has been approved",
    }),
  ).not.toBeInTheDocument();
});
