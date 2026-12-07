import { createPartLabels } from '../Shared/PartLabels.js';
import { HEADLINE_PARTS } from './AlternatorConfig.js';

/** The alternator's part-name labels (see Shared/PartLabels.js). Its own: which parts are named while it is assembled. */
export const createLabels = (options) => createPartLabels({ ...options, classPrefix: 'alt', headline: HEADLINE_PARTS });
