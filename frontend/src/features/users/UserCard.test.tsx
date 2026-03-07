import { render, screen } from "@testing-library/react";
import { restGetUserById } from "@/lib/restClient";

vi.mock("@/lib/restClient", () => ({
  restGetUserById: vi.fn(),
}));

import UserCard from "./UserCard.client";

describe("UserCard", () => {
  it("renders user email when data is available", async () => {
    vi.mocked(restGetUserById).mockResolvedValueOnce({
      id: 1,
      email: "test@example.com",
      first_name: "Test",
      last_name: "User",
      user_type: "customer",
      phone_number: null,
      profile_picture_url: null,
      bio: null,
      cleaner_profile: null,
    });

    render(<UserCard userId="1" />);

    expect(await screen.findByText("test@example.com")).toBeInTheDocument();
  });

  it("renders not found message when user cannot be loaded", async () => {
    vi.mocked(restGetUserById).mockRejectedValueOnce(
      new Error("User not found."),
    );

    render(<UserCard userId="999" />);

    expect(
      await screen.findByText(/is not created or could not be found/i),
    ).toBeInTheDocument();
  });
});
