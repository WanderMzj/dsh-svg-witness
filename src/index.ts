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
    'Replay supplied SVG edits in memory. Find the first unauthorized effect, including changes later undone. Never infer permissions.',
    args => new Trace(args).replay()));
  ctx.tools.register(tool('svg_trace_reduce',
    'Shrink an SVG edit sequence to a verified reproducer of its first scope violation. Supply the same baseline, operations and allow rules as svg_trace_check.',
    args => new TraceReducer().reduce(new Trace(args))));
}
