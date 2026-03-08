import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import CleanerApplicationFlow from "@/features/cleaner-onboarding/CleanerApplicationFlow.client";
import {
  getStoredUserType,
  restApplyCleaner,
  storeAuthSession,
} from "@/lib/restClient";

const { pushMock, replaceMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
  }),
}));

vi.mock("@/lib/restClient", () => ({
  getPostAuthRedirect: vi.fn(() => "/cleaner/application-status"),
  getStoredUserType: vi.fn(() => null),
  restApplyCleaner: vi.fn(),
  storeAuthSession: vi.fn(),
}));

const mockedGetStoredUserType = vi.mocked(getStoredUserType);
const mockedRestApplyCleaner = vi.mocked(restApplyCleaner);
const mockedStoreAuthSession = vi.mocked(storeAuthSession);

beforeEach(() => {
  pushMock.mockReset();
  replaceMock.mockReset();
  mockedGetStoredUserType.mockReset();
  mockedGetStoredUserType.mockReturnValue(null);
  mockedRestApplyCleaner.mockReset();
  mockedStoreAuthSession.mockReset();
});

test("submits the cleaner application and redirects to the pending screen", async () => {
  mockedRestApplyCleaner.mockResolvedValue({
    token: "jwt-token",
    reactivated: false,
    user: {
      id: 42,
      email: "cleaner@example.com",
      first_name: "Casey",
      last_name: "Cleaner",
      user_type: "cleaner",
      phone_number: "+15555550188",
      profile_picture_url: null,
      bio: "Reliable and detail-oriented.",
      cleaner_profile: { id: 42, background_check_status: "pending" },
    },
  });

  render(<CleanerApplicationFlow />);

  fireEvent.change(screen.getByLabelText("First name"), {
    target: { value: "Casey" },
  });
  fireEvent.change(screen.getByLabelText("Last name"), {
    target: { value: "Cleaner" },
  });
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "cleaner@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Phone number"), {
    target: { value: "+15555550188" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "SecurePassword123!" },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "SecurePassword123!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  fireEvent.change(screen.getByLabelText("Identity document number"), {
    target: { value: "ID-777" },
  });
  const identityFile = new File(["identity"], "identity.png", {
    type: "image/png",
  });
  fireEvent.change(screen.getByLabelText(/Upload identity document/i), {
    target: { files: [identityFile] },
  });
  fireEvent.click(
    screen.getByLabelText(
      /I consent to manual verification and background review/i,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  fireEvent.change(screen.getByLabelText("Short bio"), {
    target: { value: "Reliable and detail-oriented." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  fireEvent.click(screen.getByRole("button", { name: "Submit application" }));

  await waitFor(() => {
    expect(mockedRestApplyCleaner).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: "Casey",
        lastName: "Cleaner",
        email: "cleaner@example.com",
        identityDocumentNumber: "ID-777",
        identityDocumentPicture: identityFile,
        backgroundCheckConsent: true,
      }),
    );
  });
  expect(mockedStoreAuthSession).toHaveBeenCalledWith({
    token: "jwt-token",
    userId: "42",
    userType: "cleaner",
  });
  expect(pushMock).toHaveBeenCalledWith("/cleaner/application-status");
}, 10000);

test("redirects an existing cleaner session to the application-status route", async () => {
  mockedGetStoredUserType.mockReturnValue("cleaner");

  render(<CleanerApplicationFlow />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/application-status");
  });
});

test("blocks oversized image uploads before submitting", async () => {
  render(<CleanerApplicationFlow />);

  fireEvent.change(screen.getByLabelText("First name"), {
    target: { value: "Casey" },
  });
  fireEvent.change(screen.getByLabelText("Last name"), {
    target: { value: "Cleaner" },
  });
  fireEvent.change(screen.getByLabelText("Email address"), {
    target: { value: "cleaner@example.com" },
  });
  fireEvent.change(screen.getByLabelText("Phone number"), {
    target: { value: "+15555550188" },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "SecurePassword123!" },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "SecurePassword123!" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  const oversizedIdentityFile = new File(["identity"], "identity.png", {
    type: "image/png",
  });
  Object.defineProperty(oversizedIdentityFile, "size", {
    value: 9 * 1024 * 1024,
  });

  fireEvent.change(screen.getByLabelText("Identity document number"), {
    target: { value: "ID-777" },
  });
  fireEvent.change(screen.getByLabelText(/Upload identity document/i), {
    target: { files: [oversizedIdentityFile] },
  });

  expect(
    screen.getByText("Identity document image must be 8 MB or smaller."),
  ).toBeInTheDocument();

  fireEvent.click(
    screen.getByLabelText(
      /I consent to manual verification and background review/i,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  expect(mockedRestApplyCleaner).not.toHaveBeenCalled();
});
