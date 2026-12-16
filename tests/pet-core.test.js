const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pet = require('../pet-core.js');

test('28 pets with unique ids, each stage has a sprite sheet and a thumbnail, stages 1-4 have a second action', () => {
  assert.equal(pet.PETS.length, 28);
  assert.equal(new Set(pet.PETS.map(p => p.id)).size, 28);
  const thumbsFile = path.join(__dirname, '..', 'pets', 'thumbs.js');
  assert.ok(fs.existsSync(thumbsFile));
  const sandbox = {};
  new Function('window', fs.readFileSync(thumbsFile, 'utf8'))(sandbox);
  for (const { id } of pet.PETS) {
    for (const stage of [1, 2, 3, 4, 5]) {
      const key = `${id}${stage}`;
      const sheet = path.join(__dirname, '..', 'pets', 'sheets', `${key}_sheet.webp`);
      assert.ok(fs.existsSync(sheet), `${key}_sheet.webp missing`);
      assert.match(String(sandbox.PT?.[key] || ''), /^data:image\//, `thumb ${key} missing`);
      const alt = path.join(__dirname, '..', 'pets', 'sheets', `${key}b_sheet.webp`);
      assert.equal(fs.existsSync(alt), stage < 5, `${key}b_sheet.webp ${stage < 5 ? 'missing' : 'unexpected'}`);
    }
  }
});

test('stage thresholds: egg 0, hatch at 1, grow at 3, final at 6, max at 10', () => {
  assert.deepEqual([0, 1, 2, 3, 5, 6, 9, 10, 15].map(pet.stageOf), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.equal(pet.STAGES.length, 5);
  assert.equal(pet.frameKey('q03', 0), 'q031');
  assert.equal(pet.frameKey('q03', 6), 'q034');
  assert.equal(pet.frameKey('q20', 10), 'q205');
  assert.equal(pet.altKey('q03', 6), 'q034b');
  assert.equal(pet.altKey('q03', 0), 'q031b');
  assert.equal(pet.altKey('q03', 12), null);
  assert.equal(pet.isMaxed(9), false);
  assert.equal(pet.isMaxed(10), true);
  assert.deepEqual(pet.progressOf(0), { next: 1, ratio: 0 });
  assert.deepEqual(pet.progressOf(4), { next: 6, ratio: 1 / 3 });
  assert.deepEqual(pet.progressOf(10), { next: null, ratio: 1 });
});

test('fresh state starts with one egg', () => {
  assert.deepEqual(pet.createPetState(), { version: 1, own: { q01: 0 }, act: 'q01', total: 0 });
});

test('normalize drops unknown pets, bad counts, and repairs active pet', () => {
  assert.deepEqual(pet.normalizePetState(null), pet.createPetState());
  assert.deepEqual(pet.normalizePetState({ own: { zz: 3 } }), pet.createPetState());
  assert.deepEqual(
    pet.normalizePetState({ own: { q02: '4', q05: -2, zz: 9 }, act: 'q09', total: 7.8 }),
    { version: 1, own: { q02: 4, q05: 0 }, act: 'q02', total: 7 }
  );
});

test('first check-in hatches the egg and does not mutate input', () => {
  const start = pet.createPetState();
  const { state, events } = pet.applyCheckin(start, () => 0);
  assert.deepEqual(start, pet.createPetState());
  assert.equal(state.own.q01, 1);
  assert.equal(state.total, 1);
  assert.deepEqual(events, {
    pet: 'q01', before: 0, after: 1, stageBefore: 0, stageAfter: 1, evolved: true, maxed: false, dropped: null
  });
});

test('every 5th check-in drops an egg of an unowned pet', () => {
  let state = pet.createPetState();
  const drops = [];
  for (let i = 0; i < 10; i += 1) {
    const result = pet.applyCheckin(state, () => 0);
    state = result.state;
    if (result.events.dropped) drops.push(result.events.dropped);
  }
  assert.deepEqual(drops, ['q02', 'q03']);
  assert.equal(state.own.q01, 10);
  assert.equal(state.own.q02, 0);
  assert.equal(pet.eggsUntilNext(state), 5);
});

test('reaching 10 reports maxed once and evolves into the max form; nothing after that', () => {
  let state = { version: 1, own: { q01: 9 }, act: 'q01', total: 1 };
  let r = pet.applyCheckin(state, () => 0);
  assert.equal(r.events.maxed, true);
  assert.equal(r.events.evolved, true);
  assert.equal(r.events.stageAfter, 4);
  r = pet.applyCheckin(r.state, () => 0);
  assert.equal(r.events.maxed, false);
  assert.equal(r.events.evolved, false);
  assert.equal(r.state.own.q01, 11);
});

test('no drop when all 28 owned; eggsUntilNext becomes null', () => {
  const own = Object.fromEntries(pet.PETS.map(p => [p.id, 2]));
  const r = pet.applyCheckin({ own, act: 'q04', total: 4 }, () => 0.99);
  assert.equal(r.events.dropped, null);
  assert.equal(pet.eggsUntilNext(r.state), null);
});

test('rng result 1 or NaN stays within bounds', () => {
  const state = { own: { q01: 0 }, act: 'q01', total: 4 };
  assert.equal(pet.applyCheckin(state, () => 1).events.dropped, 'q28');
  assert.equal(pet.applyCheckin(state, () => NaN).events.dropped, 'q02');
});

test('selectPet only switches to owned pets', () => {
  const state = { own: { q01: 3, q07: 0 }, act: 'q01', total: 5 };
  assert.equal(pet.selectPet(state, 'q07').act, 'q07');
  assert.equal(pet.selectPet(state, 'q08').act, 'q01');
});
