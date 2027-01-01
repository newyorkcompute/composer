import { Suspense, ViewTransition, type ComponentProps, type ReactNode } from "react";

/** Fades in when people open a page, and out when they leave it. The styles are in page-transitions.css. */
export function PageFade({ children }: { children: ReactNode }) {
  return (
    // By default it would also run whenever something inside it changes, such as a like.
    <ViewTransition enter="page" exit="page" default="none">
      {children}
    </ViewTransition>
  );
}

/** What a page shows between the header and the footer. */
export function Page(props: Omit<ComponentProps<"main">, "id">) {
  return (
    <PageFade>
      <main id="content" {...props} />
    </PageFade>
  );
}

/** Shows shimmering shapes until its content has loaded, and then fades from one to the other. */
export function Loading({ shapes, children }: { shapes: ReactNode; children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <ViewTransition exit="loaded" default="none">
          {shapes}
        </ViewTransition>
      }
    >
      <ViewTransition enter="loaded" default="none">
        {children}
      </ViewTransition>
    </Suspense>
  );
}
