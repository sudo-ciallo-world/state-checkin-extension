const test = require('node:test');
const assert = require('node:assert/strict');

const core = require('../core.js');

test('default settings contain the five v5 items with anchors and noon reminder', () => {
  const settings = core.createDefaultSettings();
  assert.deepEqual(settings.items.map(({ id, name, type, max, enabled }) => ({ id, name, type, max, enabled })), [
    { id: 'sustained_focus', name: '专注度', type: 'score', max: 5, enabled: true },
    { id: 'task_initiation', name: '唤醒状态', type: 'score', max: 5, enabled: true },
    { id: 'side_effects', name: '副作用', type: 'score', max: 5, enabled: true },
    { id: 'caffeine', name: '喝咖啡了吗', type: 'boolean', max: undefined, enabled: true },
    { id: 'current_feeling', name: '现在感觉如何', type: 'text', max: undefined, enabled: true }
  ]);
  assert.equal(settings.items[0].anchors.length, 6);
  assert.equal(settings.items[1].anchors.length, 6);
  assert.equal(settings.items[2].anchors.length, 6);
  assert.deepEqual(settings.reminders, [{ id: 'default_noon', time: '12:00', enabled: true }]);
  assert.equal(settings.snoozeMinutes, 10);
});

test('v2/v4 saved settings migrate to v5 scales, convert side_effects to score, and insert caffeine', () => {
  const migrated = core.normalizeSettings({
    schemaVersion: 4,
    items: [
      { id: 'task_initiation', name: '唤醒状态', type: 'score', min: 0, max: 5, enabled: true },
      { id: 'sustained_focus', name: '快速反馈', type: 'score', min: 0, max: 5, enabled: true },
      { id: 'side_effects', name: '是否有副作用', type: 'text', enabled: true },
      { id: 'current_feeling', name: '现在感觉如何', type: 'text', enabled: true },
      { id: 'custom', name: '自定义', type: 'score', min: 0, max: 10, enabled: true }
    ],
    reminders: [{ id: 'default_noon', time: '12:00', enabled: true }],
    snoozeMinutes: 10
  });
  assert.equal(migrated.schemaVersion, 5);
  assert.deepEqual(migrated.items.map(i => i.id), ['sustained_focus', 'task_initiation', 'side_effects', 'caffeine', 'current_feeling', 'custom']);
  assert.equal(migrated.items.find(i => i.id === 'sustained_focus').name, '专注度');
  assert.equal(migrated.items.find(i => i.id === 'side_effects').type, 'score');
  assert.equal(migrated.items.find(i => i.id === 'side_effects').max, 5);
  assert.equal(migrated.items.find(i => i.id === 'caffeine').type, 'boolean');
  assert.equal(migrated.items.find(i => i.id === 'custom').max, 10);
});

test('interpretState identifies optimal, overstimulated, under-medicated, and severe side-effect states', () => {
  assert.equal(
    core.interpretState({ items: [{ itemId: 'task_initiation', type: 'score', value: 2 }, { itemId: 'sustained_focus', type: 'score', value: 4 }] }).tone,
    'good'
  );
  assert.equal(
    core.interpretState({ items: [{ itemId: 'task_initiation', type: 'score', value: 5 }, { itemId: 'sustained_focus', type: 'score', value: 1 }] }).tone,
    'warn'
  );
  assert.equal(
    core.interpretState({ items: [{ itemId: 'task_initiation', type: 'score', value: 0 }, { itemId: 'sustained_focus', type: 'score', value: 1 }] }).tone,
    'muted'
  );
  assert.equal(
    core.interpretState({ items: [{ itemId: 'side_effects', type: 'score', value: 5 }] }).tone,
    'danger'
  );
});

test('legacy entries migrate once into immutable item snapshots without losing source fields', () => {
  const legacy = [{
    id: 'old-1',
    timestamp: '2026-07-21T10:30:00.000Z',
    localTime: '2026/7/21 12:30:00',
    energy: 4,
    anxiety: 2,
    note: '午饭后',
    reviewLater: true
  }];
  const first = core.migrateLegacyEntries(legacy, []);
  const second = core.migrateLegacyEntries(legacy, first);
  assert.equal(second.length, 1);
  assert.equal(first[0].id, 'old-1');
  assert.equal(first[0].actualTime, legacy[0].timestamp);
  assert.equal(first[0].legacyLocalTime, legacy[0].localTime);
  assert.deepEqual(first[0].items[0], { itemId: 'legacy_energy', name: '精力', type: 'score', value: 4, min: 1, max: 5 });
  assert.equal(first[0].items.find(item => item.itemId === 'legacy_note').value, '午饭后');
  assert.equal(first[0].items.find(item => item.itemId === 'legacy_review_later').value, '是');
});

test('slot keys use local calendar dates and keep reminder IDs distinct', () => {
  const now = new Date(2026, 6, 22, 0, 5, 0);
  assert.equal(core.localDateKey(now), '2026-07-22');
  assert.equal(core.makeSlotKey('2026-07-22', 'noon'), '2026-07-22::noon');
  assert.notEqual(core.makeSlotKey('2026-07-22', 'noon'), core.makeSlotKey('2026-07-22', 'evening'));
});

test('next reminder is a one-shot local time and rolls to tomorrow after the time passes', () => {
  const before = new Date(2026, 6, 22, 11, 59, 0);
  const after = new Date(2026, 6, 22, 12, 1, 0);
  const sameDay = core.nextReminderTime('12:00', before);
  const nextDay = core.nextReminderTime('12:00', after);
  assert.deepEqual([sameDay.getFullYear(), sameDay.getMonth(), sameDay.getDate(), sameDay.getHours(), sameDay.getMinutes()], [2026, 6, 22, 12, 0]);
  assert.deepEqual([nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate(), nextDay.getHours(), nextDay.getMinutes()], [2026, 6, 23, 12, 0]);
});

test('record snapshots are keyed by item ID and preserve names, boolean choices, and score limits', () => {
  const record = core.buildRecord({
    id: 'record-1',
    now: new Date(2026, 6, 22, 12, 3, 0),
    plannedReminder: { id: 'default_noon', time: '12:00', date: '2026-07-22' },
    items: [
      { id: 'focus', name: '专注', type: 'score', min: 0, max: 7, enabled: true },
      { id: 'caffeine', name: '喝咖啡了吗', type: 'boolean', enabled: true },
      { id: 'feeling', name: '感受', type: 'text', enabled: true }
    ],
    values: { focus: 0, caffeine: '是', feeling: '' }
  });
  assert.equal(record.items[0].itemId, 'focus');
  assert.equal(record.items[0].value, 0);
  assert.equal(record.items[0].max, 7);
  assert.equal(record.items[1].value, '是');
  assert.equal(record.items[2].value, '');
  assert.equal(record.plannedReminder.slotKey, '2026-07-22::default_noon');
  assert.equal('pet' in record, false);
});

test('buildRecord preserves normalized pet snapshot when provided', () => {
  const record = core.buildRecord({
    id: 'record-pet-1',
    now: new Date(2026, 11, 6, 14, 30, 0),
    items: [{ id: 'task_initiation', name: '唤醒状态', type: 'score', min: 0, max: 5, enabled: true }],
    values: { task_initiation: 4 },
    pet: { id: 'q02', name: '贝壳寄居鲸', stage: 2, count: 4, key: 'q023', altKey: 'q023b' }
  });
  assert.deepEqual(record.pet, {
    id: 'q02',
    name: '贝壳寄居鲸',
    stage: 2,
    count: 4,
    key: 'q023',
    altKey: 'q023b'
  });
});

test('CSV export uses one row per item and safely escapes punctuation and Chinese text', () => {
  const csv = core.recordsToCsv([{
    id: 'r1', date: '2026-07-22', actualTime: '2026-07-22T10:00:00.000Z', plannedReminder: null,
    items: [{ itemId: 'note', name: '感觉,备注', type: 'text', value: '有"精神"\n继续', min: undefined, max: undefined }]
  }]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"感觉,备注"/);
  assert.match(csv, /"有""精神""\n继续"/);
});
