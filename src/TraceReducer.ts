import type { Step } from './schema.js';
import type { Trace } from './Trace.js';
import { ReportLimitError } from './ReportLimitError.js';

type Witness = NonNullable<ReturnType<Trace['replay']>['firstViolation']>;

/** Compare original step numbers, physical fields and exact before/after values. */
export class TraceReducer {
  constructor(private readonly maxTrials = 96, private readonly budgetMs = 1500) {}

  #signature(event: Witness | null) {
    if (!event) return '';
    const effects = event.changes.filter(c => c.status === 'violation').map(c => JSON.stringify(c)).sort();
    return JSON.stringify([event.step, event.operation.op, event.historyTarget, effects]);
  }

  reduce(trace: Trace) {
    const original = trace.replay();
    const target = original.firstViolation;
    if (!target) return { verdict: original.verdict, reduced: null, trials: 0 };
    const deadline = performance.now() + this.budgetMs;
    const signature = this.#signature(target);
    // Pin the triggering step. A later group may still be needed to keep the rules valid.
    let best = trace.steps;
    let trials = 0;
    let reason = 'one-minimal';
    let sizeLimited = false;
    const tryReplay = (candidate: Step[]) => {
      trials++;
      try {
        const attempt = trace.replay(candidate, deadline);
        return attempt.events.every(e => original.events[e.step - 1]!.historyTarget === e.historyTarget)
          && this.#signature(attempt.firstViolation) === signature;
      } catch (error) {
        if (error instanceof ReportLimitError) sizeLimited = true;
        // Removing a prerequisite (e.g. group creation) is not a reproducer.
        return false;
      }
    };

    let size = best.length - 1;
    search: while (size > 0) {
      for (let start = 0; start < best.length - 1; start += size) {
        if (trials >= this.maxTrials || performance.now() >= deadline) {
          reason = 'budget'; break search;
        }
        const removable = best.filter(s => s.step !== target.step).slice(start, start + size);
        const candidate = best.filter(s => !removable.includes(s));
        if (tryReplay(candidate)) {
          best = candidate;
          size = Math.min(size, best.length - 1);
          continue search;
        }
        if (performance.now() >= deadline) { reason = 'budget'; break search; }
      }
      size = Math.floor(size / 2);
    }
    // Replay the actual renumbered output before claiming it is usable.
    const reduced = best.map(item => item.operation);
    const witness = trace.replay(reduced.map((operation, i) => ({ step: i + 1, operation }))).firstViolation;
    if (!witness || this.#signature({ ...witness, step: best[witness.step - 1]!.step,
      historyTarget: witness.historyTarget === null ? null : best[witness.historyTarget - 1]!.step }) !== signature) {
      throw new Error('Reduced trace did not reproduce the violation');
    }
    if (sizeLimited && reason !== 'budget' && best.length > 1) reason = 'report-limit';
    return { verdict: original.verdict, originalLength: trace.steps.length, firstViolation: target,
      originalSteps: best.map(item => item.step), reduced, trials, reason, verified: true };
  }
}
