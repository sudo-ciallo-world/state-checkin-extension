'use strict';

const Pet = globalThis.ADHCPet;
const Scene = globalThis.ADHCScene;
const GifExporter = globalThis.ADHCGif;

let records = [];
let petState = Pet ? Pet.createPetState() : null;
let petMap = new Map();
let activeDate = null;
let toastTimer = null;
let stageObserver = null;
let modalWidget = null;
let modalRecord = null;
let modalPet = null;
let modalPauseSync = null;
let lastFocusEl = null;

// 和记录页一致：这几项在「状态天气画」里各画一部分，颜色也一样
const SCENE_CLASS = {
  sustained_focus: 'c-f',
  task_initiation: 'c-a',
  side_effects: 'c-s',
  caffeine: 'c-c'
};
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const LOOP_SVG = '<svg viewBox="0 0 48 40" aria-hidden="true"><path class="loop" pathLength="100" d="M33 7 C 20 1, 5 9, 6 21 C 7 34, 31 37, 40 25 C 46 15, 38 5, 24 6"></path></svg>';
const DOT_SVG = '<svg viewBox="0 0 52 52" aria-hidden="true"><path class="scr" d="M14 18 L38 12 L11 27 L42 21 L12 36 L41 31 L17 43 L36 40"></path><circle class="ring" cx="26" cy="26" r="21"></circle></svg>';
const UL_SVG = '<svg class="ul" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true"><path class="uline" pathLength="100" d="M4 11 C 60 5, 130 16, 196 10"></path></svg>';

document.addEventListener('DOMContentLoaded', initialize);

async function loadPetState() {
  if (!Pet) return null;
  try {
    const data = await chrome.storage.local.get(['petState']);
    return Pet.normalizePetState(data.petState);
  } catch {
    return Pet.createPetState();
  }
}

async function initialize() {
  await ATTENTIONStorage.initializeStorage();
  [records, petState] = await Promise.all([ATTENTIONStorage.getRecords(), loadPetState()]);
  document.getElementById('newCheckinBtn').addEventListener('click', openCheckin);
  document.getElementById('optionsBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' }));
  document.getElementById('todayBtn').addEventListener('click', () => setDateFilter(ADHCCore.localDateKey(new Date())));
  document.getElementById('allBtn').addEventListener('click', () => setDateFilter(null));
  document.getElementById('dateFilter').addEventListener('change', event => setDateFilter(event.target.value || null));
  document.getElementById('exportJsonBtn').addEventListener('click', exportJson);
  document.getElementById('exportCsvBtn').addEventListener('click', exportCsv);
  document.getElementById('importInput').addEventListener('change', importJson);

  const modal = document.getElementById('photoModal');
  modal.addEventListener('click', event => {
    if (event.target === modal) closePhotoModal();
  });
  document.getElementById('modalCloseBtn').addEventListener('click', closePhotoModal);
  document.getElementById('modalGifBtn').addEventListener('click', async event => {
    if (!modalRecord) return;
    await exportSingleGif(modalRecord, modalPet, event.currentTarget);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.hidden) closePhotoModal();
  });

  setDateFilter(new URLSearchParams(location.search).get('date') === 'today' ? ADHCCore.localDateKey(new Date()) : null);
}

function openCheckin() {
  chrome.runtime.sendMessage({ type: 'OPEN_CHECKIN' });
}

function setDateFilter(date) {
  activeDate = date;
  const today = ADHCCore.localDateKey(new Date());
  document.getElementById('dateFilter').value = date || '';
  markFilter('todayBtn', date === today);
  markFilter('allBtn', !date);
  renderHistory();
}

function markFilter(id, on) {
  const button = document.getElementById(id);
  button.classList.toggle('on', on);
  button.setAttribute('aria-pressed', String(on));
}

function renderHistory() {
  if (stageObserver) {
    stageObserver.disconnect();
    stageObserver = null;
  }
  const container = document.getElementById('historyList');
  container.innerHTML = '';
  petMap = Scene ? Scene.resolveRecordPets(records, petState, Pet) : new Map();

  const visible = records
    .filter(record => !activeDate || record.date === activeDate)
    .sort((a, b) => new Date(b.actualTime) - new Date(a.actualTime));
  if (!visible.length) {
    container.appendChild(emptyState());
    return;
  }

  const groups = new Map();
  for (const record of visible) {
    const date = record.date || ADHCCore.localDateKey(new Date(record.actualTime));
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(record);
  }
  for (const [date, dayRecords] of groups) {
    const section = document.createElement('section');
    section.className = 'day';
    const head = document.createElement('div');
    head.className = 'dayhead';
    const box = document.createElement('div');
    box.className = 'h2box';
    box.innerHTML = UL_SVG;
    const heading = document.createElement('h2');
    heading.textContent = dayName(date);
    box.appendChild(heading);
    const sub = document.createElement('span');
    sub.className = 'daysub';
    const pretty = prettyDate(date);
    sub.textContent = `${pretty && pretty !== heading.textContent ? `${pretty}，` : ''}${dayRecords.length} 次`;
    head.append(box, sub);
    const list = document.createElement('div');
    list.className = 'slips';
    dayRecords.forEach(record => list.appendChild(createRecordCard(record, petMap.get(record.id) || null)));
    section.append(head, list);
    container.appendChild(section);
  }

  if (Scene) {
    stageObserver = Scene.observeStageVisibility(container);
  }
}

function emptyState() {
  const box = document.createElement('div');
  box.className = 'emptybox';
  const today = ADHCCore.localDateKey(new Date());
  const text = document.createElement('p');
  text.className = 'empty';
  if (!activeDate) text.textContent = '还没有任何记录。打一次卡，这里就会出现第一张。';
  else if (activeDate === today) text.textContent = '今天还没打卡。';
  else text.textContent = `${prettyDate(activeDate) || activeDate} 这天没有记录。`;
  box.appendChild(text);
  if (!activeDate || activeDate === today) {
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'go hb small';
    go.textContent = '现在打卡';
    go.addEventListener('click', openCheckin);
    box.appendChild(go);
  }
  return box;
}

function createRecordCard(record, petSnap) {
  const card = document.createElement('article');
  card.className = 'slip rec';
  card.dataset.id = record.id;

  const body = document.createElement('div');
  body.className = 'recbody';

  const header = document.createElement('div');
  header.className = 'rhead';
  const time = document.createElement('strong');
  time.className = 'time';
  time.textContent = new Date(record.actualTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const source = document.createElement('span');
  source.className = 'src';
  source.textContent = sourceText(record);
  header.append(time, source);
  const insight = ADHCCore.interpretState ? ADHCCore.interpretState(record) : null;
  if (insight) {
    const badge = document.createElement('span');
    badge.className = `insight k-${insight.tone}`;
    const marked = document.createElement('span');
    marked.className = 'hl';
    marked.textContent = insight.label;
    badge.appendChild(marked);
    header.appendChild(badge);
  }
  const actions = document.createElement('div');
  actions.className = 'acts';
  fillViewActions(actions, card, record, petSnap);
  header.appendChild(actions);

  const detail = document.createElement('dl');
  detail.className = 'vals';
  for (const item of record.items || []) detail.appendChild(valueRow(item));

  body.append(header, detail);
  card.append(polaroid(record, petSnap), body);
  return card;
}

function fillViewActions(actions, card, record, petSnap) {
  actions.innerHTML = '';
  const gifBtn = actionButton('存 GIF', 'act gif', () => exportSingleGif(record, petSnap, gifBtn));
  actions.append(
    gifBtn,
    actionButton('编辑', 'act', () => enterEditMode(card, record, petSnap)),
    actionButton('删除', 'del', () => askDelete(actions, card, record, petSnap))
  );
}

function askDelete(actions, card, record, petSnap) {
  actions.innerHTML = '';
  const ask = document.createElement('span');
  ask.className = 'ask';
  ask.textContent = '真的删掉这条？';
  const yes = actionButton('删掉', 'del', () => deleteRecord(record));
  const no = actionButton('算了', 'act', () => {
    fillViewActions(actions, card, record, petSnap);
    actions.querySelector('.del')?.focus();
  });
  actions.append(ask, yes, no);
  no.focus();
}

function valueRow(item) {
  const row = document.createElement('div');
  row.className = `v ${SCENE_CLASS[item.itemId] || ''} t-${item.type}`.trim();
  const term = document.createElement('dt');
  term.textContent = item.name;
  const value = document.createElement('dd');
  if (item.type === 'score') {
    const circled = document.createElement('span');
    circled.className = 'sv';
    circled.innerHTML = LOOP_SVG;
    const number = document.createElement('b');
    number.textContent = item.value ?? '—';
    circled.appendChild(number);
    const of = document.createElement('span');
    of.className = 'of';
    of.textContent = `/ ${item.max}`;
    value.append(circled, of);
  } else if (item.type === 'boolean') {
    const mark = document.createElement('span');
    mark.className = `yn ${item.value === '是' ? 'yes' : 'no'}`;
    mark.textContent = item.value || '—';
    value.appendChild(mark);
  } else {
    value.className = item.value ? 'say' : 'say none';
    value.textContent = item.value || '没写';
  }
  row.append(term, value);
  return row;
}

function polaroid(record, petSnap) {
  const data = Scene.extractSceneData(record);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mini';
  const caption = Scene.captionForRecord(record, petSnap);
  button.title = '点击查看大图或下载 GIF';
  button.setAttribute('aria-label', `查看动态照片：${caption}`);

  const widget = Scene.createSceneWidget({ compact: true, still: false });
  widget.update(data, petSnap);
  button.appendChild(widget.el);

  const label = document.createElement('span');
  label.className = 'mini-cap';
  if (petSnap?.name) {
    label.textContent = petSnap.stageName ? `${petSnap.name}·${petSnap.stageName}` : petSnap.name;
  } else {
    label.textContent = data.a >= 0 ? Scene.SKYW[data.a] : '天气照片';
  }
  button.appendChild(label);

  button.addEventListener('click', () => openPhotoModal(record, petSnap, button));
  return button;
}

function openPhotoModal(record, petSnap, triggerEl) {
  const modal = document.getElementById('photoModal');
  const stageBox = document.getElementById('modalStage');
  const capEl = document.getElementById('modalCaption');
  const metaEl = document.getElementById('modalMeta');

  if (modalPauseSync) {
    document.removeEventListener('visibilitychange', modalPauseSync);
    window.removeEventListener('focus', modalPauseSync);
    window.removeEventListener('blur', modalPauseSync);
    modalPauseSync = null;
  }
  if (modalWidget) {
    modalWidget.destroy();
    modalWidget = null;
  }
  stageBox.innerHTML = '';

  modalRecord = record;
  modalPet = petSnap;
  lastFocusEl = triggerEl || document.activeElement;

  modalWidget = Scene.createSceneWidget({ compact: false, still: false });
  modalWidget.update(Scene.extractSceneData(record), petSnap);
  stageBox.appendChild(modalWidget.el);

  modalPauseSync = () => {
    if (!modalWidget) return;
    const hidden = document.visibilityState === 'hidden';
    const unfocused = typeof document.hasFocus === 'function' && !document.hasFocus();
    modalWidget.setPaused(hidden || unfocused);
  };
  document.addEventListener('visibilitychange', modalPauseSync);
  window.addEventListener('focus', modalPauseSync);
  window.addEventListener('blur', modalPauseSync);
  modalPauseSync();

  capEl.textContent = Scene.captionForRecord(record, petSnap);
  if (petSnap?.inferred) {
    metaEl.textContent = '旧记录当时未存宠物，已按当前图鉴推演；点「编辑」可改成任意宠物形态。';
    metaEl.hidden = false;
  } else {
    metaEl.textContent = '';
    metaEl.hidden = true;
  }

  stageObserver?.setForcePaused(true);
  modal.hidden = false;
  document.getElementById('modalGifBtn').focus();
}

function closePhotoModal() {
  const modal = document.getElementById('photoModal');
  if (modal.hidden) return;
  modal.hidden = true;
  if (modalPauseSync) {
    document.removeEventListener('visibilitychange', modalPauseSync);
    window.removeEventListener('focus', modalPauseSync);
    window.removeEventListener('blur', modalPauseSync);
    modalPauseSync = null;
  }
  if (modalWidget) {
    modalWidget.destroy();
    modalWidget = null;
  }
  document.getElementById('modalStage').innerHTML = '';
  modalRecord = null;
  modalPet = null;
  stageObserver?.setForcePaused(false);
  if (lastFocusEl && typeof lastFocusEl.focus === 'function') {
    lastFocusEl.focus();
  }
  lastFocusEl = null;
}

async function exportSingleGif(record, petSnap, button) {
  if (!GifExporter) return;
  const origText = button.textContent;
  button.disabled = true;
  button.textContent = '生成中…';
  try {
    const result = await GifExporter.exportRecordGif(record, petSnap);
    downloadBlob(result.filename, result.blob);
    const kb = Math.max(1, Math.round(result.bytes.length / 1024));
    setStatus(`已导出动图 ${result.filename}（${result.frames} 帧，${kb} KB）。`, false);
  } catch (error) {
    setStatus(`生成 GIF 失败：${error?.message || error}`, true);
  } finally {
    button.disabled = false;
    button.textContent = origText;
  }
}

function sourceText(record) {
  const planned = record.plannedReminder;
  if (!planned) return '自己打开记的';
  if (planned.date && planned.date !== record.date) return `补 ${prettyDate(planned.date) || planned.date} ${planned.time} 的提醒`;
  return `${planned.time} 的提醒`;
}

function dayName(dateKey) {
  const today = new Date();
  if (dateKey === ADHCCore.localDateKey(today)) return '今天';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dateKey === ADHCCore.localDateKey(yesterday)) return '昨天';
  const date = parseDate(dateKey);
  if (!date) return dateKey;
  return today - date < 6 * 864e5 ? WEEKDAYS[date.getDay()] : prettyDate(dateKey);
}

function prettyDate(dateKey) {
  const date = parseDate(dateKey);
  if (!date) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return `${sameYear ? '' : `${date.getFullYear()} 年 `}${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

function parseDate(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

function enterEditMode(card, record, petSnap) {
  const detail = card.querySelector('.vals');
  detail.innerHTML = '';
  detail.className = 'edits';
  for (const item of record.items || []) {
    const row = document.createElement('div');
    row.className = `ef ${SCENE_CLASS[item.itemId] || ''}`.trim();
    const title = document.createElement('span');
    title.className = 'efname';
    title.textContent = item.name;
    let control;
    if (item.type === 'score' && (item.max - (item.min ?? 0)) <= 10) {
      control = choiceGroup(item.name, range(item.min ?? 0, item.max).map(String), String(item.value ?? ''), 'dots', dotButton);
    } else if (item.type === 'score') {
      control = document.createElement('input');
      control.type = 'number';
      control.className = 'line num';
      control.min = String(item.min ?? 0);
      control.max = String(item.max);
      control.step = '1';
      control.value = item.value ?? '';
      control.setAttribute('aria-label', item.name);
    } else if (item.type === 'boolean') {
      control = choiceGroup(item.name, ['是', '否'], item.value === '是' ? '是' : '否', 'yns', pillButton);
    } else {
      control = document.createElement('textarea');
      control.className = 'line note-in';
      control.rows = 2;
      control.value = item.value ?? '';
      control.setAttribute('aria-label', item.name);
    }
    control.dataset.itemId = item.itemId;
    row.append(title, control);
    detail.appendChild(row);
  }

  // 允许顺手调整照片里的宠物与形态
  if (Pet) {
    const petRow = document.createElement('div');
    petRow.className = 'ef';
    const petTitle = document.createElement('span');
    petTitle.className = 'efname';
    petTitle.textContent = '照片宠物';
    const pickers = document.createElement('div');
    pickers.className = 'pet-pickers';
    pickers.dataset.petEditor = '1';
    pickers.dataset.petDirty = '0';

    const petSelect = document.createElement('select');
    petSelect.className = 'pet-select';
    petSelect.dataset.petField = 'id';
    petSelect.setAttribute('aria-label', '照片宠物');
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '不放宠物';
    petSelect.appendChild(noneOpt);
    for (const p of Pet.PETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      petSelect.appendChild(opt);
    }
    petSelect.value = petSnap?.id || '';

    const stageSelect = document.createElement('select');
    stageSelect.className = 'pet-select';
    stageSelect.dataset.petField = 'stage';
    stageSelect.setAttribute('aria-label', '宠物形态');
    Pet.STAGES.forEach((label, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = label;
      stageSelect.appendChild(opt);
    });
    stageSelect.value = String(petSnap?.stage ?? 0);
    stageSelect.disabled = !petSelect.value;

    const markDirty = () => {
      pickers.dataset.petDirty = '1';
      stageSelect.disabled = !petSelect.value;
    };
    petSelect.addEventListener('change', markDirty);
    stageSelect.addEventListener('change', markDirty);

    pickers.append(petSelect, stageSelect);
    petRow.append(petTitle, pickers);
    detail.appendChild(petRow);
  }

  const actions = card.querySelector('.acts');
  actions.innerHTML = '';
  actions.append(
    actionButton('保存修改', 'go hb small', () => saveEdit(card, record)),
    actionButton('取消', 'act', renderHistory)
  );
  detail.querySelector('button[tabindex="0"], input, textarea')?.focus();
}

// 和记录页一样点圈选：选中值记在 data-value 上
function choiceGroup(label, options, current, className, makeButton) {
  const group = document.createElement('div');
  group.className = className;
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  group.dataset.value = current;
  const buttons = options.map(option => {
    const button = makeButton(option);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.addEventListener('click', () => select(option));
    button.addEventListener('keydown', event => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = options[(options.indexOf(group.dataset.value) + step + options.length) % options.length] ?? options[0];
      select(next);
      buttons[options.indexOf(next)].focus();
    });
    return button;
  });
  function select(value) {
    group.dataset.value = value;
    buttons.forEach((button, index) => {
      const on = options[index] === value;
      button.setAttribute('aria-checked', String(on));
      button.classList.toggle('on', on);
      button.tabIndex = on || (!options.includes(value) && index === 0) ? 0 : -1;
    });
  }
  group.append(...buttons);
  select(current);
  return group;
}

function dotButton(value) {
  const button = document.createElement('button');
  button.className = 'dot';
  button.innerHTML = DOT_SVG;
  const label = document.createElement('b');
  label.textContent = value;
  button.appendChild(label);
  return button;
}

function pillButton(value) {
  const button = document.createElement('button');
  button.className = 'pill sm';
  button.textContent = value;
  return button;
}

function range(from, to) {
  const values = [];
  for (let n = from; n <= to; n += 1) values.push(n);
  return values;
}

async function saveEdit(card, record) {
  const inputs = [...card.querySelectorAll('[data-item-id]')];
  for (const input of inputs) {
    const item = record.items.find(candidate => candidate.itemId === input.dataset.itemId);
    const raw = 'value' in input && input.matches('input, textarea, select') ? input.value : input.dataset.value;
    if (item.type === 'score') {
      const value = raw === '' ? NaN : Number(raw);
      const min = item.min ?? 0;
      if (!Number.isInteger(value) || value < min || value > item.max) {
        return setStatus(`“${item.name}”必须是 ${min}–${item.max} 的整数。`, true);
      }
      item.value = value;
    } else {
      item.value = raw;
    }
  }

  const petEditor = card.querySelector('[data-pet-editor="1"]');
  if (petEditor && petEditor.dataset.petDirty === '1' && Pet) {
    const petId = petEditor.querySelector('[data-pet-field="id"]')?.value || '';
    if (!petId) {
      record.pet = null;
    } else {
      const stage = Math.max(0, Math.min(4, Number(petEditor.querySelector('[data-pet-field="stage"]')?.value || 0)));
      const key = `${petId}${stage + 1}`;
      const countByStage = [0, 1, 3, 6, 10][stage] ?? 0;
      record.pet = {
        id: petId,
        name: Pet.nameOf(petId),
        stage,
        count: countByStage,
        key,
        altKey: stage < 4 ? `${key}b` : null
      };
    }
  }

  await ATTENTIONStorage.saveRecord(record);
  setStatus('记录已更新。', false);
  renderHistory();
}

async function deleteRecord(record) {
  await ATTENTIONStorage.deleteRecord(record.id);
  records = records.filter(candidate => candidate.id !== record.id);
  setStatus('记录已删除。', false);
  renderHistory();
}

async function exportJson() {
  const settings = await ATTENTIONStorage.getSettings();
  download(
    `attention-state-checkin-${ADHCCore.localDateKey(new Date())}.json`,
    JSON.stringify({ app: 'ATTENTION State Check-in', schemaVersion: 2, exportedAt: new Date().toISOString(), settings, records }, null, 2),
    'application/json'
  );
}

function exportCsv() {
  download(`attention-state-checkin-${ADHCCore.localDateKey(new Date())}.csv`, ADHCCore.recordsToCsv(records), 'text/csv;charset=utf-8');
}

async function importJson(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    let incoming;
    if (Array.isArray(payload.records)) incoming = payload.records;
    else if (Array.isArray(payload.entries)) incoming = ADHCCore.migrateLegacyEntries(payload.entries, []);
    else if (Array.isArray(payload)) incoming = payload;
    else throw new Error('文件中没有 records 或 entries 数组');
    const valid = incoming.filter(isValidRecord);
    const merged = new Map(records.map(record => [record.id, record]));
    valid.forEach(record => merged.set(record.id, record));
    records = [...merged.values()];
    await chrome.storage.local.set({ records });
    setStatus(`已导入 ${valid.length} 条记录。`, false);
    renderHistory();
  } catch (error) {
    setStatus(`导入失败：${error.message}`, true);
  } finally {
    event.target.value = '';
  }
}

function isValidRecord(record) {
  return Boolean(record && typeof record.id === 'string' && typeof record.actualTime === 'string' && Array.isArray(record.items));
}

function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function download(filename, content, type) {
  downloadBlob(filename, new Blob([content], { type }));
}

function actionButton(text, className, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', handler);
  return button;
}

// 底部浮出的小纸条：成功的 4 秒后收起，出错的一直留着
function setStatus(message, isError) {
  const status = document.getElementById('historyStatus');
  status.textContent = message;
  status.classList.toggle('error', Boolean(isError));
  clearTimeout(toastTimer);
  if (!isError) toastTimer = setTimeout(() => { status.textContent = ''; }, 4000);
}
