import type { Context } from '@deepseek-ai/cordis';
import { defineTool, type InferValue } from '@deepseek-ai/dsh-tools';
import { parameters, type Input } from './schema.js';
import { Trace } from './Trace.js';
import { TraceReducer } from './TraceReducer.js';
import { ReportBuilder } from './ReportBuilder.js';

export const name = 'dsh-svg-witness';
export const inject = ['tools'];

function tool(name: string, description: string, run: (input: Input) => InferValue<{type: 'json'}>) {
  return defineTool({
    name, description, parameters,
    output: {
      schema: { type: 'json' },
      render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(input, context) {
      context.signal.throwIfAborted();
      return ReportBuilder.checked(run(input));
    },
  });
}

export function apply(ctx: Context) {
  ctx.tools.register(tool('svg_trace_check',
    'Replay SVG edits and report the first change outside the allowed scope, even if later undone. Omit allow if the user has not specified a scope.',
    args => new Trace(args).replay()));
  ctx.tools.register(tool('svg_trace_reduce',
    'Find and verify a sequence of edits that reproduces the first out-of-scope change. Use the same svg, operations and allow rules as svg_trace_check.',
    args => new TraceReducer().reduce(new Trace(args))));
}
