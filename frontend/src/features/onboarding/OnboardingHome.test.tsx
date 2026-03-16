import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import OnboardingHome from "@/features/onboarding/OnboardingHome.client";
import type {
  OnboardingProfile,
  ServerAccountCreatedMessage,
} from "@/features/onboarding/types";
import { useOnboardingLive } from "@/features/onboarding/useOnboardingLive";
import { getStoredUserType, restGetMe } from "@/lib/restClient";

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

vi.mock("@/features/onboarding/useOnboardingLive", () => ({
  useOnboardingLive: vi.fn(),
}));

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    getStoredUserType: vi.fn(() => null),
    restGetMe: vi.fn(),
  };
});

const mockedUseOnboardingLive = vi.mocked(useOnboardingLive);
const mockedGetStoredUserType = vi.mocked(getStoredUserType);
const mockedRestGetMe = vi.mocked(restGetMe);

function buildUseOnboardingLiveState(overrides?: {
  messages?: Array<{
    id: string;
    sender: "assistant" | "user";
    text: string;
  }>;
  profile?: OnboardingProfile;
  status?: string;
}) {
  return {
    messages: overrides?.messages ?? [],
    profile: overrides?.profile ?? {},
    status: overrides?.status ?? "ready",
    errorMessage: null,
    isConnected: true,
    isStartingVoice: false,
    isVoiceActive: false,
    isSubmitting: false,
    microphoneSupported: true,
    sendText: vi.fn(),
    submitAccount: vi.fn(),
    toggleVoice: vi.fn(),
    clearError: vi.fn(),
  };
}

beforeEach(() => {
  pushMock.mockReset();
  replaceMock.mockReset();
  mockedUseOnboardingLive.mockReset();
  mockedGetStoredUserType.mockReset();
  mockedGetStoredUserType.mockReturnValue(null);
  mockedRestGetMe.mockReset();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

test("renders onboarding layout with chat and profile visible", () => {
  mockedUseOnboardingLive.mockReturnValue(
    buildUseOnboardingLiveState({
      messages: [
        {
          id: "assistant-1",
          sender: "assistant",
          text: "Hi, I'm Clara. What's your first name?",
        },
      ],
    }),
  );

  render(<OnboardingHome />);

  expect(
    screen.getByText("Hi, I'm Clara. What's your first name?"),
  ).toBeInTheDocument();
  expect(screen.getByLabelText(/First name/i)).toBeInTheDocument();
}, 10000);

test("reveals the first field after Clara asks the first question", () => {
  mockedUseOnboardingLive.mockReturnValue(
    buildUseOnboardingLiveState({
      messages: [
        {
          id: "assistant-1",
          sender: "assistant",
          text: "Hi, I'm Clara. What's your first name?",
        },
      ],
    }),
  );

  render(<OnboardingHome />);

  expect(screen.getByLabelText(/First name/i)).toBeInTheDocument();
});

test("reveals the first field as soon as voice onboarding starts", () => {
  mockedUseOnboardingLive.mockReturnValue(buildUseOnboardingLiveState());

  render(<OnboardingHome />);

  const [startVoiceButton] = screen.getAllByRole("button", {
    name: "Start voice input",
  });
  if (!startVoiceButton) {
    throw new Error("Expected at least one start voice button.");
  }

  fireEvent.click(startVoiceButton);

  expect(screen.getByLabelText(/First name/i)).toBeInTheDocument();
});

test("shows microphone preparation copy while voice capture starts", () => {
  mockedUseOnboardingLive.mockReturnValue({
    ...buildUseOnboardingLiveState(),
    isStartingVoice: true,
  });

  render(<OnboardingHome />);

  expect(screen.getAllByText("Preparing microphone...").length).toBeGreaterThan(
    0,
  );
});

test("renders profile values and keeps create button disabled until required fields are complete", async () => {
  mockedUseOnboardingLive.mockReturnValue(
    buildUseOnboardingLiveState({
      profile: {
        first_name: "Jane",
        email: "jane@example.com",
      },
    }),
  );

  render(<OnboardingHome />);

  await waitFor(() => {
    expect(screen.getByDisplayValue("Jane")).toBeInTheDocument();
    expect(screen.getByDisplayValue("jane@example.com")).toBeInTheDocument();
  });
  expect(
    screen.getByRole("button", { name: /Create account/i }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: /Create account/i }),
  ).toHaveTextContent(/\d\/\d/);
});

test("enables create account button when required profile fields are complete", async () => {
  mockedUseOnboardingLive.mockReturnValue(
    buildUseOnboardingLiveState({
      profile: {
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        phone: "+15555550123",
      },
    }),
  );

  render(<OnboardingHome />);

  await waitFor(() => {
    expect(
      screen.getByRole("button", { name: /Create account/i }),
    ).toBeEnabled();
  });
});

test("shows an almost-ready handoff before navigating to customer onboarding", () => {
  vi.useFakeTimers();
  let onAccountCreated:
    | ((message: ServerAccountCreatedMessage) => void)
    | undefined;

  mockedUseOnboardingLive.mockImplementation((options) => {
    onAccountCreated = options?.onAccountCreated;
    return buildUseOnboardingLiveState({
      profile: {
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        phone: "+15555550123",
      },
    });
  });

  render(<OnboardingHome />);
  expect(onAccountCreated).toBeDefined();

  act(() => {
    onAccountCreated?.({
      type: "account.created",
      token: "jwt-token",
      user: {
        id: 42,
        email: "jane@example.com",
        first_name: "Jane",
        last_name: "Doe",
      },
    });
  });

  expect(screen.getByText("Finalizing setup")).toBeInTheDocument();
  expect(screen.getByText("You're almost ready, Jane.")).toBeInTheDocument();
  expect(pushMock).not.toHaveBeenCalled();

  act(() => {
    vi.advanceTimersByTime(1200);
  });

  expect(pushMock).toHaveBeenCalledWith("/onboarding/customer");
});

test("redirects an approved cleaner session away from customer onboarding", async () => {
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
  mockedUseOnboardingLive.mockReturnValue(buildUseOnboardingLiveState());

  render(<OnboardingHome />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/cleaner/onboarding");
  });
});
