/** 75 becomes "1:15". */
export function songTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

const DAY = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** "Jan 1, 2027". */
export const dayOf = (time: string) => DAY.format(new Date(time));
