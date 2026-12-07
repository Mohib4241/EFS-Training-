/**
 * What each step of the Machine Guide, Page Guide and Guide does on the page. The guide only speaks and rings a control;
 * the page does the action here, through the same store actions the learner's own buttons use.
 * act(action) dispatches one store action. A step the rules refuse (for example connecting before the item is isolated) is
 * simply shown as the status line.
 */
export function runGuideStep(frame, machine, act) {
  const first = machine.parts[0]?.id ?? null;
  const connect = () => {
    act({ type: 'input/set', key: 'isolated', value: true });
    act({ type: 'power/connect', on: true });
  };
  const run = () => {
    connect();
    act({ type: 'power/run', on: true });
  };
  const steps = {
    inside: () => act({ type: 'opening/set', value: 100 }),
    point: () => act({ type: 'part/select', id: first }),
    outside: () => {
      act({ type: 'part/select', id: null });
      act({ type: 'opening/set', value: 0 });
    },
    connect,
    run,
    see: () => {
      run();
      act({ type: 'view/set', key: 'xray', on: true });
    },
    isolate: () => act({ type: 'power/isolate' }),
    next: () => act({ type: 'power/isolate' }),
  };
  steps[frame.id]?.();
}
