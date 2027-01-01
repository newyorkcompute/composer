"use client";

import Link from "next/link";
import { Suspense, use, useState } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@composer/ui/components/dialog";
import { Skeleton } from "@composer/ui/components/skeleton";

import { listPeople } from "@/app/(site)/[handle]/actions";
import type { FollowCounts, ListedPerson } from "@/lib/songs/follows";
import { personPath } from "@/lib/songs/handles";

import { FollowButton } from "./FollowButton";

const TITLES = { followers: "Followers", following: "Following" } as const;

/** A number that opens the list behind it. */
export function PeopleDialog({ handle, which, count }: { handle: string; which: keyof FollowCounts; count: number }) {
  const [people, setPeople] = useState<Promise<ListedPerson[] | null>>();
  const label = which === "followers" && count === 1 ? "follower" : which;
  return (
    <Dialog onOpenChange={(isOpen) => isOpen && setPeople(listPeople(handle, which).catch(() => null))}>
      <DialogTrigger
        render={<Button variant="link" />}
        className="h-auto flex-col items-start gap-0 px-0 text-start text-foreground"
      >
        <span className="text-2xl font-medium tabular-nums">{count}</span>
        <span className="text-sm font-normal text-muted-foreground">{label}</span>
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="flex max-h-[calc(100svh-4rem)] w-[min(26rem,calc(100vw-2rem))] flex-col p-5 sm:p-6">
        <DialogTitle size="lg">{TITLES[which]}</DialogTitle>
        <div className="my-3 min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<PeopleSkeleton count={count} />}>
            {people && <PeopleList people={people} count={count} />}
          </Suspense>
        </div>
        <DialogClose variant="ghost" size="xl" className="self-end">
          Close
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function PeopleList({ people, count }: { people: Promise<ListedPerson[] | null>; count: number }) {
  const list = use(people);
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  if (!list) return <p role="alert">The list didn’t load. Close it and try again.</p>;
  const others = count - list.length;
  return (
    <>
      <ul className="flex flex-col divide-y">
        {list.map((person) => (
          <li key={person.handle} className="flex min-h-16 items-center gap-3 py-2">
            <Avatar name={person.name} picture={person.picture} className="size-10" />
            <span className="min-w-0 flex-1 leading-snug">
              <Link href={personPath(person.handle)} className="font-medium wrap-break-word underline-offset-4 hover:underline">
                {person.name}
              </Link>
              {person.city && <span className="block text-sm text-muted-foreground">{person.city}</span>}
            </span>
            {!person.isViewer && (
              <FollowButton
                person={person}
                size="sm"
                isFollowed={changed[person.handle] ?? person.isFollowed}
                onChange={(isFollowed) => setChanged((before) => ({ ...before, [person.handle]: isFollowed }))}
              />
            )}
          </li>
        ))}
      </ul>
      {list.length === 0 && others <= 0 && <p className="py-3 text-muted-foreground">Nobody yet.</p>}
      {others > 0 && (
        <p className="py-3 text-sm text-muted-foreground">
          {list.length > 0 ? `And ${others} more.` : `${others} without a page of their own.`}
        </p>
      )}
    </>
  );
}

function PeopleSkeleton({ count }: { count: number }) {
  return (
    <div role="status" aria-label="Loading the list" className="divide-y">
      {["first", "second", "third", "fourth"].slice(0, Math.max(1, count)).map((key) => (
        <div key={key} className="flex min-h-16 items-center gap-3 py-2">
          <Skeleton className="size-10 rounded-full" />
          <Skeleton className="h-4 w-36 shrink" />
          <Skeleton className="ms-auto h-7 w-26 rounded-full" />
        </div>
      ))}
    </div>
  );
}
