# MiMo Voice UI

一个基于 Flask 的 MiMoTTSv2.5 语音聊天webui。页面以聊天为主，AI 回复自动合成语音

注：本项目为独立应用，用来使用MiMoTTS v2.5（限时免费哦）的轻量项目，made by vibe coding

## 界面预览（壁纸需要自己找）

<img width="690" height="363" alt="图片" src="https://github.com/user-attachments/assets/dadec2af-f0e3-48af-9686-d8f2d0cc29f1" />

## 功能概览

- 支持 LLM 聊天，并可从接口获取模型列表后选择聊天模型。
- 支持 MiMoTTS v2.5 预置音色、音色设计、音色复刻三种模式。
- TTS 控制参数由后端生成并隐藏在请求链路中，不在主界面外显。
- 音色设计 Prompt 是可见配置项，支持 AI 润色。
- 音色设计模式可选择是否把音色设计 Prompt 写入 TTS user 消息。
- 音色复刻支持上传 mp3/wav 样本，并填写复刻说明。
- 对话块支持 Markdown 渲染。
- 对话块工具支持编辑、复制、删除、重试、重新生成、重新合成语音、历史版本切换。
- 支持调试模式，在对话块中查看 TTS user/assistant 内容和对话上下文。
- 会话历史保存到后端 `conversations.json`，不再依赖浏览器 `localStorage` 存大历史和音频。
- 个性化支持背景、透明度、用户/AI 昵称与头像；图片按原图保存到 IndexedDB，不压缩画质。

## 运行

安装依赖：

```bash
pip install -r requirements.txt
```

启动服务：

```bash
python3 app.py --host 0.0.0.0 --port 5014
```

打开：

```text
http://127.0.0.1:5014/
```

也可以使用默认端口：

```bash
python3 app.py --host 0.0.0.0 --port 5010
```

## 配置

页面左下角齿轮按钮打开菜单，进入设置或个性化。

设置里主要配置：

- LLM Base URL、Endpoint、API Key、鉴权头、模型、温度、输出 token 参数。
- TTS Base URL、Endpoint、API Key、鉴权头、模型、音频格式、采样率、超时。
- 音色模式：预置音色、音色设计、音色复刻。
- 调试模式：显示 TTS 提示词消息和对话上下文。

API Key 支持常见 Bearer 鉴权方式。接口返回 `API_KEY_REQUIRED` 或 `Invalid token` 时，优先检查设置中的鉴权头、Base URL、Endpoint 和 Key 是否匹配当前中转站要求。

## 会话历史

会话历史现在由后端保存：

```text
conversations.json
```

首次进入新版页面时，前端会读取旧浏览器历史，并与后端历史按会话 id 合并，保留更新时间较新的版本；保存成功后会清理浏览器里的旧大历史键，避免 `QuotaExceededError`。

说明：

- Cookie 不适合保存会话历史，容量很小，并且每次请求都会携带。
- 浏览器存储没有真正无限配额；大历史、音频和调试数据应放后端文件或数据库。
- 当前实现使用 JSON 文件，适合本地单人使用；多人或长期大量音频历史建议换成 SQLite 或对象存储。

## 部署给别人使用

当前版本默认是本地单人工具，不建议直接公网部署给多人使用。

原因：

- `config.json` 是全局配置，包含 API Key、模型和接口设置。
- `conversations.json` 是全局会话文件，所有访问者会看到同一份历史。
- 设置接口目前没有登录或权限控制，公开后别人可以修改全局配置。
- 如果服务端配置了自己的 API Key，公开部署会让所有访问者消耗同一份额度。

如果要部署成多人服务，至少需要改成：

- 每个用户独立会话存储，例如 `data/conversations/<user_id>.json` 或数据库表。
- 用户身份隔离，可以用登录系统，最低限度也要用服务端 session。
- API Key 隔离：要么每个用户自带 Key，要么服务端 Key 只在受控登录用户下使用。
- `/api/config` 不返回真实 API Key，保存配置时也不能让匿名用户覆盖全局配置。
- 根据实际场景增加访问控制、限流和日志脱敏。

## 个性化

个性化入口在左下角菜单中。

可配置：

- 背景预设或自定义背景图。
- 面板透明度。
- 用户名、AI 名称。
- 用户头像、AI 头像。
- 等待状态文案。

## 调试

开启调试模式后，每条 assistant 回复下方会显示调试折叠块。

主要内容：

- TTS user 消息：包含自然语言演绎控制或音色设计相关提示。
- TTS assistant 消息：实际送入 TTS 合成的文本。
- 对话内容：用于生成当前回复的上下文。
- 原始请求/响应：已做敏感字段和音频 base64 截断处理。

## 文件说明

```text
app.py                Flask 后端、LLM/TTS 请求构建、会话持久化
templates/index.html  页面结构和配置弹窗模板
static/app.js         前端聊天、设置、历史、音频和个性化逻辑
static/style.css      页面样式
config.json           本地配置，包含 API Key，已加入 .gitignore
conversations.json    会话历史，已加入 .gitignore
```

## 忽略文件

`.gitignore` 已忽略：

- Python 缓存
- `config.json`
- `conversations.json`
- 临时会话写入文件
- 日志文件

## 常见问题

### 页面报 `QuotaExceededError`

通常是旧版本把音频 base64 或调试数据写入了 `localStorage`。新版会把旧历史迁移到后端文件，并清理旧键。迁移后刷新页面即可。

### `/api/conversations` 404

说明服务进程还是旧代码。重启 Flask 服务：

```bash
python3 app.py --host 0.0.0.0 --port 5014
```

### TTS 没有声音

先检查设置中的 TTS API Key、Endpoint、模型和音频格式。开启调试模式后，可以在 assistant 对话块下方查看实际 TTS user/assistant 消息。
