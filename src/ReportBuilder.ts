import type { Change, Origins } from './DocumentView.js';
import type { ScopePolicy, Effect } from './ScopePolicy.js';
import type { Step } from './schema.js';
import { ReportLimitError } from './ReportLimitError.js';

type Event = Step & { changes: Effect[]; historyTarget: number | null };

/** The public checker and every reducer trial use the same complete report budget. */
export class ReportBuilder {
  readonly #events: Event[] = [];
  readonly #outstanding = new Set<string>();
  #firstViolation: Event | null = null;
  #violations = 0;
  #eventBytes = 0;
  #origins: Origins = new Map();

  constructor(private readonly policy: ScopePolicy) {}

  static checked<T>(result: T): T {
    if (Buffer.byteLength(JSON.stringify(result)) > 262144) throw new ReportLimitError();
    return result;
  }

  #key({ id, attribute }: Change) {
    // Reusing an ID after ungroup must not also reuse the old group's field violations.
    const creation = attribute === '@node' ? 0 : this.#origins.get(id)?.step ?? 0;
    return JSON.stringify([creation, id, attribute]);
  }

  record(item: Step, historyTarget: number | null, delta: Change[], net: Change[], origins: Origins) {
    this.#origins = origins;
    const fields = new Set(net.map(c => this.#key(c)));
    const changes = delta.map((change): Effect => {
      const field = this.#key(change);
      const atBaseline = !fields.has(field);
      const status = this.policy.classify(change, item.operation.op, atBaseline);
      if (status === 'violation') this.#outstanding.add(field);
      if (atBaseline) this.#outstanding.delete(field);
      return { ...change, status };
    });
    const event = { ...item, changes, historyTarget };
    this.#eventBytes += Buffer.byteLength(JSON.stringify(event));
    if (this.#eventBytes > 262144) throw new ReportLimitError();
    this.#events.push(event);
    if (changes.some(c => c.status === 'violation')) {
      this.#firstViolation ??= event;
      this.#violations++;
    }
  }

  finish(finalChanges: Change[]) {
    const effectiveRules = this.policy.rules;
    return ReportBuilder.checked({
      verdict: !effectiveRules ? 'observed' : this.#firstViolation ? 'violation' : 'pass',
      effectiveRules, violations: this.#violations, firstViolation: this.#firstViolation, events: this.#events,
      finalChanges, remainingViolations: finalChanges.filter(c => this.#outstanding.has(this.#key(c))),
    });
  }
}
