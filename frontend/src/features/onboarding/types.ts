export type OnboardingProfile = {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  address_line1?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country_code?: string;
  formatted?: string;
  home_details?: string;
};

export type ClientMessage =
  | { type: "session.start"; profile?: OnboardingProfile }
  | { type: "onboarding.begin" }
  | { type: "session.keepalive" }
  | { type: "user.text"; text: string }
  | { type: "user.audio.chunk"; data: string; mime_type: string }
  | { type: "user.audio.end" }
  | {
      type: "submit.account";
      password: string;
      password_confirmation: string;
      profile?: OnboardingProfile;
    }
  | { type: "session.close" };

export type ServerStatusMessage = {
  type: "status";
  status: string;
  detail?: string;
};

export type ServerAssistantTextMessage = {
  type: "assistant.text";
  text: string;
};

export type ServerAssistantAudioChunkMessage = {
  type: "assistant.audio.chunk";
  data: string;
  mime_type?: string;
};

export type ServerAssistantInterruptedMessage = {
  type: "assistant.interrupted";
};

export type ServerProfilePatchMessage = {
  type: "profile.patch";
  profile: OnboardingProfile;
};

export type ServerAccountCreatedMessage = {
  type: "account.created";
  token: string;
  user: {
    id: number;
    email: string;
    first_name: string;
    last_name: string;
  };
};

export type ServerAccountErrorMessage = {
  type: "account.error";
  detail: string;
};

export type ServerMessage =
  | ServerStatusMessage
  | ServerAssistantTextMessage
  | ServerAssistantAudioChunkMessage
  | ServerAssistantInterruptedMessage
  | ServerProfilePatchMessage
  | ServerAccountCreatedMessage
  | ServerAccountErrorMessage;

export type ChatMessage = {
  id: string;
  sender: "assistant" | "user";
  text: string;
};
