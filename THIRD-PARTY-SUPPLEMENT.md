# 圆桌 0.4.0 · 第三方组件与许可补充说明

本文随 [v0.4.0 源码](https://github.com/GOdpen/Roundtable/tree/v0.4.0) 和 Windows x64 便携版提供。各组件保留各自的版权与许可声明。圆桌本体的许可安排见 [README 的源码清单与致谢](https://github.com/GOdpen/Roundtable/blob/v0.4.0/README.md#源码清单与致谢)，本说明不为圆桌本体、插画或其他素材另行授予许可。

## 内置画室

感谢 [@xyy123456987-coder](https://github.com/xyy123456987-coder) 和 [DragonInk 龙墨画室](https://github.com/xyy123456987-coder/DragonInk) 的各位贡献者。圆桌沿用其笔迹、工程和笔顺回放约定。上游基准为 [208de5bf4f88d773ed8fcfc89f7dd62f67df0e17](https://github.com/xyy123456987-coder/DragonInk/commit/208de5bf4f88d773ed8fcfc89f7dd62f67df0e17)。

Copyright 2026 DragonInk contributors. 龙墨原作及修改版按 [GPL-3.0-only](https://github.com/GOdpen/Roundtable/blob/v0.4.0/ink/LICENSE) 提供，不附带任何担保。

[2026 年 12 月 29 日的集成记录](https://github.com/GOdpen/Roundtable/blob/v0.4.0/ink/NOTICE.md) 说明了笔刷、分层和实况模块的来源。圆桌集成版把单页轨迹数量上限从 5 万条提高到 50 万条，支持逐点压力、单笔压力曲线，调整了批量写入与笔顺回放。实际容量受内存、画幅和文件大小限制。

- [画室引擎](https://github.com/GOdpen/Roundtable/tree/v0.4.0/ink/engine) 中的 `oil.js` 与 `media.js` 来自本地 OilInk，加入分层颜料覆盖率输出。`title.js`、`brush.js` 和 `force.js` 使用本地 PosterInk 的题字与笔压逻辑。[实况模块](https://github.com/GOdpen/Roundtable/tree/v0.4.0/ink/live) 从本地 InkLab 适配。组件来源和修改范围以画室声明为准。
- `hanzi.js` 含 DragonInk 所附 Hanzi Writer Data 笔画中线数据，保留 [Arphic Public License](https://github.com/GOdpen/Roundtable/blob/v0.4.0/ink/licenses/hanzi-writer-data-ARPHICPL.TXT.txt)。
- `psd.js` 为 DragonInk 所附 PSD 写入组件，包含 [ag-psd](https://github.com/GOdpen/Roundtable/blob/v0.4.0/ink/licenses/ag-psd-LICENSE.txt)、[pako](https://github.com/GOdpen/Roundtable/blob/v0.4.0/ink/licenses/pako-LICENSE.txt) 和 [base64-js](https://github.com/GOdpen/Roundtable/blob/v0.4.0/ink/licenses/base64-js-LICENSE.txt)。

在便携包中，画室声明、GPLv3 全文及第三方许可分别位于 `resources/app/ink/NOTICE.md`、`resources/app/ink/LICENSE` 和 `resources/app/ink/licenses/`。画室接入代码位于 [electron](https://github.com/GOdpen/Roundtable/tree/v0.4.0/electron) 与 [src/painting](https://github.com/GOdpen/Roundtable/tree/v0.4.0/src/painting)。

## Windows 运行时与构建

便携目录根部的 `LICENSE` 是 Electron 的许可，`LICENSES.chromium.html` 收录 Chromium 组件声明，`THIRD-PARTY-NOTICES.txt` 收录前端依赖声明。下文补列字体许可与 Punycode.js 的对应原文。

从源码构建需要 Windows x64、兼容的 Node.js 22.12.0 或更高版本（建议 24 LTS）、npm 和 Windows PowerShell 5.1。依赖见 [package.json](https://github.com/GOdpen/Roundtable/blob/v0.4.0/package.json) 与 [package-lock.json](https://github.com/GOdpen/Roundtable/blob/v0.4.0/package-lock.json)。在源码根目录依次运行 `npm ci`、`npm run portable` 和 `npm run audit:local`。保留 npm 平台可选依赖。首次构建可能联网下载依赖和 Electron 43.10.1 运行时。

## KaTeX 0.19.1 与数学字体

KaTeX 程序的 MIT 许可见便携包的 `THIRD-PARTY-NOTICES.txt`。数学字体按 SIL Open Font License 1.1 提供。以下版权信息与保留字体名称取自 `resources/app/dist/assets/` 下的 KaTeX TTF 字体名称表。各字族包含的字重和样式共用对应的保留名称。

```text
Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)
Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),

Reserved Font Names:
KaTeX_AMS
KaTeX_Caligraphic
KaTeX_Fraktur
KaTeX_Main
KaTeX_Math
KaTeX_SansSerif
KaTeX_Script
KaTeX_Size1
KaTeX_Size2
KaTeX_Size3
KaTeX_Size4
KaTeX_Typewriter

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license available with a FAQ at:
http://scripts.sil.org/OFL
```

### SIL Open Font License 1.1 原文

```text
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded, 
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Punycode.js 2.3.1

下列 MIT 许可原文取自随构建依赖 `punycode.js` 提供的 `LICENSE-MIT.txt`。

```text
Copyright Mathias Bynens <https://mathiasbynens.be/>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
