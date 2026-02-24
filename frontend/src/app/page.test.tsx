import { redirect } from "next/navigation";

import RootPage from "@/app/page";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

test("redirects root route to /home", () => {
  RootPage();
  expect(redirect).toHaveBeenCalledWith("/home");
});
