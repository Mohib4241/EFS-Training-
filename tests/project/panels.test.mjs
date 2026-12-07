import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDom, MACHINE_DATA } from './helpers/dom.mjs';
import Lifecycle from '../../Custom-Script/Components/Shared/Lifecycle.js';
import ExperimentPanel, { validateInput } from '../../Custom-Script/Components/Shared/ExperimentPanel.js';
import ExperimentChart, { niceTicks } from '../../Custom-Script/Components/Shared/ExperimentChart.js';
import QuizPanel from '../../Custom-Script/Components/Shared/QuizPanel.js';

const HARD = ['motor-1ph', 'motor-3ph', 'alternator', 'megger', 'multimeter', 'cascade'];
const load = (id) => JSON.parse(readFileSync(new URL(`Machines/${id}.json`, MACHINE_DATA), 'utf8'));
const machines = HARD.map(load);

let dom;
let $host;
before(() => { dom = createDom(); });
after(() => dom.close());
const fresh = () => { dom.$('body').empty(); $host = dom.$('<div></div>').appendTo('body'); return $host; };
const setValue = ($control, value) => { $control.val(value).trigger($control.is('input[type="range"]') ? 'input' : 'change'); };

const panelFor = (machine, extra = {}) => {
  const calls = [];
  const lifecycle = new Lifecycle();
  const panel = new ExperimentPanel({
    $host: fresh(), lifecycle, inputs: machine.inputs, equations: machine.equations, variables: machine.variables,
    assumptions: machine.assumptions, onChange: (key, value) => calls.push([key, value]), ...extra,
  }).mount();
  return { panel, calls, lifecycle };
};

test('every Hard machine gets one labelled control per input, of the right kind', () => {
  machines.forEach((machine) => {
    const { panel, lifecycle } = panelFor(machine);
    machine.inputs.forEach((input) => {
      const $field = $host.find(`[data-key="${input.key}"]`);
      assert.equal($field.length, 1, `${machine.id} ${input.key}`);
      const $control = $field.find(input.type === 'select' ? 'select' : 'input').first();
      assert.ok($host.find(`label[for="${$control.attr('id')}"]`).length >= 1, `${input.key} has a label`);
      if (input.type === 'range') {
        assert.equal($control.attr('min'), String(input.min));
        assert.equal($control.attr('max'), String(input.max));
        assert.equal($control.val(), String(input.value));
      }
      if (input.type === 'select') {
        assert.equal($control.find('option').length, input.options.length);
        assert.equal($control.val(), String(input.value));
      }
      if (input.type === 'checkbox') {
        assert.equal($control.prop('checked'), input.value);
      }
    });
    panel.destroy();
    lifecycle.destroy();
  });
});

test('the panel shows the equations, the assumptions and says it is a teaching model', () => {
  machines.forEach((machine) => {
    const { lifecycle } = panelFor(machine);
    assert.equal($host.find('.ep-equations code').length, machine.equations.length);
    assert.ok($host.find('.ep-assumptions').text().includes(machine.assumptions.slice(0, 40)));
    assert.match($host.find('.ep-teaching-note').text(), /not a validated simulation/i);
    lifecycle.destroy();
  });
});

test('a valid change reaches onChange once, with the real value (numbers stay numbers)', () => {
  const { panel, calls, lifecycle } = panelFor(load('motor-1ph'));
  setValue($host.find('[data-key="frequency"] input[type="range"]'), '55');
  setValue($host.find('[data-key="poles"] select'), '6');
  setValue($host.find('[data-key="startCircuit"] select'), 'open');
  assert.deepEqual(calls, [['frequency', 55], ['poles', 6], ['startCircuit', 'open']]);
  assert.equal($host.find('[data-key="frequency"] .ep-number').val(), '55');
  assert.equal(panel.getValues().poles, 6);
  lifecycle.destroy();
});

test('checkbox inputs report true and false', () => {
  const { calls, lifecycle } = panelFor(load('megger'));
  $host.find('[data-key="isolated"] input').prop('checked', true).trigger('change');
  assert.deepEqual(calls, [['isolated', true]]);
  lifecycle.destroy();
});

test('typed values that are out of range, off-step or not numbers are refused and the control snaps back', () => {
  const { panel, calls, lifecycle } = panelFor(load('motor-1ph'));
  const $number = $host.find('[data-key="frequency"] .ep-number');
  const $range = $host.find('[data-key="frequency"] input[type="range"]');
  ['500', '-3', '24', '50.5', 'abc', '', ' ', 'Infinity', 'NaN'].forEach((bad) => {
    $number.val(bad).trigger('change');
    assert.equal($number.val(), '50', `snaps back from "${bad}"`);
    assert.equal($range.val(), '50');
  });
  assert.equal(calls.length, 0);
  assert.notEqual($host.find('[data-role="message"]').text(), '');
  assert.equal(panel.requestChange('frequency', Number.NaN).ok, false);
  assert.equal(panel.requestChange('frequency', Infinity).ok, false);
  assert.equal(panel.requestChange('nothing', 1).ok, false);
  assert.equal(panel.requestChange('poles', 5).ok, false);
  assert.equal(panel.requestChange('startCircuit', 'exploded').ok, false);
  assert.equal(panel.requestChange('frequency', null).ok, false);
  assert.equal(panel.getValues().frequency, 50);
  assert.equal(calls.length, 0);
  lifecycle.destroy();
});

test('half steps are accepted where the step allows them', () => {
  const { calls, lifecycle } = panelFor(load('motor-1ph'));
  setValue($host.find('[data-key="slip"] .ep-number'), '5.5');
  assert.deepEqual(calls, [['slip', 5.5]]);
  assert.equal(validateInput({ type: 'range', min: 0.2, max: 1.2, step: 0.05, value: 1 }, '0.35').value, 0.35);
  lifecycle.destroy();
});

test('reset restores every default, repaints the controls and calls onReset', () => {
  let resetWith = null;
  const { panel, lifecycle } = panelFor(load('cascade'), { onReset: (values) => { resetWith = values; } });
  setValue($host.find('[data-key="demand"] input[type="range"]'), '100');
  setValue($host.find('[data-key="strategy"] select'), 'fixed');
  $host.find('[data-key="flowProved"] input').prop('checked', false).trigger('change');
  assert.equal(panel.getValues().demand, 100);
  $host.find('[data-action="reset"]').trigger('click');
  const defaults = Object.fromEntries(load('cascade').inputs.map((i) => [i.key, i.value]));
  assert.deepEqual(panel.getValues(), defaults);
  assert.deepEqual(resetWith, defaults);
  assert.equal($host.find('[data-key="demand"] input[type="range"]').val(), '60');
  assert.equal($host.find('[data-key="strategy"] select').val(), 'hours');
  assert.equal($host.find('[data-key="flowProved"] input').prop('checked'), true);
  lifecycle.destroy();
});

test('readouts show values with units, a dash for missing values, and are replaced on each call', () => {
  const { panel, lifecycle } = panelFor(load('alternator'));
  panel.setReadouts([{ label: 'Frequency', value: 50, unit: 'Hz' }, { label: 'EMF', value: 0.8333, unit: 'pu', note: 'relative' }, { label: 'None', value: null, unit: 'V' }]);
  const text = $host.find('.ep-readouts').text();
  assert.match(text, /Frequency/);
  assert.match(text, /50\s*Hz/);
  assert.match(text, /0\.83\s*pu/);
  assert.match(text, /—/);
  assert.equal($host.find('.ep-readout').length, 3);
  panel.setReadouts([{ label: 'Only', value: 1, unit: 'A' }]);
  assert.equal($host.find('.ep-readout').length, 1);
  lifecycle.destroy();
});

test('destroy leaves no listeners and no markup', () => {
  const { panel, calls } = panelFor(load('megger'));
  const own = new Lifecycle();
  const second = new ExperimentPanel({ $host: fresh(), lifecycle: own, inputs: load('megger').inputs, onChange: (k, v) => calls.push([k, v]) }).mount();
  assert.ok(own.listenerCount() > 0);
  second.destroy();
  own.destroy();
  assert.equal(own.listenerCount(), 0);
  assert.equal($host.find('.experiment-panel').length, 0);
  panel.destroy();
});

test('a bad input definition is refused when the panel is built', () => {
  assert.throws(() => new ExperimentPanel({ $host: fresh(), inputs: [] }), /list of inputs/);
  assert.throws(() => new ExperimentPanel({ $host: fresh(), inputs: [{ key: 'x', label: 'X', type: 'range', min: 5, max: 1, step: 1, value: 9 }] }), /default/);
});

test('the chart draws a line for the points, marks the chosen one and has a table with the same numbers', () => {
  const lifecycle = new Lifecycle();
  const chart = new ExperimentChart({ $host: fresh(), lifecycle });
  const points = [0, 10, 20, 30].map((x) => ({ x, y: x * 2 }));
  chart.update({ points, xLabel: 'Time (s)', yLabel: 'Speed (rpm)', marker: { x: 20, y: 40, label: 'Now' }, title: 'Speed over time' });
  const $svg = $host.find('svg');
  assert.equal($svg.attr('role'), 'img');
  assert.equal($svg.find('path.chart-line').length, 1);
  assert.equal($svg.find('circle.chart-marker').length, 1);
  assert.match($svg.text(), /Speed over time/);
  assert.match($svg.text(), /Time \(s\)/);
  const $rows = $host.find('table tbody tr');
  assert.equal($rows.length, 4);
  assert.deepEqual($rows.last().find('th, td').map((_i, n) => n.textContent).get(), ['30', '60']);
  assert.ok($host.find('table caption').length === 1);
  chart.update({ points: [{ x: 0, y: 1 }] });
  assert.equal($host.find('table tbody tr').length, 1);
  lifecycle.destroy();
  assert.equal($host.find('svg').length, 0);
});

test('a chart ignores unusable points and says so when nothing is left', () => {
  const chart = new ExperimentChart({ $host: fresh() });
  chart.update({ points: [{ x: 1, y: Number.NaN }, { x: 'a', y: 2 }, null, { x: 2, y: 4 }] });
  assert.equal($host.find('table tbody tr').length, 1);
  chart.update({ points: [{ x: 1, y: Infinity }] });
  assert.equal($host.find('svg').length, 0);
  assert.match($host.find('.chart-empty').text(), /No chart/);
  chart.destroy();
});

test('bar charts draw one bar per point and highlight the marked bar; several series get a legend', () => {
  const chart = new ExperimentChart({ $host: fresh() });
  chart.update({ type: 'bar', points: [{ x: 'Unit 1', y: 40 }, { x: 'Unit 2', y: 20 }, { x: 'Unit 3', y: 0 }], marker: { x: 'Unit 2', y: 20 }, yLabel: 'kW' });
  assert.equal($host.find('rect.chart-bar').length, 3);
  assert.equal($host.find('rect.is-marked').length, 1);
  chart.update({ series: ['A', 'B', 'C'].map((name, n) => ({ name, points: [{ x: 0, y: n }, { x: 1, y: n + 1 }] })), xLabel: 'x', yLabel: 'y' });
  assert.equal($host.find('path.chart-line').length, 3);
  assert.equal($host.find('.chart-legend li').length, 3);
  assert.equal($host.find('table thead th').length, 4);
  chart.destroy();
});

test('axis ticks are round numbers that cover the data', () => {
  const ticks = niceTicks(0, 1480);
  assert.ok(ticks[0] <= 0 && ticks[ticks.length - 1] >= 1480);
  assert.ok(ticks.length >= 3 && ticks.length <= 8);
  assert.deepEqual(niceTicks(5, 5).length, 3);
  assert.deepEqual(niceTicks(Number.NaN, 1), [0, 1]);
});

const quizFor = (machine, results) => {
  const lifecycle = new Lifecycle();
  const quiz = new QuizPanel({ $host: fresh(), lifecycle, quiz: machine.quiz, onAnswered: (r) => results.push(r) }).mount();
  return { quiz, lifecycle };
};

test('the quiz marks the right answer and every wrong answer for all six Hard machines', () => {
  machines.forEach((machine) => {
    machine.quiz.answers.forEach((_answer, index) => {
      const results = [];
      const { lifecycle } = quizFor(machine, results);
      $host.find(`input[value="${index}"]`).prop('checked', true).trigger('change');
      $host.find('[data-action="check"]').trigger('click');
      const right = index === machine.quiz.correct;
      assert.equal(results.length, 1);
      assert.equal(results[0].correct, right, `${machine.id} answer ${index}`);
      assert.equal($host.find('.quiz-option.is-right').length, right ? 1 : 0);
      assert.equal($host.find('.quiz-option.is-wrong').length, right ? 0 : 1);
      assert.match($host.find('.quiz-feedback').text(), right ? /^Correct\./ : /^Not quite\./);
      assert.ok($host.find('.quiz-feedback').text().includes(machine.quiz.explanation));
      lifecycle.destroy();
    });
  });
});

test('before checking, the DOM does not reveal the answer or the explanation', () => {
  machines.forEach((machine) => {
    const { lifecycle } = quizFor(machine, []);
    const html = $host.html();
    assert.ok(!html.includes(machine.quiz.explanation), `${machine.id} explanation hidden`);
    assert.equal($host.find('.is-right, .is-wrong').length, 0);
    assert.equal($host.find('[checked]').length, 0);
    assert.ok(!/correct|answer="|data-right/i.test(html.replace(/Check answer/g, '').replace(/aria-label="Check your understanding"/g, '')));
    assert.equal($host.find('input[type="radio"]').length, machine.quiz.answers.length);
    assert.equal($host.find('input[type="radio"]').first().attr('name'), $host.find('input[type="radio"]').last().attr('name'));
    lifecycle.destroy();
  });
});

test('pressing Check with nothing chosen asks for an answer and reports nothing', () => {
  const results = [];
  const { quiz, lifecycle } = quizFor(machines[0], results);
  assert.equal(quiz.check(), null);
  assert.equal(results.length, 0);
  assert.match($host.find('.quiz-feedback').text(), /Choose an answer/);
  lifecycle.destroy();
});

test('try again clears the marking and counts attempts; reset starts from zero', () => {
  const machine = machines[2];
  const wrong = machine.quiz.answers.findIndex((_a, n) => n !== machine.quiz.correct);
  const results = [];
  const { quiz, lifecycle } = quizFor(machine, results);
  $host.find(`input[value="${wrong}"]`).prop('checked', true).trigger('change');
  quiz.check();
  assert.equal($host.find('input[type="radio"]').first().prop('disabled'), true);
  assert.equal($host.find('[data-action="retry"]').prop('hidden'), false);
  $host.find('[data-action="retry"]').trigger('click');
  assert.equal($host.find('.is-wrong').length, 0);
  assert.equal($host.find('input:checked').length, 0);
  assert.equal($host.find('input[type="radio"]').first().prop('disabled'), false);
  assert.equal($host.find('.quiz-feedback').text(), '');
  $host.find(`input[value="${machine.quiz.correct}"]`).prop('checked', true).trigger('change');
  $host.find('[data-action="check"]').trigger('click');
  assert.deepEqual(results.map((r) => [r.correct, r.attempts]), [[false, 1], [true, 2]]);
  $host.find('[data-action="reset"]').trigger('click');
  assert.equal(quiz.attempts, 0);
  assert.equal($host.find('.is-right').length, 0);
  assert.equal($host.find('[data-action="reset"]').prop('hidden'), true);
  lifecycle.destroy();
  assert.equal(lifecycle.listenerCount(), 0);
});

test('a broken quiz is refused', () => {
  const bad = [null, { question: 'Q', answers: ['a'], correct: 0 }, { question: 'Q', answers: ['a', 'b'], correct: 2 }, { question: '', answers: ['a', 'b'], correct: 0 }];
  bad.forEach((quiz) => assert.throws(() => new QuizPanel({ $host: fresh(), quiz }), /QuizPanel needs/));
});
