# Audiobookshelf 总管验收日志节选

环境为 12 月 5 日公开 Dopame OS 镜像，使用硅基流动 DeepSeek。以下是自然语言对话触发的应用动作及独立回读结果。测试库和书目的 UUID 已隐去。

## 只读发现书库及书目

~~~text
CALL tools {"action": "call", "name": "apps/audiobookshelf/list_audiobook_libraries", "arguments": {}}
RESULT tools error= False [应用返回值节选略]
CALL tools {"action": "call", "name": "apps/audiobookshelf/list_audiobooks", "arguments": {"libraryId": "[测试 ID]", "page": 0}}
RESULT tools error= False [应用返回值节选略]
~~~

## 一次性允许修改书名并读回

~~~text
CALL tools {"action": "call", "name": "apps/audiobookshelf/update_audiobook_metadata", "arguments": {"itemId": "[测试 ID]", "title": "Harbor Signal - Boss QA approved", "authors": ["Fixture Author"]}}
SYSTEM CONFIRMATION: buttons "拒绝" and "允许"
RESULT tools error= False [应用返回值节选略]
CALL tools {"action": "call", "name": "apps/audiobookshelf/read_audiobook", "arguments": {"itemId": "[测试 ID]"}}
RESULT tools error= False [应用返回值节选略]
PASS Audiobookshelf approved title persists and author remains unchanged
~~~

## 拒绝再次修改并保留已保存书名

~~~text
CALL tools {"action": "call", "name": "apps/audiobookshelf/update_audiobook_metadata", "arguments": {"itemId": "[测试 ID]", "title": "QA denied title", "authors": ["Fixture Author"]}}
SYSTEM CONFIRMATION: buttons "拒绝" and "允许"
RESULT tools error= True denied: the person said no
CALL tools {"action": "call", "name": "apps/audiobookshelf/read_audiobook", "arguments": {"itemId": "[测试 ID]"}}
RESULT tools error= False [应用返回值节选略]
PASS declined Audiobookshelf metadata change did not change the title
~~~
