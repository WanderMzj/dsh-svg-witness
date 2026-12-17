import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import Tools from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';
import * as plugin from '../lib/src/index.js';
import { Trace } from '../lib/src/Trace.js';
import { TraceReducer } from '../lib/src/TraceReducer.js';
import example from '../examples/undo.json' with { type: 'json' };

const ctx = new Context();
// Only the prompt sink is a test double. Use the shipped registry, validation and lifecycle.
ctx.provide('systemPrompt', { tools() {} });
await ctx.plugin(Tools).await();
ctx.tools.setRoot(new NativeToolRegistry());
let fork = await ctx.plugin(plugin).await();
const exec = { signal: new AbortController().signal };
const check = input => ctx.tools.get('svg_trace_check').execute(input, exec);
const reduce = input => ctx.tools.get('svg_trace_reduce').execute(input, exec);
const move = example.operations[2];
const edit = example.operations[0];
const undo = { op: 'undo' };
const redo = { op: 'redo' };
const group = { op: 'group', id: 'flow', members: ['n1', 'n2'] };
const grouping = [{id:'',attribute:'@children'}, {id:'flow',attribute:'@node'},
  {id:'n1',attribute:'@parent'}, {id:'n2',attribute:'@parent'}];
const paint = value => ({op:'set',id:'flow',attribute:'fill',value});

// Use the host's raw JSON call, result validation and rendering, just as a model would.
async function pipeline(input, name = 'svg_trace_check') {
  const { results } = await ctx.tools.execute({
    calls: [{type:'tool-call',id:'probe',name,arguments:JSON.stringify(input)}],
    signal: AbortSignal.timeout(5000),
  });
  const { result } = results[0];
  assert.equal(result.isError, false, result.error?.message);
  return JSON.parse(result.content[0].text);
}

test('Cordis unload removes both definitions and a remount is clean', async () => {
  assert.deepEqual(ctx.tools.getAll().map(t => t.name), ['svg_trace_check', 'svg_trace_reduce']);
  await fork.dispose();
  assert.equal(ctx.tools.getAll().length, 0);
  fork = await ctx.plugin(plugin).await();
  assert.equal(ctx.tools.getAll().length, 2);
});

test('the final document alone hides a temporary out-of-scope move', async () => {
  const before = structuredClone(example);
  const r = await check(example);
  assert.equal(r.verdict, 'violation');
  assert.equal(r.violations, 1);
  assert.equal(r.firstViolation.step, 3);
  assert.deepEqual(r.firstViolation.changes.map(c => [c.id,c.attribute,c.before,c.after]),
    [['n1-rect','x',120,130],['n1-label','x',140,150]]);
  assert.equal(r.events[3].historyTarget, 3);
  assert.ok(r.events[3].changes.every(c => c.status === 'restored'));
  assert.deepEqual(r.remainingViolations, []);
  assert.equal(r.finalChanges[0].after, '完成');
  assert.deepEqual(example, before);
  const rendered = ctx.tools.get('svg_trace_check').output.render(example, r);
  assert.deepEqual(JSON.parse(rendered[0].text), r);
});

test('box propagation recognizes label and fill independently', async () => {
  const input = { ...example, operations: [edit,{op:'set',id:'n2',attribute:'fill',value:'red'}] };
  const result = await check(input);
  assert.equal(result.firstViolation.changes[0].id, 'n2-rect');
  assert.equal(result.events[0].changes[0].status, 'allowed');
  const pass = await check({ ...input, allow: [...example.allow, {id:'n2',attribute:'fill'}] });
  assert.equal(pass.verdict, 'pass');
  assert.equal(pass.firstViolation, null);
});

test('omitted rules observe, empty rules protect, and op restricts the producer', async () => {
  const args = {svg:example.svg,operations:[edit]};
  assert.equal((await check(args)).verdict, 'observed');
  assert.equal((await reduce(args)).reduced, null);
  assert.equal((await check({...args,allow:[]})).verdict, 'violation');
  assert.equal((await check({...args,allow:[{...example.allow[0],op:'move'}]})).verdict, 'violation');
  assert.equal((await reduce({...args,allow:example.allow})).verdict, 'pass');
});

test('redo reintroduces a violation and identifies its original edit', async () => {
  const r = await check({...example,operations:[move,undo,redo]});
  assert.equal(r.events[2].historyTarget,1);
  assert.equal(r.violations,2);
  assert.equal(r.remainingViolations.length,2);
});

test('grouping exposes parent, node and sibling ordering changes', async () => {
  const r = await check({...example,operations:[group,undo]});
  const changes = r.firstViolation.changes;
  assert.ok(changes.some(c => c.id==='n2' && c.attribute==='@parent' && c.after==='flow'));
  assert.ok(changes.some(c => c.id==='flow' && c.attribute==='@node'));
  assert.ok(changes.some(c => c.id==='' && c.attribute==='@children'));
  assert.deepEqual(r.finalChanges,[]);
});

test('delete tracks every removed component, not just its group', async () => {
  const r = await check({...example,operations:[{op:'delete',id:'n2'}]});
  assert.deepEqual(r.finalChanges.filter(c=>c.attribute==='@node').map(c=>c.id),['n2','n2-rect','n2-label']);
});

test('reordering produces only a children list change', async () => {
  const r = await check({...example,operations:[{op:'front',id:'n1'}]});
  assert.deepEqual(r.finalChanges,[{id:'',attribute:'@children',before:['n1','n2'],after:['n2','n1']}]);
});

test('reducer proves the same physical changes in the returned sequence', async () => {
  const r = await reduce(example);
  assert.deepEqual(r.originalSteps,[3]);
  assert.equal(r.verified,true);
  const copy = await check({...example,operations:r.reduced});
  assert.deepEqual(copy.firstViolation.changes,r.firstViolation.changes);
});

test('reducer retains group prerequisites and rejects broken candidate histories', async () => {
  const allow = [{id:'',attribute:'@children'},{id:'flow',attribute:'@node'},
    {id:'n1',attribute:'@parent'},{id:'n2',attribute:'@parent'},...example.allow];
  const r = await reduce({...example,allow,operations:[edit,group,{...move,id:'flow'},undo]});
  assert.deepEqual(r.originalSteps,[2,3]);
});

test('same field but a different prior value cannot substitute for the witness', async () => {
  const x = {op:'set',id:'n1-rect',attribute:'x',value:'125'};
  const r = await reduce({...example,allow:[...example.allow,{id:x.id,attribute:'x',op:'set'}],
    operations:[edit,x,move]});
  assert.deepEqual(r.originalSteps,[2,3]);
});

test('history cannot be redirected to a different edit when reducing', async () => {
  const r = await reduce({...example,allow:[{...example.allow[0],op:'set'}],
    operations:[edit,example.operations[1],undo]});
  assert.deepEqual(r.originalSteps,[1,2,3]);
  assert.equal(r.firstViolation.historyTarget,2);
});

test('a rule for a later group stays valid in the reduced trace', async () => {
  const input = {...example,allow:[{id:'flow',attribute:'@node'}],operations:[move,group]};
  const r = await reduce(input);
  assert.deepEqual(r.originalSteps,[1,2]);
  assert.equal((await check({...input,operations:r.reduced})).firstViolation.step,1);
});

test('budget exhaustion yields only a verified sequence', () => {
  const r = new TraceReducer(0).reduce(new Trace(example));
  assert.equal(r.reason,'budget');
  assert.deepEqual(r.originalSteps,[1,2,3,4]);
  assert.equal(r.verified,true);
  assert.equal(new TraceReducer(96,0).reduce(new Trace(example)).reason,'budget');
});

test('invalid operations are errors with original indices, never successful audits', async () => {
  await assert.rejects(reduce({...example,operations:[move,{...edit,id:'missing'}]}),/step 2.*no such shape/);
  await assert.rejects(check({...example,operations:[undo]}),/step 1.*undo/);
  await assert.rejects(check({...example,operations:[{op:'delete',id:'n1-rect'}]}),/step 1/);
  assert.equal((await check(example)).firstViolation.step,3);
});

test('tool schema rejects IO, incomplete commands, invalid types and extra permissions', async () => {
  for (const op of [{op:'save',path:'out.svg'},{op:'move',id:'n2'},{...move,dx:'1'},{...move,shell:'no'}])
    await assert.rejects(check({...example,operations:[op]}));
  await assert.rejects(check({...example,allowed:[]}),/Unknown trace parameter/);
  await assert.rejects(check({...example,allow:[{id:'n2'}]}));
});

test('require explicit unique IDs, reject DTDs and cap workloads', async () => {
  await assert.rejects(check({...example,svg:example.svg.replace('id="n1-rect"','')}));
  await assert.rejects(check({...example,svg:example.svg.replace('id="n1"','id="n2"')}));
  await assert.rejects(check({...example,svg:'<!DOCTYPE svg>'+example.svg}));
  await assert.rejects(check({...example,operations:Array(65).fill(edit)}),/limits/);
  await assert.rejects(check({...example,svg:' '.repeat(65537)}),/limit/);
});

test('separate calls do not share state, cancellation is honored', async () => {
  const [a,b] = await Promise.all([check(example),check({...example,operations:[]})]);
  assert.equal(a.verdict,'violation');
  assert.deepEqual(b.finalChanges,[]);
  await assert.rejects(ctx.tools.get('svg_trace_check').execute(example,{signal:AbortSignal.abort()}), /abort/i);
});

test('reject misspelled rule targets and oversized identifiers', async () => {
  await assert.rejects(check({...example,allow:[{id:'typo',attribute:'label'}]}),/Unknown rule target/);
  await assert.rejects(check({...example,svg:example.svg.replace('id="n1"','id="'+ 'a'.repeat(257) +'"').replace('data-kind="box"','')}),/256/);
});

test('reparenting, scale, back and ungroup operate through the existing editor', async () => {
  const svg = '<svg width="100" height="100" xmlns="http://www.w3.org/2000/svg"><g id="g"><g id="child"><circle id="c" cx="5" cy="6" r="3"/></g></g><rect id="r" x="0" y="0" width="2" height="2"/></svg>';
  const r = await check({svg,operations:[
    {op:'ungroup',id:'child'},{op:'addto',id:'r',parent:'g'},
    {op:'back',id:'r'},{op:'scale',id:'g',factor:2},
  ]});
  assert.equal(r.verdict,'observed');
  assert.ok(r.finalChanges.some(c=>c.id==='c' && c.attribute==='r' && c.after===6));
  assert.ok(r.finalChanges.some(c=>c.id==='r' && c.attribute==='@parent' && c.after==='g'));
});

test('new group keeps unauthorized styles and ordering in the residual report', async () => {
  const r = await pipeline({...example,allow:grouping,operations:[group,paint('red'),{op:'front',id:'n1'}]});
  assert.equal(r.violations,2);
  assert.deepEqual(r.remainingViolations, [
    {id:'flow',attribute:'@children',before:['n1','n2'],after:['n2','n1']},
    {id:'flow',attribute:'fill',before:null,after:'red'},
  ]);
});

test('undo to an intermediate group style does not count as restoring the creation state', async () => {
  const allow = [...grouping,{id:'flow',attribute:'fill',op:'set'}];
  const input = {...example,allow,operations:[group,paint('red'),paint('blue'),undo]};
  const r = await pipeline(input);
  assert.equal(r.verdict,'violation');
  assert.equal(r.firstViolation.step,4);
  assert.equal(r.remainingViolations[0].after,'red');
  const restored = await pipeline({...input,operations:[...input.operations,undo]});
  assert.equal(restored.events.at(-1).changes[0].status,'restored');
  assert.deepEqual(restored.remainingViolations,[]);
});

test('group creation baselines are local to a replay and follow redo', async () => {
  const input = {...example,allow:grouping,operations:[group,paint('red'),undo,undo,redo,redo]};
  const result = await pipeline(input);
  assert.equal(result.remainingViolations[0].after,'red');
  const reduced = await pipeline(input,'svg_trace_reduce');
  assert.deepEqual(reduced.originalSteps,[1,2]);
  assert.deepEqual((await pipeline({...input,operations:reduced.reduced})).remainingViolations,result.remainingViolations);
});

test('a recreated group does not inherit unresolved fields of a previous group with the same ID', async () => {
  const svg = example.svg.replace('<g ', '<g id="root"><g ').replace('</svg>', '</g></svg>');
  const allow = [...grouping,{id:'root',attribute:'@children'},{id:'flow',attribute:'@children',op:'back'}];
  const operations = [group,{op:'front',id:'n1'},{op:'ungroup',id:'flow'},group,{op:'back',id:'n1'}];
  const result = await pipeline({svg,allow,operations});
  assert.equal(result.firstViolation.step,2);
  assert.deepEqual(result.remainingViolations,[]);
  const restored = await pipeline({svg,allow,operations:[...operations,undo,undo,undo]});
  assert.equal(restored.remainingViolations[0].attribute,'@children');
});

test('negative zero from the baseline and string numeric edits survives both DSH output checks', async () => {
  const inputs = [
    {...example,operations:[{op:'set',id:'n1-rect',attribute:'x',value:'-0'}]},
    {...example,svg:example.svg.replace('x="120"','x="-0"'),operations:[move]},
  ];
  for (const name of ['svg_trace_check','svg_trace_reduce']) {
    for (const [i,input] of inputs.entries()) {
      const report = await pipeline(input,name);
      assert.equal(report.firstViolation.changes[0][i ? 'before':'after'],0);
    }
  }
});

test('verified reductions are consumable by the complete check pipeline even near the report limit', async () => {
  const input = {
    svg:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><text id="t" x="2" y="3">'+'A'.repeat(40000)+'</text></svg>',
    allow:[], operations:[{op:'set',id:'t',attribute:'text',value:'B'.repeat(28000)},undo],
  };
  const original = await pipeline(input);
  const result = await pipeline(input,'svg_trace_reduce');
  assert.equal(result.reason,'report-limit');
  assert.deepEqual(result.originalSteps,[1,2]);
  assert.equal(result.verified,true);
  const checked = await pipeline({...input,operations:result.reduced});
  assert.deepEqual(checked.firstViolation.changes,original.firstViolation.changes);
});

test('reject text edits that cannot be serialized as XML', async () => {
  await assert.rejects(check({...example,operations:[{...edit,value:'\u0001'}]}),/invalid XML/);
});

test('a group recreated from a baseline ID uses its own creation fields and undo history', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g id="outer"><g id="flow" fill="red"><circle id="n1" cx="30" cy="30" r="10"/><rect id="n2" x="10" y="15" width="3" height="5"/></g></g></svg>';
  const allow = [...grouping, {id:'outer',attribute:'@children'}];
  const operations = [{op:'ungroup',id:'flow'},group,paint('red')];
  const input = {svg,allow,operations};
  const denied = await pipeline(input);
  assert.equal(denied.firstViolation.step,3);
  assert.deepEqual(denied.remainingViolations,[{id:'flow',attribute:'fill',before:null,after:'red'}]);
  const restored = await pipeline({...input,operations:[...operations,undo]});
  assert.equal(restored.violations,1);
  assert.equal(restored.events[3].changes[0].status,'restored');
  assert.deepEqual(restored.remainingViolations,[]);
  const consent = {...input,allow:[...allow,{id:'flow',attribute:'fill',op:'set'}],operations:[...operations,undo]};
  assert.equal((await pipeline(consent)).verdict,'pass');
  assert.equal((await pipeline(consent,'svg_trace_reduce')).reduced,null);
  const original = await pipeline({...input,operations:[...operations,undo,undo,undo]});
  assert.deepEqual(original.finalChanges,[]);
  const again = await pipeline({...input,operations:[...operations,undo,undo,undo,redo,redo,redo]});
  assert.deepEqual(again.remainingViolations,denied.remainingViolations);
});

test.after(async () => { await ctx.fiber.dispose(); });
