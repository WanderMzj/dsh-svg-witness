import { SaxesParser, type SaxesTagNS } from 'saxes';
import { checkBox, checkId, geometry, isContainer, numeric, type Kind, type Shape } from './Shape.js';

const SVG = 'http://www.w3.org/2000/svg';
const XMLNS = 'http://www.w3.org/2000/xmlns/';

function canvas(attrs: Map<string, string>) {
  const dimension = (key: string) => {
    const value = numeric(key, attrs.get(key) ?? '', true);
    if (value <= 0) throw new Error('Canvas dimensions must be positive');
    attrs.delete(key);
    return value;
  };
  const width = dimension('width');
  const height = dimension('height');
  const box = attrs.get('viewBox');
  if (box !== undefined) {
    const parts = box.trim().split(/\s*,\s*|\s+/).map(v => numeric('viewBox', v));
    if (parts.length !== 4 || parts[0] || parts[1] || parts[2] !== width || parts[3] !== height)
      throw new Error('Only an identity viewBox is supported');
    attrs.delete('viewBox');
  }
}

function readElement(tag: SaxesTagNS, root: boolean): Shape {
  if (tag.uri !== SVG || root !== (tag.local === 'svg') ||
      !Object.hasOwn(geometry, tag.local) || tag.local === 'box')
    throw new Error('Unsupported SVG element or namespace: ' + tag.name);
  const attrs = new Map<string, string>();
  for (const attr of Object.values(tag.attributes)) {
    if (attr.uri === XMLNS && attr.value === SVG) continue;
    if (attr.uri) throw new Error('Unsupported namespaced attribute: ' + attr.name);
    attrs.set(attr.local, attr.value);
  }
  const id = root ? '' : attrs.get('id') ?? '';
  if (root) canvas(attrs);
  else {
    checkId(id);
    if (/\s/u.test(id)) throw new Error('Whitespace in SVG ID');
    attrs.delete('id');
  }
  const type: Kind = tag.local === 'g' && attrs.get('data-kind') === 'box' ? 'box' : tag.local as Kind;
  const attributes: Shape['attributes'] = {};
  for (const field of geometry[type]) {
    const raw = attrs.get(field);
    if (raw === undefined) throw new Error('Missing ' + field + ' on ' + id);
    attributes[field] = numeric(field, raw, true);
    attrs.delete(field);
  }
  if (type === 'text') attributes.text = '';
  // Only editable fields enter snapshots. Passive metadata is validated once.
  for (const [key, value] of attrs) {
    if (key === 'fill' || key === 'stroke') {
      if (!/^(?:[a-z]+|#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8}))$/i.test(value) || /^currentcolor$/i.test(value))
        throw new Error('Unsupported paint or resource reference');
      attributes[key] = value;
    } else if (key === 'stroke-width') {
      attributes[key] = numeric(key, value, true);
    } else if (key === 'opacity' || key === 'fill-opacity' || key === 'stroke-opacity') {
      const opacity = numeric(key, value);
      if (opacity < 0 || opacity > 1) throw new Error('Invalid opacity');
    } else if (key === 'font-size') {
      numeric(key, value, true);
    } else if (!key.startsWith('data-') && key !== 'font-family') {
      throw new Error('Unsupported SVG attribute: ' + key);
    }
  }
  return { id, type, attributes, children: [] };
}

/** Parse an inline, inert SVG subset. No DOM, resource resolution or file access. */
export function parseSvg(svg: string): Shape {
  if (Buffer.byteLength(svg) > 65536) throw new Error('SVG size limit exceeded');
  const parser = new SaxesParser({ xmlns: true });
  const ids = new Set<string>();
  const stack: Shape[] = [];
  let root: Shape | undefined;
  parser.on('error', error => { throw new Error('invalid XML: ' + error.message); });
  parser.on('doctype', () => { throw new Error('DTD is not supported'); });
  parser.on('processinginstruction', () => { throw new Error('XML instructions are not supported'); });
  parser.on('xmldecl', decl => {
    if (decl.version !== '1.0') throw new Error('Only XML 1.0 is supported');
  });
  parser.on('opentag', tag => {
    if (stack.length >= 24 || ids.size >= 128) throw new Error('SVG depth or node limit exceeded');
    const parent = stack.at(-1);
    if (parent && !isContainer(parent)) throw new Error('Unexpected child of ' + parent.type);
    const shape = readElement(tag, !parent);
    if (ids.has(shape.id)) throw new Error('Duplicate SVG ID: ' + shape.id);
    ids.add(shape.id);
    if (parent) parent.children.push(shape);
    else root = shape;
    stack.push(shape);
  });
  const text = (value: string) => {
    const current = stack.at(-1);
    if (current?.type === 'text') current.attributes.text += value;
    else if (value.trim()) throw new Error('Unexpected text outside a text element');
  };
  parser.on('text', text);
  parser.on('cdata', text);
  parser.on('closetag', () => checkBox(stack.pop()!));
  parser.write(svg).close();
  if (!root) throw new Error('Missing SVG root');
  return root;
}
