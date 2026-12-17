(function attachScene(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ADHCScene = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createSceneModule() {
  'use strict';

  /* ---------- 与打卡页一致的画面参数（每档 0–5） ---------- */
  const SKY = ['#2E2F5E', '#7D74B0', '#D6E9F7', '#9ACFF3', '#FFC9A3', '#FF8F6B'];
  const HILL = ['#465E52', '#6E8F78', '#A9D39A', '#98CC7E', '#BFC86E', '#CFA45A'];
  const SUNY = [392, 318, 256, 186, 122, 80];
  const SUNK = [0.7, 0.78, 0.88, 1, 1.12, 1.28];
  const SUNC = ['#D9CFA8', '#F2D58A', '#FFD873', '#FFC93C', '#FFB52E', '#FF9A1F'];
  const WIND = [0, 0, 1, 2, 4, 6];
  const WDUR = [3, 3, 3.4, 2.4, 1.3, 0.7];
  const BEND = [-3, 0, 0, 5, 14, 24];
  const CLOUD = ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#D3D6E0', '#9DA2B4', '#5C6174'];
  const GLOOM = [0, 0, 0, 0.12, 0.3, 0.5];
  const WD = [0, 0.35, 0.8, 1, 1.15, 1.15];
  const WH = [0, 0, 5, 10, 20, 9];
  const WP = [5, 4, 3.2, 3, 2.8, 2.8];
  const PET_HEIGHT = [0.64, 0.76, 0.88, 1, 1.08];
  const ALT_EVERY = 3;

  const SKYW = ['深夜', '有点困的傍晚', '平静的蓝天', '晴朗，有微风', '暖风呼呼', '狂风大作'];
  const SUNW = ['太阳躲在山后', '太阳刚冒头', '太阳低低的', '太阳半高', '大太阳', '烈日当空'];
  const CLDW = ['万里无云', '一朵小云', '几朵云', '阴天', '下雨', '雷雨'];

  const sheetDimCache = Object.create(null);

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function scoreToLevel(item) {
    if (!item || item.type !== 'score') return -1;
    const raw = Number(item.value);
    if (!Number.isFinite(raw)) return -1;
    const max = Number.isInteger(item.max) && item.max > 0 ? item.max : 5;
    return Math.max(0, Math.min(5, Math.round(raw * 5 / max)));
  }

  function extractSceneData(record) {
    const items = Array.isArray(record?.items) ? record.items : [];
    const focusItem = items.find(entry => entry.itemId === 'sustained_focus' && entry.type === 'score');
    const arousalItem = items.find(entry => entry.itemId === 'task_initiation' && entry.type === 'score');
    // 8767 小窗打的卡第三项是「焦虑度」（2026-12-16 用户定），同样画成云和雨
    const sideItem = items.find(entry => entry.itemId === 'side_effects' && entry.type === 'score')
      || items.find(entry => entry.itemId === 'anxiety' && entry.type === 'score');
    const cupItem = items.find(entry => entry.itemId === 'caffeine' && entry.type === 'boolean');
    const textNote = items
      .filter(entry => entry.type === 'text')
      .map(entry => String(entry.value || '').trim())
      .filter(Boolean)
      .join('；');

    return {
      f: scoreToLevel(focusItem),
      a: scoreToLevel(arousalItem),
      s: scoreToLevel(sideItem),
      cup: Boolean(cupItem && cupItem.value === '是'),
      hasFocus: Boolean(focusItem),
      hasArousal: Boolean(arousalItem),
      hasSideEffects: Boolean(sideItem),
      hasCaffeine: Boolean(cupItem),
      textNote
    };
  }

  function sceneWords(data) {
    const parts = [];
    if (data.a >= 0) parts.push(SKYW[data.a]);
    if (data.f >= 0) parts.push(SUNW[data.f]);
    if (data.s >= 0) parts.push(CLDW[data.s]);
    return parts.join('，');
  }

  function captionForRecord(record, petSnap) {
    const t = new Date(record?.actualTime || Date.now());
    const validTime = Number.isFinite(t.getTime());
    const stamp = validTime
      ? `${pad(t.getMonth() + 1)}/${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`
      : String(record?.date || '');
    const data = extractSceneData(record);
    const words = sceneWords(data);
    let line = stamp;
    if (words) line += `  ${words}`;
    if (data.cup) line += words ? '，配一杯咖啡' : '  一杯咖啡';
    if (petSnap?.name) {
      const stageText = petSnap.stageName ? `·${petSnap.stageName}` : '';
      line += `  [${petSnap.name}${stageText}]`;
    }
    if (data.textNote) line += `。${data.textNote}`;
    return line;
  }

  function makePetSnapshot(petApi, id, count, inferred) {
    const stage = petApi.stageOf(count);
    return {
      id,
      name: petApi.nameOf(id),
      stage,
      stageName: petApi.STAGES[stage] || '',
      count,
      key: petApi.frameKey(id, count),
      altKey: petApi.altKey(id, count),
      inferred: Boolean(inferred)
    };
  }

  function normalizeStoredPet(raw, petApi) {
    if (!raw || typeof raw !== 'object' || !raw.id) return null;
    const id = String(raw.id);
    const knownName = petApi?.nameOf ? petApi.nameOf(id) : '';
    const stageNum = Math.floor(Number(raw.stage));
    const stage = Number.isFinite(stageNum) ? Math.max(0, Math.min(4, stageNum)) : 0;
    const countNum = Math.floor(Number(raw.count));
    const count = Number.isFinite(countNum) && countNum >= 0 ? countNum : 0;
    const key = raw.key ? String(raw.key) : `${id}${stage + 1}`;
    const altKey = raw.altKey === null ? null : (raw.altKey ? String(raw.altKey) : (stage < 4 ? `${key}b` : null));
    const stageName = petApi?.STAGES?.[stage] || '';
    return {
      id,
      name: String(raw.name || knownName || id),
      stage,
      stageName,
      count,
      key,
      altKey,
      inferred: false
    };
  }

  // 为所有历史记录解析对应的宠物快照：
  // 1) 已有 record.pet 的新记录直接按快照显示；
  // 2) 没存 record.pet 的旧记录，按当前 petState 的养成次数反推最近 N 条记录对应的宠物和形态。
  function resolveRecordPets(records, petState, petApi) {
    const map = new Map();
    if (!Array.isArray(records) || !records.length) return map;

    const missing = [];
    for (const record of records) {
      if (!record || typeof record.id !== 'string') continue;
      if (record.pet === null) continue;
      const stored = normalizeStoredPet(record.pet, petApi);
      if (stored) {
        map.set(record.id, stored);
      } else {
        missing.push(record);
      }
    }

    if (!missing.length || !petApi || !petState || !petState.own) return map;
    const normalized = petApi.normalizePetState(petState);
    const ownedEntries = Object.entries(normalized.own)
      .filter(([, count]) => count > 0);
    if (!ownedEntries.length) return map;

    // 已经养成过但不是当前选中的宠物排在前面，当前正在养的宠物排在最后
    const petOrder = new Map(petApi.PETS.map((p, idx) => [p.id, idx]));
    ownedEntries.sort(([aId], [bId]) => {
      if (aId === normalized.act && bId !== normalized.act) return 1;
      if (bId === normalized.act && aId !== normalized.act) return -1;
      return (petOrder.get(aId) ?? 999) - (petOrder.get(bId) ?? 999);
    });

    const timeline = [];
    for (const [id, count] of ownedEntries) {
      for (let step = 1; step <= count; step += 1) {
        timeline.push(makePetSnapshot(petApi, id, step, true));
      }
    }

    // 如果部分记录已经有显式 pet，只从未带 pet 的旧记录里按时间从新到旧匹配剩余槽位
    const explicitCount = map.size;
    const availableCount = Math.max(0, timeline.length - explicitCount);
    if (!availableCount) return map;
    const usableTimeline = timeline.slice(0, availableCount);

    const missingAsc = missing
      .slice()
      .sort((a, b) => new Date(a.actualTime || 0) - new Date(b.actualTime || 0));
    const slice = missingAsc.slice(-usableTimeline.length);
    const offset = usableTimeline.length - slice.length;
    slice.forEach((record, index) => {
      map.set(record.id, usableTimeline[offset + index]);
    });

    return map;
  }

  function sheetUrl(key) {
    return `pets/sheets/${key}_sheet.webp`;
  }

  function cq(px) {
    return `${(px / 5).toFixed(2)}cqw`;
  }

  function loadSheetDim(key) {
    if (!key) return Promise.resolve(null);
    if (!sheetDimCache[key]) {
      sheetDimCache[key] = new Promise(resolve => {
        if (typeof Image === 'undefined') {
          resolve(null);
          return;
        }
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth / 12, h: img.naturalHeight, img });
        img.onerror = () => resolve(null);
        img.src = sheetUrl(key);
      });
    }
    return sheetDimCache[key];
  }

  const CLOUD_PATH = 'M0 34 C-4 16 18 6 34 16 C40 -6 80 -8 88 12 C108 2 130 18 122 38 C120 46 4 48 0 34 Z';

  function buildStageMarkup() {
    return `
      <svg viewBox="0 0 500 440" class="sc-svg" aria-hidden="true">
        <rect data-r="sky" width="500" height="440" fill="#FAFAF6"></rect>

        <g data-r="stars" opacity="0" fill="#FFF6C8">
          <path class="sc-twinkle" transform="translate(40 44)" d="M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-.6s" transform="translate(150 26)" d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-1.1s" transform="translate(236 72)" d="M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-.3s" transform="translate(328 34)" d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-1.4s" transform="translate(452 92)" d="M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-.9s" transform="translate(196 146)" d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-.2s" transform="translate(470 28)" d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z"></path>
          <path class="sc-twinkle" style="animation-delay:-1.6s" transform="translate(296 150)" d="M0 -8 L2 -2 L8 0 L2 2 L0 8 L-2 2 L-8 0 L-2 -2 Z"></path>
        </g>

        <g data-r="moon" transform="translate(86 72)" opacity="0">
          <path d="M8 -30 C -18 -28, -30 8, -8 26 C 6 36, 24 30, 32 20 C 8 24, -6 8, -2 -10 C 0 -20, 4 -26, 8 -30 Z" fill="#FFF1B8"></path>
          <path class="sc-ink sc-boil" d="M8 -30 C -18 -28, -30 8, -8 26 C 6 36, 24 30, 32 20 C 8 24, -6 8, -2 -10 C 0 -20, 4 -26, 8 -30 Z"></path>
        </g>

        <g data-r="sunOn" opacity="0">
          <g data-r="sunMv" style="transform:translate(380px,186px) scale(1)">
            <circle data-r="halo" class="sc-pulse sc-halo" r="62" fill="none" stroke="#FFD23F" stroke-width="12" opacity="0"></circle>
            <g data-r="spin">
              <path data-r="raysS" class="sc-ink" opacity="0" d="M50 0 L60 0 M35 35 L42 42 M0 50 L0 60 M-35 35 L-42 42 M-50 0 L-60 0 M-35 -35 L-42 -42 M0 -50 L0 -60 M35 -35 L42 -42"></path>
              <path data-r="raysL" class="sc-ink" opacity="0" style="stroke-width:3" d="M52 0 L78 0 M37 37 L55 55 M0 52 L0 78 M-37 37 L-55 55 M-52 0 L-78 0 M-37 -37 L-55 -55 M0 -52 L0 -78 M37 -37 L55 -55 M48 20 L60 25 M20 48 L25 60 M-20 48 L-25 60 M-48 20 L-60 25 M-48 -20 L-60 -25 M-20 -48 L-25 -60 M20 -48 L25 -60 M48 -20 L60 -25"></path>
            </g>
            <circle data-r="sunFill" class="sc-wash" r="40" fill="#FFC93C"></circle>
            <circle class="sc-ink sc-boil" r="40"></circle>
            <path data-r="faceZ" class="sc-ink" opacity="0" d="M-18 -4 Q-12 2 -6 -4 M6 -4 Q12 2 18 -4 M-5 14 Q0 16 5 14"></path>
            <g data-r="faceO" opacity="0"><circle cx="-11" cy="-5" r="3.2" fill="#1F2A44"></circle><circle cx="11" cy="-5" r="3.2" fill="#1F2A44"></circle><path class="sc-ink" d="M-8 10 Q0 17 8 10"></path></g>
            <g data-r="faceH" opacity="0"><path class="sc-ink" d="M-19 -2 Q-12 -11 -5 -2 M5 -2 Q12 -11 19 -2"></path><path d="M-11 7 Q0 22 11 7 Z" fill="#1F2A44"></path><circle cx="-23" cy="9" r="5" fill="#FF9C8F" opacity=".75"></circle><circle cx="23" cy="9" r="5" fill="#FF9C8F" opacity=".75"></circle></g>
          </g>
        </g>

        <rect data-r="gloom" width="500" height="440" fill="#3A3F55" opacity="0"></rect>

        <g data-r="birds" opacity="0"><g class="sc-flap"><path class="sc-ink" d="M180 150 q7 -8 13 0 q6 -8 13 0"></path><path class="sc-ink" d="M216 126 q5 -6 10 0 q5 -6 10 0"></path><path class="sc-ink" d="M150 118 q4 -5 8 0 q4 -5 8 0"></path></g></g>

        <g class="sc-ink sc-boil">
          <path data-r="w1" class="sc-wind" opacity="0" d="M150 200 C 190 186, 220 214, 262 196 C 280 188, 276 176, 266 178"></path>
          <path data-r="w2" class="sc-wind" opacity="0" style="animation-delay:-.5s" d="M300 236 C 340 222, 372 250, 414 232"></path>
          <path data-r="w3" class="sc-wind" opacity="0" style="animation-delay:-.9s" d="M20 150 C 60 136, 92 166, 132 148 C 152 140, 148 126, 138 128"></path>
          <path data-r="w4" class="sc-wind" opacity="0" style="animation-delay:-.3s" d="M330 160 C 372 146, 404 176, 446 158 C 466 150, 462 136, 452 138"></path>
          <path data-r="w5" class="sc-wind" opacity="0" style="animation-delay:-1.2s" d="M110 262 C 150 250, 180 276, 226 262"></path>
          <path data-r="w6" class="sc-wind" opacity="0" style="animation-delay:-.7s" d="M190 116 C 230 104, 260 130, 306 114 C 324 108, 320 96, 310 98"></path>
        </g>

        <g data-r="c1" opacity="0"><g class="sc-drift"><g transform="translate(170 50) scale(.7)"><path class="sc-wash sc-cf" d="${CLOUD_PATH}" fill="#FFFFFF"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g></g></g>
        <g data-r="c2" opacity="0"><g class="sc-drift" style="animation-duration:11s;animation-delay:-3s"><g transform="translate(268 98) scale(.85)"><path class="sc-wash sc-cf" d="${CLOUD_PATH}" fill="#FFFFFF"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g></g></g>
        <g data-r="c3" opacity="0"><g class="sc-drift" style="animation-duration:8s;animation-delay:-5s"><g transform="translate(18 94)"><path class="sc-wash sc-cf" d="${CLOUD_PATH}" fill="#FFFFFF"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g></g></g>
        <g data-r="c4" opacity="0"><g class="sc-drift" style="animation-duration:10s;animation-delay:-2s"><g transform="translate(330 18) scale(1.25)"><path class="sc-wash sc-cf" d="${CLOUD_PATH}" fill="#FFFFFF"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g></g></g>
        <g data-r="c5" opacity="0"><g class="sc-drift" style="animation-duration:12s"><g transform="translate(106 -4) scale(1.45)"><path class="sc-wash sc-cf" d="${CLOUD_PATH}" fill="#FFFFFF"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g></g></g>
        <g data-r="c6" opacity="0"><g class="sc-drift" style="animation-duration:7s;animation-delay:-4s"><g transform="translate(-36 26) scale(1.3)"><path class="sc-wash" d="${CLOUD_PATH}" fill="#474B5C"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g><g transform="translate(372 72) scale(1.1)"><path class="sc-wash" d="${CLOUD_PATH}" fill="#474B5C"></path><path class="sc-ink sc-boil" d="${CLOUD_PATH}"></path></g></g></g>

        <g data-r="rainA" opacity="0"><g class="sc-rain"><path class="sc-ink" style="stroke:#4A7DB8;stroke-width:2.4" d="M60 150 l-6 16 M100 172 l-6 16 M140 140 l-6 16 M180 192 l-6 16 M220 152 l-6 16 M262 204 l-6 16 M300 160 l-6 16 M342 192 l-6 16 M380 142 l-6 16 M420 182 l-6 16 M462 152 l-6 16 M120 232 l-6 16 M240 252 l-6 16 M362 242 l-6 16 M442 262 l-6 16 M40 252 l-6 16"></path></g></g>
        <g data-r="rainB" opacity="0"><g class="sc-rain" style="animation-duration:.42s"><path class="sc-ink" style="stroke:#DCE8F7;stroke-width:2.6" d="M30 120 l-12 22 M70 180 l-12 22 M110 110 l-12 22 M150 210 l-12 22 M190 130 l-12 22 M230 230 l-12 22 M270 120 l-12 22 M310 210 l-12 22 M350 110 l-12 22 M390 220 l-12 22 M430 120 l-12 22 M470 200 l-12 22 M90 270 l-12 22 M210 290 l-12 22 M330 270 l-12 22 M450 280 l-12 22 M50 60 l-12 22 M170 70 l-12 22 M290 60 l-12 22 M410 60 l-12 22"></path></g></g>
        <g data-r="bolt" opacity="0">
          <rect class="sc-storm" width="500" height="440" fill="#FFFFFF"></rect>
          <path d="M300 66 L268 150 L300 146 L264 238" fill="none" stroke="#FFD23F" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"></path>
          <path class="sc-ink" d="M300 66 L268 150 L300 146 L264 238"></path>
          <path d="M118 62 L102 112 L122 110 L104 160" fill="none" stroke="#FFD23F" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"></path>
        </g>

        <path data-r="hill" class="sc-wash" d="M-10 320 C 100 270, 220 300, 300 312 C 380 324, 440 290, 510 300 L510 450 L-10 450 Z" fill="#E4EEDD"></path>
        <path class="sc-ink sc-boil" d="M-10 320 C 100 270, 220 300, 300 312 C 380 324, 440 290, 510 300"></path>
        <path class="sc-ink" style="stroke-width:2" d="M30 336 l3 -9 l3 9 M150 318 l3 -9 l3 9 M300 334 l3 -9 l3 9 M450 316 l3 -9 l3 9 M206 390 l3 -9 l3 9 M372 396 l3 -9 l3 9 M96 404 l3 -9 l3 9"></path>
        <g data-r="sunHid" class="sc-sun-hid" opacity="0"><text data-r="hidText" x="338" y="380" class="sc-hand" font-size="22" fill="#1F2A44">太阳躲在山后了</text><path data-r="hidLine" d="M424 360 C 434 348, 428 336, 414 326" fill="none" stroke="#1F2A44" stroke-width="2.2" stroke-linecap="round"></path></g>
        <g data-r="puddle" opacity="0">
          <ellipse cx="140" cy="394" rx="44" ry="9" fill="#8FB3D9"></ellipse><ellipse class="sc-ink" cx="140" cy="394" rx="44" ry="9"></ellipse><ellipse class="sc-ink sc-ripple" cx="148" cy="394" rx="16" ry="4" style="stroke-width:1.6"></ellipse>
          <ellipse cx="410" cy="410" rx="34" ry="7" fill="#8FB3D9"></ellipse><ellipse class="sc-ink" cx="410" cy="410" rx="34" ry="7"></ellipse><ellipse class="sc-ink sc-ripple" cx="402" cy="410" rx="12" ry="3" style="stroke-width:1.6;animation-delay:-.7s"></ellipse>
        </g>

        <g data-r="bend" style="transform:rotate(0deg);transform-origin:70px 310px">
          <g data-r="gust" style="transform-origin:70px 310px">
            <path data-r="trunk" class="sc-pencil" d="M64 310 L66 258 M76 310 L74 258"></path>
            <path data-r="treeFill" class="sc-wash" d="M70 182 C 96 178, 118 200, 114 224 C 122 246, 102 270, 78 264 C 60 276, 30 264, 30 242 C 16 226, 28 196, 50 192 C 54 184, 62 182, 70 182 Z" fill="none"></path>
            <path data-r="crown" class="sc-pencil" d="M70 182 C 96 178, 118 200, 114 224 C 122 246, 102 270, 78 264 C 60 276, 30 264, 30 242 C 16 226, 28 196, 50 192 C 54 184, 62 182, 70 182 Z"></path>
          </g>
        </g>
        <g data-r="leafA" opacity="0">
          <g transform="translate(100 220)"><path class="sc-leaf" d="M0 0 q6 -7 13 0 q-7 7 -13 0 Z" fill="#6FB46A" stroke="#1F2A44" stroke-width="1.6"></path></g>
          <g transform="translate(88 250)"><path class="sc-leaf" style="animation-delay:-.7s" d="M0 0 q6 -7 13 0 q-7 7 -13 0 Z" fill="#8DBA5A" stroke="#1F2A44" stroke-width="1.6"></path></g>
          <g transform="translate(110 200)"><path class="sc-leaf" style="animation-delay:-1.3s" d="M0 0 q6 -7 13 0 q-7 7 -13 0 Z" fill="#6FB46A" stroke="#1F2A44" stroke-width="1.6"></path></g>
        </g>
        <g data-r="leafB" opacity="0">
          <g transform="translate(80 236)"><path class="sc-leaf" style="animation-delay:-.3s" d="M0 0 q6 -7 13 0 q-7 7 -13 0 Z" fill="#C9A65A" stroke="#1F2A44" stroke-width="1.6"></path></g>
          <g transform="translate(120 240)"><path class="sc-leaf" style="animation-delay:-1s" d="M0 0 q6 -7 13 0 q-7 7 -13 0 Z" fill="#6FB46A" stroke="#1F2A44" stroke-width="1.6"></path></g>
          <g transform="translate(96 206)"><path class="sc-leaf" style="animation-delay:-.5s" d="M0 0 q6 -7 13 0 q-7 7 -13 0 Z" fill="#8DBA5A" stroke="#1F2A44" stroke-width="1.6"></path></g>
        </g>

        <g data-r="cup" opacity="0">
          <path class="sc-wash" d="M16 344 L20 376 L50 376 L54 344 Z" fill="#E9B48A"></path>
          <path class="sc-ink sc-boil" d="M16 344 L20 376 L50 376 L54 344 Z M54 352 C 68 352, 68 368, 52 368"></path>
          <path class="sc-ink sc-steam" style="stroke-width:2" d="M26 336 C 22 328, 30 324 26 316 M42 336 C 38 328, 46 324 42 316"></path>
        </g>
      </svg>

      <div data-r="walker" class="sc-walker sc-still" hidden>
        <div data-r="shadow" class="sc-shadow" aria-hidden="true"></div>
        <div data-r="pet" class="sc-pet">
          <div class="sc-hopper">
            <svg data-r="umb" class="sc-umb" viewBox="0 0 120 70" aria-hidden="true" hidden>
              <path d="M6 46 C 10 14, 110 14, 114 46 C 100 38, 88 38, 78 46 C 68 38, 52 38, 42 46 C 32 38, 18 38, 6 46 Z" fill="#FF9C8F"></path>
              <path class="sc-ink" d="M6 46 C 10 14, 110 14, 114 46 C 100 38, 88 38, 78 46 C 68 38, 52 38, 42 46 C 32 38, 18 38, 6 46 Z M60 20 L60 12 M60 42 L60 66"></path>
            </svg>
            <div class="sc-facer"><div data-r="pmood" class="sc-pm"><div class="sc-win"><img data-r="pimg" class="sc-spr" alt="" /></div></div></div>
            <svg data-r="sweat" class="sc-sweat" viewBox="0 0 20 28" aria-hidden="true" hidden><path d="M10 2 C 14 10, 18 14, 18 19 C 18 24, 14 27, 10 27 C 6 27, 2 24, 2 19 C 2 14, 6 10, 10 2 Z" fill="#BFE3FF" stroke="#1F2A44" stroke-width="2"></path></svg>
            <span data-r="zzz" class="sc-zzz" aria-hidden="true" hidden></span>
          </div>
        </div>
      </div>
    `;
  }

  function createSceneWidget(options = {}) {
    const stage = document.createElement('div');
    stage.className = `sc-stage${options.compact ? ' sc-compact' : ''}`;
    stage.innerHTML = buildStageMarkup();

    const refs = Object.create(null);
    stage.querySelectorAll('[data-r]').forEach(el => {
      refs[el.dataset.r] = el;
    });
    const clouds = [...stage.querySelectorAll('.sc-cf')];
    const leaves = [...stage.querySelectorAll('.sc-leaf')];

    let currentPet = null;
    let beatCount = 0;
    let playingAlt = false;
    let paused = false;
    let loadSeq = 0;
    const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    function show(name, value) {
      const el = refs[name];
      if (!el) return;
      const opacity = typeof value === 'number' ? value : value ? 1 : 0;
      el.setAttribute('opacity', opacity);
      el.classList.toggle('sc-off', opacity <= 0);
    }

    function placePet(dim, stageIndex) {
      const idx = Math.max(0, Math.min(PET_HEIGHT.length - 1, stageIndex));
      const petH = Math.round(168 * PET_HEIGHT[idx]);
      const petW = dim ? Math.round(dim.w * petH / dim.h) : petH;
      const shadowW = Math.round(petW * 0.62);
      Object.assign(refs.pet.style, {
        left: cq(250 - petW / 2),
        top: cq(352 - petH),
        width: cq(petW),
        height: cq(petH)
      });
      Object.assign(refs.shadow.style, {
        left: cq(250 - shadowW / 2),
        top: '69cqw',
        width: cq(shadowW),
        height: '2.8cqw'
      });
    }

    async function applyPet(petSnap) {
      currentPet = petSnap || null;
      loadSeq += 1;
      const seq = loadSeq;
      beatCount = 0;
      playingAlt = false;

      if (!currentPet || !currentPet.key) {
        refs.walker.hidden = true;
        refs.pimg.removeAttribute('src');
        return;
      }

      refs.walker.hidden = false;
      const dim = await loadSheetDim(currentPet.key);
      if (seq !== loadSeq) return;
      placePet(dim, currentPet.stage ?? 0);
      refs.pimg.alt = currentPet.name || '';
      if (dim) refs.pimg.src = sheetUrl(currentPet.key);
      else refs.pimg.removeAttribute('src');
      if (currentPet.altKey) loadSheetDim(currentPet.altKey);
    }

    async function onBeat() {
      if (reduceMotion || paused || !currentPet || !currentPet.altKey) return;
      if (!playingAlt && ++beatCount < ALT_EVERY) return;
      const nextKey = playingAlt ? currentPet.key : currentPet.altKey;
      const seq = loadSeq;
      const dim = await loadSheetDim(nextKey);
      if (!dim || seq !== loadSeq) return;
      playingAlt = !playingAlt;
      beatCount = 0;
      placePet(dim, currentPet.stage ?? 0);
      refs.pimg.src = sheetUrl(nextKey);
    }

    refs.pimg.addEventListener('animationiteration', onBeat);

    function update(sceneData, petSnap) {
      const f = sceneData?.f ?? -1;
      const a = sceneData?.a ?? -1;
      const s = sceneData?.s ?? -1;
      const cup = Boolean(sceneData?.cup);

      refs.sky.setAttribute('fill', a < 0 ? '#FAFAF6' : SKY[a]);
      refs.hill.setAttribute('fill', a < 0 ? '#E4EEDD' : HILL[a]);
      show('stars', a === 0 ? 1 : a === 1 ? 0.45 : 0);
      show('moon', a === 0 ? 1 : a === 1 ? 0.7 : 0);

      show('sunOn', f >= 0);
      refs.sunMv.style.transform = `translate(380px,${f < 0 ? 186 : SUNY[f]}px) scale(${f < 0 ? 1 : SUNK[f]})`;
      refs.sunFill.setAttribute('fill', f < 0 ? '#FFC93C' : SUNC[f]);
      show('halo', f === 5);
      show('raysS', f === 3);
      show('raysL', f >= 4);
      refs.spin.classList.toggle('sc-spin', f === 5);
      show('faceZ', f >= 0 && f <= 1);
      show('faceO', f === 2 || f === 3);
      show('faceH', f >= 4);
      show('sunHid', f === 0);
      const noteInk = a >= 0 && a <= 1 ? '#F6F1DE' : '#1F2A44';
      refs.hidText.setAttribute('fill', noteInk);
      refs.hidLine.setAttribute('stroke', noteInk);

      show('gloom', s < 0 ? 0 : GLOOM[s]);
      show('birds', s === 0);
      for (let k = 1; k <= 6; k += 1) {
        const wind = refs[`w${k}`];
        show(`w${k}`, a >= 0 && WIND[a] >= k);
        wind.style.animationDuration = `${a < 0 ? 3 : WDUR[a]}s`;
      }

      refs.bend.style.transform = `rotate(${a < 0 ? 0 : BEND[a]}deg)`;
      refs.gust.classList.toggle('sc-gust', a === 5);
      const treeClass = a < 0 ? 'sc-pencil' : 'sc-ink sc-boil';
      refs.trunk.setAttribute('class', treeClass);
      refs.crown.setAttribute('class', treeClass);
      refs.treeFill.setAttribute('fill', a < 0 ? 'none' : a === 5 ? '#8DBA5A' : '#6FB46A');
      show('leafA', a >= 4);
      show('leafB', a === 5);
      leaves.forEach(leaf => { leaf.style.animationDuration = `${a === 5 ? 1.3 : 2.2}s`; });

      show('c1', s >= 1);
      show('c2', s >= 2);
      show('c3', s >= 3);
      show('c4', s >= 4);
      show('c5', s >= 4);
      show('c6', s === 5);
      const cloudFill = s < 0 ? '#FFFFFF' : CLOUD[s];
      clouds.forEach(cloud => cloud.setAttribute('fill', cloudFill));
      show('rainA', s >= 4);
      show('rainB', s === 5);
      show('bolt', s === 5);
      show('puddle', s >= 4);
      show('cup', cup);

      // 唤醒度和副作用决定宠物动作与道具
      const still = Boolean(options.still) || a === 0;
      refs.walker.className = `sc-walker ${still ? 'sc-still' : 'sc-roam'}`;
      const beat = a < 0 ? 3.2 : WP[a];
      refs.walker.style.setProperty('--d', a < 0 ? 0.8 : WD[a]);
      refs.walker.style.setProperty('--h', a < 0 ? 5 : WH[a]);
      refs.walker.style.setProperty('--beat', `${beat}s`);
      refs.walker.style.setProperty('--cyc', `${beat * 4}s`);
      refs.sweat.toggleAttribute('hidden', a !== 5);
      refs.pmood.className = a === 0 ? 'sc-pm sc-sleep' : a === 1 ? 'sc-pm sc-drowsy' : 'sc-pm';
      refs.zzz.hidden = !(a === 0 || a === 1);
      refs.zzz.textContent = a === 0 ? 'Z z z' : 'z z';
      refs.zzz.style.fontSize = a === 0 ? '6.8cqw' : '4.8cqw';
      refs.umb.toggleAttribute('hidden', s < 4);
      refs.umb.classList.toggle('sc-shake', s === 5);

      void applyPet(petSnap);
    }

    function setPaused(nextPaused) {
      paused = Boolean(nextPaused);
      stage.classList.toggle('sc-paused', paused);
    }

    function destroy() {
      loadSeq += 1;
      refs.pimg.removeEventListener('animationiteration', onBeat);
    }

    const widget = { el: stage, update, setPaused, destroy };
    stage._scWidget = widget;
    return widget;
  }

  function observeStageVisibility(rootEl) {
    if (typeof IntersectionObserver === 'undefined' || !rootEl) {
      return { disconnect() {}, setForcePaused() {} };
    }
    const visibleSet = new WeakSet();
    let forcePaused = false;
    const stages = [...rootEl.querySelectorAll('.sc-stage')];

    function syncStage(stage) {
      const widget = stage._scWidget;
      if (!widget) return;
      const hiddenTab = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const unfocused = typeof document !== 'undefined' && typeof document.hasFocus === 'function' && !document.hasFocus();
      widget.setPaused(forcePaused || hiddenTab || unfocused || !visibleSet.has(stage));
    }

    function syncAll() {
      for (const stage of stages) syncStage(stage);
    }

    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visibleSet.add(entry.target);
        else visibleSet.delete(entry.target);
        syncStage(entry.target);
      }
    }, { rootMargin: '80px 0px' });

    for (const stage of stages) {
      // 默认先暂停，等 IntersectionObserver 确认进入视口再开始播，避免后台或大列表空转吃 CPU
      stage._scWidget?.setPaused(true);
      observer.observe(stage);
    }

    const onVisibility = () => syncAll();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onVisibility);
      window.addEventListener('blur', onVisibility);
    }

    return {
      setForcePaused(paused) {
        forcePaused = Boolean(paused);
        syncAll();
      },
      disconnect() {
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibility);
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', onVisibility);
          window.removeEventListener('blur', onVisibility);
        }
        observer.disconnect();
        for (const stage of stages) {
          stage._scWidget?.destroy();
        }
      }
    };
  }

  return {
    SKY,
    HILL,
    SUNY,
    SUNK,
    SUNC,
    WIND,
    WDUR,
    BEND,
    CLOUD,
    GLOOM,
    WD,
    WH,
    WP,
    PET_HEIGHT,
    ALT_EVERY,
    SKYW,
    SUNW,
    CLDW,
    extractSceneData,
    sceneWords,
    captionForRecord,
    resolveRecordPets,
    sheetUrl,
    loadSheetDim,
    createSceneWidget,
    observeStageVisibility
  };
});
