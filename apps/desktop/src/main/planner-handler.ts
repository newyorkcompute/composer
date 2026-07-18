import {
  composerRequestSchema,
  type ComposerPlan,
} from "../shared/composer-planner-schema";

export interface PlannerHandlerOptions {
  isPackaged: boolean;
}

export async function handlePlannerPlan(
  input: unknown,
  options: PlannerHandlerOptions,
): Promise<ComposerPlan | null> {
  const request = composerRequestSchema.parse(input);
  if (options.isPackaged) {
    return null;
  }

  let planner: typeof import("./planner") | undefined;
  try {
    planner = await import("./planner");
    return await planner.planComposerIntent(request.prompt, request.context);
  } catch (error) {
    if (!planner || !(error instanceof planner.PlannerNotConfiguredError)) {
      console.error(
        "Composer planner failed:",
        error instanceof Error ? error.message : error,
      );
    }
    return null;
  }
}
