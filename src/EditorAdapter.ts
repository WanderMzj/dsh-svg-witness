import type { EditorService } from '../engine/src/application/EditorService.js';
import { EditRequests } from '../engine/src/application/EditRequests.js';
import { PreservedAttributes } from '../engine/src/domain/PreservedAttributes.js';
import { DocumentView } from './DocumentView.js';
import type { Operation } from './schema.js';

type Commands = { [K in Operation['op']]: Extract<Operation, { op: K }> };
type Action<K extends keyof Commands> = { [P in K]: Commands[P] & { op: P } }[K];

/** Only the typed command table can reach the in-memory editor. */
export class EditorAdapter {
  readonly #requests = new EditRequests();
  readonly #actions: { [K in keyof Commands]: (action: Commands[K]) => void } = {
    undo: () => this.editor.undo(),
    redo: () => this.editor.redo(),
    set: a => {
      PreservedAttributes.assertXmlText(a.value);
      this.editor.execute(this.#requests.set(a.id, a.attribute, a.value));
    },
    move: a => this.editor.execute(this.#requests.move(a.id, a.dx, a.dy)),
    scale: a => this.editor.execute(this.#requests.scale(a.id, a.factor)),
    delete: a => this.editor.execute(this.#requests.remove(a.id)),
    group: a => {
      PreservedAttributes.assertXmlText(a.id);
      this.editor.execute(this.#requests.group(a.id, a.members));
    },
    ungroup: a => this.editor.execute(this.#requests.ungroup(a.id)),
    addto: a => this.editor.execute(this.#requests.addTo(a.parent, a.id)),
    front: a => this.editor.execute(this.#requests.front(a.id)),
    back: a => this.editor.execute(this.#requests.back(a.id)),
  };

  constructor(private readonly editor: EditorService) {}

  snapshot() { return new DocumentView(this.editor.getDocument()); }

  execute<K extends keyof Commands>(action: Action<K>) {
    this.#actions[action.op](action);
  }
}
