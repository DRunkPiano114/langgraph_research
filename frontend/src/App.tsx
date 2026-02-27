import { useStream } from "@langchain/langgraph-sdk/react";
import type { Message } from "@langchain/langgraph-sdk";
import { useState, useEffect, useRef, useCallback } from "react";
import type { ProcessedEvent } from "@/components/ActivityTimeline";
import { WelcomeScreen } from "@/components/WelcomeScreen";
import { ChatMessagesView } from "@/components/ChatMessagesView";
import { Button } from "@/components/ui/button";
import type { ResearchEffort, ResearchRequest } from "@/types/research";

type ResearchSettings = {
  initial_search_query_count: number;
  max_research_loops: number;
};

type StreamSource = {
  label?: string;
};

type StreamUpdateEvent = {
  generate_query?: {
    search_query?: string[];
  };
  web_research?: {
    sources_gathered?: StreamSource[];
  };
  reflection?: unknown;
  finalize_answer?: unknown;
};

const EFFORT_SETTINGS: Record<ResearchEffort, ResearchSettings> = {
  low: { initial_search_query_count: 1, max_research_loops: 0 },
  medium: { initial_search_query_count: 4, max_research_loops: 2 },
  high: { initial_search_query_count: 6, max_research_loops: 3 },
};

function buildMarketResearchQuery(request: ResearchRequest): string {
  const filterText = request.filter === "all" ? "events" : `${request.filter} events`;

  return `Find ${filterText} within ${request.distance}km of ${request.location} and develop business strategies for the ${request.what}. 

Search for all ${filterText} within ${request.distance}km of ${request.location}. Use data sources like Eventbrite, Google Search, local tourism sites, and other major public sources. Only include events that have not yet expired.

For each event found, create specific, actionable business strategies that directly connect to the event's characteristics and target a ${request.what} business type.

Provide:
1. Event list with Name, Time, Location, and Link
2. Corresponding business strategies for each event`;
}

function getResearchSettings(effort: ResearchEffort): ResearchSettings {
  return EFFORT_SETTINGS[effort];
}

function mapUpdateEventToTimelineEvent(event: StreamUpdateEvent): ProcessedEvent | null {
  if (event.generate_query) {
    return {
      title: "Generating Search Queries",
      data: event.generate_query?.search_query?.join(", ") || "",
    };
  }

  if (event.web_research) {
    const sources = event.web_research.sources_gathered || [];
    const numSources = sources.length;
    const uniqueLabels = [
      ...new Set(
        sources
          .map((source) => source.label)
          .filter((label): label is string => Boolean(label))
      ),
    ];
    const exampleLabels = uniqueLabels.slice(0, 3).join(", ");
    return {
      title: "Web Research",
      data: `Gathered ${numSources} sources. Related to: ${exampleLabels || "N/A"}.`,
    };
  }

  if (event.reflection) {
    return {
      title: "Reflection",
      data: "Analysing Web Research Results",
    };
  }

  if (event.finalize_answer) {
    return {
      title: "Finalizing Answer",
      data: "Composing and presenting the final answer.",
    };
  }

  return null;
}

export default function App() {
  const [processedEventsTimeline, setProcessedEventsTimeline] = useState<
    ProcessedEvent[]
  >([]);
  const [historicalActivities, setHistoricalActivities] = useState<
    Record<string, ProcessedEvent[]>
  >({});
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const hasFinalizeEventOccurredRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const thread = useStream<{
    messages: Message[];
    initial_search_query_count: number;
    max_research_loops: number;
    reasoning_model: string;
  }>({
    apiUrl: import.meta.env.DEV
      ? "http://localhost:2024"
      : "http://localhost:8123",
    assistantId: "agent",
    messagesKey: "messages",
    onUpdateEvent: (event: unknown) => {
      const streamEvent = (event ?? {}) as StreamUpdateEvent;
      const processedEvent = mapUpdateEventToTimelineEvent(streamEvent);

      if (streamEvent.finalize_answer) {
        hasFinalizeEventOccurredRef.current = true;
      }

      if (processedEvent) {
        setProcessedEventsTimeline((prevEvents) => [
          ...prevEvents,
          processedEvent,
        ]);
      }
    },
    onError: (error: unknown) => {
      setError(error instanceof Error ? error.message : String(error));
    },
  });

  useEffect(() => {
    if (scrollAreaRef.current) {
      const scrollViewport = scrollAreaRef.current.querySelector(
        "[data-radix-scroll-area-viewport]"
      );
      if (scrollViewport) {
        scrollViewport.scrollTop = scrollViewport.scrollHeight;
      }
    }
  }, [thread.messages]);

  useEffect(() => {
    if (
      hasFinalizeEventOccurredRef.current &&
      !thread.isLoading &&
      thread.messages.length > 0
    ) {
      const lastMessage = thread.messages[thread.messages.length - 1];
      if (lastMessage && lastMessage.type === "ai" && lastMessage.id) {
        setHistoricalActivities((prev) => ({
          ...prev,
          [lastMessage.id!]: [...processedEventsTimeline],
        }));
      }
      hasFinalizeEventOccurredRef.current = false;
    }
  }, [thread.messages, thread.isLoading, processedEventsTimeline]);

  const handleSubmit = useCallback(
    (request: ResearchRequest) => {
      if (!request.location.trim() || !request.what.trim()) return;

      setProcessedEventsTimeline([]);
      hasFinalizeEventOccurredRef.current = false;

      const marketResearchQuery = buildMarketResearchQuery(request);
      const settings = getResearchSettings(request.effort);

      const newMessages: Message[] = [
        ...(thread.messages || []),
        {
          type: "human",
          content: marketResearchQuery,
          id: Date.now().toString(),
        },
      ];
      thread.submit({
        messages: newMessages,
        ...settings,
        reasoning_model: request.model,
      });
    },
    [thread]
  );

  const handleCancel = useCallback(() => {
    thread.stop();
    window.location.reload();
  }, [thread]);

  return (
    <div className="flex h-screen bg-neutral-800 text-neutral-100 font-sans antialiased">
      <main className="h-full w-full max-w-4xl mx-auto">
          {thread.messages.length === 0 ? (
            <WelcomeScreen
              handleSubmit={handleSubmit}
              isLoading={thread.isLoading}
              onCancel={handleCancel}
            />
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-full">
              <div className="flex flex-col items-center justify-center gap-4">
                <h1 className="text-2xl text-red-400 font-bold">Error</h1>
                <p className="text-red-400">{JSON.stringify(error)}</p>

                <Button
                  variant="destructive"
                  onClick={() => window.location.reload()}
                >
                  Retry
                </Button>
              </div>
            </div>
          ) : (
            <ChatMessagesView
              messages={thread.messages}
              isLoading={thread.isLoading}
              scrollAreaRef={scrollAreaRef}
              onSubmit={handleSubmit}
              onCancel={handleCancel}
              liveActivityEvents={processedEventsTimeline}
              historicalActivities={historicalActivities}
            />
          )}
      </main>
    </div>
  );
}
