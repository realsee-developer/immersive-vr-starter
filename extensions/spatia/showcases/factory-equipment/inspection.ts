export type InspectionStatus = 'not_checked' | 'checked' | 'needs_attention';
export interface InspectionRecord { status: InspectionStatus; note: string; checklist: boolean[] }
export type InspectionRecords = Record<string, InspectionRecord>;
export interface InspectionStore {
  load(): InspectionRecords | Promise<InspectionRecords>;
  save(records: InspectionRecords): void | Promise<void>;
}
export const emptyRecord = (): InspectionRecord => ({ status: 'not_checked', note: '', checklist: [false, false, false] });
export const storageKey = 'equipment-intelligence:5Dy8KVlYEi1EW9iAoe:v1';
export class LocalInspectionStore implements InspectionStore {
  private storage: Pick<Storage, 'getItem' | 'setItem'>;
  private ids: string[];
  constructor(storage: Pick<Storage, 'getItem' | 'setItem'>, ids: string[]) { this.storage = storage; this.ids = ids; }
  load(): InspectionRecords {
    const records: InspectionRecords = {};
    const raw = this.storage.getItem(storageKey);
    if (!raw) return records;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !('version' in parsed) || parsed.version !== 1 || !('records' in parsed)) throw new Error('Unsupported local inspection data.');
    const source = parsed.records;
    if (!source || typeof source !== 'object') throw new Error('Invalid local inspection data.');
    for (const id of this.ids) {
      const item = (source as Record<string, unknown>)[id];
      if (!item || typeof item !== 'object') continue;
      const row = item as Partial<InspectionRecord>;
      if (!['not_checked','checked','needs_attention'].includes(String(row.status)) || typeof row.note !== 'string') continue;
      records[id] = { status: row.status!, note: row.note.slice(0,1000), checklist: [0,1,2].map(i => row.checklist?.[i] === true) };
    }
    return records;
  }
  save(records: InspectionRecords) { this.storage.setItem(storageKey, JSON.stringify({ version: 1, records })); }
}
export function summarize(records: InspectionRecords, ids: string[]) {
  const checked = ids.filter(id => records[id]?.status === 'checked').length;
  const attention = ids.filter(id => records[id]?.status === 'needs_attention').length;
  return { total: ids.length, checked, attention, inspected: checked + attention,
    notes: ids.filter(id => records[id]?.note.trim()).length,
    percentage: ids.length ? Math.round((checked + attention) / ids.length * 100) : 0 };
}
