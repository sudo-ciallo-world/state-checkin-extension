const test = require('node:test');
const assert = require('node:assert/strict');

const pet = require('../pet-core.js');
const scene = require('../scene.js');

test('extractSceneData maps score/boolean/text items and tolerates legacy text side_effects', () => {
  const modern = scene.extractSceneData({
    items: [
      { itemId: 'sustained_focus', type: 'score', value: 4, max: 5 },
      { itemId: 'task_initiation', type: 'score', value: 5, max: 5 },
      { itemId: 'side_effects', type: 'score', value: 4, max: 5 },
      { itemId: 'caffeine', type: 'boolean', value: '是' },
      { itemId: 'current_feeling', type: 'text', value: '有点紧绷' }
    ]
  });
  assert.equal(modern.f, 4);
  assert.equal(modern.a, 5);
  assert.equal(modern.s, 4);
  assert.equal(modern.cup, true);
  assert.equal(modern.textNote, '有点紧绷');

  const legacy = scene.extractSceneData({
    items: [
      { itemId: 'task_initiation', type: 'score', value: 1, max: 5 },
      { itemId: 'sustained_focus', type: 'score', value: 0, max: 5 },
      { itemId: 'side_effects', type: 'text', value: '没吃药' }
    ]
  });
  assert.equal(legacy.a, 1);
  assert.equal(legacy.f, 0);
  assert.equal(legacy.s, -1);
  assert.equal(legacy.cup, false);
});

test('resolveRecordPets uses explicit record.pet, respects explicit null, and infers legacy records from petState', () => {
  const petState = {
    version: 1,
    act: 'q02',
    own: { q01: 3, q02: 2, q14: 0 },
    total: 5
  };
  const records = [
    { id: 'old-0', actualTime: '2026-09-04T10:00:00.000Z', items: [] },
    { id: 'r1', actualTime: '2026-12-01T10:00:00.000Z', items: [] },
    { id: 'r2', actualTime: '2026-12-02T10:00:00.000Z', items: [] },
    { id: 'r3', actualTime: '2026-12-03T10:00:00.000Z', items: [] },
    { id: 'r4', actualTime: '2026-12-04T10:00:00.000Z', items: [] },
    { id: 'r5-none', actualTime: '2026-12-05T09:00:00.000Z', items: [], pet: null },
    {
      id: 'r6-explicit',
      actualTime: '2026-12-06T10:00:00.000Z',
      items: [],
      pet: { id: 'q02', name: '贝壳寄居鲸', stage: 1, count: 2, key: 'q022', altKey: 'q022b' }
    }
  ];

  const resolved = scene.resolveRecordPets(records, petState, pet);
  assert.equal(resolved.has('old-0'), false);
  assert.equal(resolved.has('r5-none'), false);
  assert.equal(resolved.get('r6-explicit').inferred, false);
  assert.equal(resolved.get('r6-explicit').key, 'q022');
  assert.equal(resolved.get('r1').id, 'q01');
  assert.equal(resolved.get('r1').inferred, true);
  assert.equal(resolved.get('r3').stage, 2); // q01 step 3 -> stage 2
  assert.equal(resolved.get('r4').id, 'q02');
});
