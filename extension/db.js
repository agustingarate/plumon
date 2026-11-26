const DATABASE = 'feedback-visual';
export const WRITE_PERMISSION = { mode: 'readwrite' };
export const REPORT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('settings');
      request.result.createObjectStore('drafts', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function databaseRequest(store, mode, operation) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode, { durability: mode === 'readwrite' ? 'strict' : 'default' });
      const request = operation(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || request.error);
    });
  } finally {
    db.close();
  }
}

export const getSetting = key => databaseRequest('settings', 'readonly', store => store.get(key));
export const putSetting = (key, value) => databaseRequest('settings', 'readwrite', store => store.put(value, key));
export const removeSetting = key => databaseRequest('settings', 'readwrite', store => store.delete(key));
export const getLegacyDestination = () => getSetting('destination');
export const getDraft = id => databaseRequest('drafts', 'readonly', store => store.get(id));
export const listDrafts = () => databaseRequest('drafts', 'readonly', store => store.getAll());
export const putDraft = draft => databaseRequest('drafts', 'readwrite', store => store.put(draft));
export const removeDraft = id => databaseRequest('drafts', 'readwrite', store => store.delete(id));
export const withFolderLock = operation => navigator.locks.request('feedback-visual:folder', operation);
export const withDraftLock = (id, operation) => navigator.locks.request('feedback-visual:draft:' + id, operation);
