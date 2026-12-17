// Optional smoke test overlay. Run the installed tools through the host pipeline.
import assert from 'node:assert/strict';
import input from '../examples/undo.json' with { type: 'json' };
import expected from '../examples/undo.result.json' with { type: 'json' };

export const inject = ['tools'];
export const name = 'svg-witness-probe';
export async function apply(ctx) {
  // Tool service injection can precede the registration of the native root.
  for (let i = 0; i < 100; i++) {
    try {
      if (ctx.tools.get('svg_trace_reduce')) break;
    } catch (error) {
      if (!String(error).includes('selected tool registry is unavailable')) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  async function invoke(name, args) {
    const { results } = await ctx.tools.execute({
      calls: [{type:'tool-call', id:'probe-' + name, name, arguments:JSON.stringify(args)}],
      signal: AbortSignal.timeout(5000),
    });
    const { result } = results[0];
    assert.equal(result.isError, false, result.error?.message);
    return JSON.parse(result.content[0].text);
  }
  const result = {};
  for (const name of ['svg_trace_check','svg_trace_reduce']) {
    result[name] = await invoke(name, input);
    const zero = await invoke(name, {...input,operations:[{op:'set',id:'n1-rect',attribute:'x',value:'-0'}]});
    assert.equal(zero.firstViolation.changes[0].after,0);
  }
  assert.deepEqual(result, expected);
  const check = result.svg_trace_check;
  const reduced = result.svg_trace_reduce;
  assert.equal(check.firstViolation.step, 3);
  assert.deepEqual(check.remainingViolations, []);
  assert.deepEqual(reduced.originalSteps, [3]);
  assert.equal(reduced.verified, true);
  const replay = await invoke('svg_trace_check',{...input,operations:reduced.reduced});
  assert.deepEqual(replay.firstViolation.changes,check.firstViolation.changes);
  assert.equal(replay.firstViolation.step, 1);
  assert.equal(replay.remainingViolations.length, 2);
  const group = await invoke('svg_trace_check',{
    svg:input.svg,
    operations:[{op:'group',id:'flow',members:['n1','n2']},{op:'set',id:'flow',attribute:'fill',value:'red'}],
    allow:[{id:'',attribute:'@children'},{id:'n1',attribute:'@parent'},{id:'n2',attribute:'@parent'},{id:'flow',attribute:'@node'}],
  });
  assert.deepEqual(group.remainingViolations,[{id:'flow',attribute:'fill',before:null,after:'red'}]);
  const large = {
    svg:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><text id="t" x="2" y="3">'+'A'.repeat(40000)+'</text></svg>',
    allow:[],operations:[{op:'set',id:'t',attribute:'text',value:'B'.repeat(28000)},{op:'undo'}],
  };
  const short = await invoke('svg_trace_reduce',large);
  assert.equal(short.reason,'report-limit');
  const rechecked = await invoke('svg_trace_check',{...large,operations:short.reduced});
  assert.deepEqual(rechecked.firstViolation.changes,short.firstViolation.changes);
  console.log('SVG_WITNESS_OK', JSON.stringify({
    firstViolation: check.firstViolation, remainingViolations: check.remainingViolations,
    finalChanges: check.finalChanges, originalSteps: reduced.originalSteps,
    reduced: reduced.reduced, verified: reduced.verified,
  }));
}
