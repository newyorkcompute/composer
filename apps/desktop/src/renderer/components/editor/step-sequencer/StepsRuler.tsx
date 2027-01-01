import { cn } from "@composer/ui/lib/utils";

/** The bar and beat numbers above the steps. */
export function StepsRuler({
  steps,
  stepsPerBar,
  stepsPerBeat,
}: {
  steps: readonly number[];
  stepsPerBar: number;
  stepsPerBeat: number;
}) {
  const beatStarts = steps.filter((step) => (step % stepsPerBar) % stepsPerBeat === 0);
  return (
    <div className="editor-steps-ruler" aria-hidden>
      {beatStarts.map((step) => {
        const isBarStart = step % stepsPerBar === 0;
        return (
          <span
            key={step}
            className={cn("editor-steps-ruler-beat", isBarStart && "is-bar")}
            style={{ "--step-index": step }}
          >
            {isBarStart
              ? `Bar ${step / stepsPerBar + 1}`
              : (step % stepsPerBar) / stepsPerBeat + 1}
          </span>
        );
      })}
    </div>
  );
}
