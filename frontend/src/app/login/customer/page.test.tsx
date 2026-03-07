import { render, screen } from "@testing-library/react";

import CustomerLoginPage from "@/app/login/customer/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

test("renders the customer login variant", () => {
  render(<CustomerLoginPage />);

  expect(
    screen.getByRole("heading", { name: /Continue as a customer/i }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /Login as customer/i }),
  ).toBeInTheDocument();
}, 10000);
