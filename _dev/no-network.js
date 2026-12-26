#!/usr/bin/env node
/* 静态守护：网页版、微信小游戏与微信小程序运行时保持纯本地，不引入网络请求或第三方资源。 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let checks = 0;
let failures = 0;

function check(name, ok, detail) {
  checks++;
  if (ok) {
    console.log('✓ ' + name);
  } else {
    failures++;
    console.error('✗ ' + name + (detail ? ' — ' + detail : ''));
  }
}

function walk(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(function (entry) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full, ext);
    return entry.isFile() && entry.name.endsWith(ext) ? [full] : [];
  });
}

const files = [
  path.join(root, 'index.html'),
  ...walk(path.join(root, 'js'), '.js'),
  ...walk(path.join(root, 'css'), '.css'),
  ...walk(path.join(root, 'minigame'), '.js'),
  ...walk(path.join(root, 'minigame'), '.json'),
  ...walk(path.join(root, 'miniprogram'), '.js'),
  ...walk(path.join(root, 'miniprogram'), '.json'),
  ...walk(path.join(root, 'miniprogram'), '.wxml'),
  ...walk(path.join(root, 'miniprogram'), '.wxss')
].filter(function (file, index, all) {
  return all.indexOf(file) === index;
});

const networkPatterns = [
  [/\bfetch\s*\(/, 'fetch()'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/\bNavigator\.sendBeacon\s*\(|\.sendBeacon\s*\(/, 'sendBeacon()'],
  [/\bwx\.request\b/, 'wx.request'],
  [/\bwx\.connectSocket\b/, 'wx.connectSocket'],
  [/\bwx\.uploadFile\b/, 'wx.uploadFile'],
  [/\bwx\.downloadFile\b/, 'wx.downloadFile']
];

files.forEach(function (file) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const text = fs.readFileSync(file, 'utf8');
  const apiHits = networkPatterns
    .filter(function (pair) { return pair[0].test(text); })
    .map(function (pair) { return pair[1]; });
  check(rel + ' 不含网络请求 API', apiHits.length === 0, apiHits.join('、'));
  check(rel + ' 不写死 http(s) 外链', !/https?:\/\//i.test(text));
});

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const refs = [];
const refRe = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
let match;
while ((match = refRe.exec(html)) !== null) refs.push(match[1]);

refs.forEach(function (ref) {
  const external = /^(?:https?:)?\/\//i.test(ref);
  const embedded = /^(?:data:|javascript:|mailto:|tel:|#)/i.test(ref);
  check('index.html 不引用外部地址：' + ref, !external);
  if (!external && !embedded) {
    const localPath = ref.split(/[?#]/)[0];
    check('index.html 本地引用存在：' + ref, fs.existsSync(path.join(root, localPath)));
  }
});

const runtimeDiskFiles = [
  ...walk(path.join(root, 'js'), '.js'),
  ...walk(path.join(root, 'css'), '.css')
].map(function (file) {
  return path.relative(root, file).replace(/\\/g, '/');
}).sort();

const runtimeHtmlFiles = refs
  .map(function (ref) { return ref.split(/[?#]/)[0].replace(/^\.\//, '').replace(/\\/g, '/'); })
  .filter(function (ref) { return /^(?:js|css)\//i.test(ref); })
  .sort();

check(
  'index.html 完整引用 js/css 运行时文件且无多余引用',
  runtimeDiskFiles.length === runtimeHtmlFiles.length &&
    runtimeDiskFiles.every(function (file, index) { return file === runtimeHtmlFiles[index]; }),
  '磁盘文件=' + runtimeDiskFiles.join('、') + '；HTML 引用=' + runtimeHtmlFiles.join('、')
);
console.log('共 ' + checks + ' 项断言，失败 ' + failures + ' 项');
process.exit(failures ? 1 : 0);