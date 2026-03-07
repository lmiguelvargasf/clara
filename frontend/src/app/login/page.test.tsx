import { render, screen } from "@testing-library/react";

import LoginPage from "@/app/login/page";

test("renders the auth hub with customer and cleaner login paths", () => {
  render(<LoginPage />);

  expect(screen.getByRole("link", { name: /Customer login/i })).toHaveAttribute(
    "href",
    "/login/customer",
  );
  expect(screen.getByRole("link", { name: /Cleaner login/i })).toHaveAttribute(
    "href",
    "/login/cleaner",
  );
}, 10000);
