import { createLocalControllerFor } from './LocalController.js';
import { initialPractice, reducePractice } from './PracticeState.js';

/** The private controller of an embedded panel over every practice rule (see LocalController.js). */
export const createLocalController = createLocalControllerFor({ initialPractice, reducePractice });
