import { cpSync } from 'node:fs';

// The pinned upstream package distributes TypeScript. Stage only the engine sources
// and two providers outside node_modules so tsc emits their runtime dependencies.
for (const path of ['src', 'plugins/builtin-shapes', 'plugins/shape-box']) {
  cpSync(new URL('../node_modules/svg-editor-lab/' + path, import.meta.url),
    new URL('../engine/' + path, import.meta.url), { recursive: true });
}
