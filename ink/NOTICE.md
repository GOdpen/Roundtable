# 圆桌内置画室

画室沿用 [DragonInk 龙墨画室](https://github.com/xyy123456987-coder/DragonInk/tree/208de5bf4f88d773ed8fcfc89f7dd62f67df0e17) 的笔迹、工程和笔顺约定。感谢 @xyy123456987-coder 和各位 DragonInk 贡献者。

Copyright 2026 DragonInk contributors. 龙墨原作和修改版按 [GPL-3.0-only](LICENSE) 提供，不附带任何担保。本组件仅随圆桌提供。上述项目链接标明最初上游版本，后续笔刷和分层改造由本地开发者完成。

## 2026 年 12 月 29 日的圆桌集成改动

- engine/pen.js 提取本地修改版的画笔函数。保留无压力笔迹的绘制路径，并接入 PosterInk 的曲线和逐点压力。engine/stroke-limits.js 延用本地对上游的扩容，单页至多 50 万条轨迹。这是数量上限，实际容量也受内存和文件大小约束。
- engine/compositor.js、page.html 接入离线的 Electron 画布。另在独立画布合成批注示意图，保留原作图层和轨迹。来自本地 OilInk 的 oil.js 和 media.js 增加独立图层的颜料覆盖率输出。水墨和水彩使用原有的透明颜料层。xuan.js、watercolor.js、mark-fields.js、trace.js 保留原画材计算和笔路规划。title.js 从本地 PosterInk 分离题字排版，brush.js 和 force.js 沿用其笔压与运笔计算。
- live/registry.cjs 和 job.cjs 从本地 InkLab 配套实况模块适配，支持限定区域和本地绘画操作；live/examples/moon.json 仅供历史作业兼容，不再提供新建示例入口。画师、工程管理、图层与导出由上级 electron/ink*.cjs 接入。

## 随附第三方文件

- engine/hanzi.js 为 DragonInk 所附 Hanzi Writer Data 笔画中线数据，保留原数据和头部，按 [Arphic Public License](licenses/hanzi-writer-data-ARPHICPL.TXT.txt) 单独分发。
- engine/psd.js 保留 DragonInk 的 PSD 写入组件，含 [ag-psd](licenses/ag-psd-LICENSE.txt)、[pako](licenses/pako-LICENSE.txt) 和 [base64-js](licenses/base64-js-LICENSE.txt)。各组件遵循自身许可。
