import type { Change, DocumentView } from './DocumentView.js';
import type { Operation, Rule, Step } from './schema.js';

export type Effect = Change & { status: 'allowed' | 'violation' | 'observed' | 'restored' };

/** Resolve logical permissions once. Actual changes are checked on their physical fields. */
export class ScopePolicy {
  readonly #rules: Rule[] | undefined;
  readonly #baseline: DocumentView;

  constructor(baseline: DocumentView, rules?: Rule[]) {
    this.#baseline = baseline;
    this.#rules = rules?.map(rule => {
      if (!rule.attribute.trim()) throw new Error('An allow rule requires an attribute');
      if (baseline.type(rule.id) === 'box') {
        if (rule.attribute === 'label') return { ...rule, id: rule.id + '-label', attribute: 'text' };
        if (rule.attribute === 'fill') return { ...rule, id: rule.id + '-rect' };
      }
      return { ...rule };
    });
  }

  get rules() { return this.#rules?.map(rule => ({ ...rule })) ?? null; }

  validate(steps: Step[]) {
    const groups = new Set(steps.map(s => s.operation).filter(op => op.op === 'group').map(op => op.id));
    for (const rule of this.#rules ?? []) {
      if (!groups.has(rule.id) && !this.#baseline.type(rule.id)) throw new Error('Unknown rule target: ' + rule.id);
    }
  }

  classify(change: Change, op: Operation['op'], atBaseline: boolean): Effect['status'] {
    if (!this.#rules) return 'observed';
    if (atBaseline && op === 'undo') return 'restored';
    const allowed = this.#rules.some(rule => rule.id === change.id && rule.attribute === change.attribute &&
      (!rule.op || rule.op === op));
    return allowed ? 'allowed' : 'violation';
  }
}
