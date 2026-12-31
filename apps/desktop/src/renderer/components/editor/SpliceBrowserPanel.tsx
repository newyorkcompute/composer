"use client";

import { useEffect, useRef, useState } from "react";
import { AudioWaveform, ExternalLink, Repeat, Search } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { EditorChoices, LoopList } from "@/components/ui/editor-chrome";
import { Input } from "@composer/ui/components/input";
import {
  cancelSpliceConnect,
  clearSpliceError,
  connectSplice,
  disconnectSplice,
  refreshSpliceConnection,
  useSpliceConnection,
} from "@/hooks/splice-connection";
import { errorMessage } from "@/lib/ipc-error-message";
import {
  SPLICE_SOUND_MIME,
  type SpliceSearchRequest,
  type SpliceSearchResult,
  type SpliceSound,
  type SpliceSoundRef,
} from "../../../shared/splice";
import { BrowserEmptyState } from "./BrowserEmptyState";

const KINDS = [
  { value: "all", label: "All" },
  { value: "loop", label: "Loops" },
  { value: "one-shot", label: "One-shots" },
] as const;

const EXAMPLE_SEARCHES = [
  "Lo-fi drum loop, 85 BPM",
  "Warm analog bass, C minor",
  "Airy female vocal",
  "Vinyl crackle",
];

function describeSound({ bpm, key, durationSeconds, pack }: SpliceSound): string {
  return [
    bpm && `${bpm} BPM`,
    key,
    durationSeconds && `${durationSeconds} s`,
    pack,
  ]
    .filter(Boolean)
    .join(" · ");
}

function SpliceSoundRow({ sound, onListen }: { sound: SpliceSound; onListen: (page: string) => void }) {
  const { page } = sound;
  const Icon = sound.kind === "loop" ? Repeat : AudioWaveform;
  return (
    <li
      className="editor-browser-row"
      draggable
      onDragStart={(event) => {
        const ref: SpliceSoundRef = { id: sound.id, name: sound.name };
        event.dataTransfer.setData(SPLICE_SOUND_MIME, JSON.stringify(ref));
        event.dataTransfer.effectAllowed = "copy";
      }}
      title={`${sound.name}\nDrag onto the grid.`}
    >
      <Icon size={14} className="editor-browser-file-icon" aria-hidden />
      <span className="editor-browser-splice-text">
        <span className="editor-browser-row-name">{sound.name}</span>
        <span className="editor-browser-splice-meta">{describeSound(sound)}</span>
      </span>
      {page && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Listen to ${sound.name} on Splice`}
          title="Listen on Splice"
          onClick={() => onListen(page)}
        >
          <ExternalLink size={14} />
        </Button>
      )}
    </li>
  );
}

function ConnectSplice({
  connecting,
  onConnect,
  onCancel,
}: {
  connecting: boolean;
  onConnect: () => void;
  onCancel: () => void;
}) {
  return (
    <BrowserEmptyState
      title={connecting ? "Finish in your browser" : "Find sounds on Splice"}
      description={
        connecting
          ? "Sign in to Splice there, then come back here."
          : "Search Splice’s sounds and drag them into your song. Searching is free. Downloads need a paid Splice plan."
      }
    >
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={connecting ? onCancel : onConnect}
      >
        {connecting ? "Cancel" : "Connect Splice"}
      </Button>
    </BrowserEmptyState>
  );
}

function ExampleSearches({ onSearch }: { onSearch: (query: string) => void }) {
  return (
    <div className="flex max-w-full flex-wrap justify-center gap-2">
      {EXAMPLE_SEARCHES.map((example) => (
        <Button
          key={example}
          type="button"
          variant="suggestion"
          size="chip"
          onClick={() => onSearch(example)}
        >
          {example}
        </Button>
      ))}
    </div>
  );
}

function NoSpliceSounds({
  asked: { query, kind },
  onSearch,
}: {
  asked: SpliceSearchRequest;
  onSearch: (query: string) => void;
}) {
  if (kind) {
    return (
      <BrowserEmptyState
        title={`No ${kind === "loop" ? "loops" : "one-shots"} match “${query}”`}
      >
        <Button type="button" variant="secondary" size="sm" onClick={() => onSearch(query)}>
          Search all sounds
        </Button>
      </BrowserEmptyState>
    );
  }
  return (
    <BrowserEmptyState
      title={`No sounds match “${query}”`}
      description="Describe it another way, or try one of these."
    >
      <ExampleSearches onSearch={onSearch} />
    </BrowserEmptyState>
  );
}

function SpliceResults({
  found: { sounds, hasMore },
  searching,
  onListen,
  onMore,
}: {
  found: SpliceSearchResult;
  searching: boolean;
  onListen: (page: string) => void;
  onMore: () => void;
}) {
  return (
    <>
      <ul className="editor-browser-rows" aria-label="Splice sounds">
        {sounds.map((sound) => (
          <SpliceSoundRow key={sound.id} sound={sound} onListen={onListen} />
        ))}
      </ul>
      {hasMore && (
        <div className="flex justify-center p-2">
          <Button type="button" variant="ghost" size="sm" disabled={searching} onClick={onMore}>
            {searching ? "Loading…" : "Show more"}
          </Button>
        </div>
      )}
    </>
  );
}

/** What the search found, or what to do while there is nothing. */
function SpliceSounds({
  asked,
  found,
  searching,
  onSearch,
  ...resultActions
}: {
  asked: SpliceSearchRequest | null;
  found: SpliceSearchResult | null;
  searching: boolean;
  /** Searches loops and one-shots alike. */
  onSearch: (query: string) => void;
  onListen: (page: string) => void;
  onMore: () => void;
}) {
  if (asked && found) {
    return found.sounds.length > 0 ? (
      <SpliceResults found={found} searching={searching} {...resultActions} />
    ) : (
      <NoSpliceSounds asked={asked} onSearch={onSearch} />
    );
  }
  if (searching) {
    return (
      <p className="px-4 py-10 text-center text-sm text-muted-foreground" role="status">
        Searching Splice…
      </p>
    );
  }
  return (
    <BrowserEmptyState
      title="What sound do you need?"
      description="Describe it in the search box, or try one of these."
    >
      <ExampleSearches onSearch={onSearch} />
    </BrowserEmptyState>
  );
}

export function SpliceBrowserPanel({ active }: { active: boolean }) {
  const { connected, connecting, error: connectionError } = useSpliceConnection();
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState<SpliceSearchRequest | null>(null);
  const [found, setFound] = useState<SpliceSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const latestSearch = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const error = searchError ?? connectionError;
  const dismissError = () => {
    setSearchError(null);
    clearSpliceError();
  };

  useEffect(() => {
    // A failure is shown from the connection's own error.
    if (active) refreshSpliceConnection().catch(() => undefined);
  }, [active]);

  const disconnect = async () => {
    latestSearch.current += 1;
    await disconnectSplice();
    setFound(null);
    setAsked(null);
    setSearching(false);
  };

  const search = async (request: SpliceSearchRequest) => {
    const id = (latestSearch.current += 1);
    const more = request.page > 1;
    setAsked(request);
    setSearching(true);
    dismissError();
    if (!more) setFound(null);
    try {
      const result = await window.composer.splice.search(request);
      if (latestSearch.current !== id) return;
      setFound((before) => {
        if (!more || !before) return result;
        const shown = new Set(before.sounds.map((sound) => sound.id));
        const added = result.sounds.filter((sound) => !shown.has(sound.id));
        return { ...result, sounds: [...before.sounds, ...added] };
      });
    } catch (cause) {
      if (latestSearch.current !== id) return;
      setSearchError(errorMessage(cause, "Splice could not be searched."));
      // So that "Show more" asks for the same page again.
      if (more) setAsked({ ...request, page: request.page - 1 });
      // Splice may have ended the sign-in.
      await refreshSpliceConnection().catch(() => undefined);
    } finally {
      if (latestSearch.current === id) setSearching(false);
    }
  };

  /** From a button that goes away once the search starts, so the focus moves to the search box. */
  const searchAllKinds = (nextQuery: string) => {
    setQuery(nextQuery);
    searchRef.current?.focus();
    void search({ query: nextQuery, page: 1 });
  };

  const listen = (page: string) => {
    window.composer.splice
      .openPage(page)
      .catch((cause: unknown) => setSearchError(errorMessage(cause, "Could not open Splice.")));
  };

  const kind = asked?.kind;
  return (
    <div className="editor-browser-panel">
      {connected && (
        <>
          <form
            className="editor-browser-header"
            onSubmit={(event) => {
              event.preventDefault();
              if (query.trim()) void search({ query: query.trim(), kind, page: 1 });
            }}
          >
            <div className="editor-browser-search">
              <Search size={14} aria-hidden />
              <Input
                ref={searchRef}
                value={query}
                maxLength={200}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Dusty drum loop, 90 BPM"
                aria-label="Search Splice"
                inset="start"
                spellCheck={false}
              />
            </div>
          </form>
          {asked && (
            <div className="editor-browser-nav">
              <EditorChoices
                editor="browser-chip"
                label="Show"
                choices={KINDS}
                value={kind ?? "all"}
                onValueChange={(next) =>
                  void search({ ...asked, kind: next === "all" ? undefined : next, page: 1 })
                }
              />
            </div>
          )}
        </>
      )}

      {error && (
        <div className="editor-browser-error" role="alert">
          <span className="min-w-0 flex-1">{error}</span>
          <Button type="button" variant="ghost" size="xs" onClick={dismissError}>
            Dismiss
          </Button>
        </div>
      )}

      <LoopList>
        {connected === false && (
          <ConnectSplice
            connecting={connecting}
            onConnect={() => {
              setSearchError(null);
              void connectSplice();
            }}
            onCancel={cancelSpliceConnect}
          />
        )}
        {connected && (
          <SpliceSounds
            asked={asked}
            found={found}
            searching={searching}
            onSearch={searchAllKinds}
            onListen={listen}
            onMore={() => asked && void search({ ...asked, page: asked.page + 1 })}
          />
        )}
      </LoopList>

      {connected && (
        <footer className="editor-browser-footer">
          <span className="min-w-0 flex-1 text-pretty">
            Dragging in a new sound uses 1 Splice credit.
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={() => void disconnect()}>
            Disconnect
          </Button>
        </footer>
      )}
    </div>
  );
}
