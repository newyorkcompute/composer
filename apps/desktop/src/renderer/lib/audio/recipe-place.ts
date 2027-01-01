/**
 * How a described effect gets to know its place in the song, which is a count of samples. An audio
 * parameter can't hold a large one exactly, so it comes in two parts. `place` also counts the moves,
 * so that a move to the same place is seen too.
 */
export const PLACE_PART = 1 << 16;
export const MAX_PLACE_MOVES = 255;

/** The high part while the song doesn't play. */
export const STANDS_STILL = -1;
