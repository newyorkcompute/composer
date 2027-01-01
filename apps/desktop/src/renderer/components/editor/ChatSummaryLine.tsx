"use client";

import { ListCollapse } from "lucide-react";

import { TraceCollapsible, TraceContent, TraceIcon, TraceTitle, TraceTrigger } from "@/components/ui/trace";
import type { ChatSummary } from "@composer/assistant/chat-summary";

/** Shows where the chat got so long that the model reads a summary of what came before, and what it says. */
export function ChatSummaryLine({ summary }: { summary: ChatSummary }) {
  return (
    <TraceCollapsible>
      <TraceTrigger>
        <TraceIcon>
          <ListCollapse />
        </TraceIcon>
        <TraceTitle>Summarized earlier messages</TraceTitle>
      </TraceTrigger>
      <TraceContent>
        <p className="leading-5 whitespace-pre-line">{summary.text}</p>
      </TraceContent>
    </TraceCollapsible>
  );
}
