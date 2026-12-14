export type ModelPosition = [number, number, number];
export type ModelTool = 'move' | 'rotate';
export interface ModelItem {
  id: string;
  name: string;
  position: ModelPosition;
  rotation: number;
  scale: number;
  placed: boolean;
}
export interface ModelEditorState {
  items: ModelItem[];
  selectedId: string | null;
  placingId: string | null;
  busy: boolean;
  storage: 'loading' | 'saved' | 'saving' | 'unavailable';
  message: string;
  error: string;
  tool: ModelTool;
  dragging: boolean;
  canUndo: boolean;
  canRedo: boolean;
  floorSnap: boolean;
}
export const initialModelEditorState: ModelEditorState = {
  items: [], selectedId: null, placingId: null, busy: false,
  storage: 'loading', message: '', error: '',
  tool: 'move', dragging: false, canUndo: false, canRedo: false, floorSnap: true,
};
export type ModelPatch = Partial<Pick<ModelItem, 'name' | 'position' | 'rotation' | 'scale'>>;
export interface ModelFocusTarget { center: ModelPosition; size: ModelPosition; front: ModelPosition }
export interface ModelEditor {
  getFocusTarget(id: string): ModelFocusTarget | null;
  rebaseProject(version: number): Promise<void>;
  setLabels(labels: Record<string, string>): void;
  importFile(file: File): Promise<void>;
  select(id: string): void;
  place(id: string): void;
  cancelPlacement(): void;
  update(id: string, patch: ModelPatch): void;
  remove(id: string): Promise<void>;
  setActive(active: boolean): void;
  setTool(tool: ModelTool): void;
  setFloorSnap(value: boolean): void;
  undo(): void;
  redo(): void;
  dispose(): void;
}
