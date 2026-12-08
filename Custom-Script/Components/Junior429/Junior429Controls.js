import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { TEXT } from './Junior429Config.js';
import { statusText } from './Junior429State.js';

/** [action, label, tip, extra attributes] for each button group. Every one is a real button with a name. */
const PICKUP = [['pickup', 'Wet pickup', 'Wide squeegee, float guard and tank', { 'data-value': 'wet' }], ['pickup', 'Dry pickup', 'Combination tool, dry filter and bag', { 'data-value': 'dry' }]];
const FLOOR = [['floor', 'Hard floor', 'Bristles extended', { 'data-value': 'hard' }], ['floor', 'Soft floor', 'Bristles retracted', { 'data-value': 'soft' }]];
const CAMERA = [
  ['zoom-in', 'Zoom in', 'Move the camera closer'], ['zoom-out', 'Zoom out', 'Move the camera back'],
  ['rotate-left', 'Turn left', 'Turn the machine to the left'], ['rotate-right', 'Turn right', 'Turn the machine to the right'],
  ['camera-reset', 'Reset camera', 'Back to the starting view'], ['floor-view', 'Floor view', 'Look at the floor tool and the markers'],
];
const TOGGLES = [
  ['labels', 'Part names', 'Write the name of each part on the model'], ['airflow', 'Show airflow', 'Show the path the air takes'],
  ['cutaway', TEXT.cutawayOn, 'Turn the shell see-through'], ['orbit', 'Auto turn', 'Turn the model slowly'],
];

const button = ([act, label, tip, extra = {}], className = 'button button-ghost') => el('button', {
  type: 'button', class: className, 'data-act': act, 'data-tip': tip, ...extra,
}, label);

function section(title, name, open = false) {
  const $details = el('details', { class: 'j429-section', 'data-section': name });
  $details.prop('open', open);
  $details.append(el('summary', {}, title));
  const $body = el('div', { class: 'j429-section-body' });
  $details.append($body);
  return { $details, $body };
}

/**
 * The page's own controls. The working steps (plug, switch on) open inside the "Start the machine" tile; the setup and the rest
 * (wet or dry setup, floor setting, practice, Reset everything, facts and sources) open inside "Settings & facts". The view controls
 * (camera, part names, airflow, see-through) and the slots for the parts list and the fault finder are folded sections in Parts & controls.
 * Without the two tile hosts the same controls fold into an "Operate" section there instead.
 * buildControls({ $host, lifecycle, onAct(action, value), $start?, $settings? }) returns { $root, slots: {parts, faults}, paint(state), sections }
 */
export function buildControls({
  $host, lifecycle, onAct, $start = null, $settings = null,
}) {
  const $root = el('div', { class: 'j429-controls' });
  const operate = section('Operate', 'operate', true);
  const group = (label, items) => {
    const $group = el('div', { class: 'j429-group', role: 'group', 'aria-label': label });
    items.forEach((item) => $group.append(button(item, 'button button-ghost j429-choice')));
    return $group;
  };
  const $mode = group('Pickup setup', PICKUP);
  const $config = el('p', { class: 'j429-note', 'data-role': 'config' });
  const $plug = button(['plug', 'Connect plug', 'Connect first. Switch on second.']);
  const $power = button(['power', 'Switch on', 'Needs the machine assembled and plugged in'], 'button button-primary');
  const $badge = el('span', { class: 'j429-badge', 'data-role': 'status' });
  const $row = el('div', { class: 'j429-row' });
  $row.append($plug, $power, $badge);
  const $floor = group('Floor setting', FLOOR);
  $floor.attr('data-role', 'floor');
  const $practice = el('div', { class: 'j429-row' });
  $practice.append(button(['stroke', 'Move floor tool', 'Sweep the tool over the markers'], 'button button-ghost'), button(['pass', 'One pass', 'One practice pass over the markers']), button(['markers', 'Reset markers', 'Put the markers back']));
  const $progress = el('p', { class: 'j429-progress', 'data-role': 'progress' });
  const $instruction = el('p', { class: 'j429-note', 'data-role': 'instruction' });
  const $more = el('div', { class: 'j429-row' });
  $more.append(button(['reset', 'Reset everything', 'R: assembled, switched off, unplugged, camera reset']), button(['facts', 'Facts and sources', 'Supplier values and where they come from']));
  const tiled = Boolean($start && $settings);
  if (tiled) {
    const $steps = el('div', { class: 'j429-steps' });
    $steps.append($row, $instruction);
    const $setup = el('div', { class: 'j429-settings' });
    $setup.append($mode, $config, $floor, $practice, $progress, $more);
    $start.append($steps);
    $settings.append($setup);
    lifecycle.add(() => {
      $steps.remove();
      $setup.remove();
    });
  } else {
    operate.$body.append($mode, $config, $row, $floor, $practice, $progress, $instruction, $more);
  }

  const view = section('View', 'view');
  const $camera = el('div', { class: 'j429-group', role: 'group', 'aria-label': 'Camera' });
  CAMERA.forEach((item) => $camera.append(button(item)));
  const $toggles = el('div', { class: 'j429-group', role: 'group', 'aria-label': 'View options' });
  TOGGLES.forEach((item) => $toggles.append(button(item, 'button button-ghost j429-toggle')));
  view.$body.append($camera, $toggles);

  const parts = section('Parts', 'parts', true);
  const faults = section('Fault finder', 'faults');
  $root.append(...(tiled ? [] : [operate.$details]), view.$details, parts.$details, faults.$details);
  $host.append($root);
  [$root, ...(tiled ? [$start, $settings] : [])].forEach(($scope) => lifecycle.on($scope, 'click', '[data-act]', (event) => {
    const $target = $(event.currentTarget);
    onAct($target.attr('data-act'), $target.attr('data-value') ?? null);
  }));
  lifecycle.add(() => $root.remove());

  const pressed = ($scope, test) => $scope.find('[data-value]').each((_i, node) => {
    $(node).attr('aria-pressed', String(test($(node).attr('data-value'))));
  });
  const toggle = (name, on, text) => {
    const $item = $toggles.find(`[data-act="${name}"]`);
    $item.attr('aria-pressed', String(on));
    if (text) {
      $item.text(text);
    }
  };

  function paint(state) {
    const wet = state.pickupMode === 'wet';
    pressed($mode, (value) => value === state.pickupMode);
    pressed($floor, (value) => value === state.floorMode);
    $floor.prop('hidden', wet);
    $config.text(wet ? TEXT.configWet : TEXT.configDry);
    $plug.text(state.connected ? 'Disconnect plug' : 'Connect plug').attr('aria-pressed', String(state.connected));
    $power.text(state.running ? 'Switch off' : 'Switch on').attr('aria-pressed', String(state.running));
    $badge.text(statusText(state)).toggleClass('is-running', state.running);
    $practice.find('[data-act="stroke"]').text(state.stroke ? 'Pause floor tool' : 'Move floor tool').attr('aria-pressed', String(state.stroke));
    $progress.text(`${state.picked} / ${state.total} ${wet ? 'liquid' : 'dust'} markers picked up`).toggleClass('is-complete', state.picked === state.total);
    const fault = state.fault !== null && state.fault !== 'clear';
    $instruction.text(fault ? TEXT.instructionFault : wet ? TEXT.instructionWet : TEXT.instruction);
    toggle('labels', state.labels);
    toggle('airflow', state.airflow);
    toggle('cutaway', state.cutaway, state.cutaway ? TEXT.cutawayOff : TEXT.cutawayOn);
    toggle('orbit', state.autoOrbit);
  }

  return {
    $root, slots: { parts: parts.$body, faults: faults.$body }, paint, sections: { operate: tiled ? null : operate.$details, view: view.$details, parts: parts.$details, faults: faults.$details },
  };
}
