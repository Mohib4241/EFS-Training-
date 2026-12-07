import { $ } from '../../Utils/jq.js';
import { el } from '../../Utils/DOMUtils.js';
import Modal from '../Shared/Modal.js';
import Guide from '../Shared/Guide.js';
import { MESSAGES, SOURCE_NOTE } from './Junior429Config.js';

/**
 * The Machine Guide, Page Guide and Guide wiring, and the facts dialog. Each function takes the page (the Junior429 component) so the
 * component file stays about its own state. A guide step does what its words say once they have been spoken.
 */

export async function mountGuide(page) {
  const frameAction = (frame, phase) => (phase === 'spoken' ? page.guideStep(frame.id) : undefined);
  const guide = new Guide({
    machine: page.machine,
    ctx: page.ctx,
    $host: page.shell.$guide,
    guide: page.options.guide ?? null,
    audioIndex: page.options.audioIndex ?? null,
    narrator: page.options.narrator ?? {},
    targets: {
      canvas: page.shell.$stage,
      inside: page.$inside,
      startup: page.shell.$startButton,
      maintenance: () => document.querySelector('[data-maintenance-link]') ?? page.shell.$partsButton,
    },
    onFrame: frameAction,
    onTourStart: (kind) => page.guideStart(kind),
    onTourEnd: (info) => page.guideEnd(info),
  });
  try {
    await guide.mount();
  } catch (error) {
    console.warn('Guide unavailable:', error.message);
    guide.destroy();
    return;
  }
  if (page.lifecycle.destroyed) {
    guide.destroy();
    return;
  }
  page.guide = guide;
  page.lifecycle.add(() => guide.destroy());
}

export function guideStart(page, kind) {
  page.snapshot = page.state;
  page.isolateAll();
  page.send({ type: 'guide/start', kind });
  page.stage?.cameraAction('reset');
}

export function guideEnd(page, { interacted }) {
  page.send({ type: 'guide/end' });
  if (!interacted && page.snapshot) {
    const before = page.snapshot;
    page.isolateAll();
    page.send({ type: 'opening/set', value: before.opening });
    page.send({ type: 'select', part: before.selected });
    page.stage?.cameraAction('reset');
    page.send({ type: 'message/set', text: MESSAGES.ready });
  }
  page.snapshot = null;
}

export function isolateAll(page) {
  page.stopAll();
  page.send({ type: 'opening/set', value: 0 });
  page.send({ type: 'select', part: null });
  page.send({ type: 'cutaway/set', on: false });
  page.send({ type: 'airflow/set', on: false });
}

/** What each guide step does once its words have been said. */
export function guideStep(page, id) {
  if (id === 'inside') {
    page.send({ type: 'opening/set', value: 100 });
  } else if (id === 'point') {
    page.send({ type: 'select', part: 'cover' });
  } else if (id === 'outside') {
    page.send({ type: 'select', part: null });
    page.send({ type: 'opening/set', value: 0 });
  } else if (id === 'connect') {
    page.assemble();
    if (!page.state.connected) {
      page.send({ type: 'plug/toggle' });
    }
  } else if (id === 'run') {
    page.start(true);
  } else if (id === 'see') {
    page.start(true);
    page.send({ type: 'cutaway/set', on: false });
  } else if (id === 'isolate') {
    page.stopAll();
  }
}

export function openFacts(page) {
  const $body = el('div', { class: 'j429-facts' });
  const $list = el('dl', { class: 'j429-specs' });
  (page.machine.specs ?? []).forEach(([name, value, source]) => {
    $list.append(el('dt', {}, name), el('dd', {}, `${value} (${source})`));
  });
  $body.append($list, el('p', {}, page.machine.scope ?? ''), el('p', { class: 'j429-note' }, SOURCE_NOTE));
  const $sources = el('ul', { class: 'j429-sources' });
  page.machine.sources.forEach((source) => {
    const $item = el('li');
    $item.append($('<a target="_blank" rel="noopener noreferrer"></a>').attr('href', source.url).text(source.title));
    $sources.append($item);
  });
  $body.append($sources);
  return Modal.open({ title: `${page.machine.name} facts and sources`, body: $body, lifecycle: page.lifecycle, actions: [{ label: 'Close', primary: true }] });
}

