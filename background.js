importScripts('core.js', 'storage.js', 'pet-core.js', 'sync8767.js'); // sync8767：合并 8767 专注闭环里打的卡
importScripts('self-reload.js'); // 免开窗重载：改完往 reload-token.txt 写新内容

const DAILY_PREFIX = 'attention:daily:';
const SNOOZE_PREFIX = 'attention:snooze:';
const MENU_CHECKIN = 'attention-checkin-now';
const MENU_TODAY = 'attention-history-today';
const MENU_OPTIONS = 'attention-open-options';

chrome.runtime.onInstalled.addListener(() => {
  initialize().then(async () => {
    await createContextMenus();
    await rebuildDailyAlarms();
  }).catch(console.error);
});

chrome.runtime.onStartup.addListener(() => {
  initialize().then(rebuildDailyAlarms).catch(console.error);
});

chrome.action.onClicked.addListener(() => openCheckin('manual'));

chrome.alarms.onAlarm.addListener(alarm => {
  handleAlarm(alarm).catch(console.error);
});

chrome.contextMenus.onClicked.addListener(info => {
  if (info.menuItemId === MENU_CHECKIN) openCheckin('manual');
  if (info.menuItemId === MENU_TODAY) openHistory(true);
  if (info.menuItemId === MENU_OPTIONS) chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'OPEN_CHECKIN') {
    openCheckin('manual');
    sendResponse({ ok: true });
    return;
  }
  if (message?.type === 'OPEN_HISTORY' || message?.type === 'OPEN_STATS') {
    openHistory(Boolean(message.today));
    sendResponse({ ok: true });
    return;
  }
  if (message?.type === 'OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return;
  }
  if (message?.type === 'SETTINGS_UPDATED') {
    rebuildDailyAlarms().then(() => sendResponse({ ok: true })).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type === 'SNOOZE') {
    scheduleSnooze(message.plannedReminder).then(() => sendResponse({ ok: true })).catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

// MV3 may stop the worker at any time. Each new worker instance checks that
// important alarms still exist, while all event listeners remain top-level.
initialize().then(ensureDailyAlarms).catch(console.error);

async function initialize() {
  return ATTENTIONStorage.initializeStorage();
}

async function createContextMenus() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: MENU_CHECKIN, title: '立即记录', contexts: ['action'] });
  chrome.contextMenus.create({ id: MENU_TODAY, title: '打开今日记录', contexts: ['action'] });
  chrome.contextMenus.create({ id: MENU_OPTIONS, title: '打开设置', contexts: ['action'] });
}

async function rebuildDailyAlarms() {
  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms.filter(alarm => alarm.name.startsWith(DAILY_PREFIX)).map(alarm => chrome.alarms.clear(alarm.name)));
  const settings = await ATTENTIONStorage.getSettings();
  await Promise.all(settings.reminders.filter(reminder => reminder.enabled).map(scheduleDailyReminder));
}

async function ensureDailyAlarms() {
  const [settings, alarms] = await Promise.all([ATTENTIONStorage.getSettings(), chrome.alarms.getAll()]);
  const names = new Set(alarms.map(alarm => alarm.name));
  await Promise.all(settings.reminders.filter(reminder => reminder.enabled).map(reminder => {
    const name = dailyAlarmName(reminder.id);
    return names.has(name) ? Promise.resolve() : scheduleDailyReminder(reminder);
  }));
}

function dailyAlarmName(reminderId) {
  return DAILY_PREFIX + encodeURIComponent(reminderId);
}

async function scheduleDailyReminder(reminder) {
  const when = ADHCCore.nextReminderTime(reminder.time, new Date()).getTime();
  await chrome.alarms.create(dailyAlarmName(reminder.id), { when });
}

async function handleAlarm(alarm) {
  if (alarm.name.startsWith(DAILY_PREFIX)) {
    const reminderId = decodeURIComponent(alarm.name.slice(DAILY_PREFIX.length));
    const settings = await ATTENTIONStorage.getSettings();
    const reminder = settings.reminders.find(item => item.id === reminderId && item.enabled);
    if (!reminder) return;
    await scheduleDailyReminder(reminder);
    const scheduledAt = new Date(alarm.scheduledTime || Date.now());
    const planned = { id: reminder.id, time: reminder.time, date: ADHCCore.localDateKey(scheduledAt) };
    await notifyIfIncomplete(planned);
    return;
  }

  if (alarm.name.startsWith(SNOOZE_PREFIX)) {
    const planned = parsePayload(alarm.name.slice(SNOOZE_PREFIX.length));
    if (!planned) return;
    const settings = await ATTENTIONStorage.getSettings();
    if (!planned.id.startsWith('manual_') && !settings.reminders.some(item => item.id === planned.id && item.enabled)) return;
    await notifyIfIncomplete(planned);
  }
}

async function notifyIfIncomplete(planned) {
  const slotKey = ADHCCore.makeSlotKey(planned.date, planned.id);
  if (await ATTENTIONStorage.isSlotComplete(slotKey)) return;
  // 到点只打开打卡页，不弹系统通知（2026-12-03 用户要求）
  // 2026-12-16 用户：改成 8767 的打卡小窗（和评分助手同一个位置）；8767 没开才退回开 tab
  await openScheduledCheckin(planned);
}

const DAILY_POPUP_URL = 'http://127.0.0.1:8767/focus-loop/api/checkin/daily';
const BUSY_RETRY_MINUTES = 3;

async function openScheduledCheckin(planned) {
  let result = null;
  try {
    const response = await fetch(DAILY_POPUP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: planned.id, date: planned.date, time: planned.time })
    });
    if (response.ok) result = await response.json();
  } catch {
    result = null;
  }
  if (result?.ok) return;
  if (result?.busy) {
    // 全屏提醒在显示 / 开会暂停 / 招式后的卡还挂着：过 3 分钟再来
    const token = `${Date.now()}_busy`;
    await chrome.alarms.create(`${SNOOZE_PREFIX}${payloadFor(planned)}:${token}`, { when: Date.now() + BUSY_RETRY_MINUTES * 60000 });
    return;
  }
  openCheckin('scheduled', planned);
}

async function scheduleSnooze(planned) {
  if (!planned?.id || !planned?.date || !planned?.time) throw new Error('缺少计划提醒信息');
  const settings = await ATTENTIONStorage.getSettings();
  const delay = Math.max(1, Number(settings.snoozeMinutes) || 10);
  const token = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await chrome.alarms.create(`${SNOOZE_PREFIX}${payloadFor(planned)}:${token}`, { when: Date.now() + delay * 60000 });
}

function payloadFor(planned) {
  return encodeURIComponent(`${planned.date}|${planned.id}|${planned.time}`);
}

function parsePayload(encoded) {
  try {
    const [date, id, time] = decodeURIComponent(encoded.split(':')[0]).split('|');
    return date && id && time ? { date, id, time } : null;
  } catch {
    return null;
  }
}

function openCheckin(reason, planned = null) {
  const params = new URLSearchParams({ reason });
  if (planned) {
    params.set('reminderId', planned.id);
    params.set('reminderDate', planned.date);
    params.set('reminderTime', planned.time);
  }
  chrome.tabs.create({ url: chrome.runtime.getURL(`checkin.html?${params}`) });
}

function openHistory(today) {
  const suffix = today ? '?date=today' : '';
  chrome.tabs.create({ url: chrome.runtime.getURL(`stats.html${suffix}`) });
}
