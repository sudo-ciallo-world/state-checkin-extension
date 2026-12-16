'use strict';

let draft;
let draggedItemId = null;

// 和记录页一致：这几项在「状态天气画」里各画一部分
const SCENE_ITEMS = {
  sustained_focus: { cls: 'c-f', tag: '画太阳' },
  task_initiation: { cls: 'c-a', tag: '画天色和风' },
  side_effects: { cls: 'c-s', tag: '画云和雨' },
  caffeine: { cls: 'c-c', tag: '画杯子' }
};
const TYPE_NAMES = { score: '评分', boolean: '是/否', text: '文本' };
const CHECK_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect class="box" x="4" y="5" width="23" height="22" rx="4"></rect><path class="tick" pathLength="100" d="M8 16 L14 23 L28 6"></path></svg>';
const GRIP_SVG = '<svg width="14" height="22" viewBox="0 0 14 22" aria-hidden="true"><circle cx="3.5" cy="4" r="2"></circle><circle cx="10.5" cy="4" r="2"></circle><circle cx="3.5" cy="11" r="2"></circle><circle cx="10.5" cy="11" r="2"></circle><circle cx="3.5" cy="18" r="2"></circle><circle cx="10.5" cy="18" r="2"></circle></svg>';
const CLOCK_SVG = '<svg class="clock" viewBox="0 0 30 30" aria-hidden="true"><circle class="ink" cx="15" cy="16" r="11"></circle><path class="ink" d="M15 10 L15 16 L19 19 M6 6 L9 4 M24 6 L21 4"></path></svg>';

document.addEventListener('DOMContentLoaded', initialize);

async function initialize() {
  await ATTENTIONStorage.initializeStorage();
  draft = await ATTENTIONStorage.getSettings();
  document.getElementById('addScoreBtn').addEventListener('click', () => addItem('score'));
  document.getElementById('addBooleanBtn').addEventListener('click', () => addItem('boolean'));
  document.getElementById('addTextBtn').addEventListener('click', () => addItem('text'));
  document.getElementById('addReminderBtn').addEventListener('click', addReminder);
  document.getElementById('saveBtn').addEventListener('click', saveSettings);
  document.getElementById('openHistoryBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_HISTORY' }));
  render();
}

function render() {
  renderItems();
  renderReminders();
}

function renderItems() {
  const list = document.getElementById('itemsList');
  list.innerHTML = '';
  if (!draft.items.length) list.appendChild(emptyMessage('还没有记录项目，点上面的按钮加一个。'));
  for (const item of draft.items) list.appendChild(createItemRow(item));
}

function createItemRow(item) {
  const scene = SCENE_ITEMS[item.id];
  const row = document.createElement('div');
  row.className = `slip item-row ${scene?.cls || ''}`.trim();
  row.draggable = true;
  row.dataset.id = item.id;

  const handle = document.createElement('span');
  handle.className = 'grip';
  handle.title = '拖动排序';
  handle.innerHTML = GRIP_SVG;

  const enabled = checkboxControl('启用', item.enabled, value => { item.enabled = value; });
  const name = textControl('名称', item.name, value => { item.name = value; }, '项目名称');
  const type = document.createElement('span');
  type.className = 'kind hb';
  type.textContent = TYPE_NAMES[item.type] || '文本';
  row.append(handle, enabled, name, type);
  if (item.type === 'score') {
    row.appendChild(maxControl(item.max, value => { item.max = value; }));
  }
  if (scene) {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = scene.tag;
    row.appendChild(tag);
  }
  row.appendChild(deleteButton(`删除「${item.name || '这一项'}」`, () => {
    draft.items = draft.items.filter(candidate => candidate.id !== item.id);
    renderItems();
  }));

  row.addEventListener('dragstart', event => {
    if (event.target.matches('input, button, label')) { event.preventDefault(); return; }
    syncInputs();
    draggedItemId = item.id;
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', () => {
    draggedItemId = null;
    row.classList.remove('dragging');
    document.querySelectorAll('.slip.over').forEach(el => el.classList.remove('over'));
  });
  row.addEventListener('dragover', event => {
    event.preventDefault();
    if (draggedItemId && draggedItemId !== item.id) row.classList.add('over');
  });
  row.addEventListener('dragleave', event => {
    if (!row.contains(event.relatedTarget)) row.classList.remove('over');
  });
  row.addEventListener('drop', event => {
    event.preventDefault();
    row.classList.remove('over');
    if (!draggedItemId || draggedItemId === item.id) return;
    const from = draft.items.findIndex(candidate => candidate.id === draggedItemId);
    const to = draft.items.findIndex(candidate => candidate.id === item.id);
    const [moved] = draft.items.splice(from, 1);
    draft.items.splice(to, 0, moved);
    renderItems();
  });
  return row;
}

function renderReminders() {
  const list = document.getElementById('remindersList');
  list.innerHTML = '';
  if (!draft.reminders.length) list.appendChild(emptyMessage('还没有提醒时间，点「+ 提醒时间」加一个。'));
  for (const reminder of draft.reminders) {
    const row = document.createElement('div');
    row.className = 'slip reminder-row';
    const time = timeControl('提醒时间', reminder.time, value => { reminder.time = value; });
    const timeInput = time.querySelector('input');
    // 手画闹钟代替浏览器自带的小图标：点它弹出选时间
    const clock = document.createElement('button');
    clock.type = 'button';
    clock.className = 'clk';
    clock.setAttribute('aria-label', '选时间');
    clock.innerHTML = CLOCK_SVG;
    clock.addEventListener('click', () => {
      timeInput.focus();
      try { timeInput.showPicker(); } catch { /* 不支持就只聚焦，键盘照样能改 */ }
    });
    row.append(
      checkboxControl('启用', reminder.enabled, value => { reminder.enabled = value; }),
      clock,
      time,
      deleteButton(`删除 ${reminder.time} 的提醒`, () => {
        draft.reminders = draft.reminders.filter(candidate => candidate.id !== reminder.id);
        renderReminders();
      })
    );
    list.appendChild(row);
  }
}

function addItem(type) {
  const defaultNames = { score: '新评分项目', boolean: '新是/否项目', text: '新文本项目' };
  syncInputs();
  const id = `item_${crypto.randomUUID()}`;
  draft.items.push({
    id,
    name: defaultNames[type] || '新项目',
    type,
    ...(type === 'score' ? { min: 0, max: 5 } : {}),
    enabled: true
  });
  renderItems();
  const input = document.querySelector(`.item-row[data-id="${id}"] input[type="text"]`);
  input?.focus();
  input?.select();
}

function addReminder() {
  syncInputs();
  draft.reminders.push({ id: `reminder_${crypto.randomUUID()}`, time: '12:00', enabled: true });
  renderReminders();
  const rows = document.querySelectorAll('.reminder-row input[type="time"]');
  rows[rows.length - 1]?.focus();
}

async function saveSettings() {
  syncInputs();
  document.querySelectorAll('.line.bad').forEach(el => el.classList.remove('bad'));
  const invalidName = draft.items.find(item => !item.name.trim());
  if (invalidName) return flagRow(invalidName.id, 'input[type="text"]', '项目名称不能为空。');
  const invalidMax = draft.items.find(item => item.type === 'score' && (!Number.isInteger(Number(item.max)) || Number(item.max) < 1));
  if (invalidMax) return flagRow(invalidMax.id, 'input[type="number"]', '评分项目的最高分必须是大于 0 的整数。');
  const badTime = draft.reminders.findIndex(reminder => !ADHCCore.normalizeTime(reminder.time));
  if (badTime >= 0) {
    const input = document.querySelectorAll('.reminder-row input[type="time"]')[badTime];
    input?.classList.add('bad');
    input?.focus();
    return setStatus('提醒时间无效。', true);
  }

  const button = document.getElementById('saveBtn');
  button.disabled = true;
  try {
    draft = await ATTENTIONStorage.saveSettings(draft);
    const response = await chrome.runtime.sendMessage({ type: 'SETTINGS_UPDATED' });
    if (!response?.ok) return setStatus(response?.error || '提醒重建失败。', true);
    setStatus('已保存，提醒已更新。', false);
    render();
  } finally {
    button.disabled = false;
  }
}

function flagRow(id, selector, message) {
  const input = document.querySelector(`.item-row[data-id="${id}"] ${selector}`);
  input?.classList.add('bad');
  input?.focus();
  setStatus(message, true);
}

function syncInputs() {
  document.querySelectorAll('.item-row').forEach(row => {
    const item = draft.items.find(candidate => candidate.id === row.dataset.id);
    if (!item) return;
    item.enabled = row.querySelector('input[type="checkbox"]').checked;
    item.name = row.querySelector('input[type="text"]').value.trim();
    const max = row.querySelector('input[type="number"]');
    if (max) item.max = Number(max.value);
  });
  document.querySelectorAll('.reminder-row').forEach((row, index) => {
    const reminder = draft.reminders[index];
    if (!reminder) return;
    reminder.enabled = row.querySelector('input[type="checkbox"]').checked;
    reminder.time = row.querySelector('input[type="time"]').value;
  });
}

function checkboxControl(labelText, checked, onChange) {
  const label = document.createElement('label');
  label.className = 'cb';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  label.append(input);
  label.insertAdjacentHTML('beforeend', CHECK_SVG);
  const text = document.createElement('span');
  text.textContent = labelText;
  label.append(text);
  return label;
}

function textControl(labelText, value, onInput, placeholder) {
  const label = inputControl(labelText, 'text', value, onInput, { placeholder });
  label.className = 'namef';
  return label;
}

function maxControl(value, onInput) {
  const label = document.createElement('label');
  label.className = 'maxf';
  const input = buildInput('number', value, onInput, { min: '1', step: '1', 'aria-label': '最高分' });
  input.classList.add('num');
  label.append('0 到', input, '分');
  return label;
}

function timeControl(labelText, value, onInput) {
  const label = inputControl(labelText, 'time', value, onInput);
  label.className = 'timef';
  return label;
}

function inputControl(labelText, type, value, onInput, attributes = {}) {
  const label = document.createElement('label');
  const span = document.createElement('span');
  span.className = 'sr';
  span.textContent = labelText;
  label.append(span, buildInput(type, value, onInput, attributes));
  return label;
}

function buildInput(type, value, onInput, attributes = {}) {
  const input = document.createElement('input');
  input.type = type;
  input.className = 'line';
  input.value = value;
  Object.entries(attributes).forEach(([key, attributeValue]) => {
    if (attributeValue !== undefined) input.setAttribute(key, attributeValue);
  });
  input.addEventListener('input', () => {
    input.classList.remove('bad');
    onInput(type === 'number' ? Number(input.value) : input.value);
  });
  return input;
}

function deleteButton(ariaLabel, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'del';
  button.textContent = '删除';
  button.setAttribute('aria-label', ariaLabel);
  button.addEventListener('click', onClick);
  return button;
}

function emptyMessage(text) {
  const message = document.createElement('p');
  message.className = 'empty';
  message.textContent = text;
  return message;
}

function setStatus(message, isError) {
  const status = document.getElementById('saveStatus');
  status.textContent = message;
  status.classList.toggle('error', Boolean(isError));
}
