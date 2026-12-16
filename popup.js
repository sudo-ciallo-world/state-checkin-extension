'use strict';

document.getElementById('checkinBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_CHECKIN' }));
document.getElementById('todayBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_HISTORY', today: true }));
document.getElementById('historyBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_HISTORY' }));
document.getElementById('optionsBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' }));
