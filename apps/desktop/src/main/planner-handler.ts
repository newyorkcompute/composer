import {
  composerRequestSchema,
  type ComposerPlan,
} from "../shared/composer-planner-schema";
import type { OpenAiResolvedConfig } from "../shared/openai-settings";

import { redactSensitiveText } from "./openai-settings-service";

export type PlannerConfigResolver = () => Promise<OpenAiResolvedConfig | null>;

export interface PlannerHandlerOptions {
  resolveConfig: PlannerConfigResolver;
}

const MAX_SAFE_PLANNER_LOG_CHARS = 240;

function toSafePlannerLogMessage(
  error: unknown,
  config: OpenAiResolvedConfig | null,
): string {
  if (!config) {
    return "Planner request failed.";
  }
  const raw =
    error instanceof Error ? error.message : "Planner request failed.";
  return redactSensitiveText(raw, config.apiKey, config.baseURL).slice(
    0,
    MAX_SAFE_PLANNER_LOG_CHARS,
  );
}

export async function handlePlannerPlan(
  input: unknown,
  options: PlannerHandlerOptions,
): Promise<ComposerPlan | null> {
  const request = composerRequestSchema.parse(input);
  let config: OpenAiResolvedConfig | null = null;

  try {
    config = await options.resolveConfig();
    if (!config) {
      return null;
    }

    const planner = await import("./planner");
    return await planner.planComposerIntent(
      request.prompt,
      request.context,
      config,
    );
  } catch (error) {
    console.error(
      "Composer planner failed:",
      toSafePlannerLogMessage(error, config),
    );
    return null;
  }
}
