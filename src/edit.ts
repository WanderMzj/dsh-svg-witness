import { checkBox, checkId, checkText, geometry, isContainer, numeric, type Shape } from './Shape.js';
import type { Operation } from './schema.js';

type Edit = Exclude<Operation, { op: 'undo' | 'redo' }>;

function setField(shape: Shape, field: string, value: string) {
  checkText(value);
  if (field === 'stroke' || field === 'fill' || (shape.type === 'text' && field === 'text')) {
    // The value is only compared as data. No CSS is evaluated or fetched.
    shape.attributes[field] = value;
  } else if (field === 'stroke-width' || geometry[shape.type].some(key => key === field)) {
    shape.attributes[field] = numeric(field, value);
  } else {
    throw new Error('Unknown attribute: ' + field);
  }
}

function transform(shape: Shape, action: Extract<Edit, { op: 'move' | 'scale' }>) {
  if (action.op === 'scale' && !(action.factor > 0)) throw new Error('Scale factor must be positive');
  for (const key of geometry[shape.type]) {
    const before = shape.attributes[key] as number;
    let value = before;
    if (action.op === 'scale') value *= action.factor;
    else if (['x', 'cx', 'x1', 'x2'].includes(key)) value += action.dx;
    else if (['y', 'cy', 'y1', 'y2'].includes(key)) value += action.dy;
    if (!Number.isFinite(value)) throw new Error('Non-finite geometry');
    shape.attributes[key] = value === 0 ? 0 : value;
  }
  for (const child of shape.children) transform(child, action);
}

/** A draft owns a private copy. Failed edits cannot alter any saved version. */
class Draft {
  readonly root: Shape;
  readonly nodes = new Map<string, Shape>();
  readonly parents = new Map<Shape, Shape>();

  constructor(source: Shape) {
    const copy = (node: Shape, parent?: Shape): Shape => {
      const next: Shape = { ...node, attributes: { ...node.attributes }, children: [] };
      if (parent) this.parents.set(next, parent);
      this.nodes.set(next.id, next);
      next.children = node.children.map(child => copy(child, next));
      return next;
    };
    this.root = copy(source);
  }

  get(id: string) {
    const node = this.nodes.get(id);
    if (!node || node === this.root) throw new Error('no such shape: ' + id);
    return node;
  }

  // Work from the saved parent index before detaching any selected nodes.
  path(node: Shape) {
    const path = [node];
    for (let p = this.parents.get(node); p; p = this.parents.get(p)) path.unshift(p);
    return path;
  }

  detach(node: Shape, replacements: Shape[] = []) {
    const siblings = this.parents.get(node)!.children;
    siblings.splice(siblings.indexOf(node), 1, ...replacements);
  }

  group(id: string, members: string[]) {
    checkId(id);
    checkText(id);
    if (this.nodes.has(id)) throw new Error('Duplicate group ID: ' + id);
    const selected = new Set(members);
    if (!members.length || members.length > this.nodes.size - 1 || selected.size !== members.length)
      throw new Error('A group needs unique members');
    // Map insertion order is document order, independent of the user's selection order.
    const children = [...this.nodes.values()].filter(n => selected.has(n.id));
    if (selected.has('') || children.length !== members.length) throw new Error('no such shape in selection');
    const paths = children.map(child => this.path(child));
    if (paths.some(path => path.slice(0, -1).some(node => selected.has(node.id))))
      throw new Error('Cannot group an ancestor with its descendant');
    const first = paths[0]!;
    let depth = 0;
    while (depth + 1 < first.length - 1 && paths.every(path => path[depth + 1] === first[depth + 1])) depth++;
    const parent = first[depth]!;
    const index = parent.children.indexOf(first[depth + 1]!);
    for (const child of children) this.detach(child);
    parent.children.splice(index, 0, { id, type: 'g', attributes: {}, children });
  }

  apply(action: Edit) {
    if (action.op === 'group') return this.group(action.id, action.members);
    const node = this.get(action.id);
    const parent = this.parents.get(node)!;
    switch (action.op) {
      case 'set':
        if (node.type === 'box' && action.attribute === 'label')
          return setField(this.get(node.id + '-label'), 'text', action.value);
        if (node.type === 'box' && action.attribute === 'fill')
          return setField(this.get(node.id + '-rect'), 'fill', action.value);
        return setField(node, action.attribute, action.value);
      case 'move':
      case 'scale':
        return transform(node, action);
      case 'front':
      case 'back':
        this.detach(node);
        if (action.op === 'front') parent.children.push(node);
        else parent.children.unshift(node);
        break;
      case 'addto': {
        const target = this.get(action.parent);
        if (!isContainer(target) || this.path(target).includes(node)) throw new Error('Invalid parent or cycle');
        this.detach(node);
        target.children.push(node);
        break;
      }
      case 'delete':
        this.detach(node);
        break;
      case 'ungroup':
        if (node.type !== 'g' || parent === this.root) throw new Error('Cannot ungroup ' + node.id);
        this.detach(node, node.children);
        break;
    }
  }
}

export function edit(source: Shape, action: Edit): Shape {
  const draft = new Draft(source);
  draft.apply(action);
  for (const node of draft.nodes.values()) checkBox(node);
  return draft.root;
}
