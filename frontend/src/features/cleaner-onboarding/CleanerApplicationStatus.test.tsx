import { render, screen, waitFor } from "@testing-library/react";

import CleanerApplicationStatus from "@/features/cleaner-onboarding/CleanerApplicationStatus.client";
import { restGetMe, storeAuthSession } from "@/lib/restClient";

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
    restGetMe: vi.fn(),
  };
});

const mockedRestGetMe = vi.mocked(restGetMe);

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMe.mockReset();
});

test("renders the pending cleaner application state with profile and logout access", async () => {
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
  expect(screen.getAllByText("cleaner@example.com")).toHaveLength(2);
  expect(
    await screen.findByRole("link", { name: "Profile" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
  expect(
    await screen.findByRole("button", { name: "Log out" }),
  ).toBeInTheDocument();
}, 10000);
