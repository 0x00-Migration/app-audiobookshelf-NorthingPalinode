# Audiobookshelf for Dopame OS

在 Dopame OS 上管理本地有声书、扫描封面和章节、播放 MP3，并保存收听进度。

## 安装

适用于 Linux x86_64 版 Dopame OS。验收使用同一版本 CI 生成的应用包（内含 `package.json`、`web/` 和 `backend/`），也可使用交付目录中的 `Audiobookshelf-Dopame-linux-x64.tar`。

1. 解包下载的归档，保留含有上述三个条目的 `audiobookshelf` 包目录。赛事验收可直接使用对应构建产物。
2. 本机的包目录为 `${XDG_DATA_HOME:-$HOME/.local/share}/acde/packages`。如果镜像的「文件」允许访问该目录，可将 `audiobookshelf` 文件夹复制进去。2026-11-22 测试镜像的文件管理器拒绝进入此路径，本机可在安装包所在目录执行以下命令。
3. 安装后从桌面「应用」打开 **Audiobookshelf**。若列表还未刷新，注销并重新登录一次。首次打开会显示准备状态，随后出现 **Initial Server Setup**。填写管理员账号和密码，提交后登录。

```sh
packages="${XDG_DATA_HOME:-$HOME/.local/share}/acde/packages"
mkdir -p "$packages"
tar -xf Audiobookshelf-Dopame-linux-x64.tar -C "$packages"
```

Node.js、SQLite、FFmpeg 和 FFprobe 已随包提供。安装和本地收听可离线进行，Dopame OS 自带的 `tar` 用于首次启动时展开包内运行文件。[Dopame 本机安装文档](https://docs.dopame.ai/zh/guide/install/)

## 核心功能验收

1. **建管理员和书库**。首次打开创建管理员并设密码。进入 **Settings → Libraries → Add Library**，填名称并选择 **Books**。书库路径由应用分配，保存在应用数据目录。
2. **上传、扫描与查看**。点 **Upload Media → Choose files**，选带封面和章节的 MP3，点 **Upload**。在书库等待自动扫描，或点 **Scan Library**。打开书详情，核对书名、封面、作者和章节。
3. **播放与续播**。点 **Play**，通过 **Next Chapter** 或章节表跳到第二章，播放几秒后关闭应用窗口。重新打开书详情并点 **Play**，确认从上次位置继续。
4. **修改元数据**。点书详情的 **Edit**，修改标题。在 **Authors** 输入新作者并按 **Enter** 添加。移除需要替换的旧作者，再点 **Save & Close**。回到书架核对显示结果。
5. **新建合集并加入书**。点书详情的 **More → Collections**，在底部输入合集名并点 **Create**。从左侧 **Collections** 打开新合集，确认其中有这本书。关窗重开后再核对书库、标题、合集和续播位置。会话过期时先用原账号重新登录。

交付样本 `Harbor Signal.mp3` 是生成的测试音频，作者为 **Fixture Author**，嵌有封面，章节起点为 0:00、0:18 和 0:41。也可用评测方样本。建议第二轮使用新书库和新合集名。

## 新功能

四项功能位于有声书详情的 **Book tools**。

| 功能 | 怎么验 |
| --- | --- |
| 音轨完整性检查 | 点 **Check audio integrity**。FFmpeg 逐轨解码到结尾，列出成功、坏轨、不可读和超时的结果，便于导入后查出播到一半才遇到的错误。 |
| 同书库重复音频 | 以另一书名上传同一个 MP3 并扫描。点 **Find identical audio**，应看到重复书目的链接。它比较音轨数、轨序和文件的 SHA-256，原件保留。 |
| 标题和作者历史 | 修改并保存标题及作者，关窗重开后点 **View metadata history**，选择 **Review restore → Restore title and authors**。旧值恢复后，再展开历史可找到恢复前的版本。每本书最多保存 20 条。 |
| 按预算安排收听 | 点 **Generate listening plan**，按当前进度、可用分钟和计划倍速列出本次章节范围、停止位置及剩余时长。用 **Play from planned start** 从计算出的起点播放。计划倍速用于计算，播放倍速在播放器中设置。 |

## 总管

### 通过界面操作

初始设置、登录、建库、上传、书架书卡、章节时间按钮、播放器控制、元数据表单和合集弹窗提供可识别的名称或角色。已登录时可按下面的自然语言指令核对操作结果。

> 打开 Audiobookshelf 的“聆听室”书库，打开 Harbor Signal 并播放第二章。暂停播放，把书名改成 Harbor Signal Revised，把作者改为 Avery Coast，保存后打开书详情读回。新建“航行笔记”合集，把这本书放进去，再打开合集确认。

首次口令由用户输入。上传页通过 Dopame 的文件选择器读取用户选中的 MP3。

### 直接调用

以下动作使用当前窗口的已登录账号及其权限。写操作由系统总管按自己的审批规则执行。动作需要支持 `acde:actions` 的 Dopame 系统版本。2026-11-22 镜像没有向应用开放该接口。

| 动作 | 参数与可观察结果 |
| --- | --- |
| `list_audiobook_libraries` | 列出有声书库，返回名称和 ID。 |
| `create_audiobook_library` | 提供 `name`，返回已建书库的名称与 ID。 |
| `scan_audiobook_library` | 提供 `libraryId`，等扫描结束后返回完成时间。 |
| `list_audiobooks` | 提供 `libraryId` 和可选的零起点 `page`，返回书名、作者、时长和 ID。 |
| `read_audiobook` | 提供 `itemId`，返回详情、封面状态、章节及收听进度。 |
| `play_audiobook` | 提供 `itemId`，可选 `fromSeconds`。打开播放器并返回已开始播放的位置。 |
| `update_audiobook_metadata` | 提供 `itemId`、`title` 及 `authors`，返回已保存的标题和作者。 |
| `create_audiobook_collection` | 提供 `libraryId`、`name` 和 `bookIds`，创建合集并返回其中的书目 ID。 |

给总管的直接调用示例

> 用 Audiobookshelf 的应用功能扫描“聆听室”，找出 Harbor Signal，读取第二章的开始时间，从那里播放。然后把标题改为 Harbor Signal Revised，作者改为 Avery Coast，再查一次确认。建一个“航行笔记”合集，把这本书加入。

## 与原项目的差异

保留 [Audiobookshelf v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0) 的 Nuxt 界面、Express 服务、SQLite 模型和媒体扫描器。上游代码位于 `upstream/`，固定提交为 `1430c9fc642d586ff91c8d4cbed20aab2c47e473`，由 advplyr 与上游贡献者维护。[GPL-3.0 许可证](LICENSE)

- 服务经 Dopame 私有套接字提供。导入媒体、SQLite、封面、版本历史与设置保存到该用户的应用数据目录，关窗或替换安装包后继续读取原数据。
- 第一次设置必须选择管理员密码。书库所在路径由应用管理，使用 **Upload Media** 导入现有音频。
- 通过 HTTP Range 直接播放 MP3。每四秒同步进度，暂停、跳章和关窗时提交播放位置。目标运行时缺少 MediaSource，HLS 转码流无法播放。其他格式及远程客户端连接未列入此次验收。
- 大书库内的全轨解码和重复音频检查可能需要等待，运行中可点 **Cancel check**。只有能访问该书库的账号能执行检查，改动元数据还需要更新权限。

## 开发和测试

在 Linux x86_64 上使用 Bun 1.4.5 与 acdev 1.2.3。首次构建需要网络及 `git`、`curl`、`patch`、`tar`、`xz` 和 `gzip`。[构建工作流](.github/workflows/check.yml)

```sh
git submodule update --init
bun install --frozen-lockfile
bun run stage
acdev check --platform linux
acdev build
bun run test
```

`bun run test` 用临时数据运行包中的真实后端，并生成带封面和章节的样本，覆盖上传、扫描、Range、四项新增功能和后端重启数据回读。桌面回归需要可用的 Dopame acdev 运行时、PipeWire 和验收样本。

```sh
ABS_FIXTURE_MP3="/path/to/Harbor Signal.mp3" acdev test tests/core-flow.e2e.mjs --workers 1 --timeout 150000
```

## AI 工具与第三方来源

使用 Codex 辅助编写迁移补丁、构建和验证。Node.js、SQLite 绑定及 FFmpeg 的许可证随包保留。各依赖的固定版本及源码见下。

- [Node.js 24.23.0](https://nodejs.org/dist/v24.23.0/)
- [node-sqlite3 5.1.7](https://github.com/TryGhost/node-sqlite3/releases/tag/v5.1.7)
- [FFmpeg 8.1.4 源码](https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz) · [FFmpeg-Builds 发行包与构建配方](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-12-03-12-48)
