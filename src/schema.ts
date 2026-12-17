import type { InferArgs, ParameterSchemaSpec } from '@deepseek-ai/dsh-tools';

const str = { type: 'string', required: true } as const;
const num = { type: 'number', required: true } as const;
const kinds = ['set', 'move', 'scale', 'delete', 'group', 'ungroup', 'addto', 'front', 'back', 'undo', 'redo'] as const;
const operation = <K extends typeof kinds[number], P extends ParameterSchemaSpec>(kind: K, fields: P) => ({
  type: 'object', additionalProperties: false,
  properties: { op: { ...str, const: kind }, ...fields },
} as const);

export const parameters = {
  svg: { ...str, description: 'Inline SVG before the edits. Give each shape a stable id. No file paths.' },
  operations: {
    type: 'array', required: true, description: 'Ordered edits to replay, up to 64. Use strings for set values, including numbers.',
    items: { oneOf: [
      operation('set', { id: str, attribute: str, value: str }),
      operation('move', { id: str, dx: num, dy: num }),
      operation('scale', { id: str, factor: num }),
      operation('delete', { id: str }),
      operation('group', { id: str, members: { type: 'array', items: { type: 'string' }, required: true } as const }),
      operation('ungroup', { id: str }),
      operation('addto', { id: str, parent: str }),
      operation('front', { id: str }), operation('back', { id: str }),
      operation('undo', {}), operation('redo', {}),
    ] },
  },
  allow: {
    type: 'array', description: 'User-approved effects only. Omit to observe without a verdict. [] protects everything. Optional op limits the producing command.',
    items: { type: 'object', additionalProperties: false, properties: {
      id: { ...str, description: 'Affected element ID. Use empty string for the root.' },
      attribute: { ...str, description: 'Physical attribute, box label/fill, or @node, @parent, @children for structure.' },
      op: { type: 'string', enum: kinds },
    } },
  },
} as const satisfies ParameterSchemaSpec;

export type Input = InferArgs<typeof parameters>;
export type Operation = Input['operations'][number];
export type Rule = NonNullable<Input['allow']>[number];
export type Step = { step: number; operation: Operation };
