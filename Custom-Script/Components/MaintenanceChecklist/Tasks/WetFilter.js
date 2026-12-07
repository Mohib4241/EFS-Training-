import { createFilterRule } from './FilterWash.js';

// The caged filter of the wet and dry machine follows the same wash order as the textile filter; it has its own rule object, so the
// task and its progress are named for it. Its wording (steps, captions, the filter shape) comes from the maintenance data.
export default createFilterRule('wet-filter');
