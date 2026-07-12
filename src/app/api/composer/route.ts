import { NextResponse } from "next/server";
import { parseComposerRequest } from "@/lib/agent/schema";
import { planComposerIntent, PlannerNotConfiguredError } from "@/lib/agent/planner";

export const runtime = "nodejs";

function errorResponse(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "Request body must be valid JSON.");
  }

  const parsed = parseComposerRequest(body);
  if (!parsed.success) {
    return errorResponse(400, "Invalid composer request.");
  }

  const { prompt, context } = parsed.data;

  if (context.barRange && context.barRange.endBar <= context.barRange.startBar) {
    return errorResponse(400, "barRange endBar must be greater than startBar.");
  }

  try {
    const plan = await planComposerIntent(prompt, context);
    return NextResponse.json({ plan, source: "server" as const });
  } catch (error) {
    if (error instanceof PlannerNotConfiguredError) {
      return errorResponse(
        503,
        "Composer planner is not configured. Set OPENAI_API_KEY on the server.",
      );
    }

    console.error("Composer planner failed:", error instanceof Error ? error.message : error);
    return errorResponse(500, "Composer planner failed. Try again or use local fallback.");
  }
}
