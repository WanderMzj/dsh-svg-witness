import { EditorFactory } from './EditorFactory.js';
import { DocumentView, type Change } from './DocumentView.js';
import { ReportBuilder } from './ReportBuilder.js';
import { ScopePolicy } from './ScopePolicy.js';
import type { Input, Step } from './schema.js';

/** Replay is isolated, including the field baselines of groups created during that replay. */
export class Trace {
  readonly #factory: EditorFactory;
  readonly #baseline: DocumentView;
  readonly #policy: ScopePolicy;
  readonly steps: Step[];

  constructor(input: Input) {
    if (Object.keys(input).some(k => !['svg', 'operations', 'allow'].includes(k))) throw new Error('Unknown trace parameter');
    if (input.operations.length > 64 || (input.allow?.length ?? 0) > 128 ||
        Buffer.byteLength(JSON.stringify(input)) > 131072) throw new Error('Trace exceeds limits (64 steps, 128 rules, 128 KiB)');
    this.#factory = new EditorFactory(input.svg);
    this.#baseline = this.#factory.open().snapshot();
    this.steps = input.operations.map((operation, i) => ({ operation, step: i + 1 }));
    this.#policy = new ScopePolicy(this.#baseline, input.allow);
  }

  replay(steps = this.steps, deadline = Infinity) {
    this.#policy.validate(steps);
    const editor = this.#factory.open();
    const report = new ReportBuilder(this.#policy);
    const undo: number[] = [];
    const redo: number[] = [];
    const created = new Map<number, { id: string; view: DocumentView }>();
    let current = this.#baseline;
    let net: Change[] = [];
    for (const item of steps) {
      if (performance.now() >= deadline) throw new Error('Replay deadline exceeded');
      try {
        editor.execute(item.operation);
      } catch (cause) {
        throw new Error('Invalid operation at step ' + item.step + ': ' +
          (cause instanceof Error ? cause.message : String(cause)), { cause });
      }
      const next = editor.snapshot();
      let historyTarget: number | null = null;
      if (item.operation.op === 'undo') {
        historyTarget = undo.pop()!;
        redo.push(historyTarget);
      } else if (item.operation.op === 'redo') {
        historyTarget = redo.pop()!;
        undo.push(historyTarget);
      } else {
        undo.push(item.step);
        redo.length = 0;
        if (item.operation.op === 'group') created.set(item.step, { id: item.operation.id, view: next });
      }
      // Only creations on the active history branch contribute field baselines.
      const origins = new Map<string, { step: number; view: DocumentView }>();
      for (const step of undo) {
        const group = created.get(step);
        if (group) origins.set(group.id, { step, view: group.view });
      }
      net = this.#baseline.diff(next, origins);
      report.record(item, historyTarget, current.diff(next), net, origins);
      current = next;
    }
    return report.finish(net);
  }
}
