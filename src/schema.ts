import type { InferArgs, ParameterSchemaSpec } from '@deepseek-ai/dsh-tools';

const str = { type: 'string', required: true } as const;
const num = { type: 'number', required: true } as const;
const kinds = ['set', 'move', 'scale', 'delete', 'group', 'ungroup', 'addto', 'front', 'back', 'undo', 'redo'] as const;
const operation = <K extends typeof kinds[number], P extends ParameterSchemaSpec>(kind: K, fields: P) => ({
  type: 'object', additionalProperties: false,
  properties: { op: { ...str, const: kind }, ...fields },
} as const);

export const parameters = {
  svg: { ...str, description: 'Original SVG markup with a unique ID for each shape and group. Pass the markup directly.' },
  operations: {
    type: 'array', required: true, description: 'Up to 64 edits in execution order. For set, pass value as a string even when setting a number.',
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
    type: 'array', description: 'Changes the user allows. Omit to report changes without judging them. Use [] to flag every change. Specify op to limit a rule to one operation type.',
    items: { type: 'object', additionalProperties: false, properties: {
      id: { ...str, description: 'Affected element ID. Use empty string for the root.' },
      attribute: { ...str, description: 'Element attribute, box label or fill, or a structural field (@node, @parent, @children).' },
      op: { type: 'string', enum: kinds },
    } },
  },
} as const satisfies ParameterSchemaSpec;

export type Input = InferArgs<typeof parameters>;
export type Operation = Input['operations'][number];
export type Rule = NonNullable<Input['allow']>[number];
export type Step = { step: number; operation: Operation };
