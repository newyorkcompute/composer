import { PostDate } from "@/components/blog/PostDate";
import { MoreLink } from "@/components/site/MoreLink";
import { LATEST_UPDATES } from "@/lib/latest-updates";
import { REPOSITORY_URL } from "@/lib/repository";
import { COMPOSER_ON_X, X_HANDLE } from "@/lib/site";

export function LatestUpdates() {
  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <h2 className="section-title">Latest updates</h2>
        <div className="flex flex-wrap gap-x-6">
          <MoreLink href={COMPOSER_ON_X}>Follow {X_HANDLE}</MoreLink>
          <MoreLink href={`${REPOSITORY_URL}/releases`}>All versions</MoreLink>
        </div>
      </div>
      <ul className="border-t border-border text-[0.9375rem] leading-6">
        {LATEST_UPDATES.map(({ version, date, text }) => (
          <li
            key={version}
            className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 border-b border-border py-5 md:grid-cols-[10rem_6rem_minmax(0,1fr)]"
          >
            <PostDate date={date} />
            <span className="font-medium tabular-nums">{version}</span>
            <p className="text-pretty max-md:col-span-2">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
