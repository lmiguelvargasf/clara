import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import CleanerApplicationFlow from "@/features/cleaner-onboarding/CleanerApplicationFlow.client";
import {
  getPostAuthRedirect,
  getStoredUserType,
  restApplyCleaner,
  restGetMe,
  storeAuthSession,
} from "@/lib/restClient";

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

vi.mock("@/lib/restClient", () => ({
  getPostAuthRedirect: vi.fn(
    (user: {
      cleaner_profile?: { background_check_status?: string } | null;
    }) =>
      user.cleaner_profile?.background_check_status === "verified"
        ? "/cleaner/onboarding"
        : "/cleaner/application-status",
  ),
  getStoredUserType: vi.fn(() => null),
  restApplyCleaner: vi.fn(),
  restGetMe: vi.fn(),
  storeAuthSession: vi.fn(),
}));

const mockedGetPostAuthRedirect = vi.mocked(getPostAuthRedirect);
const mockedGetStoredUserType = vi.mocked(getStoredUserType);
const mockedRestApplyCleaner = vi.mocked(restApplyCleaner);
const mockedRestGetMe = vi.mocked(restGetMe);
const mockedStoreAuthSession = vi.mocked(storeAuthSession);

const successfulApplicationResponse = {
  token: "jwt-token",
  reactivated: false,
  user: {
    id: 42,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner" as const,
    phone_number: "+15555550188",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
    cleaner_profile: { id: 42, background_check_status: "pending" as const },
  },
};

function fillAccountStep({
  password = "SecurePassword123!",
  passwordConfirmation = password,
}: {
  password?: string;
  passwordConfirmation?: string;
} = {}) {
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
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: passwordConfirmation },
  });
}

async function goToReviewStep(options?: {
  password?: string;
  passwordConfirmation?: string;
}) {
  fillAccountStep(options);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  const identityInput = await screen.findByLabelText(
    "Identity document number",
  );
  fireEvent.change(identityInput, { target: { value: "ID-777" } });

  const identityFile = new File(["identity"], "identity.png", {
    type: "image/png",
  });
  fireEvent.change(screen.getByLabelText(/Upload identity document/i), {
    target: { files: [identityFile] },
  });
  fireEvent.click(
    screen.getByLabelText(/I consent to verification and background review/i),
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  const submitButton = await screen.findByRole("button", {
    name: "Submit application",
  });
  return { identityFile, submitButton };
}

beforeEach(() => {
  replaceMock.mockReset();
  mockedGetPostAuthRedirect.mockClear();
  mockedGetStoredUserType.mockReset();
  mockedGetStoredUserType.mockReturnValue(null);
  mockedRestApplyCleaner.mockReset();
  mockedRestGetMe.mockReset();
  mockedStoreAuthSession.mockReset();
});

test("submits the cleaner application and redirects pending cleaners to status", async () => {
  mockedRestApplyCleaner.mockResolvedValue(successfulApplicationResponse);

  render(<CleanerApplicationFlow />);

  const { identityFile, submitButton } = await goToReviewStep({
    password: " SecurePassword123! ",
    passwordConfirmation: " SecurePassword123! ",
  });
  fireEvent.click(submitButton);

  await waitFor(() => {
    expect(mockedRestApplyCleaner).toHaveBeenCalledWith(
      expect.objectContaining({
        firstName: "Casey",
        lastName: "Cleaner",
        email: "cleaner@example.com",
        identityDocumentNumber: "ID-777",
        identityDocumentPicture: identityFile,
        backgroundCheckConsent: true,
        password: "SecurePassword123!",
        passwordConfirmation: "SecurePassword123!",
      }),
    );
  });
  expect(mockedStoreAuthSession).toHaveBeenCalledWith({
    token: "jwt-token",
    userId: "42",
    userType: "cleaner",
  });
  expect(replaceMock).toHaveBeenCalledWith("/cleaner/application-status");
}, 20000);

test("redirects an existing approved cleaner session to the cleaner onboarding flow", async () => {
  mockedGetStoredUserType.mockReturnValue("cleaner");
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
      background_check_status: "verified",
      hourly_rate_cents: null,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
    },
  });

  render(<CleanerApplicationFlow />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/onboarding");
  });
});

test("formats the cleaner phone number in US format while typing", () => {
  render(<CleanerApplicationFlow />);

  const phoneInput = screen.getByLabelText("Phone number");
  fireEvent.change(phoneInput, {
    target: { value: "22345678901" },
  });

  expect(phoneInput).toHaveValue("(223) 456-7890");
});

test("drops a leading US country code in the cleaner phone number field", () => {
  render(<CleanerApplicationFlow />);

  const phoneInput = screen.getByLabelText("Phone number");
  fireEvent.change(phoneInput, {
    target: { value: "+1 (415) 555-1212" },
  });

  expect(phoneInput).toHaveValue("(415) 555-1212");
});

test("only describes the password input when password hints are visible", () => {
  render(<CleanerApplicationFlow />);

  const passwordInput = screen.getByLabelText("Password");

  expect(passwordInput).not.toHaveAttribute("aria-describedby");

  fireEvent.focus(passwordInput);
  expect(passwordInput).toHaveAttribute("aria-describedby", "password-hints");

  fireEvent.blur(passwordInput);
  expect(passwordInput).not.toHaveAttribute("aria-describedby");
});

test("rejects passwords that only meet the length rule because of surrounding spaces", () => {
  render(<CleanerApplicationFlow />);

  fillAccountStep({
    password: " Abcd1! ",
    passwordConfirmation: " Abcd1! ",
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  expect(
    screen.getByText("Password does not meet all requirements."),
  ).toBeInTheDocument();
  expect(
    screen.queryByLabelText("Identity document number"),
  ).not.toBeInTheDocument();
});

test("ignores a fast double click while the application submission is in flight", async () => {
  mockedRestApplyCleaner.mockResolvedValue(successfulApplicationResponse);

  render(<CleanerApplicationFlow />);

  const { submitButton } = await goToReviewStep();
  fireEvent.click(submitButton);
  fireEvent.click(submitButton);

  expect(mockedRestApplyCleaner).toHaveBeenCalledTimes(1);
});

test("blocks oversized image uploads before submitting", async () => {
  render(<CleanerApplicationFlow />);

  fillAccountStep();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  const oversizedIdentityFile = new File(["identity"], "identity.png", {
    type: "image/png",
  });
  Object.defineProperty(oversizedIdentityFile, "size", {
    value: 9 * 1024 * 1024,
  });

  const identityInput = await screen.findByLabelText(
    "Identity document number",
  );
  fireEvent.change(identityInput, { target: { value: "ID-777" } });

  fireEvent.change(screen.getByLabelText(/Upload identity document/i), {
    target: { files: [oversizedIdentityFile] },
  });

  expect(
    screen.getByText("Identity document image must be 8 MB or smaller."),
  ).toBeInTheDocument();

  fireEvent.click(
    screen.getByLabelText(/I consent to verification and background review/i),
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  expect(mockedRestApplyCleaner).not.toHaveBeenCalled();
});
