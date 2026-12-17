/** Geometry order also determines how fields appear in witness reports. */
export const geometry = {
  svg: [], g: [], box: [],
  rect: ['x', 'y', 'width', 'height'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  text: ['x', 'y'],
} as const;

export type Kind = keyof typeof geometry;
export type Shape = {
  id: string;
  type: Kind;
  attributes: Record<string, string | number>;
  children: Shape[];
};

export function isContainer(shape: Shape) {
  return shape.type === 'svg' || shape.type === 'g' || shape.type === 'box';
}

export function checkBox(shape: Shape) {
  if (shape.type !== 'box') return;
  const has = (kind: Kind, suffix: string) =>
    shape.children.some(c => c.type === kind && c.id === shape.id + suffix);
  if (!has('rect', '-rect') || !has('text', '-label')) {
    throw new Error('Invalid box structure: ' + shape.id);
  }
}

export function checkId(id: string) {
  if (!id.trim()) throw new Error('Element ID is required');
  if (id.length > 256) throw new Error('Element ID exceeds 256 characters');
}

export function checkText(value: string) {
  if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value))
    throw new Error('invalid XML character');
}

const lengths = new Set(['width', 'height', 'r', 'rx', 'ry', 'stroke-width', 'font-size']);
export function numeric(field: string, raw: string, px = false) {
  const value = px && raw.endsWith('px') ? raw.slice(0, -2) : raw;
  const number = Number(value);
  if (!Number.isFinite(number) || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))
    throw new Error('Invalid number for ' + field);
  if (number < 0 && lengths.has(field)) throw new Error(field + ' must be nonnegative');
  return number === 0 ? 0 : number;
}
