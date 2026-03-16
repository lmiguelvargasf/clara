import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

import ChatInterface from "@/features/onboarding/ChatInterface";
import type { ChatMessage } from "@/features/onboarding/types";

type ChatInterfaceProps = ComponentProps<typeof ChatInterface>;

function renderVoicePanel(overrides?: Partial<ChatInterfaceProps>) {
  const onToggleVoice = vi.fn();
  const props: ChatInterfaceProps = {
    messages: [],
    status: "ready",
    isVoiceStarting: false,
    isVoiceActive: false,
    onToggleVoice,
    ...overrides,
  };
  const rendered = render(<ChatInterface {...props} />);
  return { onToggleVoice, ...rendered };
}

test("shows idle prompt when no messages and not active", () => {
  renderVoicePanel();
  expect(screen.getByText("Tap the orb to start talking")).toBeInTheDocument();
});

test("shows connecting state", () => {
  renderVoicePanel({ status: "connecting" });
  expect(screen.getByText("Connecting...")).toBeInTheDocument();
});

test("shows microphone preparation state", () => {
  renderVoicePanel({ isVoiceStarting: true });
  expect(screen.getByText("Preparing microphone...")).toBeInTheDocument();
});

test("shows listening indicator when voice is active", () => {
  renderVoicePanel({ isVoiceActive: true });
  expect(screen.getByText("Listening...")).toBeInTheDocument();
});

test("displays only the latest assistant message", () => {
  const messages: ChatMessage[] = [
    { id: "a1", sender: "assistant", text: "Hello! What's your name?" },
    { id: "u1", sender: "user", text: "My name is Alice" },
    { id: "a2", sender: "assistant", text: "Nice to meet you, Alice!" },
  ];
  renderVoicePanel({ messages });

  expect(screen.getByText("Nice to meet you, Alice!")).toBeInTheDocument();
  expect(
    screen.queryByText("Hello! What's your name?"),
  ).not.toBeInTheDocument();
});

test("toggles voice controls based on active state", () => {
  const { onToggleVoice, rerender } = renderVoicePanel();

  fireEvent.click(screen.getByRole("button", { name: "Start voice input" }));
  expect(onToggleVoice).toHaveBeenCalledTimes(1);

  rerender(
    <ChatInterface
      messages={[]}
      status="ready"
      isVoiceStarting={false}
      isVoiceActive
      onToggleVoice={onToggleVoice}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Stop voice input" }));
  expect(onToggleVoice).toHaveBeenCalledTimes(2);
});
