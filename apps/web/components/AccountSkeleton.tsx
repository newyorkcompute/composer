import { Skeleton } from "@composer/ui/components/skeleton";

/**
 * The credits, the plan, the profile and who is signed in, before they have loaded. Each shape is as tall as
 * the line it stands for on the free plan. While payments are on, buttons follow below the plan. The
 * page can't know that before it loads.
 */
export function AccountSkeleton() {
  return (
    <>
      <p role="status" className="sr-only">
        Loading your credits and plan
      </p>

      <div className="flex flex-col rounded-xl bg-card p-6">
        <Skeleton className="my-1 h-8 w-56" />
        <Skeleton className="mt-2 mb-1 h-4 w-72 max-w-full" />
        {/* The sentence about credits takes a second line on a small phone. */}
        <Skeleton className="my-1 h-4 w-24 min-[400px]:hidden" />
        <Skeleton className="mt-5.5 mb-3.5 h-4 w-40" />
      </div>

      <div className="flex flex-col rounded-xl bg-card p-6">
        <Skeleton className="my-1 h-5 w-36" />
        <Skeleton className="mt-2 mb-1 h-4 w-full" />
        <Skeleton className="my-1 h-4 w-2/5" />
      </div>

      <div className="flex flex-col rounded-xl bg-card p-6">
        <Skeleton className="my-1 h-5 w-28" />
        <Skeleton className="mt-3 mb-1 h-4 w-full" />
        <Skeleton className="my-1 h-4 w-1/3" />
        <Skeleton className="mt-5.5 mb-3.5 h-4 w-32" />
        <Skeleton className="my-3.5 h-4 w-60 max-w-full" />
      </div>

      <div className="flex flex-col items-center gap-4">
        <Skeleton className="size-14 rounded-full" />
        <Skeleton className="my-1 h-4 w-64 max-w-full" />
        <Skeleton className="h-11 w-24 rounded-full pointer-fine:h-9" />
        <Skeleton className="h-11 w-36 rounded-full pointer-fine:h-9" />
      </div>
    </>
  );
}
