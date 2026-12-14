import type { ModelItem } from './model-contracts';

type Change = { before: ModelItem; after: ModelItem };
const copy = (item: ModelItem): ModelItem => ({ ...item, position: [...item.position] });

export function sameModelState(a: ModelItem, b: ModelItem): boolean {
  return a.id === b.id && a.name === b.name && a.placed === b.placed &&
    Math.abs(a.rotation - b.rotation) < 1e-7 && Math.abs(a.scale - b.scale) < 1e-7 &&
    a.position.every((value, index) => Math.abs(value - b.position[index]!) < 1e-7);
}

/** One record is one completed user action; transient pointer frames stay outside. */
export function createModelHistory(limit = 80) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('History limit must be positive.');
  let past: Change[] = [];
  let future: Change[] = [];
  return {
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    record(before: ModelItem, after: ModelItem) {
      if (before.id !== after.id) throw new Error('A model action cannot change its identity.');
      if (sameModelState(before, after)) return false;
      past.push({ before: copy(before), after: copy(after) });
      if (past.length > limit) past.shift();
      future = [];
      return true;
    },
    undo(): ModelItem | null {
      const change = past.pop();
      if (!change) return null;
      future.push(change);
      return copy(change.before);
    },
    redo(): ModelItem | null {
      const change = future.pop();
      if (!change) return null;
      past.push(change);
      return copy(change.after);
    },
    discard(id: string) {
      past = past.filter(change => change.before.id !== id);
      future = future.filter(change => change.before.id !== id);
    },
    clear() { past = []; future = []; },
  };
}
