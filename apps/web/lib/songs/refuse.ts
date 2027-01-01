import "server-only";

import type { PictureProblem } from "./pictures";

/** Each with a message for the person, as the AI routes do. The app shows it as it is. */
const REFUSALS = {
  songs_off: { status: 404, message: "Publishing songs isn’t open yet." },
  not_open: { status: 403, message: "Publishing songs isn’t open to everyone yet." },
  signed_out: { status: 401, message: "Sign in to publish a song." },
  bad_song: { status: 400, message: "Composer’s website couldn’t read this song’s details. Update Composer and try again." },
  elevenlabs: { status: 422, message: "Songs made with ElevenLabs can’t be published yet." },
  too_many_songs: { status: 429, message: "You can publish 10 songs a day. Try again tomorrow." },
  no_file: { status: 409, message: "The song didn’t finish uploading. Try again." },
} as const;

export function refuse(reason: keyof typeof REFUSALS): Response {
  const { status, message } = REFUSALS[reason];
  return Response.json({ reason, message }, { status });
}

/** Their own cover can't be used, for the reason in the problem's message. */
export const refuseCover = ({ message }: PictureProblem) =>
  Response.json({ reason: "bad_cover", message }, { status: 422 });
