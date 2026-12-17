'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const errors = [];

if (manifest.manifest_version !== 3) errors.push('manifest_version 必须为 3');
const allowedPermissions = new Set(['alarms', 'storage', 'notifications', 'contextMenus']);
for (const permission of manifest.permissions || []) {
  if (!allowedPermissions.has(permission)) errors.push(`发现未预期权限：${permission}`);
}
// 2026-12-16：只允许本机 8767（专注闭环打卡合并），不出本机
const allowedHosts = new Set(['http://127.0.0.1:8767/*']);
for (const host of manifest.host_permissions || []) {
  if (!allowedHosts.has(host)) errors.push(`不应申请 host_permissions：${host}`);
}

const referenced = [
  manifest.background?.service_worker,
  manifest.action?.default_popup,
  manifest.options_ui?.page,
  ...Object.values(manifest.icons || {}),
  ...Object.values(manifest.action?.default_icon || {})
].filter(Boolean);
for (const relative of referenced) {
  if (!fs.existsSync(path.join(root, relative))) errors.push(`manifest 引用不存在：${relative}`);
}

const htmlFiles = fs.readdirSync(root).filter(file => file.endsWith('.html'));
for (const htmlFile of htmlFiles) {
  const html = fs.readFileSync(path.join(root, htmlFile), 'utf8');
  for (const match of html.matchAll(/<script\s+src="([^"]+)"/g)) {
    if (!fs.existsSync(path.join(root, match[1]))) errors.push(`${htmlFile} 引用不存在：${match[1]}`);
  }
  if (/https?:\/\//i.test(html)) errors.push(`${htmlFile} 包含远程 URL`);
}

const jsFiles = fs.readdirSync(root).filter(file => file.endsWith('.js'));
for (const jsFile of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', path.join(root, jsFile)], { stdio: 'pipe' });
  } catch (error) {
    errors.push(`${jsFile} 语法检查失败：${error.stderr?.toString().trim() || error.message}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`扩展静态校验通过：MV3，${jsFiles.length} 个脚本，${htmlFiles.length} 个页面，${referenced.length} 个 manifest 资源引用。`);
