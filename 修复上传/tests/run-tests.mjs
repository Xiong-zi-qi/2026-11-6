#!/usr/bin/env node
/**
 * run-tests.mjs — 期末优化项的自动化测试
 * 覆盖：A1 名单校验 / A2 轮询（降级、补拉、去重）/ A3 口令哈希 / A4 统计与导出 / A5 归档快照与上传
 *
 * 用法：node tests/run-tests.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const IMPL = resolve(ROOT, '05-实施成果');
const crypto = globalThis.crypto;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name}${extra ? ' — ' + extra : ''}`); }
}
function makeStorage(){
  const m = new Map();
  return {
    getItem: (k) => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
}
function makeEventTarget(){
  const map = {};
  return {
    addEventListener(type, fn){ (map[type] = map[type] || []).push(fn); },
    removeEventListener(type, fn){ map[type] = (map[type] || []).filter((x) => x !== fn); },
    fire(type, evt){ (map[type] || []).forEach((fn) => fn(evt || {})); },
  };
}

function loadClassFlow(){
  const localStorage = makeStorage();
  const sessionStorage = makeStorage();
  const appended = [];
  const layer = { hidden:false, appendChild(el){ appended.push(el); } };
  const document = Object.assign(makeEventTarget(), {
    hidden: false,
    visibilityState: 'visible',
    head: { appendChild(){} },
    body: Object.assign({ appendChild(){} }, makeEventTarget()),
    documentElement: { appendChild(){} },
    getElementById(id){ return id === 'cfDanmaku' ? layer : null; },
    querySelector(){ return null; },
    createElement(){ return { style:{}, className:'', textContent:'', addEventListener(){}, remove(){}, appendChild(){} }; },
  });
  const window = Object.assign(makeEventTarget(), { crypto });
  const sandbox = {
    window, document, localStorage, sessionStorage,
    setTimeout, clearTimeout, setInterval, clearInterval,
    crypto, TextEncoder, TextDecoder,
    Blob: globalThis.Blob, URL: globalThis.URL, btoa: globalThis.btoa, atob: globalThis.atob,
    fetch: globalThis.fetch,
    console, Promise, JSON, Math, Date, Object, Array, String, Number,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent,
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(resolve(IMPL, 'classflow.js'), 'utf8'), sandbox, { filename:'classflow.js' });
  sandbox.__appended = appended;
  sandbox.__layer = layer;
  return sandbox;
}

function loadCloud(){
  const document = Object.assign(makeEventTarget(), { hidden:false, visibilityState:'visible' });
  const window = Object.assign(makeEventTarget(), { crypto });
  const sandbox = {
    window, document,
    localStorage: makeStorage(), sessionStorage: makeStorage(),
    crypto, TextEncoder, TextDecoder,
    setTimeout, clearTimeout, setInterval, clearInterval,
    console, Promise, JSON, Math, Date, Object, Array, String, Number,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent,
    btoa: globalThis.btoa, atob: globalThis.atob,
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(resolve(IMPL, 'classflow-cloud.js'), 'utf8'), sandbox, { filename:'classflow-cloud.js' });
  return sandbox;
}

function loadArchive(){
  const window = {};
  const sandbox = {
    window, crypto, TextEncoder, TextDecoder,
    btoa: globalThis.btoa, atob: globalThis.atob,
    setTimeout, clearTimeout, console, Promise, JSON, Math, Date, Object, Array, String, Number,
    parseInt, isNaN, encodeURIComponent, decodeURIComponent,
  };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(resolve(IMPL, 'classflow-archive.js'), 'utf8'), sandbox, { filename:'classflow-archive.js' });
  return sandbox;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main(){
  console.log('\n=== A1 名单导入健壮性 ===');
  {
    const cf = loadClassFlow();
    const text = [
      '序号,学号,姓名,专业',
      '1,20230001,张明,档案学',
      '2,20230002,李红,图书馆学',
      '3,20230001,王强,档案学',
      '4,2023000,赵敏,情报学',
      '5,20230005,陈静,',
    ].join('\n');
    const parsed = cf.window.ClassFlow.parseText(text);
    const mapping = cf.window.ClassFlow.guessMapping(parsed);
    const res = cf.window.ClassFlow.validateRoster(parsed, mapping, { existing:{} });
    ok('解析出 5 行', parsed.rows.length === 5);
    ok('原始行号被保留（首数据行为第 2 行）', res.items[0].lineNo === 2, JSON.stringify(res.items[0].lineNo));
    ok('汇总 total=5 valid=3 skipped=2', res.summary.total === 5 && res.summary.valid === 3 && res.summary.skipped === 2,
      JSON.stringify(res.summary));
    ok('检测到重复学号', res.summary.duplicate === 1 && res.items[2].issues.some((x) => x.code === 'duplicate-id'));
    ok('检测到非法学号（9 位）', res.summary.invalidId === 1 && res.items[3].issues.some((x) => x.code === 'invalid-id'));
    ok('专业为空填「未填写」并标注', res.items[4].major === '未填写' && res.items[4].issues.some((x) => x.code === 'missing-major'));
    ok('错误行被跳过、合法行不被误判', res.items[2].skipped && res.items[3].skipped && !res.items[0].skipped && !res.items[4].skipped);
  }
  {
    const cf = loadClassFlow();
    const text = '学号,姓名,专业\n,张三,档案学\n';
    const parsed = cf.window.ClassFlow.parseText(text);
    const res = cf.window.ClassFlow.validateRoster(parsed, cf.window.ClassFlow.guessMapping(parsed), {});
    ok('缺失学号不再生成伪学号且被跳过', res.items[0].skipped && res.items[0].studentNo === '');
  }
  {
    const cf = loadClassFlow();
    const jsonText = JSON.stringify({ 学生:[{ 序号:1, 学号:'20230001', 姓名:'张明', 专业:'档案学', 状态:'缺勤', 备注:'病假' }] });
    const parsed = cf.window.ClassFlow.parseText(jsonText);
    ok('回归：JSON 名单解析仍可用', parsed.rows.length === 1 && parsed.json === true);
    cf.window.ClassFlow.getRoster().学生 = [{ 序号:1, 学号:'20230001', 姓名:'张明', 专业:'档案学', 状态:'缺勤', 备注:'病假' }];
    const out = JSON.parse(cf.window.ClassFlow.rosterJson());
    ok('回归：rosterJson 保留状态与备注', out.学生[0].状态 === '缺勤' && out.学生[0].备注 === '病假');
    const mapping = cf.window.ClassFlow.guessMapping({ header:['a','b','c'], hasHeader:false, rows:[] });
    ok('回归：无表头列映射仍可用', mapping.学号 === 0 && mapping.姓名 === 1 && mapping.专业 === 2);
  }

  console.log('\n=== A4 答题统计 ===');
  {
    const cf = loadClassFlow();
    const rows = [
      { display_name:'甲', choice:0 },
      { display_name:'甲', choice:0 }, // 重复提交，应剔除
      { display_name:'乙', choice:1 },
      { display_name:'丙', choice:0 },
      { display_name:'丁', choice:'x' }, // 非法选项
    ];
    const stats = cf.window.ClassFlow.computeStats(rows, 0);
    ok('重复提交只计第一份', stats.duplicates === 1 && stats.valid === 3, JSON.stringify(stats));
    ok('各选项人数正确', JSON.stringify(stats.counts) === JSON.stringify([2, 1, 0, 0]));
    ok('占比正确', Math.abs(stats.ratios[0] - 0.6667) < 1e-4);
    ok('正确率正确', Math.abs(stats.correctRate - 0.6667) < 1e-4);
    const csv = cf.window.ClassFlow.exportStatsCsv(stats, 9);
    ok('CSV 带 UTF-8 BOM', csv.charCodeAt(0) === 0xFEFF);
    ok('CSV 含六列表头', csv.includes('question_id,option,count,ratio,is_correct,correct_rate'));
    ok('CSV 含 A 行与正确率', csv.includes('9,A,2,0.6667,1,0.6667'));
    const empty = cf.window.ClassFlow.computeStats([], 0);
    ok('无作答时为空状态、正确率 null', empty.valid === 0 && empty.correctRate === null);
  }
  {
    const cloud = loadCloud();
    const fakeClient = {
      database: {
        from(){
          return {
            insert(row){
              return { select(){ return Promise.resolve({ data:[{ id:1, question_id: row.question_id, choice: row.choice, created_at:'' }] }); } };
            },
          };
        },
      },
    };
    cloud.window.WorkBuddyCloud = { createWorkBuddyCloud(){ return fakeClient; } };
    const api = cloud.window.ClassFlowCloud;
    api.setIdentity('student', 'ISAD', '甲');
    const first = await api.submitAnswer(7, 0);
    let secondRejected = false;
    try { await api.submitAnswer(7, 0); } catch(e){ secondRejected = /已提交/.test(e.message); }
    ok('同一学生同一题首次提交成功', Array.isArray(first) && first.length === 1);
    ok('同一学生同一题再次提交被拒（客户端幂等）', secondRejected);
  }

  console.log('\n=== A2 轮询可靠性 ===');
  {
    const cloud = loadCloud();
    let calls = 0, degraded = 0;
    const stop = cloud.window.ClassFlowCloud.poll(
      () => { calls++; return Promise.reject(new Error('mock fail')); },
      5,
      { onDegrade(){ degraded++; } }
    );
    await wait(120);
    ok('连续失败触发降级提示', degraded >= 1);
    ok('降级后停止空转', calls <= 4, `calls=${calls}`);
    const before = calls;
    cloud.document.fire('visibilitychange');
    await wait(40);
    ok('页面重新可见时补拉', calls > before, `before=${before} calls=${calls}`);
    stop();
  }
  {
    const cloud = loadCloud();
    // 用可见性事件观察：可见时立即调度
    let calls = 0;
    let stop;
    stop = cloud.window.ClassFlowCloud.poll(() => { calls++; return Promise.resolve(); }, 10000);
    await wait(20);
    ok('正常路径至少执行一次', calls >= 1);
    stop();
  }
  {
    // 去重：相同 id 的重复消息只渲染一次
    const cf = loadClassFlow();
    const fake = {
      config: { defaultRoom: 'ISAD', pollMs: 5 },
      getIdentity(){ return { role:'teacher', room:'ISAD', nickname:'T' }; },
      poll(task){ Promise.resolve().then(task); return function(){}; },
      fetchDanmaku(){ return Promise.resolve([
        { id:1, content:'重复消息', nickname:'s', visible:true },
        { id:1, content:'重复消息', nickname:'s', visible:true },
      ]); },
      fetchQuestions(){ return Promise.resolve([]); },
    };
    cf.window.ClassFlowCloud = fake;
    cf.window.ClassFlow.startLiveSync();
    await wait(30);
    ok('已见最大 id 去重：只上屏一次', cf.__appended.length === 1, `count=${cf.__appended.length}`);
    ok('游标推进到最大 id', cf.window.ClassFlow.getState().live.lastDm === 1);
    cf.window.ClassFlow.stopLiveSync();
  }
  {
    // 同一浏览器切换身份时，教师/学生的题目游标必须隔离
    const cf = loadClassFlow();
    const sinceCalls = [];
    let identity = { role:'teacher', room:'ISAD', nickname:'T' };
    const fake = {
      config:{ defaultRoom:'ISAD', pollMs:5 },
      getIdentity(){ return identity; },
      poll(task){ Promise.resolve().then(task); return function(){}; },
      fetchDanmaku(){ return Promise.resolve([]); },
      fetchQuestions(since){
        sinceCalls.push(since);
        return Promise.resolve(since === 0 ? [{ id:1, room:'ISAD', stem:'q', options:'[]', published:true, created_at:'' }] : []);
      },
    };
    cf.window.ClassFlowCloud = fake;
    cf.window.ClassFlow.startLiveSync();
    await wait(20);
    ok('教师端题目游标推进到 1', cf.window.ClassFlow.getState().live.lastQ === 1);
    identity = { role:'student', room:'ISAD', nickname:'谢礼翰' };
    cf.window.ClassFlow.startLiveSync();
    await wait(20);
    ok('切换身份后学生从 0 开始拉题（不共享教师游标）', sinceCalls[sinceCalls.length - 1] === 0, JSON.stringify(sinceCalls));
    cf.window.ClassFlow.stopLiveSync();
  }

  console.log('\n=== A3 教师口令哈希 ===');
  {
    const cloud = loadCloud();
    const api = cloud.window.ClassFlowCloud;
    const correct = 'isad-' + 'teacher-' + '2026';
    const good = await api.checkTeacherCode(correct);
    const bad = await api.checkTeacherCode('wrong-code');
    ok('正确口令校验通过', good === true);
    ok('错误口令校验失败', bad === false);
    ok('哈希函数输出 64 位十六进制', /^[0-9a-f]{64}$/.test(await api.hashTeacherCode(correct)));
    const src = readFileSync(resolve(IMPL, 'classflow-cloud.js'), 'utf8');
    ok('源码中不存在明文口令', !src.includes(correct) && !src.includes('teacherCode:'));
  }

  console.log('\n=== A5 归档快照 ===');
  {
    const sandbox = loadArchive();
    const api = sandbox.window.ClassFlowArchive;
    ok('姓名掩码：张明 → 张*', api.maskName('张明') === '张*');
    ok('姓名掩码：张小明 → 张*明', api.maskName('张小明') === '张*明');
    const snapshot = await api.buildSnapshot({
      room: 'ISAD',
      roster: [
        { 学号:'20230001', 姓名:'张明', 专业:'档案学', 状态:'缺勤', 备注:'病假' },
        { 学号:'20230002', 姓名:'李红', 专业:'', 状态:'正常', 备注:'' },
      ],
      danmaku: [{ id:1, content:'测试弹幕', nickname:'张明', visible:true, created_at:'2026-12-18T00:00:00Z' }],
      questions: [{ id:7, stem:'需求分析阶段的核心产出？', options:JSON.stringify(['需求规格说明书','项目计划','测试报告','用户手册']), published:true, created_at:'2026-12-18T00:00:00Z' }],
      answers: [
        { question_id:7, display_name:'张明', choice:0, created_at:'2026-12-18T00:00:00Z' },
        { question_id:7, display_name:'张明', choice:0, created_at:'2026-12-18T00:00:00Z' },
        { question_id:7, display_name:'李红', choice:1, created_at:'2026-12-18T00:00:00Z' },
      ],
      correctAnswers: { '7': 0 },
      updatedAt: '2026-12-18T00:00:00Z',
    }, { date:'2026-12-18', salt:'unit-test-salt' });
    ok('生成 7 个文件', snapshot.files.length === 7);
    const byName = Object.fromEntries(snapshot.files.map((f) => [f.name, f.content]));
    ok('路径含日期与课堂号', snapshot.basePath === 'data/2026-12-18/classroom-ISAD/');
    ok('快照不含原始学号', !JSON.stringify(byName).includes('20230001') && !JSON.stringify(byName).includes('20230002'));
    ok('姓名已掩码', byName['roster.json'].includes('张*') && !byName['roster.json'].includes('张明'));
    ok('学号为 16 位哈希', /"student_hash": "[0-9a-f]{16}"/.test(byName['roster.json']));
    ok('统计剔除重复并算出正确率', (() => {
      const stats = JSON.parse(byName['stats.json']);
      return stats.length === 1 && stats[0].valid === 2 && Math.abs(stats[0].correct_rate - 0.5) < 1e-9;
    })());
    ok('题目不含正确答案', !byName['questions.json'].includes('answer_index'));
    ok('每个文件都有 sha256', snapshot.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)));

    // 上传：模拟 GET 404 → PUT 201
    let putCount = 0;
    sandbox.fetch = async (url, opts = {}) => {
      const method = (opts.method || 'GET').toUpperCase();
      if (method === 'GET') return { status:404, text: async () => '{}' };
      putCount++;
      return { status:201, text: async () => JSON.stringify({ content:{ sha:'x' } }) };
    };
    const target = { owner:'Xiong-zi-qi', repo:'2026-11-6', branch:'main', token:'test-token', retryDelay:0 };
    const result = await api.uploadFiles(snapshot.files, target);
    ok('上传 7 个文件', result.uploaded.length === 7 && putCount === 7 && result.failed.length === 0, JSON.stringify(result));

    // 幂等：GET 返回相同内容时应跳过
    const metaFile = snapshot.files[0];
    const current = Buffer.from(metaFile.content, 'utf8').toString('base64');
    sandbox.fetch = async () => ({ status:200, text: async () => JSON.stringify({ sha:'old', content: current }) });
    const result2 = await api.uploadFiles([metaFile], target);
    ok('内容相同则跳过（幂等）', result2.skipped.length === 1 && result2.uploaded.length === 0, JSON.stringify(result2));
  }

  console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error('测试异常：', e); process.exit(1); });
