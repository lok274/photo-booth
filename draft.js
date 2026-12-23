function openDrafts() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('photo-booth', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('station');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('draft_storage_blocked'));
  });
}

async function accessDraft(mode, operation) {
  const database = await openDrafts();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('station', mode);
      const request = operation(transaction.objectStore('station'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export function loadDraft() {
  return accessDraft('readonly', (store) => store.get('current'));
}

export function saveDraft(draft) {
  return accessDraft('readwrite', (store) => store.put(draft, 'current'));
}

export function removeDraft() {
  return accessDraft('readwrite', (store) => store.delete('current'));
}

export function loadEventSettings() {
  return accessDraft('readonly', (store) => store.get('event-settings'));
}

export function saveEventSettings(settings) {
  return accessDraft('readwrite', (store) => store.put(settings, 'event-settings'));
}
