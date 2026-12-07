import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import { TEXT } from './MaintenanceChecklistConfig.js';

/**
 * The written stage: the lesson as a numbered list with the current step marked. Used when WebGL is not available, when the 3D stage
 * cannot be loaded, for the inspection tasks and in tests. It says the 3D view is missing only when `fallback` is true (3D was wanted
 * and could not be used). It keeps the stage contract (see StageContract.js); nothing on it is
 * dragged, so the practice buttons beside it do every action and onPracticeEvent never fires.
 */
export function createStage({ $host, frames, task, fallback = false }) {
  const $root = el('div', { class: 'mc-text-stage', 'data-stage-kind': 'text' });
  const $title = el('p', { class: 'mc-text-note' }, fallback ? TEXT.stageFallback : TEXT.stageText);
  const $list = el('ol', { class: 'mc-text-steps', 'aria-label': `${task.title}: written steps` });
  frames.forEach((frame, index) => {
    const $item = $('<li></li>').attr('data-frame', index);
    $item.append(el('strong', {}, frame.title));
    $list.append($item);
  });
  $root.append($title, $list);
  $host.empty().append($root);

  let callback = null;
  const show = (index) => {
    $list.children().each((position, node) => {
      const $node = $(node);
      $node.toggleClass('is-current', position === index).toggleClass('is-done', position < index);
      if (position === index) {
        $node.attr('aria-current', 'step');
      } else {
        $node.removeAttr('aria-current');
      }
    });
  };
  show(0);

  return {
    play() {
      $root.attr('data-playing', 'true');
    },
    pause() {
      $root.removeAttr('data-playing');
    },
    seek(index) {
      show(Math.min(frames.length - 1, Math.max(0, index)));
    },
    setPracticeEnabled(enabled) {
      $root.attr('data-practice', enabled ? 'true' : 'false');
    },
    onPracticeEvent(listener) {
      callback = listener;
      return () => {
        if (callback === listener) {
          callback = null;
        }
      };
    },
    destroy() {
      callback = null;
      $root.remove();
    },
  };
}

export default createStage;
