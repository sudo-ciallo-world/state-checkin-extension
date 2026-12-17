// 2026-12-16：8767 专注闭环里打的卡（全屏招式前、招式后的小窗）先存在 8767，
// 这里每 5 分钟拉一次合并进本扩展的记录；宠物进度也合并，两边是同一只宠物。
// 8767 没开就静默跳过，下一轮再试。每轮 2 个本机请求，不到 1 秒。
(function attachSync8767(root) {
  'use strict';

  const BASE = 'http://127.0.0.1:8767/focus-loop/api/checkin';
  const ALARM = 'attention:sync8767';
  const PERIOD_MINUTES = 5;

  // 与 8767 checkin_web.replay 同一条规则
  function replay(state, event) {
    const Pet = root.ADHCPet;
    let next = Pet.normalizePetState(state);
    if (event?.selected && event.selected in next.own) next = Pet.selectPet(next, event.selected);
    if (event?.counted) {
      next.own[next.act] = (next.own[next.act] || 0) + 1;
      next.total += 1;
    }
    if (event?.dropped && !(event.dropped in next.own)) next.own[event.dropped] = 0;
    return next;
  }

  async function syncOnce(fetchImpl = root.fetch) {
    let pending;
    try {
      const response = await fetchImpl(`${BASE}/pending`, { cache: 'no-store' });
      if (!response.ok) return { ok: false, status: response.status };
      pending = await response.json();
    } catch {
      return { ok: false, offline: true };
    }
    const list = Array.isArray(pending?.records) ? pending.records : [];
    const data = await chrome.storage.local.get(['records', 'petState']);
    const records = Array.isArray(data.records) ? data.records : await root.ATTENTIONStorage.getRecords();
    const known = new Set(records.map(record => record.id));
    let petState = root.ADHCPet.normalizePetState(data.petState);
    const ids = [];
    let added = 0;
    for (const item of list) {
      const record = item?.record;
      if (!record || typeof record.id !== 'string' || !Array.isArray(record.items)) continue;
      if (!known.has(record.id)) {
        records.push(record);
        known.add(record.id);
        petState = replay(petState, item.petEvent);
        added += 1;
      }
      ids.push(item.id);
    }
    if (added) await chrome.storage.local.set({ records, petState });
    // 每日到点那张卡是在 8767 小窗里打的：把那个时段标成已打卡，后面的补提醒就不再弹
    for (const item of list) {
      const slotKey = item?.record?.plannedReminder?.slotKey;
      if (typeof slotKey === 'string' && slotKey && !(await root.ATTENTIONStorage.isSlotComplete(slotKey))) {
        await root.ATTENTIONStorage.markSlotComplete(slotKey, item.record.id);
      }
    }
    try {
      await fetchImpl(`${BASE}/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, petState })
      });
    } catch {
      // 没回传成功：下一轮这些记录还会来，按 id 去重，不会记两次
    }
    return { ok: true, added, acked: ids.length };
  }

  function install() {
    chrome.alarms.create(ALARM, { periodInMinutes: PERIOD_MINUTES, delayInMinutes: 0.2 });
  }

  chrome.runtime.onStartup.addListener(() => { install(); syncOnce().catch(console.error); });
  chrome.runtime.onInstalled.addListener(() => { install(); syncOnce().catch(console.error); });
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === ALARM) syncOnce().catch(console.error);
  });
  chrome.alarms.get(ALARM).then(existing => { if (!existing) install(); }).catch(() => install());

  root.ATTENTIONSync8767 = { syncOnce, replay, ALARM };
})(typeof globalThis !== 'undefined' ? globalThis : this);
