#!/usr/bin/env node
/**
 * scan-baseline.mjs — ClassFlow v1.0 基线证据采集器
 *
 * 用途：为 D1「现状问题清单」自动采集"文件:行号"级证据。
 * 不做判断，只做取证：把命中的代码行原样列出来，再由人（你）判定它是否真的构成痛点。
 *
 * 用法：
 *   node tools/scan-baseline.mjs               # 扫描当前目录
 *   node tools/scan-baseline.mjs baseline      # 扫描 baseline/ 目录
 *   node tools/scan-baseline.mjs . --out D1-证据清单.md
 *
 * 输出：
 *   1) 控制台摘要
 *   2) Markdown 报告（默认 D1-证据清单.md），可直接粘进 01-规划与可行性.md
 */
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, extname, dirname, sep, resolve as resolvePath } from 'node:path';

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const positional = argv.filter((a) => !a.startsWith('--'));
const outIdx = argv.indexOf('--out');
const ROOT = positional[0] ? positional[0] : process.cwd();
// OUT 相对当前工作目录解析，避免被当成 ROOT 的子路径
const OUT = resolvePath(outIdx >= 0 && argv[outIdx + 1] ? argv[outIdx + 1] : 'D1-证据清单.md');

// ---------- 遍历 ----------
const SKIP_DIRS = new Set(['node_modules', '.git', '.github', '.vscode', 'screenshots', 'test_zips']);
const SCAN_EXT = new Set(['.js', '.mjs', '.html', '.htm']);

function walk(dir, acc = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(p, acc);
    } else if (e.isFile() && SCAN_EXT.has(extname(e.name).toLowerCase())) {
      acc.push(p);
    }
  }
  return acc;
}

const files = walk(ROOT).map((p) => {
  const text = readFileSync(p, 'utf8');
  return {
    path: p,
    rel: relative(ROOT, p).split(sep).join('/'),
    lines: text.split(/\r?\n/),
    text,
    bytes: statSync(p).size,
  };
});

// ---------- 取证规则 ----------
/**
 * group: 对应哪个痛点（P1..P6）
 * kind : 'present' = 期望存在（证明现象） / 'absent' = 期望不存在（证明缺陷）
 */
const RULES = [
  // ===== P1 名单导入无校验 =====
  { group: 'P1', kind: 'present', id: 'P1-a', label: '名单导入入口函数', re: /\b(parseRosterText|guessMapping|renderPreview|confirmImport)\b/ },
  { group: 'P1', kind: 'present', id: 'P1-b', label: '导入相关 DOM/事件绑定', re: /(paste|drop|onchange|addEventListener\(['"]change)/i },
  { group: 'P1', kind: 'absent', id: 'P1-c', label: '重复学号检测', re: /(重复|duplicate|dupSet|seenNo|Set\(\s*\)\s*\.has)/ },
  { group: 'P1', kind: 'absent', id: 'P1-d', label: '学号格式正则（8–12 位数字）', re: /(\^\\d\{8,12\}\$|\\d\{8,12\}|\/\^\[0-9\]\{8)/ },
  { group: 'P1', kind: 'absent', id: 'P1-e', label: '非法行/行号提示', re: /(第\s*\$?\{?\s*row|行号|lineNo|errRows|invalidRows)/ },
  { group: 'P1', kind: 'absent', id: 'P1-f', label: '专业缺省填充', re: /(未填写|'未填写'|missingMajor)/ },

  // ===== P2 考勤仅存 localStorage =====
  { group: 'P2', kind: 'present', id: 'P2-a', label: 'localStorage 读', re: /localStorage\.getItem/ },
  { group: 'P2', kind: 'present', id: 'P2-b', label: 'localStorage 写', re: /localStorage\.setItem/ },
  { group: 'P2', kind: 'present', id: 'P2-c', label: '考勤渲染/状态', re: /\b(openRoster|rowsHtml|attendance|考勤|请假|缺勤|迟到|早退)\b/ },
  { group: 'P2', kind: 'absent', id: 'P2-d', label: '导出/入仓接口', re: /(exportAttendance|archiveSnapshot|归档|snapshot)/ },

  // ===== P3 教师身份明文口令 =====
  { group: 'P3', kind: 'present', id: 'P3-a', label: '明文口令字面量', re: /isad-teacher-2026|teacherCode\s*[=!]==?\s*['"]|口令|password\s*[=!]==?\s*['"]/ },
  { group: 'P3', kind: 'present', id: 'P3-b', label: '教师校验入口', re: /\b(checkTeacherCode|enterLive|teacherMode|isTeacher)\b/ },
  { group: 'P3', kind: 'present', id: 'P3-c', label: '口令进入 DOM/URL/日志', re: /(console\.(log|debug|info).{0,40}(code|pass|token)|location\.(search|hash).{0,40}(code|pass))/i },
  { group: 'P3', kind: 'absent', id: 'P3-d', label: '哈希校验', re: /(sha256|digest|crypto\.subtle|bcrypt|pbkdf2)/i },

  // ===== P4 轮询无去重/无退避/定时器叠加 =====
  { group: 'P4', kind: 'present', id: 'P4-a', label: '定时器启动', re: /setInterval\s*\(/ },
  { group: 'P4', kind: 'present', id: 'P4-b', label: '轮询入口', re: /\b(startLiveSync|stopLiveSync|poll|fetchDanmaku|fetchQuestions)\b/ },
  { group: 'P4', kind: 'absent', id: 'P4-c', label: '定时器清理', re: /clearInterval/ },
  { group: 'P4', kind: 'absent', id: 'P4-d', label: '消息去重（最大 id）', re: /(lastMaxId|after_id|afterId|maxId|seenIds)/ },
  { group: 'P4', kind: 'absent', id: 'P4-e', label: '失败退避/降级', re: /(backoff|退避|降级|failCount|retryDelay)/ },
  { group: 'P4', kind: 'absent', id: 'P4-f', label: '页面可见性补拉', re: /(visibilitychange|visibilityState)/ },

  // ===== P5 统计维度单一 =====
  { group: 'P5', kind: 'present', id: 'P5-a', label: '统计入口', re: /\b(showStats|fetchAnswers|统计)\b/ },
  { group: 'P5', kind: 'absent', id: 'P5-b', label: '选项分布/占比', re: /(optionCount|选项分布|占比|ratio|percent)/ },
  { group: 'P5', kind: 'absent', id: 'P5-c', label: '正确率', re: /(正确率|correctRate|accuracy|isCorrect)/ },
  { group: 'P5', kind: 'absent', id: 'P5-d', label: 'CSV 导出', re: /(\bcsv\b|\.csv|text\/csv)/i },
  { group: 'P5', kind: 'absent', id: 'P5-e', label: '空状态', re: /(暂无作答|empty-state|空状态)/ },

  // ===== P6 课堂过程数据不回写仓库 =====
  { group: 'P6', kind: 'present', id: 'P6-a', label: '仓库上传入口', re: /\b(performUpload|getOnlineSha|putOnline|downloadJson)\b/ },
  { group: 'P6', kind: 'present', id: 'P6-b', label: 'GitHub API 调用', re: /(api\.github\.com|contents\/|Authorization\s*:\s*[`'"]?\s*(Bearer|token))/ },
  { group: 'P6', kind: 'present', id: 'P6-c', label: 'PAT 输入', re: /(PAT|personal.?access.?token|ghp_)/i },
  { group: 'P6', kind: 'absent', id: 'P6-d', label: '快照/归档能力', re: /(snapshot|archive|归档|data\/20)/ },

  // ===== 卫生检查（B 项与一票否决相关）=====
  { group: 'HYG', kind: 'present', id: 'H-a', label: 'console 输出', re: /console\.(log|debug|info|warn|error)\s*\(/ },
  { group: 'HYG', kind: 'present', id: 'H-b', label: '疑似密钥/令牌字面量', re: /(ghp_[A-Za-z0-9]{10,}|github_pat_|eyJhbGciOi|service_role|sb_secret)/ },
  { group: 'HYG', kind: 'present', id: 'H-c', label: '云端地址硬编码', re: /https:\/\/[a-z0-9]+\.supabase\.co/ },
  { group: 'HYG', kind: 'present', id: 'H-d', label: '调试残留', re: /(debugger|TODO|FIXME|XXX)/ },
];

// ---------- 执行 ----------
const groups = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'HYG'];
const results = new Map(groups.map((g) => [g, []]));

for (const rule of RULES) {
  const hits = [];
  for (const f of files) {
    const seen = new Set();
    f.lines.forEach((line, i) => {
      if (seen.has(i)) return;
      rule.re.lastIndex = 0;
      if (rule.re.test(line)) {
        seen.add(i);
        hits.push({
          file: f.rel,
          line: i + 1,
          snippet: line.trim().slice(0, 160),
        });
      }
    });
  }
  results.get(rule.group).push({ ...rule, hits });
}

// ---------- 渲染 ----------
const GROUP_TITLE = {
  P1: 'P1 名单导入缺少校验与反馈',
  P2: 'P2 考勤状态仅存 localStorage，不可审计',
  P3: 'P3 教师身份为前端明文口令',
  P4: 'P4 轮询无去重、无退避、定时器可叠加',
  P5: 'P5 答题统计维度单一',
  P6: 'P6 课堂过程数据不回写仓库',
  HYG: 'HYG 交付卫生检查（任务 B / 一票否决相关）',
};

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

let md = `# D1 证据清单（自动采集）

> 生成时间：${stamp}
> 扫描根目录：\`${ROOT}\`
> 扫描文件：${files.length} 个（.js / .mjs / .html）
> 生成工具：\`tools/scan-baseline.mjs\`
>
> **使用说明**：本文件只做"取证"，不做"定罪"。
> \`present\` 命中 = 证明该现象存在；\`absent\` 未命中 = 证明该能力缺失。
> 粘进 \`01-规划与可行性.md\` 前，请逐条人工确认语义（正则可能误命中注释或字符串）。

## 0. 文件清单

| 文件 | 行数 | 大小 |
|---|---:|---:|
${files
  .map((f) => `| \`${f.rel}\` | ${f.lines.length} | ${(f.bytes / 1024).toFixed(1)} KB |`)
  .join('\n')}

`;

for (const g of groups) {
  if (g === 'HYG' && !results.get(g).some((r) => r.hits.length)) continue;
  md += `\n## ${GROUP_TITLE[g]}\n\n`;
  for (const r of results.get(g)) {
    const isAbsent = r.kind === 'absent';
    const ok = isAbsent ? r.hits.length === 0 : r.hits.length > 0;
    const mark = isAbsent ? (ok ? '✅ 未发现（能力缺失，可作证据）' : '⚠️ 已存在（该痛点可能不成立，需重新定义）') : ok ? '✅ 命中' : '❌ 未命中（需人工确认）';
    md += `### ${r.id} ${r.label} — ${mark}\n\n`;
    md += `- 判定类型：\`${r.kind}\`（${isAbsent ? '期望不存在，用来证明缺陷' : '期望存在，用来证明现象'}）\n`;
    md += `- 命中数：${r.hits.length}\n\n`;
    if (r.hits.length) {
      md += `| 文件:行 | 代码片段 |\n|---|---|\n`;
      for (const h of r.hits.slice(0, 12)) {
        md += `| \`${h.file}:${h.line}\` | \`${h.snippet.replace(/\|/g, '\\|')}\` |\n`;
      }
      if (r.hits.length > 12) md += `\n> 仅显示前 12 条，共 ${r.hits.length} 条。\n`;
      md += `\n`;
    }
  }
}

md += `\n## 附：可直接写进 D1 的证据句模板\n\n`;
md += '```text\n';
md += `现象：<描述你实际操作看到的现象>\n`;
md += `影响：<对教学/考核/审计的具体影响>\n`;
md += `证据：<文件名>:<行号> \`<函数名或代码片段>\`；操作路径：<从打开页面到复现的点击路径>\n`;
md += '```\n';
md += `\n> 行号请以本清单的命中行为准，并在本地副本复核一次（文件若有改动，行号会漂移）。\n`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, md, 'utf8');

// ---------- 控制台摘要 ----------
console.log(`\n扫描根目录：${ROOT}`);
console.log(`扫描文件：${files.length} 个\n`);
for (const g of groups) {
  const rs = results.get(g);
  const total = rs.reduce((s, r) => s + r.hits.length, 0);
  const missing = rs.filter((r) => r.kind === 'absent' && r.hits.length === 0);
  console.log(`[${g}] 命中 ${total} 处；缺失能力 ${missing.length} 项 ${missing.map((m) => m.id).join(',')}`);
}
console.log(`\n报告已写入：${OUT}\n`);
if (files.length === 0) {
  console.log('⚠️ 未扫描到任何 .js/.html 文件。请确认基线已复制到该目录。\n');
}
