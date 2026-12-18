/* ===========================================================
   ClassFlow Archive · 课堂过程数据归档层（A5）
   职责：把名单/考勤/弹幕/题目/答卷/统计，生成脱敏 JSON 快照，
         并通过 GitHub Contents API 写入学生自建仓库的
         data/<日期>/classroom-<课堂号>/ 目录。

   设计要点（与 04-详细设计.md 对应）：
   - 学号不落仓：只写 student_hash = sha256(salt + ":" + 学号) 的前 16 位
   - 姓名掩码：张*明（两位姓名：张*；单字：张*）
   - 题目不写正确答案；统计中的 correct_rate 仅当教师本机保存了答案时出现
   - 幂等：内容 sha256 与仓库现有文件一致则跳过；409 冲突重取 sha 后重试
   - 不写生产仓库：目标 owner/repo 由教师显式填写

   依赖：仅浏览器/Node 原生能力（fetch、Web Crypto、TextEncoder），无第三方库。
   =========================================================== */
(function(){
  "use strict";

  var DEFAULT_SALT = "isad-classflow-2026";
  var SCHEMA_VERSION = 1;

  function nowIso(){ return new Date().toISOString(); }
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  function bytesToHex(buf){
    var bytes = new Uint8Array(buf), out = "";
    for(var i = 0; i < bytes.length; i++) out += ("0" + bytes[i].toString(16)).slice(-2);
    return out;
  }
  function sha256Hex(text){
    var c = (typeof crypto !== "undefined") ? crypto : (typeof window !== "undefined" ? window.crypto : null);
    if(!c || !c.subtle || !c.subtle.digest){
      return Promise.reject(new Error("当前环境不支持 Web Crypto，无法计算摘要"));
    }
    return c.subtle.digest("SHA-256", new TextEncoder().encode(String(text))).then(bytesToHex);
  }

  function maskName(name){
    var s = String(name == null ? "" : name).trim();
    if(!s) return "";
    if(s.length === 1) return s + "*";
    if(s.length === 2) return s.charAt(0) + "*";
    return s.charAt(0) + new Array(s.length - 1).join("*") + s.charAt(s.length - 1);
  }
  function safeName(s){
    return String(s == null ? "" : s).replace(/[^A-Za-z0-9_-]/g, "_") || "classroom";
  }
  function parseOptions(raw){
    if(Array.isArray(raw)) return raw;
    try { var a = JSON.parse(raw || "[]"); return Array.isArray(a) ? a : []; } catch(e){ return []; }
  }
  function toBase64(text){
    var bytes = new TextEncoder().encode(String(text)), bin = "";
    for(var i = 0; i < bytes.length; i += 0x8000){
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function fromBase64(b64){
    var bin = atob(String(b64 || "").replace(/\s/g, ""));
    var bytes = new Uint8Array(bin.length);
    for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function getIdOfRow(row){ return String(row && (row.学号 || row.studentNo || row.student_no) || ""); }

  async function buildSnapshot(input, opts){
    input = input || {};
    opts = opts || {};
    var salt = opts.salt || DEFAULT_SALT;
    var room = input.room || "ISAD";
    var exportedAt = opts.exportedAt || nowIso();
    var date = opts.date || exportedAt.slice(0, 10);
    var basePath = "data/" + date + "/classroom-" + safeName(room) + "/";
    var rosterIn = input.roster || [];
    var danmakuIn = input.danmaku || [];
    var questionsIn = input.questions || [];
    var answersIn = input.answers || [];
    var correctAnswers = input.correctAnswers || {};

    var roster = [], attendance = [], hashes = [];
    for(var i = 0; i < rosterIn.length; i++){
      var r = rosterIn[i] || {};
      var no = getIdOfRow(r);
      var h = no ? (await sha256Hex(salt + ":" + no)).slice(0, 16) : "";
      hashes.push(h);
      roster.push({
        student_hash: h,
        name_masked: maskName(r.姓名 || r.name),
        major: r.专业 || r.major || "未填写",
        seq: Number(r.序号 || r.no || (i + 1))
      });
      attendance.push({
        student_hash: h,
        status: r.状态 || r.status || "正常",
        remark: r.备注 || r.remark || "",
        marked_at: r.marked_at || input.updatedAt || exportedAt
      });
    }

    var danmaku = [];
    for(var j = 0; j < danmakuIn.length; j++){
      var d = danmakuIn[j] || {};
      var nick = d.nickname || d.display_name || "";
      danmaku.push({
        id: d.id,
        content: d.content,
        created_at: d.created_at,
        hidden: d.visible === false,
        author_hash: nick ? (await sha256Hex(salt + ":nick:" + nick)).slice(0, 16) : ""
      });
    }

    var questions = (questionsIn || []).map(function(q){
      return {
        id: q.id,
        stem: q.stem,
        options: parseOptions(q.options),
        published: q.published !== false,
        created_at: q.created_at
      };
    });

    var answers = [];
    for(var k = 0; k < answersIn.length; k++){
      var a = answersIn[k] || {};
      var who = a.display_name || a.student_hash || a.nickname || "";
      answers.push({
        question_id: a.question_id,
        student_hash: who ? (await sha256Hex(salt + ":nick:" + who)).slice(0, 16) : "",
        choice: a.choice,
        created_at: a.created_at
      });
    }

    /* 统计：按 question_id 聚合；同一昵称只计第一份，避免重复提交抬高分母 */
    var byQ = {};
    answersIn.forEach(function(a){
      var qid = String(a.question_id);
      (byQ[qid] = byQ[qid] || []).push(a);
    });
    var stats = Object.keys(byQ).map(function(qid){
      var rows = byQ[qid], seen = {}, counts = [0, 0, 0, 0], valid = 0;
      rows.forEach(function(r){
        var name = String(r.display_name || r.student_hash || r.nickname || "").trim();
        if(name){
          if(seen[name]) return;
          seen[name] = true;
        }
        var c = parseInt(r.choice, 10);
        if(c >= 0 && c < 4){ counts[c]++; valid++; }
      });
      var ratios = counts.map(function(n){ return valid ? +(n / valid).toFixed(4) : 0; });
      var ci = parseInt(correctAnswers[qid], 10);
      var correctRate = (!isNaN(ci) && ci >= 0 && ci < 4 && valid) ? +(counts[ci] / valid).toFixed(4) : null;
      return {
        question_id: parseInt(qid, 10) || qid,
        total: rows.length,
        valid: valid,
        counts: counts,
        ratios: ratios,
        correct_rate: correctRate
      };
    }).sort(function(x, y){ return String(x.question_id).localeCompare(String(y.question_id), undefined, {numeric:true}); });

    var meta = {
      schema_version: SCHEMA_VERSION,
      classroom_id: room,
      exported_at: exportedAt,
      source: "ClassFlow",
      privacy: "student_hash=sha256(salt+学号) 前 16 位；姓名已掩码；不写入原始学号、教师口令与正确答案",
      counts: {
        roster: roster.length, attendance: attendance.length,
        danmaku: danmaku.length, questions: questions.length, answers: answers.length
      }
    };

    var files = [
      {name:"meta.json", content: JSON.stringify(meta, null, 2)},
      {name:"roster.json", content: JSON.stringify(roster, null, 2)},
      {name:"attendance.json", content: JSON.stringify(attendance, null, 2)},
      {name:"danmaku.json", content: JSON.stringify(danmaku, null, 2)},
      {name:"questions.json", content: JSON.stringify(questions, null, 2)},
      {name:"answers.json", content: JSON.stringify(answers, null, 2)},
      {name:"stats.json", content: JSON.stringify(stats, null, 2)}
    ];
    for(var f = 0; f < files.length; f++){
      files[f].path = basePath + files[f].name;
      files[f].sha256 = await sha256Hex(files[f].content);
    }
    return {basePath: basePath, files: files, meta: meta, salt: salt};
  }

  function ghHeaders(token){
    return {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }
  function contentsUrl(owner, repo, path, branch){
    var encoded = String(path).split("/").map(encodeURIComponent).join("/");
    return "https://api.github.com/repos/" + encodeURIComponent(owner) + "/" +
      encodeURIComponent(repo) + "/contents/" + encoded + "?ref=" + encodeURIComponent(branch || "main");
  }
  async function request(url, opts){
    var r = await fetch(url, opts);
    var text = await r.text();
    var json = null;
    try { json = text ? JSON.parse(text) : null; } catch(e){}
    return {status: r.status, json: json, text: text};
  }
  async function getExisting(url, token){
    var res = await request(url, {headers: ghHeaders(token)});
    if(res.status === 200) return res.json;
    if(res.status === 404) return null;
    if(res.status === 401) throw new Error("PAT 无效或已过期");
    if(res.status === 403) throw new Error((res.json && res.json.message) || "没有权限或请求过于频繁");
    throw new Error("读取仓库失败：HTTP " + res.status);
  }

  async function uploadFiles(files, target, onProgress){
    if(!target || !target.owner || !target.repo || !target.token){
      throw new Error("缺少目标仓库（owner/repo）或 PAT");
    }
    var owner = target.owner, repo = target.repo, branch = target.branch || "main", token = target.token;
    var retryDelay = target.retryDelay == null ? 300 : target.retryDelay;
    var results = {uploaded: [], skipped: [], failed: []};
    for(var i = 0; i < files.length; i++){
      var f = files[i];
      if(onProgress) onProgress({index: i, total: files.length, path: f.path, status: "start"});
      try {
        var url = contentsUrl(owner, repo, f.path, branch);
        var current = await getExisting(url, token);
        if(current && current.content){
          var oldHash = await sha256Hex(fromBase64(current.content));
          if(oldHash === f.sha256){
            results.skipped.push(f.path);
            if(onProgress) onProgress({index: i, total: files.length, path: f.path, status: "skipped"});
            continue;
          }
        }
        var sha = current && current.sha;
        var attempt = 0;
        while(true){
          var res = await request(url, {
            method: "PUT",
            headers: ghHeaders(token),
            body: JSON.stringify({
              message: "chore(archive): " + f.path,
              content: toBase64(f.content),
              branch: branch,
              sha: sha
            })
          });
          if(res.status === 200 || res.status === 201){
            results.uploaded.push(f.path);
            if(onProgress) onProgress({index: i, total: files.length, path: f.path, status: "uploaded"});
            break;
          }
          if(res.status === 409 && attempt < 3){
            attempt++;
            var again = await getExisting(url, token);
            sha = again && again.sha;
            await sleep(retryDelay * attempt);
            continue;
          }
          if((res.status === 403 || res.status === 429 || res.status >= 500) && attempt < 3){
            attempt++;
            await sleep(retryDelay * attempt);
            continue;
          }
          throw new Error((res.json && (res.json.message || res.json.error)) || ("HTTP " + res.status));
        }
      } catch(err){
        results.failed.push({path: f.path, error: err && err.message ? err.message : String(err)});
        if(onProgress) onProgress({index: i, total: files.length, path: f.path, status: "failed"});
      }
    }
    return results;
  }

  async function archive(input, target, opts){
    opts = opts || {};
    var snapshot = await buildSnapshot(input, opts);
    var upload = await uploadFiles(snapshot.files, target, opts.onProgress);
    return {snapshot: snapshot, upload: upload};
  }

  var api = {
    version: "1.0.0",
    buildSnapshot: buildSnapshot,
    uploadFiles: uploadFiles,
    archive: archive,
    sha256Hex: sha256Hex,
    maskName: maskName,
    studentHash: function(no, salt){ return sha256Hex((salt || DEFAULT_SALT) + ":" + String(no)).then(function(h){ return h.slice(0, 16); }); },
    maskNamePublic: maskName
  };
  if(typeof window !== "undefined") window.ClassFlowArchive = api;
  if(typeof module !== "undefined" && module.exports) module.exports = api;
})();
