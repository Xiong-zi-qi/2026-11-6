#!/usr/bin/env node
/**
 * check-refs.mjs — 交付物编号一致性检查
 *
 * 检查三件事：
 *   1. 引用了但从未定义的编号（断链）
 *   2. 定义了但从未被引用的编号（孤儿，多为漏写矩阵）
 *   3. 各文档的编号基数统计（用于人工核对数量是否达标）
 *
 * 用法：
 *   node tools/check-refs.mjs 01-规划与可行性.md 02-需求分析.md 03-总体设计.md
 *   node tools/check-refs.mjs *.md
 */
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('用法: node tools/check-refs.mjs <file1.md> [file2.md ...]');
  process.exit(2);
}

// 编号族：前缀 → 是否要求"定义"（出现在表格首列或标题中）
const FAMILIES = [
  { key: 'FR', re: /\bFR-(\d{2})\b/g, strict: true },
  { key: 'NFR', re: /\bNFR-(\d{2})\b/g, strict: true },
  { key: 'UC', re: /\bUC-(\d{2})\b/g, strict: true },
  { key: 'TC', re: /\bTC-(\d{2})\b/g, strict: true },
  { key: 'US', re: /\bUS-(\d{2})\b/g, strict: true },
  { key: 'P', re: /\bP(\d)\b/g, strict: false },
  { key: 'G', re: /\bG(\d)\b/g, strict: false },
  { key: 'R', re: /\bR(\d)\b/g, strict: false },
];

const docs = files.map((f) => ({ file: f, text: readFileSync(f, 'utf8') }));

// "定义" = 编号出现在表格行首单元格、标题、或加粗开头
const isDefinition = (text, token) => {
  const esc = token.replace(/[-]/g, '\\-');
  const patterns = [
    new RegExp(`^\\|\\s*\\*{0,2}${esc}\\*{0,2}\\s*\\|`, 'm'), // | FR-01 | ... |
    new RegExp(`^#{2,6}\\s*.*${esc}`, 'm'), // ### FR-01 ...
    new RegExp(`\\*\\*${esc}\\*\\*`, 'm'), // **FR-01**
  ];
  return patterns.some((p) => p.test(text));
};

let problems = 0;
const summary = [];

for (const { key, re, strict } of FAMILIES) {
  const defined = new Set();
  const referenced = new Set();

  for (const d of docs) {
    const all = [...d.text.matchAll(new RegExp(re.source, 'g'))].map((m) => m[0]);
    all.forEach((t) => referenced.add(t));
    if (strict) all.forEach((t) => { if (isDefinition(d.text, t)) defined.add(t); });
  }

  if (!strict) continue;

  const missing = [...referenced].filter((t) => !defined.has(t)).sort();
  const orphan = [...defined].filter((t) => {
    // 被引用次数 > 1 视为被引用（定义处自身算 1 次）
    const count = docs.reduce((s, d) => s + (d.text.match(new RegExp(re.source, 'g')) || []).length, 0);
    return count <= 1;
  }).sort();

  summary.push({
    family: key,
    defined: defined.size,
    referenced: referenced.size,
    missing,
    orphan,
  });
  problems += missing.length;
}

// ---- 输出 ----
console.log('\n=== 编号一致性检查 ===\n');
console.log('| 族 | 已定义 | 被引用 | 断链 | 孤儿 |');
console.log('|---|---:|---:|---:|---:|');
for (const s of summary) {
  console.log(`| ${s.family} | ${s.defined} | ${s.referenced} | ${s.missing.length} | ${s.orphan.length} |`);
}

for (const s of summary) {
  if (s.missing.length) {
    console.log(`\n❌ ${s.family} 断链（被引用但未定义）: ${s.missing.join(', ')}`);
  }
  if (s.orphan.length) {
    console.log(`⚠️  ${s.family} 孤儿（定义后仅出现一次）: ${s.orphan.join(', ')}`);
  }
}

console.log(`\n结论：${problems === 0 ? '✅ 无断链' : `❌ ${problems} 处断链，需修复`}\n`);
process.exit(problems === 0 ? 0 : 1);
