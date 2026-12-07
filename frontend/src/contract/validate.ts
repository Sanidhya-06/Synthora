import { LAYERS } from "./constants.ts";
import { PlanSchema, type Plan } from "./schema.ts";

export type ValidationIssue = {
  code: string;
  path: (string | number)[];
  message: string;
};

export type Result<T = Plan> =
  | { success: true; data: T }
  | { success: false; errors: ValidationIssue[] };

export function validateMergedPlan(plan: Plan): Result {
  const parsed = PlanSchema.safeParse(plan);
  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((segment) => typeof segment === "number" ? segment : String(segment)),
        message,
      })),
    };
  }

  const layerPaths: string[] = LAYERS.filter((layer) => layer.endsWith("/"));
  const issues: ValidationIssue[] = [];
  parsed.data.filePaths.forEach((path, index) => {
    const belongsToLayer = layerPaths.some((layer) => path.startsWith(layer))
      || LAYERS.includes(path as (typeof LAYERS)[number]);
    if (!belongsToLayer) {
      issues.push({
        code: "LAYERING",
        path: ["filePaths", index],
        message: "File path does not belong to a declared application layer.",
      });
    }
  });

  return issues.length
    ? { success: false, errors: issues }
    : { success: true, data: parsed.data };
}
