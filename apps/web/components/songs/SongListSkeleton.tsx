import { Skeleton } from "@composer/ui/components/skeleton";

/** Songs in a list before they have loaded, each as tall as the real one. What holds it says that it is loading. */
export function SongListSkeleton({ showsArtists = false }: { showsArtists?: boolean }) {
  return (
    <div className="flex flex-col divide-y">
      {["first", "second", "third"].map((key) => (
        <div
          key={key}
          className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 py-5.5 first:pt-0 sm:grid-cols-[8.25rem_minmax(0,1fr)] sm:gap-x-5"
        >
          <Skeleton className="aspect-square w-full rounded-lg sm:rounded-xl" />
          <div className="flex min-w-0 flex-col gap-2.5">
            {showsArtists && (
              <div className="-my-1 flex h-8 items-center gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            )}
            <div className="flex items-center gap-3">
              <Skeleton className="size-11 rounded-full" />
              <div className="min-w-0 flex-1">
                <Skeleton className="my-1 h-4.5 w-40 max-w-full" />
                <Skeleton className="h-3.5 w-28 max-w-full" />
              </div>
            </div>
            <Skeleton className="h-13 w-full" />
            <div className="flex h-11 items-center justify-between pointer-fine:h-9">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-9" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
