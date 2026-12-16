(function attachPetCore(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ADHCPet = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPetCore() {
  'use strict';

  // 28 只宠物；精灵图在 pets/sheets/<key>_sheet.webp，缩略图在 pets/thumbs.js
  // key = id + 阶段号(1–5)，第 5 段是满级形态；第 1–4 段另有第二个动作，key 末尾加 b
  const PETS = [
    { id: 'q01', name: '卷轴墨狸' },
    { id: 'q02', name: '贝壳寄居鲸' },
    { id: 'q03', name: '蘑菇伞水母' },
    { id: 'q04', name: '琥珀古林鹿' },
    { id: 'q05', name: '线团织梦猫' },
    { id: 'q06', name: '纽扣布偶龙' },
    { id: 'q07', name: '沙漏耳廓狐' },
    { id: 'q08', name: '煤炉暖火猫' },
    { id: 'q09', name: '墨鱼书生' },
    { id: 'q10', name: '茶团仓鼠' },
    { id: 'q11', name: '风铃水母' },
    { id: 'q12', name: '雪团鼬' },
    { id: 'q13', name: '沙漏驼' },
    { id: 'q14', name: '琥珀甲虫' },
    { id: 'q15', name: '天空鲸' },
    { id: 'q16', name: '面包柯基' },
    { id: 'q17', name: '青花瓷兔' },
    { id: 'q18', name: '竹匣穿山甲' },
    { id: 'q19', name: '剪纸喜鹊' },
    { id: 'q20', name: '剔红漆龟' },
    { id: 'q21', name: '蓝印鲵' },
    { id: 'q22', name: '纸鸢蝠' },
    { id: 'q23', name: '榫卯小熊猫' },
    { id: 'q24', name: '泥哨枭' },
    { id: 'q25', name: '藤结树蛙' },
    { id: 'q26', name: '彩陶地松鼠' },
    { id: 'q27', name: '皮影羚羊' },
    { id: 'q28', name: '木梭刺猬' }
  ];
  const STAGES = ['蛋', '幼崽', '成长', '完全体', '满级'];
  // 打卡次数达到这些值时：孵化、成长、完全体、满级（满级会换成第 5 段形态）
  const THRESHOLDS = [1, 3, 6, 10];
  const EGG_EVERY = 5;
  const STATE_VERSION = 1;
  const START_PET = 'q01';
  const PET_IDS = new Set(PETS.map(pet => pet.id));

  function nameOf(id) {
    return PETS.find(pet => pet.id === id)?.name || '';
  }

  function stageOf(count) {
    if (count >= THRESHOLDS[3]) return 4;
    if (count >= THRESHOLDS[2]) return 3;
    if (count >= THRESHOLDS[1]) return 2;
    if (count >= THRESHOLDS[0]) return 1;
    return 0;
  }

  function frameKey(id, count) {
    return `${id}${stageOf(count) + 1}`;
  }

  // 第二个动作的精灵图 key；满级形态没有第二个动作，返回 null
  function altKey(id, count) {
    return stageOf(count) >= 4 ? null : `${frameKey(id, count)}b`;
  }

  function isMaxed(count) {
    return count >= THRESHOLDS[3];
  }

  function progressOf(count) {
    const next = THRESHOLDS.find(t => t > count);
    if (next === undefined) return { next: null, ratio: 1 };
    const prev = [0, ...THRESHOLDS].filter(t => t <= count).pop();
    return { next, ratio: (count - prev) / (next - prev) };
  }

  function createPetState() {
    return { version: STATE_VERSION, own: { [START_PET]: 0 }, act: START_PET, total: 0 };
  }

  function nonNegativeInt(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function normalizePetState(raw) {
    if (!raw || typeof raw !== 'object' || !raw.own || typeof raw.own !== 'object') return createPetState();
    const own = {};
    for (const [id, count] of Object.entries(raw.own)) {
      if (PET_IDS.has(id)) own[id] = nonNegativeInt(count);
    }
    if (!Object.keys(own).length) return createPetState();
    const act = PET_IDS.has(raw.act) && raw.act in own ? raw.act : Object.keys(own)[0];
    return { version: STATE_VERSION, own, act, total: nonNegativeInt(raw.total) };
  }

  function eggsUntilNext(state) {
    const s = normalizePetState(state);
    if (s.own && Object.keys(s.own).length >= PETS.length) return null;
    return EGG_EVERY - (s.total % EGG_EVERY);
  }

  // 每次打卡：当前宠物 +1，总数 +1；总数每满 5 次从未拥有的宠物里掉一颗蛋
  function applyCheckin(raw, rng = Math.random) {
    const state = normalizePetState(raw);
    const pet = state.act;
    const before = state.own[pet];
    const after = before + 1;
    state.own[pet] = after;
    state.total += 1;

    let dropped = null;
    if (state.total % EGG_EVERY === 0) {
      const rest = PETS.map(p => p.id).filter(id => !(id in state.own));
      if (rest.length) {
        const r = Number(rng());
        const index = Math.min(rest.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * rest.length)));
        dropped = rest[index];
        state.own[dropped] = 0;
      }
    }

    const stageBefore = stageOf(before);
    const stageAfter = stageOf(after);
    return {
      state,
      events: {
        pet,
        before,
        after,
        stageBefore,
        stageAfter,
        evolved: stageAfter > stageBefore,
        maxed: after === THRESHOLDS[3],
        dropped
      }
    };
  }

  function selectPet(raw, id) {
    const state = normalizePetState(raw);
    if (id in state.own) state.act = id;
    return state;
  }

  return {
    PETS,
    STAGES,
    THRESHOLDS,
    EGG_EVERY,
    nameOf,
    stageOf,
    frameKey,
    altKey,
    isMaxed,
    progressOf,
    createPetState,
    normalizePetState,
    eggsUntilNext,
    applyCheckin,
    selectPet
  };
});
