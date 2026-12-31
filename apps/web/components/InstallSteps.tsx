export const MAC_NEEDED = "Needs an Apple chip (M1 or later) and macOS 13 or later.";

/** What people do after downloading. macOS blocks the app at first, because Apple doesn't know our certificate. */
export function InstallSteps() {
  return (
    <ol className="flex list-decimal flex-col gap-2 ps-5 text-muted-foreground">
      <li>Open the file you downloaded. A window with the Composer icon appears.</li>
      <li>In that window, drag the Composer icon into Applications.</li>
      <li>
        Open Composer from Applications. macOS blocks it the first time, so click Done, then{" "}
        <strong className="font-medium text-foreground">Open Anyway</strong> in System Settings,
        under Privacy &amp; Security.
      </li>
      <li>In Composer, click Continue with Google to use your free credits.</li>
    </ol>
  );
}
