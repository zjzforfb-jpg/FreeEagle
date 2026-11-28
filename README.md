<div align="center">
  <img src="./build/icon.png" width="110" alt="FreeEagle" />
  <h1>FreeEagle</h1>
  <p><strong>免费开源的剪辑师本地全能素材库（Eagle 开源平替）</strong></p>
  <p>专为视频剪辑师打造的本地 / 外置硬盘素材管理与极速试听工作台 — 支持音乐、音效、视频、图片、PDF 统一管理，支持原版 Eagle <code>.library</code> 无损迁移。</p>

  <p>
    <a href="https://github.com/zjzforfb-jpg/FreeEagle/releases/latest">
      <img src="https://img.shields.io/github/v/release/zjzforfb-jpg/FreeEagle?label=Download%20macOS&color=2563eb" alt="Download Release" />
    </a>
    <img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="MIT License" />
    <img src="https://img.shields.io/badge/Platform-macOS%20(Electron)-black.svg" alt="macOS" />
    <img src="https://img.shields.io/badge/React-19-61dafb.svg" alt="React 19" />
  </p>
</div>

---

## 📸 界面预览

### 音频工作台 & 波形高潮试听（深灰主题）
![FreeEagle 音频工作台与波形高潮试听](./docs/screenshots/01-music-workspace.png)

### 视频 / 图片网格视图 & 多维色板筛选
![FreeEagle 视频网格与主色调高级筛选](./docs/screenshots/02-grid-filter.png)

<details>
<summary>查看更多界面截图（AI 批量打标 / 偏好设置中心 / 明亮浅色主题）</summary>

#### AI 智能分析与批量打标
![AI 智能分析与批量打标](./docs/screenshots/03-ai-tagging.png)

#### 偏好设置中心（5 套主题 & 存储 / 词表管理）
![偏好设置中心](./docs/screenshots/04-settings-center.png)

#### 明亮浅色主题
![明亮浅色主题](./docs/screenshots/05-light-theme.png)

</details>

---

## ✨ 核心特性

- **原地索引，绝不复制原文件**
  - 完美适配外置移动硬盘与数万级素材库，本地仅存储轻量 SQLite 索引与缓存，原文件保持原位不动。
- **原版 Eagle `.library` 无损直读导入**
  - 直接读取 `.library` 内部 JSON 元数据，完整保留原有标签、时长、BPM、星级、备注、主色调与缩略图，几万条素材秒级导入，并自动智能区分 **音乐 (BGM)** 与 **音效 (SFX)**。
- **全媒体管理 + 60fps 双视图虚拟滚动**
  - 统一管理 **音乐 / 音效 / 视频 / 图片 / PDF**，列表模式与卡片模式均内置虚拟滚动，30,000+ 素材下丝滑切换不卡顿。
  - 支持多选、拖拽调整列宽、标签列横向自由滑动、列表行内直接编辑剪辑备注。
- **剪辑师专属音频试听引擎**
  - Canvas 自适应波形图，窗口缩放自动重排，支持点击与按住鼠标连续拖动进度（Scrubbing）。
  - **高潮起播模式**：开启后切歌自动跳过安静前奏，智能定位波形最大能量段（或自定义 20%/30%/40%）直接试听，3 秒盲选 BGM。
  - **时间点标记（Marker）**：可在波形条上打标旗记录鼓点爆发/副歌位置，点击秒跳。
  - **原生文件拖入剪辑软件**：支持单选与多选后，直接鼠标按住拖入 **剪映 / Premiere Pro / Final Cut Pro / Finder**。
- **视频与图片深度预览**
  - 视频自动调用 `ffmpeg` 生成封面与 6 帧雪碧图，鼠标在卡片上左右划动即可预览画面。
  - 全屏灯箱支持图片滚轮无级缩放平移、5 色主色调提取与复制 HEX；视频支持倍速、`,` / `.` 逐帧步进、A-B 循环与当前帧截图。
- **Eagle 经典高效检索与整理**
  - **高级多维筛选**：多标签 `AND / OR / NOT` 组合、Eagle 色板主色调搜图、格式、时长、星级、横竖屏比例。
  - **智能文件夹 & 一物多夹**、**`⌘J` 快速跳转**、**`T` 快速打标签**、**`⌘C` 复制真实文件**、**`⌘V` 剪贴板截图入库**。
  - **标签管理中心 & 素材库体检**：支持标签合并、重复素材一键合并所有标签（不删原文件）、HTML 伪装假音频/损坏文件一键清理。
- **AI 智能风格打标**
  - 内置剪辑师标准词表（情绪 / 场景 / 节奏 / 风格 / 音效分类，可在设置中自定义），支持 **DeepSeek / OpenAI 兼容接口 / 本地 Ollama** 批量语义打标，同时提供基于 `ffmpeg` 的**零成本离线声学分析 + 自动标高潮点**。
- **偏好设置中心（`⌘,`） & 5 套主题**
  - 深灰 / 纯黑 OLED / 蓝灰专业 / 暖暗护眼 / 明亮浅色主题，支持数据库一键备份、缓存清理与元数据 JSON 导出。

---

## ⌨️ 常用快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Space` | 播放 / 暂停音频（或开关图片/视频灯箱） |
| `↑` / `↓` | 切换上/下一条素材 |
| `←` / `→` | 快退 / 快进（默认 10 秒，可在设置调整） |
| `1` ~ `5` | 给选中素材快速打 1~5 星 |
| `F` | 收藏 / 取消收藏 |
| `T` | 打开快速打标签浮窗 |
| `⌘ F` | 聚焦顶部搜索框 |
| `⌘ J` | 快速跳转文件夹 / 标签 / 智能文件夹 |
| `⌘ C` | 复制真实文件到剪贴板（可直接粘贴到剪映 / Finder） |
| `⌘ V` | 将剪贴板截图直接入库 |
| `⌘ A` | 全选当前列表素材 |
| `⌘ ,` | 打开偏好设置 |

---

## 📦 下载安装（macOS）

前往 **[Releases 页面](https://github.com/zjzforfb-jpg/FreeEagle/releases/latest)** 下载最新的 `FreeEagle-*-macOS-arm64.zip`（适用于 Apple Silicon M1/M2/M3/M4）：

1. 解压后将 `FreeEagle.app` 拖入「应用程序（`/Applications`）」目录。
2. 由于开源预编译包采用本地 Ad-hoc 签名，如首次打开提示「已损坏，无法打开」或无法验证开发者，请在终端执行以下命令后重新打开即可：

```bash
xattr -cr /Applications/FreeEagle.app
```

---

## 🚀 本地开发与打包

### 环境要求
- **Node.js** 20+
- **ffmpeg / ffprobe**（可选，推荐通过 Homebrew 安装 `brew install ffmpeg`，用于音视频时长探测、视频雪碧图抽帧与本地声学分析）

### 运行与构建

```bash
# 1. 克隆仓库
git clone https://github.com/zjzforfb-jpg/FreeEagle.git
cd FreeEagle

# 2. 安装依赖
npm install

# 3. 启动生产构建预览
npm start

# 4. 开发模式（Vite 热更新 + Electron）
npm run dev

# 5. 打包独立 macOS FreeEagle.app（输出至 release/FreeEagle.app）
npm run package:mac
```

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 免费开源，欢迎 Star、Fork 与贡献 PR。
