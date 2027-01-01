import { Skeleton } from "@composer/ui/components/skeleton";

import { SongListSkeleton } from "./SongListSkeleton";

/** A song's page before it has loaded, with everything where the real one has it. */
export function SongShapes() {
  return (
    <div className="site-width pt-[clamp(28px,4vw,56px)]">
      <div className="grid items-center gap-x-10 gap-y-6 rounded-2xl bg-card p-4.5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_19.5rem]">
        <Skeleton className="aspect-square w-60 max-w-full rounded-xl lg:order-last lg:w-full" />
        <div className="flex min-w-0 flex-col gap-8 lg:self-stretch">
          <div className="flex items-center gap-4.5">
            <Skeleton className="size-15 rounded-full sm:size-17" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-7 w-72 max-w-full sm:h-9" />
              <Skeleton className="mt-3 h-5 w-28" />
            </div>
          </div>
          <Skeleton className="mt-auto mb-21 h-21 w-full sm:h-32" />
        </div>
      </div>
      <div className="mt-10 grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_19.5rem]">
        <div className="flex flex-col gap-4">
          <div className="mb-5 flex gap-2">
            <Skeleton className="h-11 w-20 rounded-full pointer-fine:h-9" />
            <Skeleton className="h-11 w-24 rounded-full pointer-fine:h-9" />
          </div>
          <Skeleton className="h-4 w-full max-w-120" />
          <Skeleton className="h-4 w-2/5" />
        </div>
        <div className="flex items-center gap-3.5 self-start">
          <Skeleton className="size-14 rounded-full" />
          <div>
            <Skeleton className="h-5 w-28" />
            <Skeleton className="mt-2 h-4 w-20" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Someone's page before it has loaded, with everything where the real one has it. */
export function ProfileShapes() {
  return (
    <div className="site-width pt-3">
      <Skeleton className="h-[clamp(150px,22vw,264px)] w-full rounded-2xl" />
      <div className="relative -mt-13 flex flex-wrap items-end gap-x-6 gap-y-4 px-3 sm:-mt-16 sm:px-7">
        <div className="rounded-full bg-background ring-6 ring-(--color-web-page)">
          <Skeleton className="size-26 rounded-full sm:size-37" />
        </div>
        <div className="flex-[1_1_12rem] pb-1">
          <Skeleton className="h-7 w-32 sm:h-9 sm:w-48" />
          <Skeleton className="mt-3 mb-1 h-4 w-24" />
        </div>
        <div className="flex gap-2 pb-2">
          <Skeleton className="h-11 w-26 rounded-full pointer-fine:h-9" />
          <Skeleton className="h-11 w-18 rounded-full pointer-fine:h-9" />
        </div>
      </div>
      <div className="mt-7 grid gap-x-14 gap-y-8 lg:mt-11 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="max-lg:order-last">
          <SongListSkeleton />
        </div>
        <div>
          <div className="flex gap-7">
            <Skeleton className="h-12 w-16" />
            <Skeleton className="h-12 w-16" />
            <Skeleton className="h-12 w-12" />
          </div>
          <Skeleton className="mt-6 h-4 w-full max-w-72" />
        </div>
      </div>
    </div>
  );
}
