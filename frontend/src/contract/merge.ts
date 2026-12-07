import { AppError } from "./errors.ts";
import { PlanDeltaSchema, PlanSchema, type Plan, type PlanDelta } from "./schema.ts";

/**
 * v1 PlanDelta currently describes affected entities but specifies no operations.
 * Reject application instead of silently returning an unchanged or guessed plan.
 */
export function applyDelta(plan: Plan, delta: PlanDelta): Plan {
  const planResult = PlanSchema.safeParse(plan);
  if (!planResult.success) {
    throw new AppError("PLAN_ERROR", "Cannot apply a delta to an invalid plan.", {
      issues: planResult.error.issues.map(({ code, path, message }) => ({ code, path, message })),
    });
  }

  const deltaResult = PlanDeltaSchema.safeParse(delta);
  if (!deltaResult.success) {
    throw new AppError("PLAN_ERROR", "Cannot apply an invalid plan delta.", {
      issues: deltaResult.error.issues.map(({ code, path, message }) => ({ code, path, message })),
    });
  }

  throw new AppError(
    "PLAN_ERROR",
    "This v1 PlanDelta identifies affected entities but defines no changes to apply.",
    {
      affectedRequirements: deltaResult.data.affectedRequirements,
      affectedRoutes: deltaResult.data.affectedRoutes,
      affectedFiles: deltaResult.data.affectedFiles,
    },
  );
}
