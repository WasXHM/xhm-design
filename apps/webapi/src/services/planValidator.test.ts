import { describe, expect, it } from 'vitest';
import type { DesignPlan, DesignPlanStep } from '@xhm-design/contracts';
import { validateDesignPlan, type PlanValidationContext } from './planValidator.js';

function step(overrides: Partial<DesignPlanStep> = {}): DesignPlanStep {
  return {
    id: 's1', type: 'generate_layout', title: '建立页面', objective: '创建可预览页面',
    dependsOn: [], readPaths: [], writePaths: ['index.html'], outputMode: 'full_file',
    acceptance: ['页面可加载'], ...overrides,
  };
}

function plan(steps = [step()]): DesignPlan {
  return {
    intent: 'create', complexity: 'simple', scope: 'page',
    strategy: steps.length === 1 ? 'single_step' : 'multi_step', summary: '创建页面', steps,
  };
}

function context(overrides: Partial<PlanValidationContext> = {}): PlanValidationContext {
  return {
    existingPaths: new Set(), readablePaths: new Set(['index.html', 'styles.css']),
    writablePaths: new Set(['index.html', 'styles.css']),
    capabilities: [
      { type: 'generate_layout', outputModes: ['full_file'] },
      { type: 'generate_styles', outputModes: ['patch'] },
      { type: 'repair', outputModes: ['report'] },
    ], ...overrides,
  };
}

function rejected(value: unknown, overrides: Partial<PlanValidationContext> = {}) {
  expect(() => validateDesignPlan(value, context(overrides))).toThrow(expect.objectContaining({ code: 'PLAN_REJECTED' }));
}

describe('Phase3 plan validation', () => {
  it('accepts a single step and a sequential plan reading the previous result', () => {
    const value = plan([step(), step({ id: 's2', type: 'generate_styles', dependsOn: ['s1'],
      readPaths: ['index.html'], writePaths: ['index.html', 'styles.css'], outputMode: 'patch' })]);
    expect(validateDesignPlan(plan(), context())).toEqual(plan());
    expect(validateDesignPlan(value, context())).toEqual(value);
  });

  it.each([
    null,
    { ...plan(), steps: [] },
    { ...plan(), steps: Array.from({ length: 7 }, (_, index) => step({ id: `s${index}` })) },
    { ...plan(), intent: 'execute_shell' },
    { ...plan(), command: 'echo unexpected' },
    plan([step({ acceptance: [] })]),
    plan([step({ objective: '  ' })]),
    plan([step({ type: 'unknown' as DesignPlanStep['type'] })]),
  ])('rejects malformed or unsupported plan shapes %#', value => rejected(value));

  it('rejects duplicate IDs and unknown, forward, self or repeated dependencies', () => {
    rejected(plan([step(), step()]));
    for (const dependsOn of [['missing'], ['s2'], ['s1']]) rejected(plan([step({ dependsOn })]));
    rejected(plan([step(), step({ id: 's2', dependsOn: ['s1', 's1'] })]));
  });

  it('rejects inconsistent single/multi-step strategies', () => {
    rejected({ ...plan(), strategy: 'multi_step' });
    rejected({ ...plan([step(), step({ id: 's2' })]), strategy: 'single_step' });
  });

  it('requires an explicitly enabled type and output mode pair', () => {
    rejected(plan(), { capabilities: [] });
    rejected(plan([step({ outputMode: 'patch' })]));
    rejected(plan([step({ type: 'generate_behavior' })]));
  });

  it.each(['/index.html', '../index.html', 'a/../index.html', 'a\\index.html',
    '.git/config.json', '%2e%2e/index.html', 'index.html\u0000', 'image.png'])('rejects unsafe/non-text writes: %s', path => {
    rejected(plan([step({ writePaths: [path] })]), { writablePaths: new Set([path]) });
  });

  it('does not use the model scope as permission to access other files', () => {
    rejected({ ...plan([step({ writePaths: ['private.html'] })]), scope: 'project' });
    rejected(plan([step({ readPaths: ['private.html'] })]), { existingPaths: new Set(['private.html']) });
  });

  it('requires read files to exist before the step, even when authorized', () => {
    rejected(plan([step({ readPaths: ['index.html'] })]));
    expect(validateDesignPlan(plan([step({ readPaths: ['index.html'] })]), context({
      existingPaths: new Set(['index.html']),
    })).steps[0].readPaths).toEqual(['index.html']);
  });

  it('rejects duplicate paths including Unicode normalization collisions', () => {
    rejected(plan([step({ writePaths: ['index.html', 'index.html'] })]));
    rejected(plan([step({ readPaths: ['index.html', 'index.html'] })]));
    rejected(plan([step({ writePaths: ['é.html', 'e\u0301.html'] })]), { writablePaths: new Set(['é.html']) });
  });

  it('requires writes for generation and forbids writes for reports', () => {
    rejected(plan([step({ writePaths: [] })]));
    rejected(plan([step({ type: 'repair', outputMode: 'report' })]));
    const report = plan([step({ type: 'repair', outputMode: 'report', writePaths: [] })]);
    expect(validateDesignPlan(report, context())).toEqual(report);
  });

  it('does not mutate input paths or expand server authorization', () => {
    const value = plan([step({ writePaths: ['e\u0301.html'] })]);
    const policy = context({ writablePaths: new Set(['é.html']) });
    expect(validateDesignPlan(value, policy).steps[0].writePaths).toEqual(['é.html']);
    expect(value.steps[0].writePaths).toEqual(['e\u0301.html']);
    expect(policy.existingPaths.size).toBe(0);
  });
});
