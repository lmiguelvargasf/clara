import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";

import ChatInterface from "@/features/onboarding/ChatInterface";
import type { ChatMessage } from "@/features/onboarding/types";

type ChatInterfaceProps = ComponentProps<typeof ChatInterface>;

function renderChat(overrides?: Partial<ChatInterfaceProps>) {
  const onSendText = vi.fn();
  const onToggleVoice = vi.fn();
  const props: ChatInterfaceProps = {
    messages: [],
    status: "ready",
    isVoiceActive: false,
    onSendText,
    onToggleVoice,
    ...overrides,
  };
  const rendered = render(<ChatInterface {...props} />);
  return { onSendText, onToggleVoice, ...rendered };
}

test("rejects empty messages and sends trimmed text", () => {
  const { onSendText } = renderChat();

  expect(screen.getByText("Start with your voice.")).toBeInTheDocument();

  const input = screen.getByLabelText("Account details message");
  expect(input).toHaveAttribute(
    "placeholder",
    "If you prefer typing, share the account details Clara needs...",
  );
  const sendButton = screen.getByRole("button", { name: "Send" });

  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.click(sendButton);
  expect(onSendText).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "  Hello Clara  " } });
  fireEvent.click(sendButton);

  expect(onSendText).toHaveBeenCalledTimes(1);
  expect(onSendText).toHaveBeenCalledWith("Hello Clara");
  expect(input).toHaveValue("");
});

test("handles Enter and Shift+Enter keyboard behavior", () => {
  const { onSendText } = renderChat();

  const input = screen.getByLabelText("Account details message");

  fireEvent.change(input, { target: { value: "First message" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
  expect(onSendText).toHaveBeenCalledTimes(1);
  expect(onSendText).toHaveBeenNthCalledWith(1, "First message");

  fireEvent.change(input, { target: { value: "Second message" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(onSendText).toHaveBeenCalledTimes(1);
});

test("toggles voice controls based on active state", () => {
  const { onToggleVoice, rerender } = renderChat();

  fireEvent.click(screen.getByRole("button", { name: "Start with voice" }));
  expect(onToggleVoice).toHaveBeenCalledTimes(1);

  rerender(
    <ChatInterface
      messages={[]}
      status="ready"
      isVoiceActive
      onSendText={vi.fn()}
      onToggleVoice={onToggleVoice}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Stop voice" }));
  expect(onToggleVoice).toHaveBeenCalledTimes(2);
});

test("scrolls to the latest message when messages are appended", async () => {
  const scrollIntoViewMock = vi.fn();
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "scrollIntoView",
  );
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: scrollIntoViewMock,
  });

  try {
    const { rerender } = renderChat();
    expect(scrollIntoViewMock).not.toHaveBeenCalled();

    const nextMessages: ChatMessage[] = [
      {
        id: "assistant-1",
        sender: "assistant",
        text: "Hi there",
      },
    ];
    rerender(
      <ChatInterface
        messages={nextMessages}
        status="ready"
        isVoiceActive={false}
        onSendText={vi.fn()}
        onToggleVoice={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalled();
    });
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(
        Element.prototype,
        "scrollIntoView",
        originalDescriptor,
      );
    } else {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  }
});
