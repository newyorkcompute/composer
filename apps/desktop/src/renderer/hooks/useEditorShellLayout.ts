"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_WIDTH,
  EDITOR_SHELL_CSS_VARS,
  PIANO_ROLL_DEFAULT_HEIGHT,
  TRACK_HEADER_DEFAULT_WIDTH,
  clampToBounds,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  effectivePianoRollHeight,
  pianoRollBounds,
  setEditorShellCssVar,
  trackHeaderBounds,
} from "@/lib/editor/panel-resize";

export function useEditorShellLayout(params: {
  rightRailOpen: boolean;
  bottomEditorCollapsed: boolean;
}): {
  shellRef: RefObject<HTMLDivElement | null>;
  viewport: { width: number; height: number };
  pianoRollExpandedHeight: number;
  pianoRollHeight: number;
  pianoRollSizeBounds: ReturnType<typeof pianoRollBounds>;
  composerWidth: number;
  composerDesktopBounds: ReturnType<typeof composerPanelDesktopBounds>;
  composerMobileHeight: number;
  composerMobileBounds: ReturnType<typeof composerPanelMobileBounds>;
  trackHeaderWidth: number;
  trackHeaderSizeBounds: ReturnType<typeof trackHeaderBounds>;
  shellStyle: React.CSSProperties;
  setPianoRollPanelHeight: React.Dispatch<React.SetStateAction<number>>;
  setComposerPanelWidth: React.Dispatch<React.SetStateAction<number>>;
  setComposerPanelMobileHeight: React.Dispatch<React.SetStateAction<number>>;
  setTrackHeaderPanelWidth: React.Dispatch<React.SetStateAction<number>>;
  previewPianoRollHeight: (height: number) => void;
  previewComposerPanelWidth: (width: number) => void;
  previewComposerPanelMobileHeight: (height: number) => void;
  previewTrackHeaderWidth: (width: number) => void;
} {
  const { rightRailOpen, bottomEditorCollapsed } = params;

  const shellRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [pianoRollPanelHeight, setPianoRollPanelHeight] = useState(
    PIANO_ROLL_DEFAULT_HEIGHT,
  );
  const [composerPanelWidth, setComposerPanelWidth] = useState(
    COMPOSER_PANEL_DEFAULT_WIDTH,
  );
  const [composerPanelMobileHeight, setComposerPanelMobileHeight] = useState(280);
  const [trackHeaderPanelWidth, setTrackHeaderPanelWidth] = useState(
    TRACK_HEADER_DEFAULT_WIDTH,
  );

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  const pianoRollSizeBounds = pianoRollBounds(viewport.height);
  const composerDesktopBounds = composerPanelDesktopBounds(viewport.width);
  const composerMobileBounds = composerPanelMobileBounds(viewport.height);

  const pianoRollExpandedHeight = clampToBounds(
    pianoRollPanelHeight,
    pianoRollSizeBounds,
  );
  const pianoRollHeight = effectivePianoRollHeight(
    pianoRollExpandedHeight,
    bottomEditorCollapsed,
    pianoRollSizeBounds,
  );
  const composerWidth = clampToBounds(composerPanelWidth, composerDesktopBounds);
  const editorMainWidth = rightRailOpen && viewport.width > COMPOSER_LAYOUT_BREAKPOINT
    ? viewport.width - composerWidth
    : viewport.width;
  const trackHeaderSizeBounds = trackHeaderBounds(editorMainWidth);
  const composerMobileHeight = clampToBounds(
    composerPanelMobileHeight,
    composerMobileBounds,
  );
  const trackHeaderWidth = clampToBounds(
    trackHeaderPanelWidth,
    trackHeaderSizeBounds,
  );

  const shellStyle = {
    [EDITOR_SHELL_CSS_VARS.composerPanelWidth]: `${composerWidth}px`,
    [EDITOR_SHELL_CSS_VARS.composerPanelMobileHeight]: `${composerMobileHeight}px`,
    [EDITOR_SHELL_CSS_VARS.pianoRollHeight]: `${pianoRollHeight}px`,
    [EDITOR_SHELL_CSS_VARS.trackHeaderWidth]: `${trackHeaderWidth}px`,
  } as React.CSSProperties;

  const previewShellPanelSize = useCallback(
    (varName: string, valuePx: number) => {
      setEditorShellCssVar(shellRef.current, varName, valuePx);
    },
    [],
  );

  const previewPianoRollHeight = useCallback(
    (height: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.pianoRollHeight, height);
    },
    [previewShellPanelSize],
  );

  const previewComposerPanelWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.composerPanelWidth, width);
    },
    [previewShellPanelSize],
  );

  const previewComposerPanelMobileHeight = useCallback(
    (height: number) => {
      previewShellPanelSize(
        EDITOR_SHELL_CSS_VARS.composerPanelMobileHeight,
        height,
      );
    },
    [previewShellPanelSize],
  );

  const previewTrackHeaderWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.trackHeaderWidth, width);
    },
    [previewShellPanelSize],
  );

  return {
    shellRef,
    viewport,
    pianoRollExpandedHeight,
    pianoRollHeight,
    pianoRollSizeBounds,
    composerWidth,
    composerDesktopBounds,
    composerMobileHeight,
    composerMobileBounds,
    trackHeaderWidth,
    trackHeaderSizeBounds,
    shellStyle,
    setPianoRollPanelHeight,
    setComposerPanelWidth,
    setComposerPanelMobileHeight,
    setTrackHeaderPanelWidth,
    previewPianoRollHeight,
    previewComposerPanelWidth,
    previewComposerPanelMobileHeight,
    previewTrackHeaderWidth,
  };
}
