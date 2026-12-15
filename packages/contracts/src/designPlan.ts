import { z } from 'zod';

export const designStepTypeSchema = z.enum([
  'generate_full_page', 'generate_layout', 'generate_styles',
  'generate_behavior', 'modify_component', 'repair',
]);
export const designOutputModeSchema = z.enum(['full_file', 'patch', 'report']);

const stepId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const path = z.string().min(1).max(512);

export const designPlanStepSchema = z.object({
  id: stepId,
  type: designStepTypeSchema,
  title: z.string().trim().min(1).max(120),
  objective: z.string().trim().min(1).max(1000),
  dependsOn: z.array(stepId).max(5),
  readPaths: z.array(path).max(100),
  writePaths: z.array(path).max(20),
  outputMode: designOutputModeSchema,
  acceptance: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
}).strict();

// Shape only. Execution capabilities, dependencies and authorization are checked server-side.
export const designPlanSchema = z.object({
  intent: z.enum(['create', 'redesign', 'modify', 'restore_from_image', 'fix']),
  complexity: z.enum(['simple', 'medium', 'complex']),
  scope: z.enum(['component', 'page', 'project']),
  strategy: z.enum(['single_step', 'multi_step']),
  summary: z.string().trim().min(1).max(500),
  steps: z.array(designPlanStepSchema).min(1).max(6),
}).strict();

export type DesignPlan = z.infer<typeof designPlanSchema>;
export type DesignPlanStep = z.infer<typeof designPlanStepSchema>;
export type DesignStepType = z.infer<typeof designStepTypeSchema>;
export type DesignOutputMode = z.infer<typeof designOutputModeSchema>;
