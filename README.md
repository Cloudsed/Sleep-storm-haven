# 孤屿 · 雨夜 — STORM HAVEN

> 世界很吵。雨把一切洗得很安静。  
> *The world is loud. Rain washes it quiet.*

[English README](./README_EN.md) · MIT License · 单文件离线直开 · Three.js (WebGL2) + Web Audio API

![二楼听雨台 — 玻璃天窗与波纹铁皮顶](./preview/03-terrace.png)

**孤屿 · 雨夜（Storm Haven）** 是一款在浏览器里直接运行的第一人称 **实时 3D 听雨助眠空间**。  
架在黑色风暴海面上的高桩木屋、炉火与湿窗、二楼开放露台上的**玻璃天窗**与**波纹铁皮顶**、跨海绳桥对岸的**芭蕉叶棚与海蚀岩洞**、随手撑起的**大伞与随身小伞**——走到不同的屋檐下，同一场雨会敲出截然不同的声音。

无需安装客户端、无需联网，单个 HTML 文件即可离线打开。戴上耳机、调好助眠定时、切到后台自动零帧停绘省电听雨，今晚好好睡一觉。

---

## 实景预览

| 二楼听雨台（玻璃顶 / 铁皮顶） | 炉火之内（壁炉与湿窗） |
| :---: | :---: |
| ![二楼听雨台](./preview/03-terrace.png) | ![炉火之内](./preview/02-hearth.png) |

| 岩下叶棚（雨打芭蕉与岩洞） | 雨霁与助眠调音台（P） |
| :---: | :---: |
| ![岩下叶棚](./preview/04-refuge.png) | ![雨霁与助眠调音台](./preview/07-mixer.png) |

---

## 核心特性

- **7 大实时 3D 雨夜场景**（数字键 `1`–`7` 随时切换，天气、云层、浪况、光影与音景联动）：
  1. **夜雨孤岛 / Arrival** — 高桩木屋、暖光外廊、暴雨海面与远海孤悬灯塔。
  2. **炉火之内 / Hearth** — 噼啪柴火、湿润木窗与屋顶雨声；走到窗前按 `E` 可推开木窗让风雨灌入。
  3. **伞下听潮 / Under the Umbrella** — 坐在外廊旧大伞下听雨打伞布、观风暴涌浪。
  4. **深渊之邻 / The Abyss** — 极深暗海、远雷与浪谷间若隐若现的巨大轮廓。
  5. **雨霁 / After the Rain** — 风暴退去，晨光透云，远近层叠的海岸山脉与丝滑海面。
  6. **岩下叶棚 / The Refuge** — 走过摇晃的跨海木绳桥，探索三层海蚀巨石营地：芭蕉叶棚、可搬动木凳、风铃与干爽烛光岩洞。
  7. **二楼听雨台 / Upper Terrace** — 沿屋外木梯登上二楼开放露台，左右分别设有**玻璃天窗亭**与**波纹铁皮棚**，坐下即可实时对比玻璃雨声与铁皮雨声。
- **按位置与物理遮挡实时变化的材质雨声**：
  - 室内木屋檐雨 / 玻璃天窗雨 / 波纹铁皮棚雨 / 芭蕉叶棚雨 / 大伞与随身小伞伞布雨 / 岩洞回响滴水。
  - 随身小伞（`G`）内置物理淋雨判定：在室内、岩洞或任何屋檐/大伞下撑起不会误播雨打伞声，走入露天雨幕才真正发声。
- **为助眠而设计的贴心细节**：
  - **听雨调音台（`P`）**：6 套助眠雨境预设（细雨润眠 / 檐下暴雨 / 伞下听潮 / 芭蕉夜雨 / 深洞听雨 / 极简纯雨）+ 7 轨独立滑块（雨幕、材质打击感、暖度、海风浪声、炉火、远雷、混响）。
  - **助眠定时渐弱**：15 / 30 / 45 / 60 / 90 分钟定时，最后 60 秒音量与亮度平滑渐弱至静谧。
  - **护眼暗屏（`N`）**：一键压暗画面保护夜间视力。
  - **后台省电听雨（0% GPU）**：切换到其他窗口、最小化浏览器或锁屏时，自动完全停止 3D 渲染循环，仅保留原生 Web Audio 音频与助眠定时，挂机听白噪音极低功耗。
- **流畅体验与离线运行**：
  - 启动页具备实时分阶段加载进度条，后台提前预烘焙音频缓冲与着色器，点击「推门而入」毫秒级无卡顿进入。
  - 支持 `vite-plugin-singlefile` 打包成单个离线 `StormHaven.html`，双击即玩，零外部网络请求。

---

## 快速开始

### 方式一：直接体验（推荐）

前往 [Releases](../../releases) 下载最新离线包，解压后双击 `StormHaven.html`（或 `启动孤屿雨夜.bat`），使用最新版 Chrome / Edge 打开即可。

### 方式二：本地开发与打包

```bash
pnpm install
pnpm dev            # 本地开发服务器 http://127.0.0.1:5173
pnpm build          # 常规静态构建 -> dist/
pnpm build:single   # 单文件离线构建 -> dist-single/index.html
```

---

## 操作按键

| 按键 | 功能 |
| --- | --- |
| `W A S D` | 在木廊、楼梯、二楼露台、绳桥、岩台与岩洞中自由行走 |
| `鼠标 / 拖拽` | 环顾四周（点击画面锁定视角，`Esc` 释放） |
| `Space` / `C` | 跳跃 / 蹲下 |
| `E` | 坐下 / 起身、开关木窗、搬动木凳、点灯、拨风铃、捡贝壳 |
| `U` | 撑开 / 收起一楼外廊大伞 |
| `G` | 撑开 / 收起随身小伞（仅淋雨时触发雨打伞面声） |
| `P` | 打开 / 收起听雨调音台与助眠定时 |
| `N` | 切换护眼暗屏模式 |
| `F` / `Shift+F` | 开关手电筒 / 全屏切换 |
| `L` | 开关油灯 |
| `1` – `7` | 快速切换七大场景 |
| `H` | 隐藏 / 唤回全部界面 |
| `M` | 静音 / 恢复声音 |
| `按住 Alt` | 临时唤出鼠标操作界面，松开回到第一人称 |

---

## 替换为你自己的实录雨声

项目内置了一键替换脚本 `scripts/replace-custom-audio.mjs`（需安装 `ffmpeg`），可将你自己录制的 `.wav` / `.mp3` / `.flac` / `.m4a` 雨声自动裁剪、高通去低频杂音、响度平衡并编码为 48 kHz 立体声 Opus 内联进项目：

```bash
node scripts/replace-custom-audio.mjs \
  --tin "./my-tin-roof-rain.wav" \
  --glass "./my-glass-window-rain.wav" \
  --umbrella "./my-umbrella-rain.wav"

pnpm build && pnpm build:single
```

支持参数：`--umbrella`（伞布）、`--tarp`（天幕防水布）、`--tent`（芭蕉叶/帐篷）、`--glass`（玻璃天窗）、`--tin`（波纹铁皮顶），可选 `--start <秒>` 与 `--duration <秒>`。

---

## 开源素材署名（CC0 1.0 Public Domain）

所有程序化 3D 场景、GLSL 着色器、程序化贴图与核心声景均在运行时生成；少量实录质感叠加层选用 CC0 公共领域素材并已内联（无需联网）：

| 类型 | 素材 | 作者 | 来源 / 许可 |
| --- | --- | --- | --- |
| 伞布雨声 | Rain Under an Umbrella (2679) | Pierre SIBANARCO | BigSoundBank · CC0 1.0 |
| 天幕雨声 | Rain on plastic tarpaulin (1292) | Joseph SARDIN | BigSoundBank · CC0 1.0 |
| 帐篷/叶棚雨声 | Rain and thunder in a tent (0820) | Joseph SARDIN | BigSoundBank · CC0 1.0 |
| 玻璃天窗雨声 | Heavy rain on skylight window (718977) | clement.bernardeau | Freesound · CC0 1.0 |
| 铁皮屋顶雨声 | Rain on Tin Shed Roof (771981) / Tin Roof (521773) | Sassaby / MrFossy | Freesound · CC0 1.0 |
| 海岸岩石材质 | coast_sand_rocks_02 | Rob Tuytel | Poly Haven · CC0 1.0 |

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源，欢迎 Star、Fork、二创或替换为属于你自己的雨夜录音。
