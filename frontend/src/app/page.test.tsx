import { render, screen } from "@testing-library/react";

import RootPage from "@/app/page";

vi.mock("@/features/onboarding/OnboardingHome.client", () => ({
  default: () => <div>Mocked onboarding home</div>,
}));

test("renders onboarding home at the root route", () => {
  render(<RootPage />);
  expect(screen.getByText("Mocked onboarding home")).toBeInTheDocument();
});
