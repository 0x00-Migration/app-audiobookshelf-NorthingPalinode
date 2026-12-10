# 新装官方镜像：Audiobookshelf 应用播放与系统播放器的对照

> 这是未声明音频能力时的历史对照。声明后的安装包及实际出声录音见[新版测试](20261210-in-app-audio.md)。

## 条件

- 全新官方 `dopameos-20261209-1-x86_64.qcow2`；镜像 SHA-256 `b164a0ac106c479fcbce5578fd23ffa011648acf1446ca1d28baf86ec68060a2`。所有变更在一次性写时复制磁盘上，基底不变。
- Dopame OS 26.11，acdes 0.2.1-ces.15，acdev / SDK 1.2.3-ces.11，Bun 1.4.5。用仓库脚本从固定上游包重建前后端；本地运行包归档 SHA-256 `028da081294f672507191161988d2c8098b8f211461bfb73e07fb5675b0a3496`。
- 用仓库的生成器得到带封面、三章、62 秒的本地 MP3；真实书音 329.63 Hz。桌面控制音取不同的 659.26 Hz，不可互相替代。
- 录音来自 QEMU 虚拟声卡。声卡无流时 WAV 后端可能不累积帧，故录音时长不是墙钟时长。真实媒体时间另从播放器读回；全部音调判定在正常关机、WAV 文件头写完之后进行。

## 修复后两轮与冷启动

新建管理员。分别创建 Audio Acceptance、Second Listening 两个书库，在每个书库内上传不同文件，验证封面与三章、播放和跳章、关闭应用后重新打开并比较进度、改标题和作者、合集成员、完整性/重复音频/收听计划/元数据恢复。未补登、未清除数据。运行仓库内 `tests/core-flow.e2e.mjs`：**124.87 秒、56 个断言、1 passed / 0 failed**。整机另行关机再启动，默认即为 Second Listening，能从 Field Notes 2 合集中打开 Beacon Passage 并读到 Fixture Author。

`node --test tests/last-library.test.mjs` 覆盖记录隔离、失权、删除和浏览器不能保存的情况；`bun tests/backend-smoke.mjs .acde` 的 10 项检查全部通过，包括对真实普通账号变更书库授权后重新登录、只收到当前有权访问的库。通过这些检查不表示发声。

## 声卡 A/B

| 独立录音，不混用 | 声卡中是否有 329.63 Hz 书音 | 独立 659.26 Hz 桌面对照 | 整份 WAV SHA-256 |
| --- | --- | --- | --- |
| 修复版应用，两库全流程 | 否；原生播放器实际播放、跳章、关窗和重开，均无书音证据 | 是，0.25 秒起 | `10c5e644caa9e3e0a4bd2830abd95de0514eb208584b9f803cb371473e1d0605` |
| 同一客机冷启动后，桌面 Firefox 本地打开同一个 MP3 | **是，8.50 秒起** | 是，24.00 秒起 | `fea943223fc20c4a5e70e6f59f1f64ddcbd8e71070ef442cc1b32aa23351cb9a` |

每个“是”均要求同一声道连续至少 2 秒匹配相应频率，而非“音量不为零”。第一次录音的应用进程报告 `no PipeWire (Creation failed): sound plays nowhere`。第二次录音前已经关闭应用，Firefox 由桌面 Dock 打开，未配置令牌或开放网络播放 URL。系统可见 Firefox 音频流。通过 `python3 tests/assert-audio.py <WAV>` 检查书音，加 `--control` 检查独立对照。

## 用户暂时怎样听书

1. 将要听的原始本地 MP3 留在 **Downloads** 等自己可读的目录。在桌面打开 **Firefox**，而不是点 Audiobookshelf 内的 Play。
2. 聚焦地址栏，输入本地文件的地址。例如样本是 `file:///home/tester/Downloads/Harbor%20Signal.mp3`。确认是自己的本地文件再打开；如未自动播放，点页面的播放按钮。
3. 这条路径可听到声音，但 Firefox 的进度不回写 Audiobookshelf，不验证书内章节同步。它并不修复应用内播放，也不代替核心功能验收。

独立测试包仅声明正常的 `openFiles`，经用户在系统文件对话框中选中该 MP3，以 `acde:open` 正常交接：系统返回 `no app opens audio/mpeg`。仅增加对 Firefox 的显式窄授权后，交接同一文件仍返回 `no app firefox`。系统原生 Firefox 可由人从 Dock 启动，不等于它是这个接口支持的目标。因此参赛包不提供虚假的“打开系统播放器”按钮，不额外申请这些权限，不将文件嵌入 HTML，也不要求改沙箱或设备权限。

## 尚需平台验证

[上游问题 #57](https://github.com/0x00-Community/acdev/issues/57) 跟踪应用播放输出。应由平台给沙箱提供受支持且仅限播放的音频出口，再以同一测试书和独立桌面对照重做第一行；不能用外部 Firefox 的录音替代。
