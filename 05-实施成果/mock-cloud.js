/* ===========================================================
   ClassFlow Mock Cloud · 本地云端模拟层
   用途：在没有网络、或绝不允许触碰线上生产数据时，完整模拟
         WorkBuddy Cloud SDK 的数据接口，供课堂互动功能实测与演示。

   启用方式（二选一）：
     1) 页面 URL 带 ?mock=1
     2) 在引入本文件前设置 window.__CF_MOCK__ = true

   引入顺序（必须）：
     mock-cloud.js  →  classflow-cloud.js  →  classflow.js
   mock-cloud.js 会先占用 window.WorkBuddyCloud，classflow-cloud.js
   检测到它已存在就不会再去加载真实 SDK / CDN。

   故障注入（用于实测"断网降级"等异常场景）：
     CFMock.setFailRate(1)      // 100% 请求失败
     CFMock.setLatency(800)     // 每次请求延迟 800ms
     CFMock.setDuplicateRate(1) // 弹幕查询故意返回重复行
     CFMock.reset()             // 恢复默认
     CFMock.dump()              // 导出当前内存表（调试/记录用）
   =========================================================== */
(function(){
  "use strict";

  var enabled = (function(){
    if(window.__CF_MOCK__ === true) return true;
    try { return /(^|[?&])mock=1(&|$)/.test(location.search); } catch(e){ return false; }
  })();
  if(!enabled) return;

  var CFG = {
    latency: 120,
    failRate: 0,
    duplicateRate: 0
  };

  var seq = { cf_danmaku: 0, cf_questions: 0, cf_answers: 0, cf_classroom: 0 };
  var db = {
    cf_danmaku: [],
    cf_questions: [],
    cf_answers: [],
    cf_classroom: []
  };

  function clone(o){ return JSON.parse(JSON.stringify(o)); }
  function nowIso(){ return new Date().toISOString(); }
  function delay(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  /* ---------- 查询构造器 ---------- */
  function Query(table, op){
    this.table = table;
    this.op = op;              // 'select' | 'insert' | 'update'
    this.payload = null;
    this.cols = null;
    this.filters = [];         // {type:'eq'|'gt', col, val}
    this.orderBy = null;       // {col, ascending}
    this.limitN = null;
  }
  Query.prototype.select = function(cols){ this.cols = cols || null; return this; };
  Query.prototype.insert = function(obj){ this.op = "insert"; this.payload = obj; return this; };
  Query.prototype.update = function(obj){ this.op = "update"; this.payload = obj; return this; };
  Query.prototype.eq = function(col, val){ this.filters.push({type:"eq", col:col, val:val}); return this; };
  Query.prototype.gt = function(col, val){ this.filters.push({type:"gt", col:col, val:val}); return this; };
  Query.prototype.order = function(col, opt){ this.orderBy = {col:col, ascending: !opt || opt.ascending !== false}; return this; };
  Query.prototype.limit = function(n){ this.limitN = n; return this; };

  Query.prototype.then = function(onOk, onErr){
    var self = this;
    return execute(self).then(onOk, onErr);
  };
  Query.prototype.catch = function(onErr){ return this.then(null, onErr); };

  function match(row, filters){
    return filters.every(function(f){
      if(f.type === "eq") return row[f.col] === f.val;
      if(f.type === "gt") return Number(row[f.col]) > Number(f.val);
      return true;
    });
  }

  function project(row, cols){
    if(!cols || cols === "*") return clone(row);
    var keys = String(cols).split(",").map(function(s){ return s.trim(); }).filter(Boolean);
    var out = {};
    keys.forEach(function(k){ if(k in row) out[k] = clone(row[k]); });
    return out;
  }

  function execute(q){
    return delay(CFG.latency).then(function(){
      // 故障注入：模拟网络失败（SDK 以 {error} 形式返回）
      if(Math.random() < CFG.failRate){
        return { error: { message: "mock: 网络请求失败（注入故障）" } };
      }

      var t = q.table;
      if(!db[t]) return { error: { message: "mock: 表不存在 " + t } };

      if(q.op === "insert"){
        var row = clone(q.payload || {});
        seq[t] = (seq[t] || 0) + 1;
        row.id = seq[t];
        row.created_at = row.created_at || nowIso();
        db[t].push(row);
        return { data: [project(row, q.cols)] };
      }

      if(q.op === "update"){
        var n = 0;
        db[t].forEach(function(r){
          if(match(r, q.filters)){
            Object.keys(q.payload || {}).forEach(function(k){ r[k] = clone(q.payload[k]); });
            n++;
          }
        });
        return { data: db[t].filter(function(r){ return match(r, q.filters); }).map(function(r){ return project(r, q.cols); }) };
      }

      // select
      var rows = db[t].filter(function(r){ return match(r, q.filters); });
      if(q.orderBy){
        var c = q.orderBy.col, asc = q.orderBy.ascending;
        rows.sort(function(a, b){
          var x = a[c], y = b[c];
          if(x === y) return 0;
          return (x > y ? 1 : -1) * (asc ? 1 : -1);
        });
      }
      if(q.limitN) rows = rows.slice(0, q.limitN);

      // 重复投递注入：把最后一行再追加一次，用于验证去重逻辑
      if(t === "cf_danmaku" && CFG.duplicateRate > 0 && rows.length && Math.random() < CFG.duplicateRate){
        rows = rows.concat([clone(rows[rows.length - 1])]);
      }

      return { data: rows.map(function(r){ return project(r, q.cols); }) };
    });
  }

  /* ---------- 对外接口 ---------- */
  var client = {
    database: {
      from: function(table){ return new Query(table, "select"); }
    }
  };

  window.WorkBuddyCloud = {
    createWorkBuddyCloud: function(){ return client; }
  };

  window.CFMock = {
    enabled: true,
    setLatency: function(ms){ CFG.latency = Number(ms) || 0; return CFG.latency; },
    setFailRate: function(r){ CFG.failRate = Math.max(0, Math.min(1, Number(r) || 0)); return CFG.failRate; },
    setDuplicateRate: function(r){ CFG.duplicateRate = Math.max(0, Math.min(1, Number(r) || 0)); return CFG.duplicateRate; },
    reset: function(){ CFG.latency = 120; CFG.failRate = 0; CFG.duplicateRate = 0; return true; },
    dump: function(){ return clone(db); },
    clear: function(){ Object.keys(db).forEach(function(k){ db[k] = []; seq[k] = 0; }); return true; },
    /* 预置演示数据：一条历史弹幕，便于"游标/去重"实测 */
    seed: function(room){
      var r = room || "ISAD";
      db.cf_danmaku.push({ id: ++seq.cf_danmaku, room: r, content: "（预置）这条是课堂开始前的旧弹幕", nickname: "演示机器人", visible: true, created_at: nowIso() });
      return client;
    }
  };
})();
