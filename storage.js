(function attachStorage(root) {
  'use strict';

  const core = root.ADHCCore;

  async function initializeStorage() {
    const [syncData, localData] = await Promise.all([
      chrome.storage.sync.get(['settings']),
      chrome.storage.local.get(['localSchemaVersion', 'records', 'entries', 'completionSlots', 'migrated9222At'])
    ]);

    const settings = core.normalizeSettings(syncData.settings);
    if (JSON.stringify(settings) !== JSON.stringify(syncData.settings)) {
      await chrome.storage.sync.set({ settings });
    }

    let records = core.migrateLegacyEntries(localData.entries, localData.records);
    let completionSlots = (localData.completionSlots && typeof localData.completionSlots === 'object')
      ? { ...localData.completionSlots }
      : {};
    const localUpdate = {};

    if (!localData.migrated9222At && typeof fetch === 'function' && chrome?.runtime?.getURL) {
      try {
        const response = await fetch(chrome.runtime.getURL('migration-9222.json'));
        if (response.ok) {
          const incoming = await response.json();
          if (Array.isArray(incoming) && incoming.length) {
            const existingIds = new Set(records.map(r => r.id));
            for (const item of incoming) {
              if (item && typeof item.id === 'string' && typeof item.actualTime === 'string' && Array.isArray(item.items) && !existingIds.has(item.id)) {
                records.push(item);
                existingIds.add(item.id);
                if (item.plannedReminder?.slotKey && !completionSlots[item.plannedReminder.slotKey]) {
                  completionSlots[item.plannedReminder.slotKey] = {
                    recordId: item.id,
                    completedAt: item.actualTime
                  };
                  localUpdate.completionSlots = completionSlots;
                }
              }
            }
          }
          localUpdate.migrated9222At = new Date().toISOString();
        }
      } catch {
        // Ignore if migration file is unavailable in test harnesses
      }
    }

    if (localData.localSchemaVersion !== core.LOCAL_SCHEMA_VERSION) localUpdate.localSchemaVersion = core.LOCAL_SCHEMA_VERSION;
    if (JSON.stringify(records) !== JSON.stringify(localData.records || [])) localUpdate.records = records;
    if (!localData.completionSlots || typeof localData.completionSlots !== 'object') localUpdate.completionSlots = completionSlots;
    if (Object.keys(localUpdate).length) await chrome.storage.local.set(localUpdate);

    return { settings, records };
  }

  async function getSettings() {
    const data = await chrome.storage.sync.get(['settings']);
    if (!data.settings) return (await initializeStorage()).settings;
    return core.normalizeSettings(data.settings);
  }

  async function saveSettings(settings) {
    const normalized = core.normalizeSettings(settings);
    await chrome.storage.sync.set({ settings: normalized });
    return normalized;
  }

  async function getRecords() {
    const data = await chrome.storage.local.get(['records']);
    if (!Array.isArray(data.records)) return (await initializeStorage()).records;
    return data.records;
  }

  async function saveRecord(record) {
    const records = await getRecords();
    const index = records.findIndex(item => item.id === record.id);
    if (index >= 0) records[index] = record;
    else records.push(record);
    await chrome.storage.local.set({ records });
    return record;
  }

  async function deleteRecord(id) {
    const existing = await getRecords();
    const deleted = existing.find(record => record.id === id);
    const records = existing.filter(record => record.id !== id);
    const update = { records };
    if (deleted?.plannedReminder?.slotKey) {
      const completionSlots = await getCompletionSlots();
      if (completionSlots[deleted.plannedReminder.slotKey]?.recordId === id) {
        delete completionSlots[deleted.plannedReminder.slotKey];
        update.completionSlots = completionSlots;
      }
    }
    await chrome.storage.local.set(update);
  }

  async function getCompletionSlots() {
    const data = await chrome.storage.local.get(['completionSlots']);
    return data.completionSlots && typeof data.completionSlots === 'object' ? data.completionSlots : {};
  }

  async function isSlotComplete(slotKey) {
    const slots = await getCompletionSlots();
    return Boolean(slots[slotKey]);
  }

  async function markSlotComplete(slotKey, recordId) {
    const slots = await getCompletionSlots();
    slots[slotKey] = { recordId, completedAt: new Date().toISOString() };
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 45);
    for (const [key, value] of Object.entries(slots)) {
      if (new Date(value.completedAt || 0) < cutoff) delete slots[key];
    }
    await chrome.storage.local.set({ completionSlots: slots });
  }

  root.ATTENTIONStorage = {
    initializeStorage,
    getSettings,
    saveSettings,
    getRecords,
    saveRecord,
    deleteRecord,
    getCompletionSlots,
    isSlotComplete,
    markSlotComplete
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
