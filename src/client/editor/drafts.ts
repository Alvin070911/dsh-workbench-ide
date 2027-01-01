export interface LocalDraft {
  key: string;
  sessionId: string;
  workspaceRoot: string;
  path: string;
  content: string;
  version: string | null;
  updatedAt: number;
}

export function localDraftKey(sessionId: string, workspaceRoot: string, path: string): string {
  return JSON.stringify([sessionId, workspaceRoot, path]);
}

/**
 * Opt-in, browser-local draft persistence. The store is intentionally separate
 * from Host files and never sends draft content over the network.
 */
export class LocalDraftStore {
  private database?: Promise<IDBDatabase>;

  private open(): Promise<IDBDatabase> {
    if (this.database) return this.database;
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('This browser does not provide IndexedDB.'));
        return;
      }
      const request = indexedDB.open('dsh-workbench-ide-local-drafts', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'key' });
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.database = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error('Unable to open local draft storage.'));
      request.onblocked = () => reject(new Error('Local draft storage is blocked by another application tab.'));
    }).catch(error => {
      this.database = undefined;
      throw error;
    });
    this.database = pending;
    return pending;
  }

  private async transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('drafts', mode);
      const request = run(transaction.objectStore('drafts'));
      let result!: T;
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        reject(error instanceof Error ? error : new Error('Local draft storage failed.'));
      };
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => fail(request.error);
      transaction.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      transaction.onerror = () => fail(transaction.error);
      transaction.onabort = () => fail(transaction.error);
    });
  }

  async get(key: string): Promise<LocalDraft | undefined> {
    return this.transact<LocalDraft | undefined>('readonly', store => store.get(key));
  }

  async put(draft: LocalDraft): Promise<void> {
    await this.transact<IDBValidKey>('readwrite', store => store.put(draft));
  }

  async delete(key: string): Promise<void> {
    await this.transact<undefined>('readwrite', store => store.delete(key));
  }

  async clear(): Promise<void> {
    await this.transact<undefined>('readwrite', store => store.clear());
  }
}
