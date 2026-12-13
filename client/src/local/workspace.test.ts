import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { clearWorkspace, loadMode, loadWorkspaceSnapshot, saveMode, saveWorkspace, subscribeToChanges } from './workspace';

describe('browser workspace transactions', () => {
  it('round trips, separates mode, rejects stale writers, and retains revisions after clearing', async () => {
    const first = await loadWorkspaceSnapshot();
    const revision = await saveWorkspace({ events: ['synthetic'] }, { expectedRevision: first.revision });
    await saveMode('sample');
    expect(await loadMode()).toBe('sample');
    expect((await loadWorkspaceSnapshot()).data).toEqual({ events: ['synthetic'] });
    await expect(saveWorkspace({ lost: true }, { expectedRevision: first.revision })).rejects.toThrow('another tab');
    expect((await loadWorkspaceSnapshot()).revision).toBe(revision);
    await clearWorkspace();
    expect((await loadWorkspaceSnapshot()).data).toBeNull();
    await expect(saveWorkspace({}, { expectedRevision: revision })).rejects.toThrow('another tab');
    await saveMode('workspace');
    expect(await loadMode()).toBe('workspace');
  });
});


describe('cross-tab notices and recovery', () => {
  const rawStore = <T,>(run: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode = 'readwrite') =>
    new Promise<T>((resolve, reject) => {
      const open = indexedDB.open('pulseops-local', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const database = open.result;
        const request = run(database.transaction('settings', mode).objectStore('settings'));
        request.onsuccess = () => { database.close(); resolve(request.result); };
        request.onerror = () => reject(request.error);
      };
    });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

  it('tells other tabs about a save or a clear, but not the tab that made it', async () => {
    await clearWorkspace();
    const heard = vi.fn();
    const stop = subscribeToChanges(heard);
    await saveWorkspace({ n: 1 });
    await tick();
    expect(heard).not.toHaveBeenCalled();

    const other = new BroadcastChannel('pulseops-workspace');
    other.postMessage({ type: 'workspace-changed', from: 'another-tab' });
    other.postMessage({ type: 'something-else', from: 'another-tab' });
    await tick();
    expect(heard).toHaveBeenCalledTimes(1);

    stop();
    other.postMessage({ type: 'workspace-changed', from: 'another-tab' });
    await tick();
    expect(heard).toHaveBeenCalledTimes(1);
    other.close();
  });

  it('clears a record that cannot be read, and keeps the revision counting', async () => {
    await saveWorkspace({ ok: true });
    await rawStore((store) => store.put({ version: 99, data: 'future', revision: 41 }, 'workspace'));
    await expect(loadWorkspaceSnapshot()).rejects.toThrow('unsupported format');
    await clearWorkspace();
    const after = await loadWorkspaceSnapshot();
    expect(after.data).toBeNull();
    expect(after.revision).toBe(42);
  });

  it('clears a record that is not even an object', async () => {
    await rawStore((store) => store.put('garbage', 'workspace'));
    await expect(loadWorkspaceSnapshot()).rejects.toThrow('unsupported format');
    await clearWorkspace();
    expect((await loadWorkspaceSnapshot()).data).toBeNull();
  });
});
