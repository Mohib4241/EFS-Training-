import { isId, isNonEmptyString, isPlainObject, missingFields } from '../Utils/Validation.js';

/**
 * The data shapes the frontend expects (the future DTOs of the ASP.NET Core MVC backend). Both the fixture source and the
 * API source go through these checks, so a fixture can never drift from what the backend must send.
 *
 * NavigationDto   { departments: [NavNode] }              NavNode { id, label, route?, machineId?, tag?, children?: [NavNode] }
 * MachineSummary  { id, department, name, short, brand, category, route, maintenanceRoute }
 * MachineDto      MachineSummary + { intro, principle, parts: [Part], faults: [Fault], sources: [{title,url}], ...machine-specific fields }
 * Part            { id, name, group, body, ... }
 * Fault           { id, label, parts: [partId], cause, check }
 * MaintenanceDto  { machineId, tasks: [Task] }            Task { id, title, summary, kind: 'lesson' | 'inspection', ... }
 * GuideDto        { machineId, languages: [string], frames: { guide|page|machine: { <language>: [Frame] } } }
 */
export class ContractError extends Error {
  constructor(contract, problems) {
    super(`${contract}: ${problems.join('; ')}`);
    this.name = 'ContractError';
    this.contract = contract;
    this.problems = problems;
  }
}

function check(contract, problems) {
  if (problems.length > 0) {
    throw new ContractError(contract, problems);
  }
}

function checkNode(node, path, problems) {
  if (!isPlainObject(node) || !isNonEmptyString(node.label)) {
    problems.push(`${path} needs a label`);
    return;
  }
  if (node.tag !== undefined && !isNonEmptyString(node.tag)) {
    problems.push(`${path} has a tag that is not text`);
  }
  (node.children ?? []).forEach((child, index) => checkNode(child, `${path}.children[${index}]`, problems));
}

export function assertNavigation(dto) {
  const problems = missingFields(dto, ['departments']);
  if (problems.length === 0) {
    if (!Array.isArray(dto.departments) || dto.departments.length === 0) {
      problems.push('departments must be a non-empty list');
    } else {
      dto.departments.forEach((department, index) => checkNode(department, `departments[${index}]`, problems));
    }
  }
  check('NavigationDto', problems);
  return dto;
}

export function assertMachineList(dto) {
  const problems = missingFields(dto, ['machines']);
  if (problems.length === 0 && (!Array.isArray(dto.machines) || dto.machines.length === 0)) {
    problems.push('machines must be a non-empty list');
  }
  if (problems.length === 0) {
    dto.machines.forEach((machine, index) => {
      problems.push(...missingFields(machine, ['id', 'department', 'name', 'short', 'route', 'maintenanceRoute']).map((p) => `machines[${index}] ${p}`));
      if (!isId(machine.id)) {
        problems.push(`machines[${index}] has a bad id`);
      }
    });
  }
  check('MachineListDto', problems);
  return dto;
}

export function assertMachine(dto) {
  const problems = missingFields(dto, ['id', 'department', 'name', 'intro', 'parts', 'faults', 'sources']);
  if (problems.length === 0) {
    ['parts', 'faults', 'sources'].forEach((field) => {
      if (!Array.isArray(dto[field])) {
        problems.push(`${field} must be a list`);
      }
    });
    if (!isId(dto.id)) {
      problems.push('bad id');
    }
    if (Array.isArray(dto.parts)) {
      const ids = new Set();
      dto.parts.forEach((part, index) => {
        problems.push(...missingFields(part, ['id', 'name', 'body']).map((p) => `parts[${index}] ${p}`));
        if (ids.has(part.id)) {
          problems.push(`duplicate part id "${part.id}"`);
        }
        ids.add(part.id);
      });
      (dto.faults ?? []).forEach((fault, index) => {
        problems.push(...missingFields(fault, ['id', 'label', 'parts', 'cause', 'check']).map((p) => `faults[${index}] ${p}`));
        (fault.parts ?? []).forEach((partId) => {
          if (!ids.has(partId)) {
            problems.push(`faults[${index}] names an unknown part "${partId}"`);
          }
        });
      });
    }
  }
  check('MachineDto', problems);
  return dto;
}

export function assertMaintenance(dto) {
  const problems = missingFields(dto, ['machineId', 'tasks']);
  if (problems.length === 0) {
    if (!Array.isArray(dto.tasks) || dto.tasks.length === 0) {
      problems.push('tasks must be a non-empty list');
    } else {
      dto.tasks.forEach((task, index) => {
        problems.push(...missingFields(task, ['id', 'title', 'summary', 'kind']).map((p) => `tasks[${index}] ${p}`));
      });
    }
  }
  check('MaintenanceDto', problems);
  return dto;
}

/** The recorded-voice index: an object of clip key -> address. */
export function assertAudioIndex(dto) {
  const problems = [];
  if (dto === null || typeof dto !== 'object' || Array.isArray(dto)) {
    problems.push('must be an object of clip key -> address');
  } else {
    Object.entries(dto).forEach(([key, address]) => {
      if (typeof address !== 'string' || address.length === 0) {
        problems.push(`${key} must be an address`);
      }
    });
  }
  check('AudioIndexDto', problems);
  return dto;
}

export function assertGuide(dto) {
  const problems = missingFields(dto, ['machineId', 'languages', 'frames']);
  if (problems.length === 0) {
    ['guide', 'page', 'machine'].forEach((kind) => {
      dto.languages.forEach((language) => {
        if (!Array.isArray(dto.frames[kind]?.[language])) {
          problems.push(`frames.${kind}.${language} must be a list`);
        }
      });
    });
  }
  check('GuideDto', problems);
  return dto;
}
