# Audiobookshelf for Dopame OS

在 Dopame OS 上管理本地有声书、扫描封面和章节、播放 MP3 并保存收听进度。

## 原项目

[Audiobookshelf v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0) 由 advplyr 和上游贡献者维护，采用 GPL-3.0。子模块 `upstream/` 固定在 `1430c9fc642d586ff91c8d4cbed20aab2c47e473`。保留上游的 Nuxt 界面、Express 服务、SQLite 模型、媒体扫描器和播放会话，并在构建时应用 Dopame 补丁。[上游许可证](LICENSE)

## 改了什么

- [窗口与私有书库](patches/0001-dopame-window-and-private-library.patch) 要求首次设置管理员密码。创建书库时自动分配应用数据目录中的独立文件夹，上传页继续使用上游的文件选择和扫描流程。
- [直接播放与进度](patches/0002-direct-play-and-progress.patch) 让桌面播放器直接加载上游媒体端点，通过 HTTP Range 播放和跳转。播放中每四秒同步进度，跳转和暂停时也会同步，并在系统发出关窗请求时提交播放会话。
- [Dopame 启动层](src/server.js) 启动随包的上游服务。SQLite、媒体文件及封面分别保存在应用数据目录的 `config/`、`libraries/` 和 `metadata/`。应用重启和重新构建均读取原数据。

## 服务和构建

目标为 Star Hunter 的 Linux x86_64 Dopame 桌面。Audiobookshelf 使用 Dopame 分配的私有 `3000.sock`。包内包含 Node.js 24.23.0、SQLite 的 Node-API 绑定 5.1.7，以及 FFmpeg 和 FFprobe 8.1.4。评测机可离线启动，宿主需要 Dopame 运行时和 `tar`。

在 Linux x86_64（Windows 上可以用 WSL Ubuntu）安装 Bun 1.4.5 与 acdev 1.2.3。首次构建需要访问源码与依赖下载源，并准备 `git`、`curl`、`patch`、`tar`、`xz` 和 `gzip`。CI 的 acdev 安装步骤附带校验和。[构建工作流](.github/workflows/check.yml)

```sh
git submodule update --init
bun install --frozen-lockfile
bun run stage
acdev check --platform linux
acdev build
bun run test
acdev dev
```

`.acde/` 是可交给 Dopame 安装器的应用包目录。已有媒体文件始终通过应用的 Upload Media 页导入。此次验收覆盖 MP3 直接播放。依赖 MediaSource 的 HLS 播放不适用于目标运行时。

## 核心功能怎么验

1. 初次打开应用时设置管理员密码，登录后进入 **Settings → Libraries → Add Library**。输入名称并选择 **Books**。创建成功后，书库设置显示应用数据目录下分配的路径。
2. 点 **Upload Media → Choose files**，选一段带封面和章节的 MP3，点 **Upload**。等待自动扫描，或在书库点 **Scan Library**。打开书详情，核对提取出的封面、作者和章节。评测样本可用自己的 MP3 替换。
3. 点击 **Play**，在 **View chapters** 选择下一章，确认时间发生跳转。收听几秒后关闭应用，再打开同一本书并点击续播，确认从保存位置开始。
4. 书详情页点 **Edit**，变更标题及 **Authors**，按 **Enter** 提交作者标签，再点 **Save & Close**。返回书库和重开后应显示修改结果。
5. 书详情页点 **More → Collections**，填入合集名并点击 **Create**。从左侧 **Collections** 打开新合集，确认书已加入。

`bun run test` 使用临时应用数据启动安装包后端，生成含封面和三个章节的样本，并检查管理员口令、上传扫描、Range 字节和重启后的收听进度、元数据和合集。它和上述桌面验收可分别执行。

## AI 工具与第三方来源

使用 Codex 辅助编写迁移补丁、构建和验证。Node.js、SQLite 绑定及 FFmpeg 的许可证随包保留。以下链接可获取固定版本的源代码或构建配方及下载。

- [Node.js 24.23.0](https://nodejs.org/dist/v24.23.0/)
- [node-sqlite3 5.1.7](https://github.com/TryGhost/node-sqlite3/releases/tag/v5.1.7)
- [FFmpeg 8.1.4](https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz) · [FFmpeg-Builds 发行包与构建配方](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-12-03-12-48)
