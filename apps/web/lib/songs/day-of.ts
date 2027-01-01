import "server-only";

const DAY = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** "Jan 1, 2027". Only on the server, because making a date format takes a phone about 0.1 seconds. */
export const dayOf = (time: string) => DAY.format(new Date(time));
