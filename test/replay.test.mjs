import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trace } from '../dist/Trace.js';

const wrap = content => '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' + content + '</svg>';
const rect = '<rect id="r" x="2" y="3" width="4" height="5"/>';
const dot = '<circle id="c" cx="5" cy="6" r="7"/>';
const svg = wrap('<g id="g">' + rect + dot + '</g>');
const run = (input, operations = []) => new Trace({ svg: input, operations, allow: [] }).replay();
const move = { op: 'move', id: 'g', dx: 2, dy: -1 };
const undo = { op: 'undo' };
const redo = { op: 'redo' };

test('parse SVG namespaces, px units, escaped text and CDATA into editable fields', () => {
  const source = wrap('<text id="t" x="2px" y="3">A &amp; B<![CDATA[ <C>]]></text>')
    .replace('width="100"', 'width="100px" viewBox="0,0,100,100"');
  const r = run(source, [{ op: 'set', id: 't', attribute: 'text', value: '改' }]);
  assert.deepEqual(r.finalChanges, [{ id: 't', attribute: 'text', before: 'A & B <C>', after: '改' }]);
});

test('reject non-inert markup and malformed input before replay', () => {
  for (const source of [
    svg.replace('width="100"', 'width="100" viewBox="0,,0,100,100"'),
    svg.replace('<svg ', '<svg xmlns:q="urn:unknown" '),
    svg.replace('x="2"', 'x="2" fill="url(#resource)"'),
    svg.replace('x="2"', 'x="2" onclick="run()"'),
    svg.replace('x="2"', 'x="2" transform="scale(2)"'),
    svg.replace('x="2"', 'x="2em"'), svg.replace('r="7"', 'r="-1"'),
    svg.replace('id="g"', 'id="g" data-kind="box"'),
    wrap('<script/>'), wrap('<image href="file.png"/>'), '<?demo test?>' + svg,
  ]) assert.throws(() => run(source), source);
});

test('node and depth budgets include the canvas', () => {
  const branch = n => Array.from({length:n}, (_, i) => '<g id="g' + i + '">');
  const nested = n => wrap(branch(n).join('') + '</g>'.repeat(n));
  const wide = n => wrap(branch(n).map(s => s + '</g>').join(''));
  assert.doesNotThrow(() => run(nested(23)));
  assert.doesNotThrow(() => run(wide(127)));
  assert.throws(() => run(nested(24)), /limit/);
  assert.throws(() => run(wide(128)), /limit/);
});

test('translate coordinates, then scale positions and dimensions while preserving stroke', () => {
  const source = wrap('<g id="g"><ellipse id="e" cx="2" cy="3" rx="4" ry="5" stroke-width="2"/>' +
    '<line id="l" x1="1" y1="2" x2="3" y2="4"/></g>');
  const result = run(source, [move, { op:'scale', id:'g', factor:2 }]);
  assert.deepEqual(result.finalChanges.map(c => [c.attribute,c.after]), [
    ['cx',8],['cy',4],['rx',8],['ry',10],['x1',6],['x2',10],['y2',6],
  ]);
  assert.throws(() => run(source, [{op:'scale',id:'e',factor:0}]), /step 1/);
  assert.throws(() => run(source, [{op:'scale',id:'l',factor:Number.MAX_VALUE}]), /step 1/);
});

test('group selection across containers keeps document order at the common parent', () => {
  const source = wrap('<g id="g">' + rect + '</g>' + dot);
  const result = run(source, [{op:'group',id:'pair',members:['c','r']},{op:'front',id:'r'}]);
  const change = result.events[1].changes[0];
  assert.deepEqual(change.before,['r','c']);
  assert.deepEqual(change.after,['c','r']);
  assert.deepEqual(result.finalChanges.find(c => c.id === '').after,['pair','g']);
  assert.throws(() => run(source, [{op:'group',id:'bad',members:['g','r']}]), /step 1/);
  assert.throws(() => run(source, [{op:'group',id:'bad',members:['c','c']}]), /step 1/);
});

test('cycles and invalid parent changes are rejected without mutating the initial tree', () => {
  const trace = new Trace({svg:wrap('<g id="outer"><g id="g">' + rect + '</g></g>'),operations:[move]});
  const ok = trace.replay();
  assert.throws(() => trace.replay([{step:1,operation:{op:'addto',id:'outer',parent:'g'}}]), /cycle/);
  assert.deepEqual(trace.replay(),ok);
});

test('replaying a branch discards redo and preserves no-op history entries', () => {
  assert.throws(() => run(svg,[move,undo,move,redo]), /step 4.*redo/);
  const noop = {...move,dx:0,dy:0};
  const r = run(svg,[move,noop,undo,undo,redo]);
  assert.deepEqual(r.events.map(e => e.historyTarget), [null,null,2,1,1]);
  assert.deepEqual(r.finalChanges,run(svg,[move]).finalChanges);
});
