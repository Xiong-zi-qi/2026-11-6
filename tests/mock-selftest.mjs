#!/usr/bin/env node
/**
 * mock-selftest.mjs — 验证 mock-cloud.js 的查询构造器行为正确
 *
 * 为什么需要它：mock 一旦有 bug，学生实测时看到的是"假故障"，
 * 会得出错误结论。所以发布 mock 前必须先跑通本自测。
 *
 * 用法：node tests/mock-selftest.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

const SRC = resolve(process.cwd(), '05-实施成果/mock-cloud.js');
const code = readFileSync(SRC, 'utf8');

const sandbox = {
  window: {},
  location: { search: '?mock=1' },
  setTimeout,
  console,
};
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'mock-cloud.js' });

const { window } = sandbox;
const CFMock = window.CFMock;
const client = window.WorkBuddyCloud.createWorkBuddyCloud();

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name}${extra ? ' — ' + extra : ''}`); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  console.log('\n[mock 自测] 初始化');
  ok('WorkBuddyCloud 已注入', !!window.WorkBuddyCloud);
  ok('CFMock 已注入', !!CFMock);
  ok('client.database.from 可用', typeof client.database.from === 'function');

  CFMock.setLatency(0);

  console.log('\n[1] insert');
  const ins = await client.database.from('cf_danmaku')
    .insert({ room: 'ISAD', content: '第一条', nickname: '张三', visible: true })
    .select('id, content, room');
  ok('返回 data 数组', Array.isArray(ins.data));
  ok('id 自增为 1', ins.data[0].id === 1, JSON.stringify(ins.data[0]));
  ok('select 只投影所需字段', eq(Object.keys(ins.data[0]).sort(), ['content', 'id', 'room']));

  console.log('\n[2] 增量查询 gt + eq + order');
  await client.database.from('cf_danmaku').insert({ room: 'ISAD', content: '第二条', nickname: '李四', visible: true });
  await client.database.from('cf_danmaku').insert({ room: 'OTHER', content: '别的班', nickname: '王五', visible: true });

  const inc = await client.database.from('cf_danmaku')
    .select('id, content, room')
    .eq('room', 'ISAD').gt('id', 1).order('id', { ascending: true }).limit(50);
  ok('只返回本 room', inc.data.every((r) => r.room === 'ISAD'));
  ok('id 严格大于游标', inc.data.every((r) => r.id > 1));
  ok('返回 1 条', inc.data.length === 1, JSON.stringify(inc.data));

  console.log('\n[3] update');
  const upd = await client.database.from('cf_danmaku')
    .update({ visible: false }).eq('id', 2).select('id, visible');
  ok('update 命中 1 行', upd.data.length === 1);
  ok('visible 已改为 false', upd.data[0].visible === false);
  const check = await client.database.from('cf_danmaku').select('id, visible').eq('id', 2);
  ok('再次查询已持久化', check.data[0].visible === false);

  console.log('\n[4] 故障注入 failRate=1');
  CFMock.setFailRate(1);
  const bad = await client.database.from('cf_danmaku').select('id');
  ok('返回 error 而非抛异常', !!(bad && bad.error), JSON.stringify(bad));
  ok('error.message 可读', typeof bad.error.message === 'string' && bad.error.message.includes('mock'));
  CFMock.setFailRate(0);

  console.log('\n[5] 重复注入 duplicateRate=1');
  CFMock.setDuplicateRate(1);
  const dup = await client.database.from('cf_danmaku').select('id').eq('room', 'ISAD');
  ok('出现重复 id', dup.data.length > new Set(dup.data.map((r) => r.id)).size);
  CFMock.setDuplicateRate(0);

  console.log('\n[6] 幂等与清空');
  ok('dump 返回全表', Object.keys(CFMock.dump()).includes('cf_answers'));
  CFMock.clear();
  const empty = await client.database.from('cf_danmaku').select('id');
  ok('clear 后为空', empty.data.length === 0);

  console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('自测异常：', e); process.exit(1); });
