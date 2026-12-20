# CHANGELOG

> 记录本次期末上机优化（v1.0 → v1.1）的改动文件、原因、验证命令与结果。
> 验证环境：Windows 11、Node.js v24.14.0、Chrome；云端验证一律使用本地 mock，未触碰线上生产数据。

## 2026-12-18（Week 15）

| 日期 | 改动文件 | 改动原因 | 验证命令 | 结果 |
|---|---|---|---|---|
| 12-18 | `classflow.js` | 名单导入静默容错（P1）：新增 `validateRoster`、全量预览、行号/重复/格式提示、专业缺省“未填写”、成功/跳过汇总 | `node --check classflow.js`；`node tests/run-tests.mjs` A1 段 | ✅ 语法通过；A1 8 项断言通过 |
| 12-18 | `classflow.js` | 答题统计维度单一（P4）：新增加权统计、正确率、CSV 导出、空状态、重复提交去重 | `node tests/run-tests.mjs` A4 段 | ✅ A4 10 项断言通过 |
| 12-18 | `classflow-cloud.js` | 教师身份明文口令（P2）：改为加盐 SHA-256 摘要 + 常量时间比较；界面说明安全边界 | `node tests/run-tests.mjs` A3 段；源码 grep | ✅ 4 项断言通过；明文口令已移除 |
| 12-18 | `classflow-cloud.js`、`classflow.js` | 轮询失败无感（P5）：失败计数/降级提示/退避/停止空转/可见性补拉/游标持久化/去重 | `node tests/run-tests.mjs` A2 段；`node tests/mock-selftest.mjs` | ✅ A2 8 项、mock 17 项通过 |
| 12-18 | `classflow-archive.js`（新增） | 课堂过程数据入仓（P3）：7 个脱敏 JSON 快照、字段规范、目标仓库可配置、sha 幂等与 409 重试 | `node tests/run-tests.mjs` A5 段 | ✅ A5 12 项断言通过 |
| 12-18 | `classflow.js`（归档入口）、`classflow-demo.html`（新增）、`demo.css`（新增） | 提供教师端归档入口与本地实测页；脚本顺序加入 archive 模块 | `node --check classflow.js`；浏览器打开 `classflow-demo.html` | ✅ 语法通过；页面实测由学生现场补做 |
| 12-18 | `tests/run-tests.mjs`（新增）、`tests/mock-selftest.mjs`（新增） | 自动化回归与 mock 自测，覆盖 A1–A5 | `node tests/run-tests.mjs`；`node tests/mock-selftest.mjs` | ✅ 45/0、17/0 |
| 12-18 | `04-详细设计.md`（新增） | 阶段四交付：ER、DDL、入仓规范、时序、线框、状态图、安全与公平 | `node tools/check-refs.mjs 01-规划与可行性.md 02-需求分析.md 03-总体设计.md 04-详细设计.md` | ✅ 编号无断链（FR/UC/TC/NFR/US） |

## 2026-12-18（Week 16 交付准备）

| 日期 | 改动文件 | 改动原因 | 验证命令 | 结果 |
|---|---|---|---|---|
| 12-18 | `06-测试报告.md`（新增） | 阶段六：20 条测试用例、执行记录、4 个缺陷、6 条回归 | `node tests/run-tests.mjs`；`node --check` | ✅ 45/0；语法通过；UI 实测待现场 |
| 12-18 | `07-部署交付.md`（新增） | 阶段七：交付流程、入仓规范、sharecode 传递、Issue 模板、回滚、监控、时间日志 | 文档核对 | ✅ 已完成；现场演示记录待填写 |
| 12-18 | `08-AI交互过程证明.md`、`08-AI交互过程证明/`（新增） | 全程 AI 交互证明：工具/时间、原始提问、人机分工、采纳/修改/弃用、核验记录 | 会话日志提取 + 本地运行记录 | ✅ 原始记录索引完成；源码/文档中无明文凭据 |
| 12-18 | `classflow.js`、`classflow-demo.html` | 独立实测页缺少 `html教材/` 导致练习链接 404：实测页配置 `__CF_BASE_HREF__` 指向课程在线教材，原教材页路径逻辑不变 | 在线教材地址检查；`node --check classflow.js` | ✅ 课程在线 ch01 可访问；语法通过 |
| 12-18 | `classflow.js`、`classflow-demo.html` | 实测页自动加载仓库根目录名单：支持 `__CF_ROSTER_URL__` 配置，demo 页指向 `选课名单.json` | `node --check classflow.js` | ✅ 语法通过；仓库根目录名单可被“从仓库载入”读取 |

## 2026-12-11（Week 14）

| 日期 | 改动文件 | 改动原因 | 验证命令 | 结果 |
|---|---|---|---|---|
| 12-11 | `01-规划与可行性.md`（新增） | 阶段一：6 条痛点、MoSCoW、四维可行性、风险/里程碑 | 人工核对 + `node tools/scan-baseline.mjs baseline` | ✅ 证据清单生成 |
| 12-11 | `02-需求分析.md`（新增） | 阶段二：12 用例、6 用户故事、20 FR、9 NFR、追踪矩阵 | `node tools/check-refs.mjs` | ✅ 0 处编号断链 |
| 12-11 | `03-总体设计.md`（新增） | 阶段三：架构、模块、技术选型、接口清单 | 同上 | ✅ 0 处编号断链 |
| 12-11 | `classflow-demo.html`、`mock-cloud.js` | 教师要求实测但禁止写生产数据：增加本地 mock 与基线实测页 | 浏览器实测 + mock 自测 | ✅ mock 17 项通过 |

## 建议 Commit 信息（按语义拆分）

```
docs(d1-d3): 完成规划、需求与总体设计，建立 FR/UC/TC 编号体系
test: 增加本地 mock 与基线实测页，实测全程不触碰生产数据
feat(classflow): 名单校验与统计增强，导入汇总显示成功/跳过行数
fix(classflow-cloud): 轮询去重、降级与可见性补拉；教师口令哈希化
feat(archive): 课堂数据脱敏快照入仓，支持幂等上传与重试
docs(d4-d5): 完成详细设计与实施说明，补充自动化测试与 CHANGELOG
```

## 兼容性说明

- v1.0 五类功能均保留：名单导入、考勤标记、上传、弹幕、练习；
- `classflow.js`、`classflow-cloud.js` 语法检查均通过；
- 新增脚本 `classflow-archive.js` 为独立模块，未引入时只影响归档入口（会提示模块未加载），不影响原五类功能；
- 本地 mock 仅在 `?mock=1` 或 `window.__CF_MOCK__ === true` 时启用，生产页面默认不加载。

## 已知限制（详见 05-实施成果/说明.md）

1. 教师口令哈希仍属前端校验，不能替代服务端鉴权；
2. 答卷去重客户端标记为主，服务端唯一约束为设计稿；
3. 正确率依赖教师本机保存的正确答案；
4. 归档目标仓库/PAT 需教师手动填写，PAT 不落盘；
5. 生产云端未实测，所有云端写操作验证均使用本地 mock 与测试课堂号。
