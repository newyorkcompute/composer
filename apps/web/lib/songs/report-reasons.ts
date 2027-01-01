/** Why people can report a song or a comment. The database has the same list. */
export const REPORT_REASONS = {
  copyright: "It uses my music without permission",
  spam: "It’s spam",
  hate: "It’s hateful or threatening",
  consent: "It shows or describes someone without their consent",
  other: "Something else",
} as const;

export type ReportReason = keyof typeof REPORT_REASONS;
export const isReportReason = (value: unknown): value is ReportReason =>
  typeof value === "string" && Object.hasOwn(REPORT_REASONS, value);
