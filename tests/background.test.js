const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const backgroundSource = `${fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8')}
globalThis.__test = { notifyIfIncomplete };`;

function loadBackground({ complete }) {
  const calls = [];
  const event = { addListener() {} };
  const chrome = {
    action: { onClicked: event },
    alarms: {
      onAlarm: event,
      getAll: async () => [],
      clear: async () => true,
      create: async () => undefined
    },
    contextMenus: {
      onClicked: event,
      removeAll: async () => undefined,
      create: () => undefined
    },
    runtime: {
      onInstalled: event,
      onStartup: event,
      onMessage: event,
      getURL: file => `chrome-extension://test/${file}`
    },
    tabs: {
      create: details => {
        calls.push({ type: 'tab', details });
        return Promise.resolve({ id: 1 });
      }
    }
  };
  const context = {
    chrome,
    importScripts() {},
    ATTENTIONStorage: {
      initializeStorage: async () => ({}),
      getSettings: async () => ({ reminders: [], snoozeMinutes: 10 }),
      isSlotComplete: async () => complete
    },
    ADHCCore: {
      makeSlotKey: (date, id) => `${date}::${id}`,
      nextReminderTime: (time, now) => new Date(now.getTime() + 60000)
    },
    console: { error() {} },
    Date,
    Math,
    Promise,
    URLSearchParams
  };
  context.globalThis = context;
  vm.runInNewContext(backgroundSource, context, { filename: 'background.js' });
  return { notifyIfIncomplete: context.__test.notifyIfIncomplete, calls };
}

test('opens only the scheduled check-in page for an incomplete reminder (no system notification)', async () => {
  const harness = loadBackground({ complete: false });
  await harness.notifyIfIncomplete({ id: 'default_noon', date: '2026-07-24', time: '12:00' });

  assert.deepEqual(harness.calls.map(call => call.type), ['tab']);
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
