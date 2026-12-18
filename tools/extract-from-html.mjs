#!/usr/bin/env node
/**
 * extract-from-html.mjs — 从"另存为"的 GitHub 代码页 HTML 中还原源文件
 *
 * 背景：GitHub 的代码视图把文件全文放在
 *   <textarea id="read-only-cursor-text-area">…</textarea>
 * 里（供"全选复制"用），内容经过 HTML 实体转义。本脚本负责取出并反转义。
 *
 * 用法：
 *   node tools/extract-from-html.mjs <saved.html> <out.js>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) {
  console.error('用法: node tools/extract-from-html.mjs <saved.html> <out.js>');
  process.exit(2);
}

const html = readFileSync(inPath, 'utf8');

// 1) 定位 textarea 开始标签
const openRe = /<textarea\b[^>]*id="read-only-cursor-text-area"[^>]*>/i;
const m = openRe.exec(html);
if (!m) {
  console.error('未找到 read-only-cursor-text-area。可能保存的不是 GitHub 代码页。');
  process.exit(1);
}
const start = m.index + m[0].length;
const end = html.indexOf('</textarea>', start);
if (end < 0) {
  console.error('未找到 </textarea>，文件可能不完整。');
  process.exit(1);
}

let code = html.slice(start, end);

// 2) 反转义（&amp; 必须最后处理，避免二次解码）
const entities = [
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&#x27;', "'"],
  ['&apos;', "'"],
  ['&nbsp;', ' '],
  ['&amp;', '&'],
];
for (const [from, to] of entities) code = code.split(from).join(to);

// 3) GitHub 有时在开头塞一个换行
if (code.startsWith('\n')) code = code.slice(1);

// 4) 基本健全性检查
const lines = code.split(/\r?\n/);
const looksLikeJs = /(function |const |let |var |=>|\/\*|\/\/)/.test(code);
if (!looksLikeJs) {
  console.error('取出的内容不像 JavaScript，已中止。');
  process.exit(1);
}

const out = resolve(outPath);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, code, 'utf8');

console.log(`✅ 已还原: ${outPath}`);
console.log(`   行数: ${lines.length}`);
console.log(`   字符数: ${code.length}`);
console.log(`   首行: ${lines[0].slice(0, 80)}`);
console.log(`   末行: ${lines[lines.length - 1].slice(0, 80)}`);
