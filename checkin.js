'use strict';

/* 状态天气画：每题的答案画进风景里。
   专注度 → 太阳；唤醒 → 天色、风、树和宠物的精神；副作用 → 云和雨；咖啡 → 杯子。 */

const Pet = globalThis.ADHCPet;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

let settings;
let activeItems = [];
const values = {};
let triedSave = false;
let saved = false;
let busy = false;
let petState = Pet.createPetState();
let thumbs = {};
const sheetCache = {};
let beatCount = 0;
let playingAlt = false;
let bannerAnim = null;
let motionPaused = null;
let idlePaused = false;
let idleTimer = null;
let lastActivityAt = 0;
const IDLE_PAUSE_MS = 90_000;

/* ---------- 画面参数（每档 0–5，来自设计稿第 11 版） ---------- */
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
const MSUN = [60, 40, 30, 20, 11, 4];
// 宠物：走多远、跳多高、一拍几秒（一拍 = 播一遍动作 + 歇一下）
const WD = [0, 0.35, 0.8, 1, 1.15, 1.15];
const WH = [0, 0, 5, 10, 20, 9];
const WP = [5, 4, 3.2, 3, 2.8, 2.8];
const PET_HEIGHT = [0.64, 0.76, 0.88, 1, 1.08];
// 主动作每播这么多轮，插播一轮第二个动作（满级形态没有第二个动作）
const ALT_EVERY = 3;

const SKYW = ['深夜', '有点困的傍晚', '平静的蓝天', '晴朗，有微风', '暖风呼呼', '狂风大作'];
const SUNW = ['太阳躲在山后', '太阳刚冒头', '太阳低低的', '太阳半高', '大太阳', '烈日当空'];
const CLDW = ['万里无云', '一朵小云', '几朵云', '阴天', '下雨', '雷雨'];

const SCENE_ITEMS = {
  sustained_focus: { cls: 'c-f', tag: '画太阳' },
  task_initiation: { cls: 'c-a', tag: '画天色和风' },
  side_effects: { cls: 'c-s', tag: '画云和雨' },
  caffeine: { cls: 'c-c', tag: '画杯子' }
};
// 题目停用时画面用的默认档
const DEFAULT_LEVEL = { f: 3, a: 2, s: -1 };
const TILTS = [['-0.8deg', '0px'], ['0.7deg', '12px'], ['-0.4deg', '4px'], ['0.6deg', '8px'], ['-0.5deg', '0px']];
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const DOT_SVG = '<svg viewBox="0 0 52 52" aria-hidden="true"><path class="scr" d="M14 18 L38 12 L11 27 L42 21 L12 36 L41 31 L17 43 L36 40"></path><circle class="ring" cx="26" cy="26" r="21"></circle></svg>';

document.addEventListener('DOMContentLoaded', initialize);

async function initialize() {
  $('checkinForm').addEventListener('submit', saveEntry);
  $('snoozeBtn').addEventListener('click', snooze);
  $('cancelBtn').addEventListener('click', () => window.close());
  $('closeBtn').addEventListener('click', () => window.close());
  $('openHistoryBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_HISTORY' }));
  $('dex').addEventListener('click', onDexClick);
  setupMotionLifecycle();
  renderHead();
  paintScene();

  const petReady = initPets();
  await ATTENTIONStorage.initializeStorage();
  settings = await ATTENTIONStorage.getSettings();
  activeItems = settings.items.filter(item => item.enabled);
  $('snoozeBtn').textContent = `${settings.snoozeMinutes} 分钟后提醒`;
  renderFields();
  refresh();
  await petReady;
}

/* ---------- 页头 ---------- */

const pad = n => String(n).padStart(2, '0');
const hhmm = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

function getPlannedReminder() {
  const id = params.get('reminderId');
  const date = params.get('reminderDate');
  const time = params.get('reminderTime');
  return id && date && time ? { id, date, time } : null;
}

function renderHead() {
  const now = new Date();
  const planned = getPlannedReminder();
  let when = `今天 ${hhmm(now)}`;
  if (planned) {
    if (planned.date === ADHCCore.localDateKey(now)) {
      when = `今天 ${planned.time}`;
    } else {
      const [, m, d] = planned.date.split('-');
      when = `${Number(m)}/${Number(d)} ${planned.time}`;
    }
    const tag = $('plannedTime');
    tag.textContent = `这是 ${planned.date} ${planned.time} 的提醒`;
    tag.hidden = false;
  }
  $('title').textContent = `${when} 的天气`;
  $('currentDateTime').textContent = now.toLocaleString('zh-CN', {
    month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit'
  });
}

/* ---------- 题目 ---------- */

function renderFields() {
  const box = $('dynamicFields');
  box.textContent = '';
  if (!activeItems.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '现在没有要记的项目，可以在设置里打开。';
    box.appendChild(empty);
    return;
  }
  activeItems.forEach((item, index) => {
    let field;
    if (item.type === 'score') field = createScoreField(item);
    else if (item.type === 'boolean') field = createBooleanField(item);
    else field = createTextField(item);
    field.dataset.itemId = item.id;
    const [tilt, nudge] = TILTS[index % TILTS.length];
    field.style.setProperty('--tilt', tilt);
    field.style.setProperty('--nudge', nudge);
    box.appendChild(field);
  });
}

function createHeader(item, parent) {
  const head = document.createElement('div');
  head.className = 'qh';
  const name = document.createElement('span');
  name.className = 'qname';
  name.textContent = item.name;
  head.appendChild(name);
  const tag = SCENE_ITEMS[item.id]?.tag;
  if (tag) {
    const t = document.createElement('span');
    t.className = 'tag';
    t.textContent = tag;
    head.appendChild(t);
  }
  parent.appendChild(head);
}

// 方向键在同一组选项里移动并选中
function arrowNav(group) {
  group.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    const options = [...group.querySelectorAll('[role="radio"]')];
    const index = options.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next = options[(index + step + options.length) % options.length];
    next.focus();
    next.click();
  });
}

function createScoreField(item) {
  const field = document.createElement('div');
  field.className = `q ${SCENE_ITEMS[item.id]?.cls || 'c-o'}`;
  createHeader(item, field);
  const max = Number.isInteger(item.max) && item.max > 0 ? item.max : 5;
  const anchors = Array.isArray(item.anchors) && item.anchors.length === max + 1 ? item.anchors : null;

  const dots = document.createElement('div');
  dots.className = 'dots';
  dots.setAttribute('role', 'radiogroup');
  dots.setAttribute('aria-label', `${item.name}，0 到 ${max}`);
  const text = document.createElement('p');

  const showText = () => {
    const v = values[item.id];
    if (Number.isFinite(v) && anchors) {
      text.textContent = anchors[v];
      text.className = item.id === 'side_effects' && v === max ? 'anchor k-danger' : 'anchor';
    } else {
      text.textContent = item.subtitle || '';
      text.className = 'anchor hint';
    }
    text.hidden = !text.textContent;
  };

  for (let n = 0; n <= max; n += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dot';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.setAttribute('aria-label', `${item.name} ${n} 分${anchors ? `：${anchors[n]}` : ''}`);
    button.innerHTML = `${DOT_SVG}<b>${n}</b>`;
    button.addEventListener('click', () => {
      values[item.id] = n;
      dots.querySelectorAll('.dot').forEach((dot, k) => {
        dot.setAttribute('aria-checked', String(k === n));
        dot.querySelector('.scr').classList.toggle('on', k === n);
      });
      showText();
      answered(field);
    });
    dots.appendChild(button);
  }
  arrowNav(dots);
  field.append(dots, text);
  showText();
  return field;
}

function createBooleanField(item) {
  const field = document.createElement('div');
  field.className = `q yn ${SCENE_ITEMS[item.id]?.cls || 'c-o'}`;
  field.setAttribute('role', 'radiogroup');
  field.setAttribute('aria-label', item.name);
  createHeader(item, field);
  const coffee = item.id === 'caffeine';
  const labels = coffee ? { 是: '喝了', 否: '没喝' } : { 是: '是', 否: '否' };
  const pills = [];
  for (const option of ['是', '否']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = coffee ? 'pill cof' : 'pill';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', 'false');
    button.textContent = labels[option];
    button.addEventListener('click', () => {
      values[item.id] = option;
      pills.forEach(p => {
        const on = p === button;
        p.classList.toggle('on', on);
        p.setAttribute('aria-checked', String(on));
      });
      answered(field);
    });
    pills.push(button);
    field.appendChild(button);
  }
  arrowNav(field);
  if (item.subtitle) {
    const sub = document.createElement('p');
    sub.className = 'sub';
    sub.textContent = item.subtitle;
    field.appendChild(sub);
  }
  return field;
}

function createTextField(item) {
  const field = document.createElement('label');
  field.className = 'q txt';
  const name = document.createElement('span');
  name.className = 'qname';
  name.textContent = item.name;
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 200;
  input.placeholder = '会写在照片下面（可留空）';
  input.addEventListener('input', () => { values[item.id] = input.value; });
  values[item.id] = '';
  field.append(name, input);
  return field;
}

function isItemComplete(item) {
  if (item.type === 'score') return Number.isFinite(values[item.id]);
  if (item.type === 'boolean') return values[item.id] === '是' || values[item.id] === '否';
  return true;
}

function fieldOf(id) {
  return document.querySelector(`[data-item-id="${CSS.escape(id)}"]`);
}

function answered(field) {
  field.classList.remove('miss');
  refresh();
}

function refresh() {
  if (saved) return;
  const missing = activeItems.filter(item => !isItemComplete(item)).length;
  $('saveBtn').textContent = missing ? `还差 ${missing} 项` : '咔嚓，存下这张';
  $('lede').textContent = missing ? '涂一个圈，画就变一下' : '画好了，存下来吧';
  if (triedSave) setStatus(missing ? `还有 ${missing} 项没涂，标红的那几行。` : '', missing > 0);

  const preview = activeItems
    .filter(item => item.type === 'score' && Number.isFinite(values[item.id]))
    .map(item => ({ itemId: item.id, name: item.name, type: 'score', value: values[item.id] }));
  const insight = ADHCCore.interpretState({ items: preview });
  const el = $('liveInsight');
  el.textContent = insight ? insight.label : '';
  el.className = `insight k-${insight ? insight.tone : 'muted'}`;
  paintScene();
}

function setStatus(message, isError) {
  const status = $('formStatus');
  status.textContent = message;
  status.classList.toggle('error', Boolean(isError));
}

/* ---------- 画面 ---------- */

function scoreLevel(item, raw) {
  if (!Number.isFinite(raw)) return -1;
  const max = Number.isInteger(item.max) && item.max > 0 ? item.max : 5;
  return Math.max(0, Math.min(5, Math.round(raw * 5 / max)));
}

function levelOf(id) {
  const item = activeItems.find(candidate => candidate.id === id);
  if (!item) return { on: false, v: -1 };
  const raw = values[id];
  if (item.type === 'boolean') return { on: true, v: raw === '是' ? 1 : raw === '否' ? 0 : -1 };
  if (item.type === 'score') return { on: true, v: scoreLevel(item, raw) };
  return { on: false, v: -1 };
}

function sceneState() {
  const F = levelOf('sustained_focus');
  const A = levelOf('task_initiation');
  const S = levelOf('side_effects');
  const C = levelOf('caffeine');
  return {
    f: F.on ? F.v : DEFAULT_LEVEL.f,
    a: A.on ? A.v : DEFAULT_LEVEL.a,
    s: S.on ? S.v : DEFAULT_LEVEL.s,
    cup: C.on && C.v === 1,
    on: { f: F.on, a: A.on, s: S.on },
    sketch: { f: F.on && F.v < 0, a: A.on && A.v < 0, s: S.on && S.v < 0, c: C.on && C.v < 0 }
  };
}

function syncMotionPause() {
  const hidden = document.visibilityState !== 'visible';
  const unfocused = typeof document.hasFocus === 'function' && !document.hasFocus();
  const nextPaused = reduceMotion || hidden || unfocused || (idlePaused && !busy);
  motionPaused = nextPaused;
  document.body.classList.toggle('scene-paused', motionPaused);
}

function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idlePaused = true;
    syncMotionPause();
  }, IDLE_PAUSE_MS);
}

function wakeMotion() {
  const now = Date.now();
  if (!idlePaused && idleTimer && now - lastActivityAt < 500) return;
  lastActivityAt = now;
  idlePaused = false;
  resetIdleTimer();
  syncMotionPause();
}

function setupMotionLifecycle() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wakeMotion();
    else syncMotionPause();
  });
  window.addEventListener('focus', wakeMotion);
  window.addEventListener('blur', syncMotionPause);
  for (const eventName of ['pointerdown', 'keydown', 'input', 'wheel']) {
    window.addEventListener(eventName, wakeMotion, { passive: true });
  }
  resetIdleTimer();
  // 初始同步一次：如果弹窗开在后台或未聚焦窗口里，首帧即暂停动画
  syncMotionPause();
}

function show(target, value) {
  const el = typeof target === 'string' ? $(target) : target;
  const opacity = typeof value === 'number' ? value : value ? 1 : 0;
  el.setAttribute('opacity', opacity);
  el.classList.toggle('scene-off', opacity <= 0);
}

function paintScene() {
  const { f, a, s, cup, sketch } = sceneState();
  $('s-sky').setAttribute('fill', a < 0 ? '#FAFAF6' : SKY[a]);
  $('s-hill').setAttribute('fill', a < 0 ? '#E4EEDD' : HILL[a]);
  show('s-stars', a === 0 ? 1 : a === 1 ? 0.45 : 0);
  show('s-moon', a === 0 ? 1 : a === 1 ? 0.7 : 0);
  show('s-skF', sketch.f);
  show('s-skA', sketch.a);
  show('s-skS', sketch.s);
  show('s-skC', sketch.c);

  show('s-sunOn', f >= 0);
  $('s-sunMv').style.transform = `translate(380px,${f < 0 ? 186 : SUNY[f]}px) scale(${f < 0 ? 1 : SUNK[f]})`;
  $('s-sunFill').setAttribute('fill', f < 0 ? '#FFC93C' : SUNC[f]);
  show('s-halo', f === 5);
  show('s-raysS', f === 3);
  show('s-raysL', f >= 4);
  $('s-spin').classList.toggle('spin', f === 5);
  show('s-faceZ', f >= 0 && f <= 1);
  show('s-faceO', f === 2 || f === 3);
  show('s-faceH', f >= 4);
  show('s-sunHid', f === 0);
  const noteInk = a >= 0 && a <= 1 ? '#F6F1DE' : '#1F2A44';
  $('s-hidText').setAttribute('fill', noteInk);
  $('s-hidLine').setAttribute('stroke', noteInk);

  show('s-gloom', s < 0 ? 0 : GLOOM[s]);
  show('s-birds', s === 0);
  for (let k = 1; k <= 6; k += 1) {
    const wind = $(`s-w${k}`);
    show(wind, a >= 0 && WIND[a] >= k);
    wind.style.animationDuration = `${a < 0 ? 3 : WDUR[a]}s`;
  }
  $('s-bend').style.transform = `rotate(${a < 0 ? 0 : BEND[a]}deg)`;
  $('s-gust').classList.toggle('gust', a === 5);
  const treeClass = a < 0 ? 'pencil' : 'ink boil';
  $('s-trunk').setAttribute('class', treeClass);
  $('s-crown').setAttribute('class', treeClass);
  $('s-treeFill').setAttribute('fill', a < 0 ? 'none' : a === 5 ? '#8DBA5A' : '#6FB46A');
  show('s-leafA', a >= 4);
  show('s-leafB', a === 5);
  document.querySelectorAll('#sceneSvg .leaf').forEach(leaf => { leaf.style.animationDuration = `${a === 5 ? 1.3 : 2.2}s`; });

  show('s-c1', s >= 1);
  show('s-c2', s >= 2);
  show('s-c3', s >= 3);
  show('s-c4', s >= 4);
  show('s-c5', s >= 4);
  show('s-c6', s === 5);
  const cloudFill = s < 0 ? '#FFFFFF' : CLOUD[s];
  document.querySelectorAll('#sceneSvg .cf').forEach(cloud => cloud.setAttribute('fill', cloudFill));
  show('s-rainA', s >= 4);
  show('s-rainB', s === 5);
  show('s-bolt', s === 5);
  show('s-puddle', s >= 4);
  show('s-cup', cup);

  const words = sceneWords();
  $('sceneSvg').setAttribute('aria-label', words ? `${words}${cup ? '，山坡上有一杯咖啡' : ''}` : '还没开始画');
  paintPetMood(a, s);
}

function sceneWords() {
  const { f, a, s, on } = sceneState();
  const parts = [];
  if (on.a) parts.push(a >= 0 ? SKYW[a] : '天色还没涂');
  if (on.f) parts.push(f >= 0 ? SUNW[f] : '太阳还没涂');
  if (on.s) parts.push(s >= 0 ? CLDW[s] : '云还没涂');
  return parts.join('，');
}

// 唤醒决定宠物怎么动：0 睡着不走、1 迷糊慢慢挪、2–3 正常走跳、4 跳得高、5 冒汗
function paintPetMood(a, s) {
  const walker = $('walker');
  const still = saved || a === 0;
  walker.className = `walker ${still ? 'still' : 'roam'}`;
  const beat = a < 0 ? 3.2 : WP[a];
  walker.style.setProperty('--d', a < 0 ? 0.8 : WD[a]);
  walker.style.setProperty('--h', a < 0 ? 5 : WH[a]);
  walker.style.setProperty('--beat', `${beat}s`);
  walker.style.setProperty('--cyc', `${beat * 4}s`);
  // 伞和汗滴是 SVG，.hidden 属性对 SVG 不生效，要直接改 hidden 特性
  $('sweat').toggleAttribute('hidden', a !== 5);
  $('pmood').className = a === 0 ? 'pm m-sleep' : a === 1 ? 'pm m-drowsy' : 'pm';
  const zzz = $('zzz');
  zzz.hidden = !(a === 0 || a === 1);
  zzz.textContent = a === 0 ? 'Z z z' : 'z z';
  zzz.style.fontSize = a === 0 ? '6.8cqw' : '4.8cqw';
  const umb = $('umb');
  umb.toggleAttribute('hidden', s < 4);
  umb.classList.toggle('shake', s === 5);
}

/* ---------- 宠物 ---------- */

async function loadPetState() {
  try {
    const data = await chrome.storage.local.get(['petState']);
    return Pet.normalizePetState(data.petState);
  } catch {
    return Pet.createPetState();
  }
}

function loadScript(src) {
  return new Promise(resolve => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

const sheetUrl = key => `pets/sheets/${key}_sheet.webp`;
const cq = px => `${(px / 5).toFixed(2)}cqw`;

// 精灵图：12 帧横排，先加载好再换上，避免闪
function loadSheet(key) {
  if (!sheetCache[key]) {
    sheetCache[key] = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth / 12, h: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = sheetUrl(key);
    });
  }
  return sheetCache[key];
}

function activeKey() {
  return Pet.frameKey(petState.act, petState.own[petState.act] || 0);
}

// 按精灵图的帧宽高摆好宠物框和影子；两个动作的帧宽可能不同，换动作时也要重摆
function placePet(dim, stage) {
  const petH = Math.round(168 * PET_HEIGHT[stage]);
  const petW = dim ? Math.round(dim.w * petH / dim.h) : petH;
  const shadowW = Math.round(petW * 0.62);
  Object.assign($('pet').style, { left: cq(250 - petW / 2), top: cq(352 - petH), width: cq(petW), height: cq(petH) });
  Object.assign($('pshadow').style, { left: cq(250 - shadowW / 2), top: '69cqw', width: cq(shadowW), height: '2.8cqw' });
}

async function showPet() {
  const id = petState.act;
  const count = petState.own[id] || 0;
  const stage = Pet.stageOf(count);
  const key = activeKey();
  const dim = await loadSheet(key);
  if (key !== activeKey()) return;
  beatCount = 0;
  playingAlt = false;
  placePet(dim, stage);
  const img = $('pimg');
  img.alt = `${Pet.nameOf(id)}，${Pet.STAGES[stage]}`;
  if (dim) img.src = sheetUrl(key);
  else img.removeAttribute('src');
  const alt = Pet.altKey(id, count);
  if (alt) loadSheet(alt);
}

// 精灵图每播完一轮（播动作 + 歇一下）触发一次：主动作播 ALT_EVERY 轮后换第二个动作播一轮，再换回
async function onPetBeat() {
  if (reduceMotion || motionPaused) return;
  const id = petState.act;
  const count = petState.own[id] || 0;
  const key = activeKey();
  const alt = Pet.altKey(id, count);
  if (!playingAlt && (!alt || ++beatCount < ALT_EVERY)) return;
  const next = playingAlt ? key : alt;
  const dim = await loadSheet(next);
  if (!dim || key !== activeKey()) return;
  playingAlt = !playingAlt;
  beatCount = 0;
  placePet(dim, Pet.stageOf(count));
  $('pimg').src = sheetUrl(next);
}

function nextText(count) {
  const { next } = Pet.progressOf(count);
  if (next === null) {
    const eggs = Pet.eggsUntilNext(petState);
    return eggs === null ? '满级 ★' : `满级 ★，再打卡 ${eggs} 次掉新蛋`;
  }
  const left = next - count;
  if (next === Pet.THRESHOLDS[0]) return '打卡 1 次就孵化';
  if (next === Pet.THRESHOLDS[3]) return `再 ${left} 次满级`;
  return `再 ${left} 次进化成${Pet.STAGES[Pet.stageOf(next)]}`;
}

function renderPetInfo() {
  const id = petState.act;
  const count = petState.own[id] || 0;
  $('pname').textContent = Pet.nameOf(id);
  $('pstage').textContent = Pet.STAGES[Pet.stageOf(count)];
  $('pbar').style.width = `${Math.round(Pet.progressOf(count).ratio * 100)}%`;
  $('pprog').textContent = nextText(count);
  const growable = Object.entries(petState.own).some(([pid, c]) => pid !== id && !Pet.isMaxed(c));
  const hint = $('petHint');
  hint.hidden = !(Pet.isMaxed(count) && growable);
  hint.textContent = '它已经满级了。去下面图鉴换一只还没长大的来养。';
}

function renderDex() {
  const ownedCount = Object.keys(petState.own).length;
  $('dexn').textContent = `已收集 ${ownedCount} / ${Pet.PETS.length}`;
  const eggs = Pet.eggsUntilNext(petState);
  $('dexNote').textContent = eggs === null
    ? `${Pet.PETS.length} 只都收集齐了。点任意一只，换它来养。`
    : `点已获得的宠物，换它来养。再打卡 ${eggs} 次掉一颗新蛋。`;

  const dex = $('dex');
  dex.textContent = '';
  for (const { id, name } of Pet.PETS) {
    const owned = id in petState.own;
    const count = petState.own[id] || 0;
    const slot = document.createElement('button');
    slot.type = 'button';
    slot.className = 'slot';
    slot.dataset.id = id;
    if (!owned) {
      slot.classList.add('lock');
      slot.disabled = true;
      slot.setAttribute('aria-label', '还没获得');
    } else {
      slot.setAttribute('aria-label', `${name}，${Pet.STAGES[Pet.stageOf(count)]}`);
    }
    if (id === petState.act) {
      slot.classList.add('act');
      slot.setAttribute('aria-current', 'true');
    }
    if (Pet.isMaxed(count)) slot.classList.add('max');
    const src = thumbs[owned ? Pet.frameKey(id, count) : `${id}4`];
    if (src) {
      const img = document.createElement('img');
      img.src = src;
      img.alt = '';
      slot.appendChild(img);
    }
    const label = document.createElement('small');
    label.textContent = owned ? name : '？？？';
    slot.appendChild(label);
    dex.appendChild(slot);
  }
}

async function onDexClick(event) {
  const slot = event.target.closest('.slot');
  if (!slot || slot.disabled || busy || slot.dataset.id === petState.act) return;
  petState = Pet.selectPet(await loadPetState(), slot.dataset.id);
  try {
    await chrome.storage.local.set({ petState });
  } catch (error) {
    console.warn('pet select save failed', error);
  }
  renderPetInfo();
  renderDex();
  await showPet();
  hop();
}

async function initPets() {
  $('pimg').addEventListener('animationiteration', onPetBeat);
  petState = await loadPetState();
  renderPetInfo();
  renderDex();
  showPet();
  await loadScript('pets/thumbs.js');
  thumbs = globalThis.PT || {};
  renderDex();
}

function hop() {
  const ph = $('phop');
  ph.classList.remove('hop');
  void ph.offsetWidth;
  ph.classList.add('hop');
}

function fireFlash() {
  const flash = $('flash');
  flash.classList.remove('fire');
  void flash.offsetWidth;
  flash.classList.add('fire');
}

async function banner(text) {
  if (bannerAnim) await bannerAnim.finished.catch(() => {});
  const el = $('banner');
  el.textContent = text;
  bannerAnim = el.animate([
    { opacity: 0, scale: 0.6 },
    { opacity: 1, scale: 1.1, offset: 0.15 },
    { opacity: 1, scale: 1, offset: 0.85 },
    { opacity: 0, scale: 1 }
  ], { duration: reduceMotion ? 2600 : 2000 });
  return bannerAnim;
}

/* ---------- 保存 ---------- */

async function saveEntry(event) {
  event.preventDefault();
  if (saved || busy) return;
  const missing = activeItems.filter(item => !isItemComplete(item));
  if (missing.length) {
    triedSave = true;
    for (const item of missing) {
      const field = fieldOf(item.id);
      if (!field) continue;
      field.classList.remove('miss');
      void field.offsetWidth;
      field.classList.add('miss');
    }
    setStatus(`还有 ${missing.length} 项没涂，标红的那几行。`, true);
    fieldOf(missing[0].id)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    return;
  }

  const saveButton = $('saveBtn');
  saveButton.disabled = true;

  // 预先算好本次打卡的宠物快照（读取失败不阻塞保存记录）
  let result = null;
  let petSnapshot = null;
  try {
    result = Pet.applyCheckin(await loadPetState());
    const evPreview = result.events;
    petSnapshot = {
      id: evPreview.pet,
      name: Pet.nameOf(evPreview.pet),
      stage: evPreview.stageAfter,
      count: evPreview.after,
      key: Pet.frameKey(evPreview.pet, evPreview.after),
      altKey: Pet.altKey(evPreview.pet, evPreview.after)
    };
  } catch (error) {
    console.warn('pet preview failed', error);
  }

  let record;
  try {
    record = ADHCCore.buildRecord({
      id: crypto.randomUUID(),
      now: new Date(),
      plannedReminder: getPlannedReminder(),
      items: activeItems,
      values,
      pet: petSnapshot
    });
    await ATTENTIONStorage.saveRecord(record);
    if (record.plannedReminder) {
      await ATTENTIONStorage.markSlotComplete(record.plannedReminder.slotKey, record.id);
    }
  } catch (error) {
    saveButton.disabled = false;
    setStatus(`保存失败：${error?.message || error}`, true);
    return;
  }

  saved = true;
  busy = true;
  wakeMotion();

  // 宠物进度落盘失败不影响记录本身
  if (result) {
    try {
      petState = result.state;
      await chrome.storage.local.set({ petState });
    } catch (error) {
      console.warn('pet update failed', error);
    }
  }
  const ev = result?.events;
  const special = Boolean(ev && (ev.evolved || ev.maxed || ev.dropped));

  await snapPhoto(record, ev, special);
  if (ev) await celebrate(ev);
  busy = false;

  if (special) {
    $('closeBtn').hidden = false;
    $('closeBtn').focus({ preventScroll: true });
  } else {
    await wait(reduceMotion ? 1200 : 1600);
    window.close();
  }
}

async function snapPhoto(record, ev, special) {
  $('lede').textContent = '存好了';
  $('checkinForm').hidden = true;
  $('frame').classList.add('snap');
  const caption = $('caption');
  caption.textContent = captionText(record);
  caption.hidden = false;
  fireFlash();
  paintPetMood(sceneState().a, sceneState().s);
  hop();
  $('cheer').hidden = false;

  const name = Pet.nameOf(ev ? ev.pet : petState.act);
  let records = [];
  try {
    records = await ATTENTIONStorage.getRecords();
  } catch (error) {
    console.warn('records read failed', error);
  }
  const week = weekCount(records);
  const growth = ev ? `${name} +1，${nextText(ev.after)}。` : '';
  $('savedLine').textContent = `${growth}这周第 ${week} 张。`;
  renderAlbum(records, record.id);
  $('closeNote').textContent = special ? '看够了就点「关闭」。' : '这一页 1 秒后自己关掉。';
  $('donePanel').hidden = false;
  const left = $('frame').getBoundingClientRect();
  if (left.bottom < 0 || left.top > window.innerHeight * 0.5) {
    $('frame').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }
}

function captionText(record) {
  const t = new Date(record.actualTime);
  const stamp = `${pad(t.getMonth() + 1)}/${pad(t.getDate())} ${hhmm(t)}`;
  const { cup } = sceneState();
  const feel = activeItems
    .filter(item => item.type === 'text')
    .map(item => String(values[item.id] || '').trim())
    .filter(Boolean)
    .join('；');
  const words = sceneWords();
  let line = `${stamp}  ${words}`;
  if (cup) line += words ? '，配一杯咖啡' : '一杯咖啡';
  if (feel) line += `。${feel}`;
  return line;
}

function weekCount(records) {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const start = ADHCCore.localDateKey(monday);
  return Math.max(1, records.filter(r => typeof r?.date === 'string' && r.date >= start).length);
}

function dayLabel(dateKey) {
  const today = new Date();
  if (dateKey === ADHCCore.localDateKey(today)) return '今天';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dateKey === ADHCCore.localDateKey(yesterday)) return '昨天';
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return '';
  return today - date < 7 * 864e5 ? WEEKDAYS[date.getDay()] : `${m}/${d}`;
}

function recordLevel(record, itemId) {
  const item = (record.items || []).find(entry => entry.itemId === itemId && entry.type === 'score');
  if (!item) return -1;
  return scoreLevel({ max: item.max }, Number(item.value));
}

function renderAlbum(records, freshId) {
  const album = $('album');
  album.textContent = '';
  const petMap = globalThis.ADHCScene
    ? ADHCScene.resolveRecordPets(records, petState, Pet)
    : new Map();
  const recent = records
    .filter(r => r && r.actualTime)
    .sort((x, y) => String(x.actualTime).localeCompare(String(y.actualTime)))
    .slice(-4);
  const tilts = [-4, 3, -2, 3];
  recent.forEach((record, index) => {
    const holder = document.createElement('div');
    holder.style.transform = `rotate(${tilts[index]}deg)`;
    const mini = document.createElement('div');
    mini.className = record.id === freshId ? 'mini fresh' : 'mini';
    if (globalThis.ADHCScene) {
      const widget = ADHCScene.createSceneWidget({ compact: true, still: false });
      widget.update(ADHCScene.extractSceneData(record), petMap.get(record.id) || null);
      mini.appendChild(widget.el);
    } else {
      const a = recordLevel(record, 'task_initiation');
      const f = recordLevel(record, 'sustained_focus');
      const sky = document.createElement('div');
      sky.className = 'sky';
      sky.style.background = a < 0 ? '#FAFAF6' : SKY[a];
      const sun = document.createElement('span');
      sun.className = 'msun';
      sun.style.top = `${f < 0 ? 60 : MSUN[f]}px`;
      const hill = document.createElement('span');
      hill.className = 'mhill';
      hill.style.background = a < 0 ? '#E4EEDD' : HILL[a];
      sky.append(sun, hill);
      mini.appendChild(sky);
    }
    const day = document.createElement('span');
    day.className = 'mday';
    day.textContent = dayLabel(record.date);
    mini.appendChild(day);
    holder.appendChild(mini);
    album.appendChild(holder);
  });
}

// 打卡后的宠物事件：孵化/进化（抖一抖 → 闪白 → 换样子）、满级、掉新蛋
async function celebrate(ev) {
  await wait(reduceMotion ? 200 : 1000);
  if (ev.evolved) {
    const ready = loadSheet(Pet.frameKey(ev.pet, ev.after));
    if (!reduceMotion) {
      $('pet').animate([
        { transform: 'translateX(0) scale(1)' },
        { transform: 'translateX(2%) scale(1.04)' },
        { transform: 'translateX(-2%) scale(1.04)' },
        { transform: 'translateX(2%) scale(1.08)' },
        { transform: 'translateX(-2%) scale(1.08)' },
        { transform: 'translateX(0) scale(1.12)' }
      ], { duration: 900 });
      await wait(850);
      fireFlash();
      await wait(150);
    }
    await ready;
    await showPet();
    banner(ev.stageAfter === 1 ? '孵化了！' : ev.stageAfter === 4 ? '满级 ★ 换上新样子！' : `进化：${Pet.STAGES[ev.stageAfter]}！`);
  }
  renderPetInfo();
  renderDex();
  if (ev.dropped) {
    await banner(`捡到一颗蛋：${Pet.nameOf(ev.dropped)}`);
    const slot = document.querySelector(`.slot[data-id="${ev.dropped}"]`);
    const rect = slot?.getBoundingClientRect();
    if (rect && (rect.top < 0 || rect.bottom > window.innerHeight)) {
      await wait(reduceMotion ? 0 : 1100);
      slot.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      await wait(reduceMotion ? 0 : 500);
    }
    if (slot && !reduceMotion) {
      slot.animate([
        { transform: 'translateY(-40px) scale(.6)' },
        { transform: 'translateY(0) scale(1.15)', offset: 0.6 },
        { transform: 'scale(1)' }
      ], { duration: 700, easing: 'cubic-bezier(.3,1.5,.5,1)' });
    }
  }
}

/* ---------- 稍后提醒 ---------- */

async function snooze() {
  const now = new Date();
  const planned = getPlannedReminder() || {
    id: `manual_${Date.now()}`,
    date: ADHCCore.localDateKey(now),
    time: hhmm(now)
  };
  const response = await chrome.runtime.sendMessage({ type: 'SNOOZE', plannedReminder: planned });
  if (!response?.ok) {
    setStatus(response?.error || '没能设好稍后提醒。', true);
    return;
  }
  window.close();
}
