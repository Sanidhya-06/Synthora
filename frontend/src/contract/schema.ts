import { z } from "zod";
import {
  ALLOWED_DEPS,
  ALLOWED_EXTENSIONS,
  ALLOWED_ROOTS,
  ALLOWED_SINGLE_FILES,
  FORBIDDEN_PREFIXES,
  LIMITS,
  SCAFFOLD,
} from "./constants.ts";

const AllowedDependencySchema = z.object(
  Object.fromEntries(
    Object.entries(ALLOWED_DEPS).map(([dependency, version]) => [
      dependency,
      z.literal(version).optional(),
    ]),
  ),
).strict();

export const SafePath = z.string().superRefine((path, context) => {
  if (!path || path.trim() !== path || path.includes("\\") || path.includes("\0")) {
    context.addIssue({ code: "custom", message: "Path is empty or malformed." });
    return;
  }

  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    context.addIssue({ code: "custom", message: "Absolute paths are not allowed." });
    return;
  }

  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    context.addIssue({ code: "custom", message: "Path traversal and empty segments are not allowed." });
    return;
  }

  if (FORBIDDEN_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    context.addIssue({ code: "custom", message: "Path is inside a forbidden scaffold directory." });
    return;
  }

  const isAllowedSingleFile = (ALLOWED_SINGLE_FILES as readonly string[]).includes(path);
  const isWritableRoot = ALLOWED_ROOTS.some((root) => path.startsWith(root));
  if (!isAllowedSingleFile && !isWritableRoot) {
    context.addIssue({ code: "custom", message: "Path is outside the writable surface." });
    return;
  }

  if ((SCAFFOLD as readonly string[]).includes(path) && !isAllowedSingleFile) {
    context.addIssue({ code: "custom", message: "Scaffold files are immutable." });
    return;
  }

  if (!ALLOWED_EXTENSIONS.some((extension) => path.endsWith(extension))) {
    context.addIssue({ code: "custom", message: "File extension is not supported." });
  }
});

export const RequirementSchema = z.object({
  id: z.string().trim().min(1),
  description: z.string().trim().min(1),
  acceptanceCriterion: z.string().trim().min(1),
}).strict();

const RoutePathSchema = z.string().trim().min(1).refine(
  (path) => {
    if (!path.startsWith("/") || path.includes("\\") || path.includes("?") || path.includes("#") || /\s/.test(path)) {
      return false;
    }
    const segments = path.split("/").slice(1);
    if (path.endsWith("/")) segments.pop();
    return segments.every((segment) => segment !== "" && segment !== "." && segment !== "..");
  },
  "Route paths must be absolute application paths beginning with /.",
);

export const RouteSchema = z.object({
  id: z.string().trim().min(1),
  path: RoutePathSchema,
  component: SafePath,
}).strict();

const PlanBaseSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().min(1).optional(),
  routes: z.array(RouteSchema),
  requirements: z.array(RequirementSchema),
  filePaths: z.array(SafePath).max(LIMITS.MAX_FILES_INITIAL),
  dependencies: AllowedDependencySchema,
}).strict();

export const PlanSchema = PlanBaseSchema.superRefine((plan, context) => {
  if (!plan.name && !plan.description) {
    context.addIssue({
      code: "custom",
      path: ["name"],
      message: "A plan must include a name or description.",
    });
  }

  const checkUnique = (values: string[], path: (string | number)[], label: string) => {
    const seen = new Set<string>();
    values.forEach((value, index) => {
      if (seen.has(value)) {
        context.addIssue({ code: "custom", path: [...path, index], message: `${label} must be unique.` });
      }
      seen.add(value);
    });
  };

  checkUnique(plan.filePaths, ["filePaths"], "File path");
  checkUnique(plan.requirements.map((requirement) => requirement.id), ["requirements"], "Requirement ID");
  checkUnique(plan.routes.map((route) => route.id), ["routes"], "Route ID");
  checkUnique(plan.routes.map((route) => route.path), ["routes"], "Route path");

  const plannedFiles = new Set(plan.filePaths);
  plan.routes.forEach((route, index) => {
    if (!plannedFiles.has(route.component)) {
      context.addIssue({
        code: "custom",
        path: ["routes", index, "component"],
        message: "Route component must reference a planned file.",
      });
    }
  });
});

export const FileEntrySchema = z.object({
  path: SafePath,
  content: z.string().min(1).superRefine((content, context) => {
    if (new TextEncoder().encode(content).byteLength > LIMITS.MAX_FILE_BYTES) {
      context.addIssue({ code: "custom", message: `File exceeds ${LIMITS.MAX_FILE_BYTES} bytes.` });
    }

    const lineBreaks = content.match(/\r\n|\r|\n/g)?.length ?? 0;
    const endsWithLineBreak = /(?:\r\n|\r|\n)$/.test(content);
    const lineCount = lineBreaks + (endsWithLineBreak ? 0 : 1);
    if (lineCount > LIMITS.MAX_FILE_LINES) {
      context.addIssue({ code: "custom", message: `File exceeds ${LIMITS.MAX_FILE_LINES} lines.` });
    }
  }),
}).strict();

/**
 * v1 describes the requested change and which entities it affects, but does not
 * define add/update/remove operations or how those operations alter a Plan.
 */
const PlanDeltaBaseSchema = z.object({
  requestedChange: z.string().trim().min(1),
  affectedRequirements: z.array(z.string().trim().min(1)),
  affectedRoutes: z.array(RoutePathSchema),
  affectedFiles: z.array(SafePath).max(LIMITS.MAX_FILES_DELTA),
}).strict();

export const PlanDeltaSchema = PlanDeltaBaseSchema.superRefine((delta, context) => {
  const checkUnique = (values: string[], field: string) => {
    const seen = new Set<string>();
    values.forEach((value, index) => {
      if (seen.has(value)) {
        context.addIssue({ code: "custom", path: [field, index], message: "Affected entities must be unique." });
      }
      seen.add(value);
    });
  };
  checkUnique(delta.affectedRequirements, "affectedRequirements");
  checkUnique(delta.affectedRoutes, "affectedRoutes");
  checkUnique(delta.affectedFiles, "affectedFiles");
});

export const GenerationSchema = z.object({
  plan: PlanSchema,
  files: z.array(FileEntrySchema).max(LIMITS.MAX_FILES_INITIAL),
}).strict().superRefine((generation, context) => {
  const paths = generation.files.map((file) => file.path);
  const uniquePaths = new Set(paths);
  if (uniquePaths.size !== paths.length) {
    context.addIssue({ code: "custom", path: ["files"], message: "Generated file paths must be unique." });
  }

  const plannedPaths = new Set(generation.plan.filePaths);
  for (const [index, path] of paths.entries()) {
    if (!plannedPaths.has(path)) {
      context.addIssue({
        code: "custom",
        path: ["files", index, "path"],
        message: "Generated file is not declared by the plan.",
      });
    }
  }
  for (const [index, path] of generation.plan.filePaths.entries()) {
    if (!uniquePaths.has(path)) {
      context.addIssue({
        code: "custom",
        path: ["plan", "filePaths", index],
        message: "Every planned file must have generated content.",
      });
    }
  }
});

export type Requirement = z.infer<typeof RequirementSchema>;
export type Route = z.infer<typeof RouteSchema>;
export type Plan = z.infer<typeof PlanSchema>;
export type PlanDelta = z.infer<typeof PlanDeltaSchema>;
export type FileEntry = z.infer<typeof FileEntrySchema>;
export type Generation = z.infer<typeof GenerationSchema>;
