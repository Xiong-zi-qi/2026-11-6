# ISAD 期末上机 · ClassFlow 课堂互动系统 v1.1

学号：2503408067　姓名：熊梓淇

课程：信息系统分析与设计（ISAD）

本项目基于课程仓库 `DSDH-ar/ISAD` 的 ClassFlow v1.0 原型，按信息系统生命周期完成规划、需求、设计、实施、测试与交付，重点做了五项增量优化：名单导入健壮性、答题统计增强、教师身份哈希化、轮询可靠性、课堂数据归档入仓。

## 交付物

| 编号 | 交付物 | 文件 |
|---|---|---|
| D1 | 规划与可行性 | [01-规划与可行性.md](01-规划与可行性.md) |
| D2 | 需求分析 | [02-需求分析.md](02-需求分析.md) |
| D3 | 总体设计 | [03-总体设计.md](03-总体设计.md) |
| D4 | 详细设计 | [04-详细设计.md](04-详细设计.md) |
| D5 | 实施成果 | [05-实施成果/说明.md](05-实施成果/说明.md)、[CHANGELOG.md](CHANGELOG.md) |
| D6 | 测试报告 | [06-测试报告.md](06-测试报告.md) |
| D7 | 部署交付 | [07-部署交付.md](07-部署交付.md) |
| D8 | AI 交互过程证明 | [08-AI交互过程证明.md](08-AI交互过程证明.md) · [原始记录](08-AI交互过程证明/README.md) |

## 运行与验证

```bash
node --check classflow.js
node --check classflow-cloud.js
node --check classflow-archive.js

node tests/run-tests.mjs        # 45 项自动化断言
node tests/mock-selftest.mjs    # 17 项 mock 自测
```

浏览器实测页：`classflow-demo.html`（强制本地 mock，不触碰生产数据）。部署到 GitHub Pages 后地址为：

`https://xiong-zi-qi.github.io/2026-11-6/classflow-demo.html`

## 数据边界

- 所有云端互动验证使用 `mock-cloud.js`，未对线上生产数据执行写入/删除；
- 课堂数据归档生成脱敏 JSON（学号哈希、姓名掩码、题目不含正确答案）；
- 仓库不包含 GitHub PAT、云端密钥或明文教师口令。

## AI 使用

AI 交互过程、原始对话记录、人机分工与核验过程见 [08-AI交互过程证明.md](08-AI交互过程证明.md)。
