import type { ModelItem } from './model-contracts';

export interface StoredModel extends ModelItem {
  workCode: string;
  blob: Blob;
}

export interface ModelStorage {
  list(workCode: string): Promise<unknown[]>;
  readProject(workCode: string): Promise<{ records: unknown[]; seeded: boolean; pendingIds: string[] }>;
  seed(workCode: string, records: StoredModel[], pendingIds?: string[]): Promise<void>;
  rebase(from: string, to: string, records: StoredModel[]): Promise<void>;
  put(value: StoredModel): Promise<void>;
  remove(workCode: string, id: string): Promise<void>;
  close(): void;
}

/** Store only the GLB, its placement and the non-secret Work identifier. */
export function createModelStorage(): ModelStorage {
  let opening: Promise<IDBDatabase> | undefined;
  let database: IDBDatabase | undefined;
  let closed = false;
  const open = () => {
    if (closed) return Promise.reject(new Error('模型存储已关闭。'));
    return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('此浏览器未提供本地模型存储。'));
        return;
      }
      const request = indexedDB.open('realsee-local-models', 1);
      let rejected = false;
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('models', { keyPath: ['workCode', 'id'] });
        store.createIndex('workCode', 'workCode');
      };
      request.onerror = () => reject(request.error ?? new Error('无法打开本地模型存储。'));
      request.onblocked = () => {
        rejected = true;
        reject(new Error('本地模型存储被其他页面占用，请关闭其他页面后重试。'));
      };
      request.onsuccess = () => {
        if (closed || rejected) {
          request.result.close();
          reject(new Error('本地模型存储已关闭。'));
          return;
        }
        database = request.result;
        database.onversionchange = () => { database?.close(); closed = true; };
        resolve(database);
      };
    });
  };

  async function write(action: (store: IDBObjectStore) => void) {
    const db = await open();
    if (closed) throw new Error('本地模型存储已关闭。');
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('models', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('本地模型保存失败。'));
      transaction.onerror = () => reject(transaction.error ?? new Error('本地模型保存失败。'));
      try { action(transaction.objectStore('models')); }
      catch (error) { transaction.abort(); reject(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  async function readRecords(workCode: string): Promise<Array<{ id?: string; projectSeed?: boolean; pendingIds?: unknown }>> {
    const db = await open();
    if (closed) throw new Error('本地模型存储已关闭。');
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('models', 'readonly');
      const request = transaction.objectStore('models').index('workCode').getAll(IDBKeyRange.only(workCode));
      request.onerror = () => reject(request.error ?? new Error('无法读取已保存的模型。'));
      transaction.onabort = () => reject(transaction.error ?? new Error('无法读取已保存的模型。'));
      transaction.oncomplete = () => resolve(request.result);
    });
  }

  return {
    async readProject(workCode) {
      const values = await readRecords(workCode);
      const marker = values.find(record => record.id === '__project_seed__');
      return {
        records: values.filter(record => record.id !== '__project_seed__'),
        seeded: marker?.projectSeed === true,
        pendingIds: Array.isArray(marker?.pendingIds)
          ? marker.pendingIds.filter((id): id is string => typeof id === 'string') : [],
      };
    },
    async seed(workCode, records, pendingIds = []) {
      // Only successfully decoded, newly fetched assets are supplied here.
      // A marker with pending IDs retries missing assets without resurrecting
      // intentionally deleted exhibits or overwriting existing cached drafts.
      await write(store => {
        records.forEach(record => store.put(record));
        store.put({ workCode, id: '__project_seed__', projectSeed: true, pendingIds: [...pendingIds] });
      });
    },
    async rebase(from, to, records) {
      const db = await open();
      if (closed) throw new Error('本地模型存储已关闭。');
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('models', 'readwrite');
        const store = transaction.objectStore('models');
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('本地草稿迁移失败。'));
        transaction.onerror = () => reject(transaction.error ?? new Error('本地草稿迁移失败。'));
        const fail = (error: unknown) => { transaction.abort(); reject(error instanceof Error ? error : new Error(String(error))); };
        const clear = (key: string, done: () => void) => {
          const cursor = store.index('workCode').openCursor(IDBKeyRange.only(key));
          cursor.onsuccess = () => {
            try {
              if (cursor.result) { cursor.result.delete(); cursor.result.continue(); }
              else done();
            } catch (error) { fail(error); }
          };
        };
        const save = () => {
          records.forEach(record => store.put({ ...record, workCode: to }));
          store.put({ workCode: to, id: '__project_seed__', projectSeed: true, pendingIds: [] });
        };
        // Deletion and the new snapshot commit atomically. A failed migration
        // leaves the old draft intact, rather than exposing a half-written key.
        clear(from, () => from === to ? save() : clear(to, save));
      });
    },
    async list(workCode) { return (await readRecords(workCode)).filter(record => record.id !== '__project_seed__'); },
    put: (value) => write((store) => { store.put(value); }),
    remove: (workCode, id) => write((store) => { store.delete([workCode, id]); }),
    close() { closed = true; database?.close(); },
  };
}
