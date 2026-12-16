(function attachCore(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ADHCCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createCore() {
  'use strict';

  const SETTINGS_SCHEMA_VERSION = 5;
  const LOCAL_SCHEMA_VERSION = 2;

  const DEFAULT_SCORE_MAX = 5;

  const BUILTIN_ITEM_META = {
    sustained_focus: {
      name: '专注度',
      subtitle: '看过去 30 分钟',
      type: 'score',
      min: 0,
      max: DEFAULT_SCORE_MAX,
      anchors: [
        '完全没碰主任务，一直在逃避或刷手机',
        '打开过主任务，几分钟就切走，大部分时间在做别的',
        '断断续续做了一些，切走好几次，每次很久才回来',
        '能做，但要靠提醒或计时器把自己拉回来',
        '连续做了 25 分钟以上，走神了能很快自己回来',
        '很顺，沉浸进去了，忘了时间，也没想过逃'
      ]
    },
    task_initiation: {
      name: '唤醒状态',
      subtitle: '看现在的身体和脑子',
      type: 'score',
      min: 0,
      max: DEFAULT_SCORE_MAX,
      anchors: [
        '很困，想躺下，眼皮重',
        '迟钝，脑子慢，提不起劲',
        '平静、清醒，不急不躁',
        '精神好，有点兴奋，想做事',
        '有点紧绷：心跳偏快、说话快、静不下来、总想换别的事做',
        '坐立不安，明显心慌或手抖，脑子转太快停不下来'
      ]
    },
    side_effects: {
      name: '副作用',
      subtitle: '算这些：咬牙、心跳快、坐立不安、肠胃或想上厕所、出汗、没胃口、头痛',
      type: 'score',
      min: 0,
      max: DEFAULT_SCORE_MAX,
      anchors: [
        '都没有',
        '偶尔注意到一项，不影响做事',
        '一两项一直都在，但能忽略',
        '明显不舒服，开始影响做事',
        '好几项同时出现，很难集中',
        '胸闷、心慌停不下来、头晕：先停下来，联系医生或打 116117'
      ]
    },
    caffeine: {
      name: '喝咖啡了吗',
      subtitle: '服药前后 3 小时内',
      type: 'boolean'
    }
  };

  const DEFAULT_ITEMS = [
    { id: 'sustained_focus', ...BUILTIN_ITEM_META.sustained_focus, enabled: true },
    { id: 'task_initiation', ...BUILTIN_ITEM_META.task_initiation, enabled: true },
    { id: 'side_effects', ...BUILTIN_ITEM_META.side_effects, enabled: true },
    { id: 'caffeine', ...BUILTIN_ITEM_META.caffeine, enabled: true },
    { id: 'current_feeling', name: '现在感觉如何', type: 'text', enabled: true }
  ];

  const DEFAULT_REMINDERS = [
    { id: 'default_noon', time: '12:00', enabled: true }
  ];

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function createDefaultSettings() {
    return {
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      items: clone(DEFAULT_ITEMS),
      reminders: clone(DEFAULT_REMINDERS),
      snoozeMinutes: 10
    };
  }

  function normalizeSettings(raw) {
    if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.reminders)) {
      return createDefaultSettings();
    }
    const seenItems = new Set();
    const items = raw.items.map((item, index) => normalizeItem(item, index)).filter(item => {
      if (!item || seenItems.has(item.id)) return false;
      seenItems.add(item.id);
      return true;
    });
    if ((raw.schemaVersion ?? 0) < 3) {
      for (const item of items) {
        if (item.type === 'score' && item.max === 10 && (item.id === 'task_initiation' || item.id === 'sustained_focus')) {
          item.max = DEFAULT_SCORE_MAX;
        }
      }
    }
    if ((raw.schemaVersion ?? 0) < 4) {
      for (const item of items) {
        if (item.id === 'task_initiation' && item.name === '启动能力') item.name = '唤醒状态';
        if (item.id === 'sustained_focus' && item.name === '持续专注') item.name = '快速反馈';
      }
    }
    if ((raw.schemaVersion ?? 0) < SETTINGS_SCHEMA_VERSION) {
      for (const item of items) {
        const meta = BUILTIN_ITEM_META[item.id];
        if (!meta) continue;
        item.name = meta.name;
        item.subtitle = meta.subtitle;
        item.type = meta.type;
        if (meta.type === 'score') {
          item.min = 0;
          item.max = meta.max;
          item.anchors = clone(meta.anchors);
        }
      }
      const focusIdx = items.findIndex(item => item.id === 'sustained_focus');
      const arousalIdx = items.findIndex(item => item.id === 'task_initiation');
      if (arousalIdx >= 0 && focusIdx === arousalIdx + 1) {
        const [focusItem] = items.splice(focusIdx, 1);
        items.splice(arousalIdx, 0, focusItem);
      }
      if (!items.some(item => item.id === 'caffeine')) {
        const caffeineItem = { id: 'caffeine', ...clone(BUILTIN_ITEM_META.caffeine), enabled: true };
        const feelingIdx = items.findIndex(item => item.id === 'current_feeling');
        if (feelingIdx >= 0) items.splice(feelingIdx, 0, caffeineItem);
        else items.push(caffeineItem);
      }
    }
    const seenReminders = new Set();
    const reminders = raw.reminders.map((reminder, index) => normalizeReminder(reminder, index)).filter(reminder => {
      if (!reminder || seenReminders.has(reminder.id)) return false;
      seenReminders.add(reminder.id);
      return true;
    });
    return {
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      items,
      reminders,
      snoozeMinutes: positiveInteger(raw.snoozeMinutes, 10)
    };
  }

  function normalizeItem(item, index) {
    if (!item || (item.type !== 'score' && item.type !== 'text' && item.type !== 'boolean')) return null;
    const id = cleanId(item.id) || `item_${index + 1}`;
    const normalized = {
      id,
      name: String(item.name || '').trim() || `项目 ${index + 1}`,
      type: item.type,
      enabled: item.enabled !== false
    };
    if (typeof item.subtitle === 'string' && item.subtitle.trim()) {
      normalized.subtitle = item.subtitle.trim();
    }
    if (item.type === 'score') {
      normalized.min = 0;
      normalized.max = positiveInteger(item.max, DEFAULT_SCORE_MAX);
      if (Array.isArray(item.anchors) && item.anchors.length) {
        normalized.anchors = item.anchors.map(text => String(text ?? ''));
      }
    }
    return normalized;
  }

  function normalizeReminder(reminder, index) {
    if (!reminder) return null;
    const time = normalizeTime(reminder.time);
    if (!time) return null;
    return {
      id: cleanId(reminder.id) || `reminder_${index + 1}`,
      time,
      enabled: reminder.enabled !== false
    };
  }

  function cleanId(value) {
    return String(value || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  }

  function positiveInteger(value, fallback) {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) && number >= 1 ? number : fallback;
  }

  function normalizeTime(value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours > 23 || minutes > 59) return null;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  function localDateKey(date) {
    const value = date instanceof Date ? date : new Date(date);
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }

  function makeSlotKey(date, reminderId) {
    return `${date}::${reminderId}`;
  }

  function nextReminderTime(time, now = new Date()) {
    const normalized = normalizeTime(time);
    if (!normalized) throw new Error('无效提醒时间');
    const [hours, minutes] = normalized.split(':').map(Number);
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
    if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
    return candidate;
  }

  function migrateLegacyEntries(legacyEntries, existingRecords) {
    const records = Array.isArray(existingRecords) ? existingRecords.slice() : [];
    const ids = new Set(records.map(record => record.id));
    for (const entry of Array.isArray(legacyEntries) ? legacyEntries : []) {
      const id = String(entry?.id || `legacy_${records.length + 1}`);
      if (ids.has(id)) continue;
      const timestamp = validIso(entry?.timestamp) || new Date().toISOString();
      const actualDate = new Date(timestamp);
      records.push({
        id,
        date: localDateKey(actualDate),
        actualTime: timestamp,
        plannedReminder: null,
        legacyLocalTime: String(entry?.localTime || ''),
        migratedFromVersion: 1,
        items: [
          { itemId: 'legacy_energy', name: '精力', type: 'score', value: clampLegacyScore(entry?.energy), min: 1, max: 5 },
          { itemId: 'legacy_anxiety', name: '焦虑', type: 'score', value: clampLegacyScore(entry?.anxiety), min: 1, max: 5 },
          { itemId: 'legacy_note', name: '状态线索', type: 'text', value: String(entry?.note || '') },
          { itemId: 'legacy_review_later', name: '之后值得回看', type: 'text', value: entry?.reviewLater ? '是' : '否' }
        ]
      });
      ids.add(id);
    }
    return records;
  }

  function validIso(value) {
    const date = new Date(value || '');
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }

  function clampLegacyScore(value) {
    const number = Math.round(Number(value));
    return Number.isFinite(number) ? Math.max(1, Math.min(5, number)) : 3;
  }

  function normalizeRecordPet(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = cleanId(raw.id);
    if (!id) return null;
    const stageRaw = Math.floor(Number(raw.stage));
    const stage = Number.isFinite(stageRaw) ? Math.max(0, Math.min(4, stageRaw)) : 0;
    const countRaw = Math.floor(Number(raw.count));
    const count = Number.isFinite(countRaw) && countRaw >= 0 ? countRaw : 0;
    const key = cleanId(raw.key) || `${id}${stage + 1}`;
    const altKey = raw.altKey ? cleanId(raw.altKey) : (stage < 4 ? `${key}b` : null);
    return {
      id,
      name: String(raw.name || '').trim(),
      stage,
      count,
      key,
      altKey
    };
  }

  function buildRecord({ id, now = new Date(), plannedReminder = null, items, values, pet = null }) {
    const actualTime = now.toISOString();
    const snapshots = (Array.isArray(items) ? items : []).filter(item => item.enabled !== false).map(item => {
      let value;
      if (item.type === 'score') value = Number(values[item.id]);
      else if (item.type === 'boolean') value = (values[item.id] === true || values[item.id] === '是') ? '是' : '否';
      else value = String(values[item.id] ?? '');
      const snapshot = {
        itemId: item.id,
        name: item.name,
        type: item.type,
        value
      };
      if (item.type === 'score') {
        snapshot.min = 0;
        snapshot.max = positiveInteger(item.max, DEFAULT_SCORE_MAX);
      }
      return snapshot;
    });
    const planned = plannedReminder ? {
      id: plannedReminder.id,
      time: plannedReminder.time,
      date: plannedReminder.date,
      slotKey: makeSlotKey(plannedReminder.date, plannedReminder.id)
    } : null;
    const record = {
      id,
      date: localDateKey(now),
      actualTime,
      plannedReminder: planned,
      items: snapshots
    };
    const normalizedPet = normalizeRecordPet(pet);
    if (normalizedPet) record.pet = normalizedPet;
    return record;
  }

  function recordsToCsv(records) {
    const rows = [[
      'record_id', 'date', 'actual_time', 'reminder_id', 'reminder_date', 'reminder_time',
      'item_id', 'item_name', 'item_type', 'value', 'min', 'max'
    ]];
    for (const record of Array.isArray(records) ? records : []) {
      for (const item of Array.isArray(record.items) ? record.items : []) {
        rows.push([
          record.id, record.date, record.actualTime,
          record.plannedReminder?.id || '', record.plannedReminder?.date || '', record.plannedReminder?.time || '',
          item.itemId, item.name, item.type, item.value ?? '', item.min ?? '', item.max ?? ''
        ]);
      }
    }
    return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  }

  function csvCell(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }

  function interpretState(record) {
    const items = Array.isArray(record?.items) ? record.items : [];
    const sideEffects = items.find(item => item.itemId === 'side_effects' || item.name === '副作用');
    if (sideEffects?.type === 'score' && Number(sideEffects.value) === 5) {
      return { label: '⚠ 副作用 5 分：请先停下来，联系医生或打 116117', tone: 'danger' };
    }
    const focus = items.find(item => item.itemId === 'sustained_focus' || item.name === '专注度');
    const arousal = items.find(item => item.itemId === 'task_initiation' || item.name === '唤醒状态');
    if (focus?.type !== 'score' || arousal?.type !== 'score') return null;
    const f = Number(focus.value);
    const a = Number(arousal.value);
    if (a >= 2 && a <= 3 && f >= 4 && f <= 5) {
      return { label: '最佳点：唤醒适中且专注高', tone: 'good' };
    }
    if (a >= 4 && a <= 5 && f >= 1 && f <= 2) {
      return { label: '过头了：唤醒偏高但专注不足', tone: 'warn' };
    }
    if (a >= 0 && a <= 1 && f >= 0 && f <= 1) {
      return { label: '药效不足或已退', tone: 'muted' };
    }
    return null;
  }

  return {
    SETTINGS_SCHEMA_VERSION,
    LOCAL_SCHEMA_VERSION,
    createDefaultSettings,
    normalizeSettings,
    normalizeTime,
    localDateKey,
    makeSlotKey,
    nextReminderTime,
    migrateLegacyEntries,
    normalizeRecordPet,
    buildRecord,
    recordsToCsv,
    interpretState
  };
});
