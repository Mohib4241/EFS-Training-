import { isFiniteNumber, isId, isNonEmptyString, isPlainObject } from '../../Utils/Validation.js';
import { DEFAULT_FRAME_MS, MIN_HAND_FRAME_MS, RULES, SCRUBBER_MACHINE_ID, TASK_KINDS } from './MaintenanceChecklistConfig.js';
import { isRejected } from './Tasks/Common.js';

/**
 * Turns one task of the maintenance data into the plan the screen, the lesson player, the practice rules and the 3D stage all use.
 * The plan has the ordered lesson frames (each with the practice state before and after it, found by running the real rules over the
 * authored actions, so the lesson and the practice can never disagree), the step list, the answer cards and the wording.
 *
 * Plan: { id, kind, ruleId, title, summary, cadence, limits, sources, scenario, areas, steps: [{id, label}], frames: [Frame],
 *         instructions: {<phase>: {title, body}}, choices: {<phase>: [{id, label, hint, action}]}, checks?, isolate?, report? }
 * Frame: { index, id, title, body, durationMs, action, from, to, start, end, step, part? }
 */
export class TaskPlanError extends Error {
  constructor(taskId, problem) {
    super(`Maintenance task "${taskId}": ${problem}`);
    this.name = 'TaskPlanError';
  }
}

export function defaultRuleId(task, machineId) {
  if (task.kind === TASK_KINDS.INSPECTION) {
    return machineId === SCRUBBER_MACHINE_ID ? RULES.SCRUBBER : RULES.HARD;
  }
  return task.id;
}

const fail = (task, problem) => {
  throw new TaskPlanError(task?.id ?? '?', problem);
};

function requireText(task, object, fields, where) {
  fields.forEach((field) => {
    if (!isNonEmptyString(object?.[field])) {
      fail(task, `${where} needs "${field}"`);
    }
  });
}

function baseOf(task, ruleId) {
  return {
    id: task.id,
    kind: task.kind,
    ruleId,
    title: task.title,
    summary: task.summary,
    cadence: task.cadence ?? null,
    limits: task.limits ?? '',
    sources: task.sources ?? [],
    scenario: task.scenario ?? null,
    areas: task.areas ?? null,
    choices: task.choices ?? {},
    instructions: task.instructions ?? {},
    steps: [],
    frames: [],
  };
}

/** Run the rule over the authored actions. Every action must be accepted, and the last one must finish the task. */
function replay(plan, rule, drafts, minMs = 0) {
  let state = rule.initial(plan);
  let start = 0;
  const frames = drafts.map((draft, index) => {
    const next = rule.reduce(state, draft.action, plan);
    if (isRejected(next)) {
      fail(plan, `frame "${draft.id}" is not allowed by its rule: ${next.reason}`);
    }
    const authored = isFiniteNumber(draft.durationMs) && draft.durationMs > 0 ? draft.durationMs : DEFAULT_FRAME_MS;
    const durationMs = Math.max(authored, minMs);
    const frame = { ...draft, index, durationMs, from: state, to: next, start, end: start + durationMs };
    state = next;
    start += durationMs;
    return frame;
  });
  if (!state.complete) {
    fail(plan, 'the lesson frames do not finish the task');
  }
  return frames;
}

function buildLessonPlan(task, ruleId, rule) {
  const plan = baseOf(task, ruleId);
  if (!Array.isArray(task.steps) || task.steps.length === 0 || !Array.isArray(task.frames) || task.frames.length === 0) {
    fail(task, 'a lesson task needs "steps" and "frames"');
  }
  task.steps.forEach((step) => requireText(task, step, ['id', 'label'], 'a step'));
  task.frames.forEach((frame) => {
    requireText(task, frame, ['id', 'title', 'body'], 'a frame');
    if (!isPlainObject(frame.action) || !isNonEmptyString(frame.action.type)) {
      fail(task, `frame "${frame.id}" needs an action`);
    }
  });
  const stepIds = task.steps.map((step) => step.id);
  if (rule.phases && JSON.stringify(stepIds) !== JSON.stringify(rule.phases)) {
    fail(task, `steps must be ${rule.phases.join(', ')}`);
  }
  [...stepIds, 'done'].forEach((id) => {
    if (!isNonEmptyString(task.instructions?.[id]?.title) || !isNonEmptyString(task.instructions?.[id]?.body)) {
      fail(task, `instructions needs a title and body for "${id}"`);
    }
  });
  plan.steps = task.steps.map(({ id, label }) => ({ id, label }));
  plan.frames = replay(plan, rule, task.frames.map(({ id, title, body, durationMs, action }) => ({ id, title, body, durationMs, action })), MIN_HAND_FRAME_MS);
  plan.frames = plan.frames.map((frame) => ({ ...frame, step: stepIds.indexOf(frame.from.phase) }));
  stepIds.forEach((id, index) => {
    if (!plan.frames.some((frame) => frame.step === index)) {
      fail(task, `step "${id}" has no lesson frame`);
    }
  });
  return plan;
}

function buildInspectionPlan(task, ruleId, rule) {
  const plan = baseOf(task, ruleId);
  if (!Array.isArray(task.checks) || task.checks.length === 0) {
    fail(task, 'an inspection task needs "checks"');
  }
  task.checks.forEach((check) => requireText(task, check, ['part', 'title', 'body'], 'a check'));
  requireText(task, task.isolate, ['title', 'body', 'buttonLabel', 'note'], '"isolate"');
  const concern = task.checks.at(-1);
  const body = task.report?.body ?? concern.finding;
  if (!isNonEmptyString(body)) {
    fail(task, 'the last check needs a "finding" (the concern to report)');
  }
  requireText(task, task.report, ['title', 'doneTitle', 'doneBody'], '"report"');
  if (!Array.isArray(task.report.options) || !task.report.options.some((option) => option.action?.choice === 'report')) {
    fail(task, '"report.options" needs the report choice');
  }
  plan.checks = task.checks.map(({ part, title, body: text, finding }) => ({ part, title, body: text, ...(finding ? { finding } : {}) }));
  plan.isolate = { ...task.isolate };
  plan.report = { ...task.report, body };
  plan.steps = [
    { id: 'isolate', label: task.isolate.title },
    ...plan.checks.map((check) => ({ id: `check-${check.part}`, label: check.title })),
    { id: 'report', label: task.report.title },
  ];
  const drafts = [
    { id: 'isolate', title: task.isolate.title, body: task.isolate.body, action: { type: 'isolate' }, part: 'overview' },
    ...plan.checks.map((check) => ({ id: `check-${check.part}`, title: check.title, body: check.body, action: { type: 'check', id: check.part }, part: check.part })),
    { id: 'report', title: task.report.title, body, action: { type: 'report', choice: 'report' }, part: concern.part },
  ];
  // the practice rule is asked for the last frame's finishing action only after all earlier actions, exactly like a learner
  plan.frames = replay(plan, rule, drafts).map((frame) => ({ ...frame, step: frame.index }));
  return plan;
}

/** The plan builder over one set of practice rules: buildPlan(task, { machineId }) and buildPlans(maintenance). */
export function createPlanBuilder(ruleById) {
  /** @throws {TaskPlanError} when the task data and its rule do not agree */
  function buildPlan(task, { machineId } = {}) {
    if (!isPlainObject(task) || !isId(task.id) || !Object.values(TASK_KINDS).includes(task.kind)) {
      throw new TaskPlanError(task?.id ?? '?', 'needs an id and a kind (lesson or inspection)');
    }
    const ruleId = task.rule ?? defaultRuleId(task, machineId);
    const rule = ruleById(ruleId);
    if (!rule) {
      throw new TaskPlanError(task.id, `no practice rule named "${ruleId}"`);
    }
    return task.kind === TASK_KINDS.INSPECTION ? buildInspectionPlan(task, ruleId, rule) : buildLessonPlan(task, ruleId, rule);
  }

  const buildPlans = (maintenance) => maintenance.tasks.map((task) => buildPlan(task, { machineId: maintenance.machineId }));
  return { buildPlan, buildPlans };
}
