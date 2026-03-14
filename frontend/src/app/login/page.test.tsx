import { render, screen } from "@testing-library/react";

import LoginPage from "@/app/login/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

test("renders the unified login page with form and navigation links", () => {
  render(<LoginPage />);

  expect(
    screen.getByRole("heading", { name: /Sign in to Clara/i }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /home page/i })).toHaveAttribute(
    "href",
    "/#experience",
  );
  expect(screen.getByRole("link", { name: /apply here/i })).toHaveAttribute(
    "href",
    "/cleaners/apply",
  );
}, 10000);
