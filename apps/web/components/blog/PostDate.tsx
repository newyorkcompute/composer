const FORMAT = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export function PostDate({ date }: { date: string }) {
  return (
    <time dateTime={date} className="text-muted-foreground">
      {FORMAT.format(new Date(date))}
    </time>
  );
}
