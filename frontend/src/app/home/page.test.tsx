import { redirect } from "next/navigation";

import HomePage from "@/app/home/page";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

test("redirects the legacy /home route to /", () => {
  HomePage();
  expect(redirect).toHaveBeenCalledWith("/");
});
