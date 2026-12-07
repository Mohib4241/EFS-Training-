import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { LESSON_SPEEDS, MODES, TEXT } from './MaintenanceChecklistConfig.js';
import { isLocked, isPracticed, practicedCount } from './MaintenanceChecklistState.js';

// The markup of the Maintenance Checklist screen and the functions that paint state into it. All text goes in with text(), never html().
const role = ($root, name) => $root.find(`[data-role="${name}"]`);

function lessonBar() {
  const $bar = el('div', { class: 'mc-lesson-bar', role: 'group', 'aria-label': 'Lesson controls' });
  const button = (name, label, extra = '') => el('button', { type: 'button', class: `button ${extra}`.trim(), 'data-lesson': name }, label);
  const $seek = el('input', { type: 'range', min: '0', max: '0', step: '1', value: '0', 'data-lesson': 'seek', 'aria-label': TEXT.seek });
  const $captions = el('input', { type: 'checkbox', 'data-lesson': 'captions', checked: true });
  const $speed = el('select', { 'data-lesson': 'speed', 'aria-label': TEXT.speed });
  LESSON_SPEEDS.forEach((value) => $speed.append(el('option', { value: String(value) }, `${value}×`)));
  $bar.append(
    button('toggle', TEXT.play, 'button-primary'),
    button('replay', TEXT.replay, 'button-ghost'),
    button('previous', `‹ ${TEXT.previous}`, 'button-ghost'),
    button('next', `${TEXT.next} ›`, 'button-ghost'),
    $seek,
    el('label', { class: 'mc-check' }).append($captions, el('span', {}, 'Captions')),
    el('label', { class: 'mc-check' }).append(el('span', {}, `${TEXT.speed} `), $speed),
    button('full', TEXT.fullScreen, 'button-ghost'),
    el('button', { type: 'button', class: 'button button-primary', 'data-lesson': 'try', hidden: true }, TEXT.tryIt),
  );
  return $bar;
}

/** Build the screen inside `$host` and return the root. */
export function buildLayout($host, plans) {
  const $root = el('div', { class: 'mc', 'data-mc': '' });
  const $tabs = el('nav', { class: 'mc-tabs', 'aria-label': TEXT.tasksLabel, 'data-role': 'tabs' });
  plans.forEach((plan) => $tabs.append(el('button', { type: 'button', class: 'mc-tab', 'data-task': plan.id }, plan.title)));
  const $top = el('div', { class: 'mc-top' }).append($tabs, el('p', { class: 'mc-progress', 'data-role': 'progress', role: 'status' }));
  const $modes = el('div', { class: 'mc-modes', role: 'group', 'aria-label': 'Lesson or practice' }).append(
    el('button', { type: 'button', class: 'button mc-mode', 'data-mode': MODES.LESSON }, TEXT.lessonMode),
    el('button', { type: 'button', class: 'button mc-mode', 'data-mode': MODES.PRACTICE }, TEXT.practiceMode),
    el('span', { class: 'mc-lock-hint', 'data-role': 'lock-hint' }),
  );
  const $lesson = el('div', { class: 'mc-lesson', 'data-role': 'lesson' }).append(
    lessonBar(),
    el('progress', { class: 'mc-meter', max: '1000', value: '0', 'data-role': 'meter', 'aria-label': 'Lesson progress' }),
    el('p', { class: 'mc-lesson-count', 'data-role': 'count' }),
    el('div', { class: 'mc-caption', 'data-role': 'caption', 'aria-live': 'off' }).append(el('strong', { 'data-role': 'caption-title' }), el('span', { 'data-role': 'caption-body' })),
    el('p', { class: 'mc-feedback', 'data-role': 'lesson-status', role: 'status', 'aria-live': 'polite' }),
  );
  const $task = el('section', { class: 'mc-task', 'aria-labelledby': 'mc-task-title' }).append(
    el('header', { class: 'mc-task-head' }).append(
      el('h2', { id: 'mc-task-title', 'data-role': 'title' }),
      el('p', { class: 'mc-summary', 'data-role': 'summary' }),
      el('p', { class: 'mc-cadence', 'data-role': 'cadence' }),
    ),
    $modes,
    el('div', { class: 'mc-stage', 'data-role': 'stage' }),
    $lesson,
    el('div', { class: 'mc-practice-host', 'data-role': 'practice', hidden: true }),
    el('p', { class: 'mc-all-done', 'data-role': 'all-done', hidden: true }, TEXT.allDone),
    el('details', { class: 'mc-limits' }).append(el('summary', {}, 'Limits and sources'), el('p', { 'data-role': 'limits' }), el('ul', { 'data-role': 'sources' })),
  );
  $root.append($top, $task, el('p', { class: 'mc-note' }, TEXT.note));
  $host.empty().append($root);
  return $root;
}

export function paintTabs($root, state) {
  $root.find('[data-task]').each((_index, node) => {
    const $tab = $(node);
    const id = $tab.attr('data-task');
    $tab.attr('aria-pressed', String(id === state.selected)).toggleClass('is-done', isPracticed(state, id));
    $tab.find('.mc-sr').remove();
    if (isPracticed(state, id)) {
      $tab.append(el('span', { class: 'mc-sr' }, ' (practised)'));
    }
  });
  role($root, 'progress').text(TEXT.progress(practicedCount(state), state.order.length));
}

export function paintHeader($root, plan) {
  role($root, 'title').text(plan.title);
  role($root, 'summary').text(plan.summary);
  role($root, 'cadence').text(plan.cadence ? `${plan.cadence.label} · ${plan.cadence.source}` : '').prop('hidden', !plan.cadence);
  role($root, 'limits').text(plan.limits);
  const $sources = role($root, 'sources').empty();
  plan.sources.forEach((source) => {
    const safe = typeof source.url === 'string' && source.url.startsWith('https://');
    $sources.append($('<li></li>').append(safe ? el('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, `${source.title} ↗`) : el('span', {}, source.title)));
  });
  $root.find('details.mc-limits').prop('hidden', !plan.limits && plan.sources.length === 0);
}

export function paintModes($root, state) {
  const locked = isLocked(state, state.selected);
  $root.find('[data-mode]').each((_index, node) => {
    const $button = $(node);
    const mode = $button.attr('data-mode');
    $button.attr('aria-pressed', String(mode === state.mode));
    if (mode === MODES.PRACTICE) {
      $button.attr('aria-disabled', String(locked)).toggleClass('is-locked', locked);
    }
  });
  role($root, 'lock-hint').text(locked ? TEXT.lockedHint : TEXT.unlockedHint);
  role($root, 'lesson').prop('hidden', state.mode !== MODES.LESSON);
  role($root, 'practice').prop('hidden', state.mode !== MODES.PRACTICE);
  role($root, 'all-done').prop('hidden', practicedCount(state) !== state.order.length);
  $root.attr('data-mode', state.mode);
}

/** Paint the lesson controls and the caption from the lesson player's state. */
export function paintLesson($root, player) {
  const { state, position } = player;
  const label = state.ended ? TEXT.replay : state.playing ? TEXT.pause : position.frame.start > 0 ? TEXT.resume : TEXT.play;
  role($root, 'lesson').find('[data-lesson="toggle"]').text(label);
  role($root, 'lesson').find('[data-lesson="seek"]').attr('max', String(position.count - 1)).val(String(position.index));
  role($root, 'lesson').find('[data-lesson="captions"]').prop('checked', state.captions);
  role($root, 'lesson').find('[data-lesson="speed"]').val(String(state.speed));
  role($root, 'lesson').find('[data-lesson="try"]').prop('hidden', !state.ended);
  role($root, 'meter').val(Math.round(position.progress * 1000));
  role($root, 'count').text(`${TEXT.stepOf(position.index + 1, position.count)}${state.watched ? ' · watched' : ''}`);
  const $caption = role($root, 'caption').attr('aria-live', state.playing ? 'off' : 'polite').prop('hidden', !state.captions);
  role($root, 'caption-title').text(`${position.frame.title}. `);
  role($root, 'caption-body').text(position.frame.body);
  $caption.attr('data-index', String(position.index));
}

export const setLessonStatus = ($root, text) => role($root, 'lesson-status').text(text ?? '');
