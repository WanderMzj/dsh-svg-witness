import { EditorService } from '../engine/src/application/EditorService.js';
import { EditorSession } from '../engine/src/application/EditorSession.js';
import { SvgCodec } from '../engine/src/svg/SvgCodec.js';
import { PluginHost } from '../engine/src/host/PluginHost.js';
import { PluginManifest } from '../engine/src/host/PluginManifest.js';
import * as builtin from '../engine/plugins/builtin-shapes/index.js';
import * as box from '../engine/plugins/shape-box/index.js';
import builtinManifest from '../engine/plugins/builtin-shapes/package.json' with { type: 'json' };
import boxManifest from '../engine/plugins/shape-box/package.json' with { type: 'json' };
import { EditorAdapter } from './EditorAdapter.js';

/** Owns the trusted assembly and a decoded baseline, never a replay's history. */
export class EditorFactory {
  readonly #host = new PluginHost(message => { throw new Error(message); });
  readonly #baseline;

  constructor(svg: string) {
    this.#host.activate('builtin-shapes', builtin, new PluginManifest(builtinManifest));
    this.#host.activate('shape-box', box, new PluginManifest(boxManifest));
    const codec = new SvgCodec(this.#host.registry.all('shapes'), {
      maxBytes: 65536, maxNodes: 128, maxDepth: 24,
    });
    const decoded = codec.decode(svg);
    if (decoded.warnings.length) throw new Error('Stable IDs required. ' + decoded.warnings[0]);
    this.#baseline = decoded.document;
  }

  open(): EditorAdapter {
    return new EditorAdapter(new EditorService(this.#host.registry, new EditorSession(this.#baseline)));
  }
}
