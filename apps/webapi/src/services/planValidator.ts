import {
  designPlanSchema,
  type DesignOutputMode,
  type DesignPlan,
  type DesignStepType,
} from '@xhm-design/contracts';
import { AppError } from '../errors/AppError.js';
import { assertTextPath, normalizeProjectPath } from '../storage/pathGuard.js';

export type PlanValidationContext = {
  // These sets come from the server's scope policy, never from the model's plan.
  existingPaths: ReadonlySet<string>;
  readablePaths: ReadonlySet<string>;
  writablePaths: ReadonlySet<string>;
  capabilities: ReadonlyArray<{ type: DesignStepType; outputModes: readonly DesignOutputMode[] }>;
};

function reject(message: string): never {
  throw new AppError(422, 'PLAN_REJECTED', message);
}

function validatePaths(paths: string[], allowed: ReadonlySet<string>, writable: boolean): string[] {
  const normalized = paths.map(input => {
    let path: string;
    try {
      path = normalizeProjectPath(input);
      if (writable) assertTextPath(path);
    } catch {
      return reject('计划包含不安全或不支持的文件路径。');
    }
    if (!allowed.has(path)) reject('计划超出服务端授权的文件范围。');
    return path;
  });
  if (new Set(normalized).size !== normalized.length) reject('计划包含重复文件路径。');
  return normalized;
}

export function validateDesignPlan(candidate: unknown, context: PlanValidationContext): DesignPlan {
  const parsed = designPlanSchema.safeParse(candidate);
  if (!parsed.success) reject('模型返回的计划不符合协议。');
  const plan = parsed.data;
  if ((plan.strategy === 'single_step') !== (plan.steps.length === 1)) {
    reject('计划策略与步骤数量不一致。');
  }

  const seen = new Set<string>();
  const available = new Set(context.existingPaths);
  for (const step of plan.steps) {
    if (seen.has(step.id)) reject('计划步骤 ID 必须唯一。');
    if (new Set(step.dependsOn).size !== step.dependsOn.length
      || step.dependsOn.some(id => !seen.has(id))) {
      reject('步骤依赖必须唯一且仅指向更早的步骤。');
    }
    if (!context.capabilities.some(capability => capability.type === step.type
      && capability.outputModes.includes(step.outputMode))) {
      reject('计划使用了尚未启用的步骤或输出模式。');
    }
    step.readPaths = validatePaths(step.readPaths, context.readablePaths, false);
    step.writePaths = validatePaths(step.writePaths, context.writablePaths, true);
    if (step.readPaths.some(path => !available.has(path))) {
      reject('计划读取了基线和前序步骤均未提供的文件。');
    }
    if (step.outputMode === 'report' ? step.writePaths.length !== 0 : step.writePaths.length === 0) {
      reject('文件生成步骤必须指定写入路径，报告步骤不得写入文件。');
    }
    for (const path of step.writePaths) available.add(path);
    seen.add(step.id);
  }
  return plan;
}
