"use client";

import { useState } from "react";
import { MessageCircleQuestion, Send, Sparkles, X } from "lucide-react";

export type AssistantSection =
  | "start-return"
  | "verification-progress"
  | "my-returns"
  | "notifications"
  | "return-policy"
  | "account-profile";

interface ChatMessage {
  id: string;
  role: "bot" | "user";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function CustomerAssistant({
  returnsCount,
  unreadCount,
  latestReturnSummary,
  onNavigate,
  onMarkAllRead,
  onEnableAlerts,
}: {
  returnsCount: number;
  unreadCount: number;
  latestReturnSummary?: string | null;
  onNavigate: (section: AssistantSection) => void;
  onMarkAllRead: () => void;
  onEnableAlerts: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "bot",
      text: "Hi! I can take you to any section or run quick actions for you. What do you need help with?",
    },
  ]);

  const reply = (userText: string) => {
    const q = userText.trim().toLowerCase();
    if (!q) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: userText.trim(),
    };

    let botText = "";
    let actionLabel: string | undefined;
    let onAction: (() => void) | undefined;

    if (q.includes("mark") && q.includes("read")) {
      onMarkAllRead();
      onNavigate("notifications");
      botText = "Marked all your notifications as read and opened your Notifications inbox.";
    } else if (q.includes("alert") || q.includes("browser") || q.includes("push")) {
      onEnableAlerts();
      botText = "Triggered browser alert setup so you get instant desktop popups when your refund is approved or updated.";
    } else if (q.includes("notif") || q.includes("update") || q.includes("message") || q.includes("unread")) {
      onNavigate("notifications");
      botText = `Opened Notifications. You currently have ${unreadCount} unread update${unreadCount === 1 ? "" : "s"}.`;
      if (unreadCount > 0) {
        actionLabel = "Mark all read";
        onAction = onMarkAllRead;
      }
    } else if (q.includes("start") || q.includes("upload") || q.includes("invoice") || q.includes("new") || q.includes("file") || q.includes("submit")) {
      onNavigate("start-return");
      botText = "Opened Start a return. Fill in all mandatory (*) fields: Purchase invoice, Reason, Description, and at least 1 Product photo before submitting.";
    } else if (q.includes("progress") || q.includes("verify") || q.includes("verification") || q.includes("check")) {
      onNavigate("verification-progress");
      botText = "Opened Verification progress where you can watch each live invoice, photo, policy, and fraud check.";
    } else if (q.includes("policy") || q.includes("right") || q.includes("rule") || q.includes("window") || q.includes("refund")) {
      onNavigate("return-policy");
      botText = "Opened Policies & buyer rights (Rule 6 non-refusal protection, 7–10 day windows, 48h damage reporting, and 48h/30d grievance SLA).";
    } else if (q.includes("account") || q.includes("profile") || q.includes("address") || q.includes("email") || q.includes("id")) {
      onNavigate("account-profile");
      botText = "Opened Account details with your registered Customer ID, email, phone, and pickup address.";
    } else if (q.includes("return") || q.includes("status") || q.includes("track") || q.includes("my") || q.includes("list")) {
      onNavigate("my-returns");
      botText = latestReturnSummary
        ? `Opened My return requests (${returnsCount} total). Latest: ${latestReturnSummary}`
        : `Opened My return requests. You have ${returnsCount} submitted return${returnsCount === 1 ? "" : "s"}.`;
    } else {
      botText =
        "I can open Start a return, My return requests, Verification progress, Notifications (and mark all read), Policies & buyer rights, Account details, or enable browser alerts.";
    }

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: `b-${Date.now() + 1}`, role: "bot", text: botText, actionLabel, onAction },
    ]);
    setInput("");
  };

  const quickActions: Array<{ label: string; run: string }> = [
    { label: "Start a return", run: "Start a return" },
    { label: "My returns", run: "Check my return status" },
    { label: `Notifications (${unreadCount})`, run: "Open notifications" },
    { label: "Mark all read", run: "Mark all notifications read" },
    { label: "Buyer rights", run: "Show return policy" },
    { label: "Enable alerts", run: "Enable browser alerts" },
  ];

  return (
    <div className="fixed right-4 bottom-16 z-40 flex flex-col items-end gap-2">
      {open && (
        <div
          role="dialog"
          aria-label="Customer Guide Assistant"
          className="flex h-[420px] w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-md border border-rule-strong bg-surface shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-rule bg-accent px-4 py-3 text-accent-on">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              <div>
                <div className="text-xs font-semibold leading-none">ReturnDesk Assistant</div>
                <div className="mt-0.5 text-[10px] opacity-85">Jump to sections &amp; perform actions</div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close assistant"
              onClick={() => setOpen(false)}
              className="rounded-sm p-1 hover:bg-white/15"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto bg-canvas p-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-md px-3 py-2 text-xs leading-5 ${
                    m.role === "user"
                      ? "bg-accent text-accent-on"
                      : "border border-rule bg-surface text-ink"
                  }`}
                >
                  {m.text}
                </div>
                {m.actionLabel && m.onAction && (
                  <button
                    type="button"
                    onClick={m.onAction}
                    className="mt-1 rounded-sm bg-accent-soft px-2 py-1 text-[11px] font-semibold text-accent-ink hover:underline"
                  >
                    {m.actionLabel}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-rule bg-surface px-3 py-2">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {quickActions.map((qa) => (
                <button
                  key={qa.label}
                  type="button"
                  onClick={() => reply(qa.run)}
                  className="rounded-sm border border-rule bg-canvas px-2 py-1 text-[10px] font-medium text-ink-secondary transition-colors hover:border-accent hover:text-accent-ink"
                >
                  {qa.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                reply(input);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask e.g. 'open notifications'..."
                className="h-8 flex-1 rounded-sm border border-rule-strong bg-canvas px-2.5 text-xs text-ink focus:border-accent"
              />
              <button
                type="submit"
                aria-label="Send message to assistant"
                className="inline-flex h-8 w-8 items-center justify-center rounded-sm bg-accent text-accent-on hover:bg-accent-hover"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Open ReturnDesk Customer Assistant"
        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-accent-on shadow-lg transition-colors hover:bg-accent-hover"
      >
        <MessageCircleQuestion className="h-4 w-4" />
        <span>{open ? "Hide assistant" : "Need help?"}</span>
      </button>
    </div>
  );
}
