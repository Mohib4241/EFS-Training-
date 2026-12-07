import { createPractice } from './PracticeCore.js';
import { createPlanBuilder } from './PlanBuilder.js';
import { createLocalControllerFor } from './LocalController.js';
import { hardRuleById } from './Tasks/HardRules.js';

// The practice and plan functions for the observation tasks only. The machine pages use this through InspectionPanel, so they do not
// download the vacuum bag, filter and terminal rules.
export const { initialPractice, reducePractice, practiceSteps, practiceInstruction, practiceActions } = createPractice(hardRuleById);
export const { buildPlan } = createPlanBuilder(hardRuleById);
export const createLocalController = createLocalControllerFor({ initialPractice, reducePractice });
