import type { ModelItem, ModelPatch, ModelPosition } from './model-contracts';

const finiteCoordinate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1_000_000;

export function copyModelItem(item: ModelItem): ModelItem {
  return { ...item, position: [...item.position] };
}

/** Validate both form edits and untrusted browser storage before touching Three. */
export function applyModelPatch(item: ModelItem, patch: ModelPatch): ModelItem {
  const next = copyModelItem(item);
  if (patch.name !== undefined) {
    if (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.length > 120) {
      throw new Error('模型名称须为 1 至 120 个字符。');
    }
    next.name = patch.name.trim();
  }
  if (patch.position !== undefined) {
    if (!Array.isArray(patch.position) || patch.position.length !== 3 || !patch.position.every(finiteCoordinate)) {
      throw new Error('位置须为有效的 X、Y、Z 米制坐标。');
    }
    next.position = [...patch.position] as ModelPosition;
  }
  if (patch.rotation !== undefined) {
    if (typeof patch.rotation !== 'number' || !Number.isFinite(patch.rotation)) {
      throw new Error('旋转角度须为有效数字。');
    }
    next.rotation = ((patch.rotation % 360) + 360) % 360;
  }
  if (patch.scale !== undefined) {
    if (typeof patch.scale !== 'number' || !Number.isFinite(patch.scale) || patch.scale < 0.001 || patch.scale > 1_000) {
      throw new Error('缩放比例须在 0.001 至 1000 之间。');
    }
    next.scale = patch.scale;
  }
  return next;
}

export function readStoredModelItem(value: unknown): ModelItem {
  if (!value || typeof value !== 'object') throw new Error('模型保存数据无效。');
  const input = value as Record<string, unknown>;
  if (typeof input.id !== 'string' || !input.id || input.id.length > 128 || typeof input.placed !== 'boolean') {
    throw new Error('模型保存数据无效。');
  }
  if (input.name === undefined || input.position === undefined || input.rotation === undefined || input.scale === undefined) {
    throw new Error('模型保存数据不完整。');
  }
  return applyModelPatch({
    id: input.id, name: '模型', position: [0, 0, 0], rotation: 0, scale: 1, placed: input.placed,
  }, {
    name: input.name as string,
    position: input.position as ModelPosition,
    rotation: input.rotation as number,
    scale: input.scale as number,
  });
}
