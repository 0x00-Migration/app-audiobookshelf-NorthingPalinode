# Audiobookshelf for Dopame OS

在 Dopame OS 上管理本地有声书、扫描封面和章节、在播放器中解码 MP3，并保存收听进度。官方公开镜像的实际扬声器输出目前不通过，见下文实录。

## 原项目

- [Audiobookshelf](https://github.com/advplyr/audiobookshelf) 由 advplyr 和上游贡献者维护，采用 [GPL-3.0 许可证](LICENSE)。
- 迁移版本为 [v2.38.0](https://github.com/advplyr/audiobookshelf/releases/tag/v2.38.0)。Git 子模块 `upstream/` 固定在提交 `1430c9fc642d586ff91c8d4cbed20aab2c47e473`，构建时应用以下补丁。

## 改了什么

- [0001 · 适配窗口与私有书库](patches/0001-dopame-window-and-private-library.patch)：Dopame 模式加载桌面桥接脚本并停用 PWA 模块，首次设置要求管理员密码，后端套接字只对当前用户开放。创建书库时由应用分配私有目录，并优先读取音频内嵌元数据，便于在沙箱内导入和识别本地有声书。
- [0002 · 直放与进度保存](patches/0002-direct-play-and-progress.patch)：Dopame 使用直接播放，绕开目标运行时缺少的 MediaSource 转码播放路径。缩短进度同步间隔，在暂停、跳章和关窗时提交位置，减少续播回退。
- [0003 · 书目工具与控件语义](patches/0003-native-book-tools-and-semantics.patch)：为登录表单、书目卡片和章节按钮补充名称、角色与键盘交互，便于语义导航。在书详情接入四项 Book tools 和对应后端接口，支持导入检查、元数据恢复和分段收听。
- [0004 · 持久化总管播放动作](patches/0004-persist-action-playback.patch)：向应用动作提供当前播放位置和暂停保存接口。暂停时强制同步并等待写入完成，确保调用返回后可从服务端读回进度。
- [0005 · 书目语义与关窗预算](patches/0005-name-book-controls-and-bound-close.patch)：区分书目播放与编辑控件，移除按钮包含条目名称。缩短桌面进度同步间隔及单次请求超时，关窗最多等待 2.7 秒，让系统能及时关闭窗口。
- [0006 · 记住当前书库](patches/0006-remember-authorized-library.patch)：登录账号只会恢复服务器确认该账号仍有权限且未被删除的书库，否则回到服务端默认书库。
- [应用配置](acde.config.jsonc)与 [目录导入脚本](public/audiobookshelf/dopame-folder-import.js)：声明可选的 `fs` 能力（`downloads`、`music` 根目录），通过动态 `import('acde:fs')` 在上传页提供应用内音频选择入口，不可用时自动退回系统文件选择框。
- [后端启动器](src/server.js)：在标准 FHS Linux 直接启动随包 Node.js、FFmpeg 与 FFprobe；当沙箱内缺少 `/lib64/ld-linux-x86-64.so.2`（如 NixOS 版 Dopame OS）时，自动读取运行中 Bun 的 ELF 解释器并通过对应 glibc 加载器与 `nix-ld` 库路径拉起随包二进制。

## 服务

- **随包携带**：Audiobookshelf v2.38.0 的 Nuxt 界面和 Express 服务、Node.js 24.23.0、通过 node-sqlite3 5.1.7 使用的内嵌 SQLite，以及用于媒体扫描和校验的 FFmpeg、FFprobe 8.1（固定月末永久构建 `autobuild-2026-11-30-12-45`，不可达时回退源码编译 8.1.4）。
- **通信方式**：Dopame 窗口的 HTTP 和 WebSocket 请求进入私有 Unix 套接字 `$ACDE_APP_SOCKETS/3000.sock`（默认入口）。适配层转发到 Express 监听的 `$ACDE_APP_SOCKETS/abs.sock`。SQLite 在服务进程内读写本地数据库文件，FFmpeg 和 FFprobe 由服务作为本地子进程运行。
- **现场安装：无**。首次启动使用 Dopame OS 自带的 `tar` 展开包内运行文件。安装后可离线管理本地有声书；能否听到声音取决于系统是否提供可用的播放出口。

## 安装

适用于 Linux x86_64 版 Dopame OS。赛事从截止时的 `main` 重新构建 `.acde/`，其中包含 `package.json`、`web/` 和 `backend/`。自行安装时也可用这份包目录生成本地归档。

1. 使用赛事重建的包。自测也可从同一提交的 Actions 构建产物中获取包含 `package.json`、`web/` 和 `backend/` 的目录。
2. 评测环境安装完包后，从「应用」列表直接打开 **Audiobookshelf**。手动放置包时，在支持访问隐藏目录的 Dopame 文件管理器中将包目录命名为 `audiobookshelf`，放进主目录下的 `.local/share/acde/packages/`。最终路径应为 `~/.local/share/acde/packages/audiobookshelf/package.json`。
3. 首次打开会显示准备状态，随后出现 **Initial Server Setup**。填写管理员账号和密码并提交，再用该账号登录。


安装目录和操作说明见 [Dopame 本机安装文档](https://docs.dopame.ai/zh/guide/install/)。

## 核心功能验收

1. **建管理员和书库**。首次打开创建管理员并设密码。进入 **Settings → Libraries → Add Library**，填名称并选择 **Books**。书库路径由应用分配，保存在应用数据目录。
2. **上传、扫描与查看**。点 **Upload Media → Choose files**，选带封面和章节的 MP3，点 **Upload**。在书库等待自动扫描，或点 **Scan Library**。打开书详情，核对书名、封面、作者和章节。
3. **播放与续播**。点 **Play audiobook**，确认能听到样本声音，再通过 **Next Chapter** 或章节表跳到第二章。播放几秒后关窗，重开书详情并点 **Play audiobook**，确认从上次位置继续且仍有声。若只有进度在走，记为「续播可用、出声未通过」，见[应用播放与声卡验收](#应用播放与声卡验收)。
4. **修改元数据**。点书详情的 **Edit book metadata**，修改标题。在 **Authors** 输入新作者并按 **Enter** 添加。移除需要替换的旧作者，再点 **Save & Close**。回到书架核对显示结果。
5. **新建合集并加入书**。点书详情的 **More → Collections**，在底部输入合集名并点 **Create**。从左侧 **Collections** 打开新合集，确认其中有这本书。关窗重开后保持原登录状态，直接核对书库、标题、合集和续播位置。

可使用评测方的 MP3，或在开发环境运行 `bash tests/make-fixture.sh "/tmp/Harbor Signal.mp3"` 生成。生成脚本需要带 `libmp3lame` 的 FFmpeg，可用 `FFMPEG` 指向该程序。样本作者为 **Fixture Author**，含封面，章节起点为 0:00、0:18 和 0:41。完成第一轮后关闭所有应用窗口。保留同一账号，先读回第一轮内容。第二轮切换到新书库 Second Listening，用独立的 Beacon Passage.mp3 再走一次完整流程。可用 `bash tests/make-fixture.sh "/tmp/Beacon Passage.mp3" "Beacon Passage"` 生成第二本；两书均为 62 秒独立文件。

## 新功能

四项功能位于有声书详情的 **Book tools**。

| 功能 | 怎么验 |
| --- | --- |
| 音轨完整性检查 | 点 **Check audio integrity**。FFmpeg 逐轨解码到结尾，列出成功、坏轨、不可读和超时的结果，便于导入后查出播到一半才遇到的错误。 |
| 同书库重复音频 | 以另一书名上传同一个 MP3 并扫描。点 **Find identical audio**，应看到重复书目的链接。它比较音轨数、轨序和文件的 SHA-256，原件保留。 |
| 标题和作者历史 | 修改并保存标题及作者，关窗重开后点 **View metadata history**，选择 **Review restore → Restore title and authors**。旧值恢复后，再展开历史可找到恢复前的版本。每本书最多保存 20 条。 |
| 按预算安排收听 | 点 **Generate listening plan**，按当前进度、可用分钟和计划倍速列出本次章节范围、停止位置及剩余时长。用 **Play from planned start** 从计算出的起点播放。计划倍速用于计算，播放倍速在播放器中设置。 |

## 总管能操作

按核心功能清单从 **Initial Server Setup** 开始，用命名的密码框和 **Submit** 完成管理员设置，用 **Libraries** 新建书库。通过 **Upload Media → Choose files → Upload** 导入验收 MP3。用 **Chapters** 检查章节，点击 **Play audiobook**、**Next Chapter** 和播放器的关闭控件记录进度。通过 **Edit book metadata** 保存标题和作者，再用 **More → Collections** 创建并核对合集。关窗重开后核对书目、合集和进度。可在上传页点 **Import from Downloads** 或 **Import from Music**，再点 **Select Harbor Signal.mp3**，随后确认信息并点击 **Upload**。应用内列表覆盖这些目录顶层不超过 32 MiB 的常用音频文件。系统文件选择框仍可选择其他位置及大文件。在 12 月 8 日公开镜像，如果点文件名后没有出现 Title，先核对页面，再聚焦同名按钮按 Enter；看到正确的 Title 后才执行 Upload，避免重复上传。

在原样 20261209-1 / CES.11 客机中，真实总管按上述路径建管理员和书库、上传并扫描媒体、跳章后关窗续播、改标题和作者，以及创建并从合集重新打开书。示例书在关窗前停在约 22 秒，重开仍从约 22 秒起播；冷重启后再从收藏项读到改过的标题和作者。逐项记录、界面提示及例外见[真实总管界面验收](docs/20261210-manager-ui.md)。用接口调用不代替这里的界面验收。

## 总管能调用

总管直接调用时使用下表的应用动作和当前登录账号。表格逐项标明读写：新建数据、扫描索引和播放进度也是写入，不等同于破坏性修改。是否弹出确认由当前系统策略和授权状态决定，出现确认框时按系统提示授权。播放和暂停会按正常流程保存进度。首次管理员设置和文件导入由用户在应用中完成。界面上的命名、角色和焦点顺序也可供语义导航。动作需要支持 `acde:actions` 的系统版本。

在 12 月 5 日公开镜像的测试虚拟机中，接入硅基流动 DeepSeek 后，已通过真实总管发起自然语言只读调用和书目元数据修改。系统确认框选择一次性允许后，重新读取书目可见新标题；拒绝另一次修改后，原值保留。正式评测镜像待复验。[总管验收日志节选](docs/boss-acceptance.md)

| 动作 | 数据影响 | 对应核心任务 | 测试数据与预期结果 |
| --- | --- | --- | --- |
| `list_audiobook_libraries` | 只读 | 1、2 | 登录后列出书库。建库后返回“聆听室”的名称和 `libraryId`。 |
| `create_audiobook_library` | 写：创建书库 | 1 | 以 `name=聆听室` 创建书库，返回名称及 ID。 |
| `scan_audiobook_library` | 写：更新索引 | 2 | 用户导入样本后传入 `libraryId`。该动作为长任务，报告开始和完成状态。取消请求后，扫描器在下一个检查点停止，已写入的书目保留。正常完成时等待 `finishedAt`，再查询书目。 |
| `list_audiobooks` | 只读 | 2 | 用同一 `libraryId` 列出第 0 页，应找到 Harbor Signal、作者和 `itemId`。 |
| `read_audiobook` | 只读 | 2、3、4 | 读取 `itemId`，应有封面和 0、18、41 秒三章。播放时 `currentTime` 是当前位置，`savedTime` 是已保存位置。 |
| `play_audiobook` | 写：播放会话和进度 | 3 | 提供 `itemId` 和 `fromSeconds=18`，应在第二章开始播放。关窗重开后省略 `fromSeconds`，应从已保存位置续播。 |
| `pause_audiobook` | 写：保存进度 | 3 | 提供当前播放书的 `itemId`。暂停和写入成功后返回从服务端读回的秒数，随后读取的 `savedTime` 应相同。 |
| `update_audiobook_metadata` | 写：覆盖指定字段（破坏性） | 4 | 提供 `itemId`、`title=Harbor Signal Revised`，可选传 `authors=["Avery Coast"]`（省略时保留原书作者）。重新读书详情应返回新值。 |
| `create_audiobook_collection` | 写：创建合集 | 5 | 提供该 `libraryId`、`name=航行笔记` 及含该书的 `bookIds`。应返回合集 ID 和该书的 ID。 |
| `list_audiobook_collections` | 只读 | 5 | 关窗重开后查询该 `libraryId` 的第 0 页。应读到“航行笔记”和该书的 ID。 |

CES.11 的客机实测走通下表全部 10 种动作。对修改元数据选择「只这一次」：允许后服务端读回新标题；拒绝另一个新标题后再读，仍是此前的值。代理请求不会自行弹出确认：保持调用命令运行，在另一个终端运行 `acdev approvals --session vm`，然后 `acdev approvals show <请求ID> --session vm`，让测试人员在系统确认页核对应用与动作并选择允许或拒绝。不要永久授权。在下方每条命令末尾加 `--session vm` 指向评测客机。

在 acdev 开发会话中登录并上传样本后，先取得库 ID 和书目 ID，再用以下命令查看暂停后的持久化进度和合集。

```sh
acdev action audiobookshelf list_audiobook_libraries '{}'
acdev action audiobookshelf list_audiobooks '{"libraryId":"替换为库 ID"}'
acdev action audiobookshelf play_audiobook '{"itemId":"替换为书目 ID","fromSeconds":18}'
acdev action audiobookshelf pause_audiobook '{"itemId":"替换为书目 ID"}'
acdev action audiobookshelf read_audiobook '{"itemId":"替换为书目 ID"}'
acdev action audiobookshelf list_audiobook_collections '{"libraryId":"替换为库 ID"}'
```

> 请通过 Audiobookshelf 应用动作扫描“聆听室”，打开 Harbor Signal，从第二章播放。暂停并读回保存进度。将标题和作者改为 Harbor Signal Revised、Avery Coast，确认保存后建“航行笔记”合集并加入此书。重开应用后用合集列表核对这本书。

## 与原项目的差异

- 导入媒体、SQLite、封面、版本历史与设置保存到该用户的应用数据目录，关窗或替换安装包后继续读取原数据。
- 第一次设置必须选择管理员密码。书库所在路径由应用管理，使用 **Upload Media** 导入现有音频。
- 通过 HTTP Range 直接播放 MP3。每两秒检查是否需要同步进度，暂停、跳章和关窗时提交播放位置。本地服务无响应时，关窗最多等待 2.7 秒，下次打开从最后一次成功保存的位置继续。目标运行时缺少 MediaSource，HLS 转码流无法播放。其他格式及远程客户端连接未列入此次验收。
- 大书库内的全轨解码和重复音频检查可能需要等待，运行中可点 **Cancel check**。只有能访问该书库的账号能执行检查，改动元数据还需要更新权限。
- 在 acdev 1.2.3 开发桌面上，同一书库连续完成两轮播放、关窗和续播。公开镜像中也复验了登录保持和播放位置（例如 24.75 秒关窗，重开续播至 28.01 秒）；这项结果仅证明进度保存，不代表有音频输出。

## 开发和测试

在 Linux x86_64 上使用 Bun 1.4.5 与 acdev **1.2.3-ces.11**（CLI、SDK 同版本）。首次构建需要网络及 `curl`、`patch`、`tar`、`xz`、`gzip` 和 `flock`。acdev build 自动运行构建脚本，初始化固定子模块，或下载同一提交的校验归档。FFmpeg 预编译包失效时从固定源码构建，备用路径需要 C 编译器和 Make。[构建工作流](.github/workflows/check.yml)

```sh
acdev build
```

不需要先执行 bun install、stage 或下载资源。首次构建需要联网；运行应用时不需要联网下载依赖。可另行执行 `acdev check --platform linux`。

本地回归：`node --test tests/last-library.test.mjs` 验证不同账号、失权、删除、无书库和不可用存储的回退；`bun run test` 验证打包后的服务，包括用真实的普通账号重新登录核对书库授权变更。

`bun run test` 在临时数据目录运行包内后端，覆盖上传、扫描及取消、Range、四个新增功能、重启后的原令牌与书目回读。CI 从固定 CES.11 发布地址下载 **acdev 1.2.3-ces.11**，核验 CLI 与运行时的 SHA256 和版本，再构建。CI 绿灯不等于原生桌面或扬声器验证。

在**一次性干净虚拟机**的测试账号中安装本次构建的包，并把样本放在该账号的 Downloads。测试会创建管理员、书库、书目和合集；不要使用已有用户数据。默认走可命名的 **Import from Downloads**，支持用 **Next files / Previous files** 翻页。若专门测试系统对话框，设置 `ABS_IMPORT_METHOD=picker`。两轮之间以及第二轮结束后都必须原生关窗且确认窗口消失，重开后出现登录页即失败，不补登、不以网页刷新代替关窗。

```sh
ABS_FIXTURE_MP3="/home/tester/Downloads/Harbor Signal.mp3" ABS_FIXTURE_MP3_2="/home/tester/Downloads/Beacon Passage.mp3" acdev test tests/core-flow.e2e.mjs --vm --workers 1 --timeout 600000
```

**验证真实出声：**用独立 QEMU 音频输出录音（`acdev vm start --headless --audio wav`），不要把原始样本或 FFmpeg 解码产物当作录音。隔离其他声音，不要在同一段录音里另播该样本；停止虚拟机并写好 WAV 头之后运行：

```sh
python3 tests/assert-audio.py --self-test
python3 tests/assert-audio.py /path/to/guest-output.wav
# 仅在同一虚拟声卡播放过独立 659.26 Hz 对照音时运行
python3 tests/assert-audio.py --control /path/to/guest-output.wav
```

检测器必须在同一声道连续 2 秒匹配样本的 329.63 Hz 音调；支持 `--from 秒数 --to 秒数` 限定播放时段。静音、过短或其他音调均不通过。进度条、解码检查、合成自测通过都不是虚拟机实际出声证据。

## 已知问题

### 应用播放与声卡验收

**当前版本。** 在官方 20261209-1 镜像上，安装应用并在书库点 **Play audiobook** 已经能实际出声。应用清单声明正式的 `capabilities.audio: true`；不需要用户手工配置 PipeWire、使用外部播放器或改系统沙箱。见[安装包虚拟声卡录音与复测步骤](docs/20261210-in-app-audio.md)。以下是未声明此能力的旧包记录，不是当前版本的结论。

**现象与原因。** 在 12 月 5 日两份公开镜像（`20261205T020004Z`、`20261205T104051Z-reexported`）中，MP3 进度条会走，关窗重开也能续播，但应用没有声音。这些镜像的应用沙箱没有接入桌面音频服务的 PipeWire 套接字（`/run/user/<uid>/pipewire-0`），所以播放器虽能解码并推进时间，声音却送不到输出设备。平台日志为 `no PipeWire (Creation failed): sound plays nowhere`。此问题已提交上游：[PipeWire 沙箱问题 #57](https://github.com/0x00-Community/acdev/issues/57)。

**12 月 9 日镜像实测。** 在官方 `20261209-1`（镜像 SHA-256 `b164a0ac106c479fcbce5578fd23ffa011648acf1446ca1d28baf86ec68060a2`）、acdev 1.2.3-ces.11、acdes 0.2.1-ces.15 上，基线提交 `fc599c9` 关窗重开分别从 27.13 秒和 25.40 秒继续，整机重启仍保留书目和收藏。同一 QEMU 声卡 13.448 秒录音（SHA-256 `91f304af61eb8b1100f16d5cbe2cf65eedd92653f1a8d50089ea92341954c37d`）未检出 329.63 Hz 实际书音，也未检出 523.25 Hz 标准 Web Audio 探针；8.50 秒起检出持续至少 2 秒的 659.26 Hz 桌面对照音。这个结果不能解释为“已修好”。

未声明 audio 的早期本地修订版在同版官方镜像的新来宾中重新构建和安装。播放器时间推进且未静音，系统仍报告上述无输出；再次录音（SHA-256 `cd5662e0f17310b90e5a93351684a40bb4eb00d3a57cf7b3985ac10f0e20e5ad`）未检出书音，独立桌面对照音正常。同时用独立测试应用检查正式 SDK 的文件交接：用户在系统文件选择框明确选择测试 MP3 后，默认打开返回 `no app opens audio/mpeg`；在仅声明 Firefox 为目标后，显式指定也返回 `no app firefox`。因此本应用不提供在原样镜像无效的“系统播放器”按钮，也不会请求宿主设备、音频守护进程套接字或转发带令牌的播放地址。

**旧包的临时听书办法（本版不需要，不计应用内播放）。** 在桌面打开 Firefox，在地址栏输入本地 MP3 文件地址。实测同一客机能从扬声器输出样本音，但不会同步 Audiobookshelf 进度。详见[完整两轮、整机冷启、双录音哈希与本地文件操作步骤](docs/20261209-1-ces11-validation.md)。

**对照与验收。** 在 12 月 8 日公开镜像 `20261208-2` 上复现了同一警告：同一虚拟声卡录到了桌面的对照音，却没有录到应用播放的 MP3 样本音。同一安装包在 PipeWire 可达的开发桌面能录到样本音，见[镜像实测与对照记录](docs/20261208-2-guest-validation.md)。本应用没有修改平台沙箱；正式评测镜像仍须按「播放与续播」步骤实测出声，不能用本地构建通过、进度前进或成功续播代替。

## AI 工具与第三方来源

使用 Codex 辅助编写迁移补丁、构建和验证。Node.js、SQLite 绑定、FFmpeg 及备用构建中的 LAME 的许可证随包保留。各依赖的固定版本及源码见下。

- [Node.js 24.23.0](https://nodejs.org/dist/v24.23.0/)
- [node-sqlite3 5.1.7](https://github.com/TryGhost/node-sqlite3/releases/tag/v5.1.7)
- [FFmpeg 8.1.4 源码](https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz) · [FFmpeg-Builds 发行包与构建配方](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-12-03-12-48)
- [LAME 3.100 备用构建源码](https://deb.debian.org/debian/pool/main/l/lame/lame_3.100.orig.tar.gz)
