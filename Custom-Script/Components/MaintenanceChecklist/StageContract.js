/**
 * The stage SLOT. A stage is what the learner looks at while a lesson plays and while they practise: the 3D scene for the vacuum
 * lessons (Stage/VacuumStage.js, built separately) or the written steps (TextStage.js). The screen never knows which one it has.
 *
 *   createStage({ $host, task, frames, lifecycle, ctx }) -> Stage | Promise<Stage>
 *     $host      jQuery element the stage draws into (the stage owns everything inside it)
 *     task       the plan of the task (see TaskPlan.js): id, ruleId, title, steps, choices, scenario, areas ...
 *     frames     task.frames: the lesson frames, each { index, id, title, body, durationMs, action, from, to, start, end, step }.
 *                from and to are the practice states before and after the frame, so the stage can show the machine at
 *                any frame from the data alone
 *     lifecycle  a Lifecycle that is destroyed when the learner leaves the task: register every listener, frame and GPU resource on it
 *     ctx        the page context (data, notify, assets, router)
 *
 *   Stage {
 *     play()                     the lesson is playing: animate the current frame
 *     pause()                    the lesson stopped: hold the picture
 *     seek(index)                show lesson frame `index` (0-based) at its start; it is also called when the playing lesson moves on
 *     setPracticeEnabled(bool)   true: the learner may act on the model with pointer, touch or keyboard; false: look only
 *     onPracticeEvent(callback)  callback({ action }) is called when the learner did something on the model. `action` is a practice
 *                                action ({ type: 'isolate' }, { type: 'unclip', clip: 'left' } ...). The screen applies it to the
 *                                practice state and refuses a wrong one with a reason. May return a function that stops listening.
 *     destroy()                  release everything (the lifecycle runs too, so this may be empty)
 *     setPracticeState(state)    OPTIONAL. Called with the practice state after every change, so the model can show it
 *     setSpeed(value)            OPTIONAL. The lesson speed (0.5, 1, 2 ...): a stage that animates runs its picture at this multiple of
 *                                real time, so a frame ends when the lesson player moves on. Called when a stage opens and on every change
 *   }
 */
export const STAGE_METHODS = Object.freeze(['play', 'pause', 'seek', 'setPracticeEnabled', 'onPracticeEvent', 'destroy']);

/** The names of the required methods a stage is missing (an empty list means it keeps the contract). */
export const missingStageMethods = (stage) => STAGE_METHODS.filter((name) => typeof stage?.[name] !== 'function');

export function assertStage(stage, where = 'stage') {
  const missing = missingStageMethods(stage);
  if (missing.length > 0) {
    throw new TypeError(`The ${where} does not keep the stage contract: missing ${missing.join(', ')}`);
  }
  return stage;
}
