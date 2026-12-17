import type { CanvasView, ReadonlyShapeView } from '../engine/src/extensions/TreeDecorator.js';

type Field = string | number | string[] | null;
type Element = { type: string; fields: Map<string, Field> };
export type Change = { id: string; attribute: string; before: Field; after: Field };
export type Origins = ReadonlyMap<string, { step: number; view: DocumentView }>;

export class DocumentView {
  readonly #elements = new Map<string, Element>();

  constructor(canvas: CanvasView) {
    const visit = (id: string, type: string, children: readonly ReadonlyShapeView[], shape?: ReadonlyShapeView) => {
      // Parent IDs are repeated once per child in structural reports.
      if (id.length > 256) throw new Error('Element ID exceeds 256 characters');
      const fields = new Map<string, Field>(Object.entries(shape?.attributes ?? {}));
      fields.delete('id');
      // XML permits -0, while DSH requires lossless JSON numbers.
      for (const [name, value] of fields) if (Object.is(value, -0)) fields.set(name, 0);
      if (shape) fields.set('@parent', shape.parentId ?? '');
      fields.set('@children', children.map(child => child.id));
      this.#elements.set(id, { type, fields });
      for (const child of children) visit(child.id, child.type, child.children, child);
    };
    visit('', 'svg', canvas.children);
  }

  type(id: string) { return this.#elements.get(id)?.type; }

  diff(next: DocumentView, origins?: Origins): Change[] {
    const changes: Change[] = [];
    for (const id of new Set([...this.#elements.keys(), ...next.#elements.keys()])) {
      let a = this.#elements.get(id);
      const b = next.#elements.get(id);
      if (!a || !b || a.type !== b.type) {
        changes.push({ id, attribute: '@node', before: a?.type ?? null, after: b?.type ?? null });
      }
      // A newly created group can reuse an original group's ID and type.
      // Compare its fields with its own creation snapshot, even in that case.
      const origin = origins?.get(id)?.view;
      if (origin) a = origin.#elements.get(id);
      if (!a || !b || a.type !== b.type) continue;
      for (const attribute of new Set([...a.fields.keys(), ...b.fields.keys()])) {
        const before = a.fields.get(attribute) ?? null;
        const after = b.fields.get(attribute) ?? null;
        if (before === after || (Array.isArray(before) && JSON.stringify(before) === JSON.stringify(after))) continue;
        changes.push({ id, attribute, before, after });
      }
    }
    return changes;
  }
}
