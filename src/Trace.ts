import { parseSvg } from './parseSvg.js';
import { edit } from './edit.js';
import type { Shape } from './Shape.js';
import { DocumentView, type Change, type Origins } from './DocumentView.js';
import { ReportBuilder } from './ReportBuilder.js';
import { ScopePolicy } from './ScopePolicy.js';
import type { Input, Step } from './schema.js';

type Frame = { root: Shape; view: DocumentView; origins: Origins; step: number };

/** Each replay owns one timeline. Undo and redo restore the matching group baselines too. */
export class Trace {
  readonly #initial: Frame;
  readonly #policy: ScopePolicy;
  readonly steps: Step[];

  constructor(input: Input) {
    if (Object.keys(input).some(k => !['svg', 'operations', 'allow'].includes(k))) throw new Error('Unknown trace parameter');
    if (input.operations.length > 64 || (input.allow?.length ?? 0) > 128 ||
        Buffer.byteLength(JSON.stringify(input)) > 131072) throw new Error('Trace exceeds limits (64 steps, 128 rules, 128 KiB)');
    const root = parseSvg(input.svg);
    this.#initial = { root, view: new DocumentView(root), origins: new Map(), step: 0 };
    this.steps = input.operations.map((operation, i) => ({ operation, step: i + 1 }));
    this.#policy = new ScopePolicy(this.#initial.view, input.allow);
  }

  replay(steps = this.steps, deadline = Infinity) {
    this.#policy.validate(steps);
    const report = new ReportBuilder(this.#policy);
    const frames = [this.#initial];
    let cursor = 0;
    let net: Change[] = [];
    for (const item of steps) {
      if (performance.now() >= deadline) throw new Error('Replay deadline exceeded');
      const before = frames[cursor]!;
      const { operation, step } = item;
      let historyTarget: number | null = null;
      try {
        if (operation.op === 'undo') {
          if (cursor === 0) throw new Error('nothing to undo');
          historyTarget = before.step;
          cursor--;
        } else if (operation.op === 'redo') {
          if (cursor === frames.length - 1) throw new Error('nothing to redo');
          historyTarget = frames[++cursor]!.step;
        } else {
          const root = edit(before.root, operation);
          const view = new DocumentView(root);
          const origins = operation.op === 'group'
            ? new Map(before.origins).set(operation.id, { step, view }) : before.origins;
          frames.length = cursor + 1;
          frames.push({ root, view, origins, step });
          cursor++;
        }
      } catch (cause) {
        throw new Error('Invalid operation at step ' + item.step + ': ' +
          (cause instanceof Error ? cause.message : String(cause)), { cause });
      }
      const { view, origins } = frames[cursor]!;
      net = this.#initial.view.diff(view, origins);
      report.record(item, historyTarget, before.view.diff(view), net, origins);
    }
    return report.finish(net);
  }
}
