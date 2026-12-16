# 自动打开记录页提醒 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在提醒触发时自动打开带有提醒上下文的记录页，同时保留 Windows 通知和 10 分钟延后选项。

**Architecture:** 复用 `background.js` 已有的 `notifyIfIncomplete` 和 `openCheckin`。完成槽位检查继续作为唯一的去重边界；未完成时先创建记录页标签，再创建通知，延后 alarm 无需新分支即可复用同一检查。

**Tech Stack:** Manifest V3 service worker、原生 JavaScript、Node.js `node:test`、Node `vm` 测试隔离。

## Global Constraints

- 不增加 Manifest 权限。
- 不改变记录存储结构、提醒调度、通知 payload 或记录页 URL 参数。
- 已完成的 `${date}::${reminderId}` 时间槽不得打开记录页或发送通知。
- 运行 `npm test` 和 `npm run check`。

---

### Task 1: Cover automatic check-in opening

**Files:**
- Create: `tests/background.test.js`
- Test: `tests/background.test.js`

**Interfaces:**
- Consumes: `background.js` top-level `notifyIfIncomplete(planned)` through a VM test harness.
- Produces: assertions that an incomplete reminder opens `checkin.html` before notifying, while a completed slot produces no side effect.

- [x] **Step 1: Write the failing test**

```js
test('opens the scheduled check-in page before notifying an incomplete reminder', async () => {
  const harness = loadBackground({ complete: false });
  await harness.notifyIfIncomplete({ id: 'default_noon', date: '2026-07-24', time: '12:00' });

  assert.deepEqual(harness.calls.map(call => call.type), ['tab', 'notification']);
  assert.equal(
    harness.calls[0].details.url,
    'chrome-extension://test/checkin.html?reason=scheduled&reminderId=default_noon&reminderDate=2026-07-24&reminderTime=12%3A00'
  );
});

test('does not open or notify a completed reminder slot', async () => {
  const harness = loadBackground({ complete: true });
  await harness.notifyIfIncomplete({ id: 'default_noon', date: '2026-07-24', time: '12:00' });

  assert.deepEqual(harness.calls, []);
});
```

The test harness evaluates the real `background.js` in a Node VM with only the Chrome APIs used during registration and reminder handling stubbed. It captures `chrome.tabs.create` and `chrome.notifications.create` calls without adding a production test hook.

- [x] **Step 2: Run the focused test to verify it fails**

Run from `attention_state_checkin_ext`:

```powershell
node --test tests/background.test.js
```

Expected: the incomplete-reminder test fails because the current implementation records only `notification` and never calls `chrome.tabs.create` from `notifyIfIncomplete`.

### Task 2: Open the page from the reminder path

**Files:**
- Modify: `background.js` in `notifyIfIncomplete(planned)`

**Interfaces:**
- Consumes: the existing `planned` object and `openCheckin(reason, planned)` helper.
- Produces: one scheduled check-in tab and one notification for each incomplete reminder trigger.

- [x] **Step 1: Write minimal implementation**

Insert the existing helper call immediately after the completion-slot guard:

```js
async function notifyIfIncomplete(planned) {
  const slotKey = ADHCCore.makeSlotKey(planned.date, planned.id);
  if (await ATTENTIONStorage.isSlotComplete(slotKey)) return;
  openCheckin('scheduled', planned);
  const notificationId = notificationIdFor(planned);
  await chrome.notifications.create(notificationId, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'ATTENTION 状态记录',
    message: `${planned.time} 的记录还未完成，现在花几秒记录一下。`,
    buttons: [{ title: '立即记录' }, { title: '10 分钟后' }],
    priority: 2,
    requireInteraction: true
  });
}
```

- [x] **Step 2: Run the focused test to verify it passes**

Run:

```powershell
node --test tests/background.test.js
```

Expected: both tests pass.

### Task 3: Run the complete verification

**Files:**
- Modify: `README.md` reminder behavior wording if the existing documentation still says the notification is the only first action.
- Modify: `VERIFICATION_REPORT.md` only if the final checks add a material verification result.

**Interfaces:**
- Consumes: the updated background reminder behavior and focused tests.
- Produces: a syntactically valid, test-passing unpacked extension.

- [x] **Step 1: Run all unit tests**

```powershell
npm test
```

Expected: all tests pass, including the new background reminder tests.

- [x] **Step 2: Run extension validation**

```powershell
npm run check
```

Expected: Manifest V3, resource references, permissions, remote URL checks, and JavaScript syntax validation pass.

- [x] **Step 3: Review the final diff and confirm the behavior**

```powershell
git diff -- background.js tests/background.test.js README.md VERIFICATION_REPORT.md
```

Expected: only the automatic-page-opening behavior, its test, and directly relevant documentation/verification notes are changed. This workspace has no Git metadata, so if `git diff` cannot run, inspect the changed files directly instead.
