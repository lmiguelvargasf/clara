import { render, screen } from "@testing-library/react";

import CleanerLoginPage from "@/app/login/cleaner/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

test("renders the cleaner login variant", () => {
  render(<CleanerLoginPage />);

  expect(
    screen.getByRole("heading", { name: /Continue as a cleaner/i }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Login as cleaner/i }),
  ).toBeInTheDocument();
}, 10000);
