export const SCROLL_SYNC_EPSILON = 0.05;

export function needsScrollSync(
  current: number,
  target: number,
  epsilon = SCROLL_SYNC_EPSILON,
): boolean {
  return Math.abs(current - target) > epsilon;
}

export type ArrangementScrollElements = {
  clip: HTMLDivElement | null;
  timeline: HTMLDivElement | null;
  track: HTMLDivElement | null;
};

export function createArrangementScrollSync(
  getElements: () => ArrangementScrollElements,
) {
  let rafId: number | null = null;
  let pendingFromClip: { scrollLeft: number; scrollTop: number } | null = null;
  let pendingFromTimeline: number | null = null;
  let suppressedTimelineScrollLeft: number | null = null;
  let suppressedClipScrollLeft: number | null = null;

  const cancel = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    pendingFromClip = null;
    pendingFromTimeline = null;
    suppressedTimelineScrollLeft = null;
    suppressedClipScrollLeft = null;
  };

  const applyFollowersFromClip = (scrollLeft: number, scrollTop: number) => {
    // A position queued earlier is out of date now, and would pull the ruler back to it.
    pendingFromClip = null;
    pendingFromTimeline = null;
    const { timeline, track } = getElements();

    if (
      timeline &&
      needsScrollSync(timeline.scrollLeft, scrollLeft)
    ) {
      timeline.scrollLeft = scrollLeft;
      suppressedTimelineScrollLeft = timeline.scrollLeft;
    }
    if (track && needsScrollSync(track.scrollTop, scrollTop)) {
      track.scrollTop = scrollTop;
    }
  };

  const flush = () => {
    rafId = null;

    if (pendingFromClip) {
      const { scrollLeft, scrollTop } = pendingFromClip;
      applyFollowersFromClip(scrollLeft, scrollTop);
      return;
    }

    if (pendingFromTimeline !== null) {
      const scrollLeft = pendingFromTimeline;
      pendingFromTimeline = null;
      const { clip } = getElements();

      if (clip && needsScrollSync(clip.scrollLeft, scrollLeft)) {
        clip.scrollLeft = scrollLeft;
        suppressedClipScrollLeft = clip.scrollLeft;
      }
      // The ruler can scroll a little past the last bar, where the clips stop.
      if (clip) applyFollowersFromClip(clip.scrollLeft, clip.scrollTop);
    }
  };

  const scheduleFlush = () => {
    if (rafId === null) {
      rafId = requestAnimationFrame(flush);
    }
  };

  return {
    cancel,
    applyFollowersFromClip,
    queueFollowersFromClip(scrollLeft: number, scrollTop: number) {
      pendingFromClip = { scrollLeft, scrollTop };
      scheduleFlush();
    },
    queueClipFromTimeline(scrollLeft: number) {
      pendingFromTimeline = scrollLeft;
      scheduleFlush();
    },
    handleClipScroll(scrollLeft: number, scrollTop: number) {
      if (suppressedClipScrollLeft !== null) {
        const isProgrammaticScroll = !needsScrollSync(
          scrollLeft,
          suppressedClipScrollLeft,
        );
        suppressedClipScrollLeft = null;
        if (isProgrammaticScroll) return;
      }
      pendingFromClip = { scrollLeft, scrollTop };
      scheduleFlush();
    },
    handleTimelineScroll(scrollLeft: number) {
      if (suppressedTimelineScrollLeft !== null) {
        const isProgrammaticScroll = !needsScrollSync(
          scrollLeft,
          suppressedTimelineScrollLeft,
        );
        suppressedTimelineScrollLeft = null;
        if (isProgrammaticScroll) return;
      }
      pendingFromTimeline = scrollLeft;
      scheduleFlush();
    },
  };
}
