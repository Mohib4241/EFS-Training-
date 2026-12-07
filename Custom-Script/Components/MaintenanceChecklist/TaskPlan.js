import { createPlanBuilder } from './PlanBuilder.js';
import { ruleById } from './Tasks/index.js';

// The plan of a task over every practice rule (see PlanBuilder.js for the plan shape).
export { TaskPlanError, defaultRuleId } from './PlanBuilder.js';
export const { buildPlan, buildPlans } = createPlanBuilder(ruleById);
