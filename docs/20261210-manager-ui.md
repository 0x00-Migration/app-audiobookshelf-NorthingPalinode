# 真实总管界面验收（官方 20261209-1，acdev 1.2.3-ces.11）

在新装客机中安装本地构建的应用，仅在系统设置配置可用的模型服务（本次是 SiliconFlow DeepSeek-V4.1-Flash）。不在应用或仓库内写入任何密钥。将测试 MP3 放在测试用户的 Downloads。以下是五个真实总管任务，不是通过 acdev action、后端 API 或浏览器脚本替它完成的。

| 核心任务 | 总管实际操作 | 核对结果 |
|---|---|---|
| 管理员及书库 | 在首次设置界面设临时密码，从设置新建 Books 书库 Listening Lab | 顶栏显示当前用户 root，书库选择按钮为 Library: Listening Lab |
| 文件、扫描与详情 | 在 Upload Media 选择 Harbor Signal.mp3，核对 Title，再明确点 Upload，返回书库 Scan Library | 62 秒，Fixture Author，三章 Departure（0:00）、Across the bay（0:18）、Landfall（0:41）；书的封面在实际解码后报告 400 × 400 像素 |
| 播放及续播 | Play audiobook、Next Chapter、Pause；关窗，从桌面重开并重新播放 | 跳到 0:18，约 0:22 暂停；重开从 0:22 续播，再次暂停约 0:25；持久进度 24.93 秒 |
| 元数据 | 编辑标题为 Harbor Revisited，在 Authors 输入 Coastal Reader 后按 Enter，保存、离开再打开 | 新标题、新作者和原作者 Fixture Author 都在；这次是添加而非替换 |
| 合集 | More → Collections 新建 Harbor Crew，再从 Collections 进入并打开其中的书 | 原盘冷启动后由真实总管从该合集打开同一本书，读回两位作者、三章和 40% 的进度 |

**跟随当前应用窗口。** 关窗、重新打开或部分导航会更换窗口引用。请从当前窗口列表重新找到 Audiobookshelf，并针对该窗口读取具名控件。桌面总树返回空，不等于应用白屏。第一次上传被系统文件对话框接管时，模型使用它的正常键盘操作选择了客机 Downloads 里的文件；不是通过后端注入文件。

**选择与上传是两步。** 打开上传页的 “Choose a local media file” 区域，用 “Import from Downloads” 或 “Import from Music”。列表报告目录和页码；“Select <文件名>”只选择该文件，不上传。先核对 “Selected …” 或表单 Title，再点 Upload。若目录不可用或文件大于 32 MiB，使用系统文件选择框。只在未知文件时由人自行选择，不要让模型把开发机或私人文件上传。

**封面与声音的证据不同。** “Book cover: loaded (宽 × 高 pixels)”来自详情页实际图像元素成功解码的像素尺寸；不能用它推断图片画的是什么。总管看到播放进度也不能证明有声音。应用内输出的独立声卡采样另见[测试录音说明](20261210-in-app-audio.md)。

第二个样本 Beacon Passage.mp3 专门复验了应用内列表。真实总管点击目录按钮未展开时，改为对具名按钮聚焦并按 Enter，读到 Downloads 列出 2 个文件，选中目标后在 Title 和 Selected 提示分别核对，再明确点击 Upload。系统文件对话框没有参与这次上传。随后书库从 1 本变为 2 本，详情页读到该书及三章。文本模型能读出实际封面解码尺寸，不能据此描述画面。

这些检查不是正赛成绩。模型可能选错控件，遇到未验证或无法读取的项目应如实记录。
