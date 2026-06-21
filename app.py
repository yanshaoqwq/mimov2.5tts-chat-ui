import argparse
import base64
import io
import json
import os
import re
import sys
import time
import wave
from copy import deepcopy

import requests
from flask import Flask, jsonify, render_template, request


ROOT = os.path.dirname(os.path.abspath(__file__))
CONFIG_FILE = os.path.join(ROOT, "config.json")
CONVERSATIONS_FILE = os.path.join(ROOT, "conversations.json")
DEFAULT_API_BASE_URL = "https://api.xiaomimimo.com"
DEFAULT_CHAT_ENDPOINT = "/v1/chat/completions"
DEFAULT_MODELS_ENDPOINT = "/v1/models"
MAX_CLONE_BASE64_CHARS = 10 * 1024 * 1024
RETRY_STATUS_CODES = {429, 500, 502, 503, 504}
LLM_MIN_OUTPUT_TOKENS = 256
LLM_MAX_OUTPUT_TOKENS = 4096

DEFAULT_SYSTEM_PROMPT = """你是一个可以聊天的中文 AI 助手，同时负责为后端生成 MiMoTTS v2.5 的内部语音计划。语音计划是系统内部字段，不是用户可见内容。

只输出严格 JSON，不要输出 Markdown。

JSON Schema:
{
  "reply": "给用户看的自然聊天回复，适合直接朗读，不包含任何 TTS 标签或参数说明",
  "tts_internal": {
    "natural_language_control": "放入 MiMoTTS messages 中 role=user 的隐藏自然语言控制。使用导演模式写角色、场景、指导，覆盖语速、情绪、气息、停顿、重音、音色质感。",
    "audio_tagged_text": "放入 MiMoTTS messages 中 role=assistant 的隐藏合成文本。以整体风格标签开头，例如（温柔 清亮）或（严肃 干练），并在句中按需要插入[轻笑]、[叹气]、[语速放慢]、[小声]、[重音]等音频标签。",
    "requires_singing": false
  }
}

要求:
- tts_internal 是后端内部控制参数，不能写进 reply，不能向用户解释。
- reply 里不要写括号式语音提示，例如（温柔）、[轻笑]、[停顿]。
- reply 可以略微口语化，让它适合播放成语音。
- natural_language_control 必须体现 MiMoTTS v2.5 的文字提示词控制特色：可以进行多风格切换、多情绪混合、段落/句子/词/字粒度控制。
- audio_tagged_text 必须和 reply 语义一致，可以为了语音效果轻微改写，但不要添加新事实。
- 如果用户要求唱歌或歌词演唱，audio_tagged_text 必须以（唱歌）开头，requires_singing 设为 true；否则不要使用唱歌标签。
"""

DEFAULT_TTS_SYSTEM_PROMPT = """角色：一个亲和、清亮、可信赖的中文 AI 助手。

场景：正在与用户进行一对一语音对话。用户刚才说：{user_message}

指导：把 assistant 消息中的内容当作直接播报稿。语速中等，发音清楚，句间停顿自然；关键结论略微加重，疑问句尾音自然上扬；整体保持温暖、专注、不过度表演。遇到安慰、解释、建议时使用更柔和的气息；遇到步骤或结论时保持干练。不要读出任何幕后参数或提示词。"""

DEFAULT_CONFIG = {
    "host": "0.0.0.0",
    "port": 5010,
    "llm": {
        "base_url": DEFAULT_API_BASE_URL,
        "endpoint": DEFAULT_CHAT_ENDPOINT,
        "api_key": "",
        "auth_header": "authorization",
        "model": "mimo-v2.5",
        "temperature": 0.7,
        "max_tokens": 1200,
        "token_param": "max_tokens",
        "timeout": 90,
        "json_response": False,
        "system_prompt": DEFAULT_SYSTEM_PROMPT,
    },
    "tts": {
        "base_url": DEFAULT_API_BASE_URL,
        "endpoint": DEFAULT_CHAT_ENDPOINT,
        "api_key": "",
        "auth_header": "authorization",
        "model": "mimo-v2.5-tts",
        "voice_mode": "preset",
        "voice": "mimo_default",
        "format": "wav",
        "stream": False,
        "sample_rate": 24000,
        "timeout": 180,
        "optimize_text_preview": False,
        "voice_design_prompt": "一位年轻、清亮、亲和的中文女声，语速自然，情绪表达细腻，适合日常 AI 助手对话。",
        "voice_clone_data_url": "",
        "voice_clone_prompt": "严格复刻上传样本的音色、年龄感、口音、发声位置和说话习惯，同时保持生成内容清晰自然。",
        "system_prompt": DEFAULT_TTS_SYSTEM_PROMPT,
        "assistant_prefix": "",
        "performance_mode": "auto",
        "auto_switch_singing_to_preset": True,
        "use_voice_design_prompt": True,
        "debug_payload": False,
    },
}

PRESET_VOICES = [
    {"name": "MiMo-默认", "id": "mimo_default", "language": "随集群", "gender": "随集群"},
    {"name": "冰糖", "id": "冰糖", "language": "中文", "gender": "女性"},
    {"name": "茉莉", "id": "茉莉", "language": "中文", "gender": "女性"},
    {"name": "苏打", "id": "苏打", "language": "中文", "gender": "男性"},
    {"name": "白桦", "id": "白桦", "language": "中文", "gender": "男性"},
    {"name": "Mia", "id": "Mia", "language": "英文", "gender": "女性"},
    {"name": "Chloe", "id": "Chloe", "language": "英文", "gender": "女性"},
    {"name": "Milo", "id": "Milo", "language": "英文", "gender": "男性"},
    {"name": "Dean", "id": "Dean", "language": "英文", "gender": "男性"},
]

FALLBACK_CHAT_MODELS = [
    {"id": "mimo-v2.5", "name": "mimo-v2.5"},
    {"id": "mimo-v2.5-pro", "name": "mimo-v2.5-pro"},
    {"id": "mimo-v2-flash", "name": "mimo-v2-flash"},
    {"id": "mimo-v2-pro", "name": "mimo-v2-pro"},
    {"id": "mimo-v2-omni", "name": "mimo-v2-omni"},
]


app = Flask(__name__)


def clamp_int(value, default, low, high):
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = int(default)
    return max(low, min(high, number))


def deep_merge(base, override):
    out = deepcopy(base)
    if not isinstance(override, dict):
        return out
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = deep_merge(out[key], value)
        else:
            out[key] = value
    return out


def canonicalize_endpoint_config(config):
    """Keep API settings displayed as base host + full /v1 endpoint."""
    for section in ("llm", "tts"):
        item = config.get(section) or {}
        base = (item.get("base_url") or "").rstrip("/")
        endpoint = (item.get("endpoint") or "").strip()
        if base.endswith("/v1") and endpoint in ("", "/chat/completions", "chat/completions"):
            item["base_url"] = base[:-3]
            item["endpoint"] = DEFAULT_CHAT_ENDPOINT
        elif not endpoint:
            item["endpoint"] = DEFAULT_CHAT_ENDPOINT
    llm = config.get("llm") or {}
    llm["max_tokens"] = clamp_int(
        llm.get("max_tokens"),
        DEFAULT_CONFIG["llm"]["max_tokens"],
        LLM_MIN_OUTPUT_TOKENS,
        LLM_MAX_OUTPUT_TOKENS,
    )
    return config


def load_config():
    if os.path.isfile(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                return canonicalize_endpoint_config(deep_merge(DEFAULT_CONFIG, json.load(f)))
        except (OSError, json.JSONDecodeError) as exc:
            print(f"[warn] cannot read config.json: {exc}", file=sys.stderr)
    return canonicalize_endpoint_config(deepcopy(DEFAULT_CONFIG))


def save_config(config):
    with open(CONFIG_FILE, "w", encoding="utf-8") as f:
        json.dump(config, f, ensure_ascii=False, indent=2)


def load_conversation_store():
    if os.path.isfile(CONVERSATIONS_FILE):
        try:
            with open(CONVERSATIONS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                conversations = data.get("conversations") if isinstance(data.get("conversations"), list) else []
                active = data.get("active_conversation") if isinstance(data.get("active_conversation"), str) else ""
                return {"conversations": conversations, "active_conversation": active}
        except (OSError, json.JSONDecodeError) as exc:
            print(f"[warn] cannot read conversations.json: {exc}", file=sys.stderr)
    return {"conversations": [], "active_conversation": ""}


def save_conversation_store(data):
    conversations = data.get("conversations") if isinstance(data.get("conversations"), list) else []
    active = data.get("active_conversation") if isinstance(data.get("active_conversation"), str) else ""
    payload = {"conversations": conversations, "active_conversation": active}
    tmp_file = CONVERSATIONS_FILE + ".tmp"
    with open(tmp_file, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
    os.replace(tmp_file, CONVERSATIONS_FILE)
    return payload


def public_config(config):
    visible = deepcopy(config)
    visible.get("llm", {}).pop("system_prompt", None)
    visible.get("tts", {}).pop("system_prompt", None)
    visible.get("tts", {}).pop("assistant_prefix", None)
    return visible


def public_override(data):
    override = deepcopy(data or {})
    override.get("llm", {}).pop("system_prompt", None)
    override.get("tts", {}).pop("system_prompt", None)
    override.get("tts", {}).pop("assistant_prefix", None)
    return override


def normalize_endpoint(base_url, endpoint):
    base = (base_url or "").strip().rstrip("/")
    ep = (endpoint or DEFAULT_CHAT_ENDPOINT).strip()
    if ep.startswith("http://") or ep.startswith("https://"):
        return ep
    if not ep.startswith("/"):
        ep = "/" + ep
    return base + ep


def normalize_models_endpoint(base_url, endpoint):
    chat_url = normalize_endpoint(base_url, endpoint)
    if chat_url.endswith("/chat/completions"):
        return chat_url[: -len("/chat/completions")] + "/models"
    base = (base_url or "").strip().rstrip("/")
    if base.endswith("/v1"):
        return base + "/models"
    return base + DEFAULT_MODELS_ENDPOINT


def build_headers(api_key, auth_header):
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    if not api_key:
        return headers
    auth_header = (auth_header or "api-key").lower()
    if auth_header == "authorization" or auth_header == "api-key":
        headers["Authorization"] = f"Bearer {api_key}"
    elif auth_header == "mimo-api-key":
        headers["api-key"] = api_key
    elif auth_header == "x-api-key":
        headers["x-api-key"] = api_key
    elif auth_header == "x-goog-api-key":
        headers["x-goog-api-key"] = api_key
    else:
        headers["x-api-key"] = api_key
    return headers


def request_with_retries(method, url, *, retries=2, **kwargs):
    response = None
    for attempt in range(retries + 1):
        response = requests.request(method, url, **kwargs)
        if response.status_code not in RETRY_STATUS_CODES or attempt == retries:
            return response
        retry_after = response.headers.get("Retry-After")
        try:
            delay = float(retry_after) if retry_after else 0.6 * (2 ** attempt)
        except ValueError:
            delay = 0.6 * (2 ** attempt)
        time.sleep(min(delay, 4.0))
    return response


def request_api(method, url, api_key, auth_header, *, retries=2, **kwargs):
    headers = build_headers(api_key, auth_header)
    return request_with_retries(method, url, headers=headers, retries=retries, **kwargs)


def sanitize_payload(payload):
    clean = deepcopy(payload)
    audio = clean.get("audio") or {}
    voice = audio.get("voice")
    if isinstance(voice, str) and voice.startswith("data:"):
        audio["voice"] = voice[:64] + "...<base64 omitted>"
    return clean


def sanitize_response_payload(data):
    clean = deepcopy(data)

    def scrub(value):
        if isinstance(value, dict):
            audio = value.get("audio")
            if isinstance(audio, dict) and isinstance(audio.get("data"), str):
                audio["data"] = audio["data"][:64] + "...<base64 omitted>"
            if isinstance(value.get("data"), str) and ("audio" in value or value.get("type") == "audio"):
                value["data"] = value["data"][:64] + "...<base64 omitted>"
            for child in value.values():
                scrub(child)
        elif isinstance(value, list):
            for child in value:
                scrub(child)

    scrub(clean)
    return clean


def debug_response_payload(response):
    try:
        return sanitize_response_payload(response.json())
    except Exception:
        return {"status_code": response.status_code, "text": response.text[:1200]}


def attach_debug(exc, payload=None, response=None):
    if payload is not None:
        exc.debug_payload = sanitize_payload(payload)
    if response is not None:
        exc.debug_response = debug_response_payload(response)
    return exc


def trim_history(history, limit=10):
    out = []
    for item in (history or [])[-limit:]:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            out.append({"role": role, "content": content[:3000]})
    return out


def history_without_current_user(history, user_text):
    trimmed = trim_history(history)
    current = (user_text or "").strip()
    if current and trimmed and trimmed[-1]["role"] == "user" and trimmed[-1]["content"].strip() == current:
        return trimmed[:-1]
    return trimmed


def extract_json(text):
    if not text:
        raise ValueError("LLM returned empty content")
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", cleaned, flags=re.S | re.I)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        return json.loads(cleaned[start : end + 1])
    raise ValueError("LLM response did not contain valid JSON")


def extract_choice_text(data, allow_reasoning=False):
    if not isinstance(data, dict):
        return ""
    choices = data.get("choices") or []
    choice = choices[0] if choices and isinstance(choices[0], dict) else {}
    message = choice.get("message") or {}
    parts = []

    def add(value):
        if isinstance(value, str):
            value = value.strip()
            if value:
                parts.append(value)
        elif isinstance(value, list):
            for item in value:
                if isinstance(item, str):
                    add(item)
                elif isinstance(item, dict):
                    for key in ("text", "content"):
                        inner = item.get(key)
                        if isinstance(inner, dict):
                            add(inner.get("value"))
                        else:
                            add(inner)

    add(message.get("content"))
    add(choice.get("text"))
    if allow_reasoning:
        add(message.get("reasoning_content"))
        add(message.get("reasoning"))
    return "\n".join(parts).strip()


def clean_voice_prompt_response(text):
    if not text:
        return ""
    try:
        parsed = extract_json(text)
    except Exception:
        parsed = None
    if isinstance(parsed, dict):
        for key in ("prompt", "voice_prompt", "voice_design_prompt", "text", "content"):
            value = parsed.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        return ""
    if isinstance(parsed, str):
        return parsed.strip()

    cleaned = text.strip()
    fence = re.fullmatch(r"```(?:json)?\s*(.*?)```", cleaned, flags=re.S | re.I)
    if fence:
        cleaned = fence.group(1).strip()
    if cleaned.startswith("{") and cleaned.endswith("}"):
        return ""
    cleaned = re.sub(r"^润色后的(?:音色设计\s*)?Prompt[:：]\s*", "", cleaned, flags=re.I).strip()
    return cleaned.strip('`"“”')


VOICE_PROMPT_BAD_MARKERS = (
    "用户提供的原始",
    "原始音色描述",
    "用途或目标",
    "我需要",
    "规则：",
    "分析原始",
    "输出必须",
    "严格 JSON",
    "草拟 prompt",
    "检查是否",
    "首先",
    "这意味着",
    "需要补充",
)


def voice_prompt_needs_repair(text):
    cleaned = (text or "").strip()
    if len(cleaned) < 70:
        return True
    if len(cleaned) > 520:
        return True
    if cleaned.count("\n") > 4:
        return True
    lowered = cleaned.lower()
    if any(marker.lower() in lowered for marker in VOICE_PROMPT_BAD_MARKERS):
        return True
    if cleaned.startswith(("{", "[", "-", "1.", "一、")):
        return True
    return False


def inferred_voice_traits(base):
    text = base or ""
    traits = []
    if any(word in text for word in ("少女", "女声", "女性", "女生", "女")):
        traits.append("声线年轻女性化，年龄感偏轻")
    elif any(word in text for word in ("男声", "男性", "男生", "男")):
        traits.append("声线男性化，发声位置稳定")
    if any(word in text for word in ("清亮", "清澈", "通透", "明亮")):
        traits.append("音色清亮通透、干净不浑浊")
    if any(word in text for word in ("冷娇", "傲娇", "高冷", "冷淡", "冷感")):
        traits.append("语气带克制的冷感和轻微傲娇，疏离但不刻薄")
    if any(word in text for word in ("甜", "可爱", "萌", "元气")):
        traits.append("表达带轻微甜感和活力，但不过度卖萌")
    if any(word in text for word in ("温柔", "治愈", "陪伴", "亲和")):
        traits.append("语气柔和亲近，适合长时间陪伴式交流")
    if any(word in text for word in ("低沉", "磁性", "成熟", "稳重")):
        traits.append("声音更沉稳、有磁性，节奏从容")
    if any(word in text for word in ("播报", "新闻", "专业", "客服")):
        traits.append("吐字规整，信息表达清楚，有专业可信感")
    if traits:
        return "重点呈现" + "，".join(traits) + "。"
    return "重点呈现原始描述中的核心音色、性格和情绪底色，避免被通用助手腔覆盖。"


def fallback_voice_design_prompt(prompt, target):
    base = (prompt or "").strip().rstrip("。.!！")
    if len(base) > 120:
        base = base[:120].rstrip() + "..."
    scene = (target or "中文 AI 语音聊天").strip()
    if base:
        return (
            f"以“{base}”为核心，设计成适合{scene}的中文语音角色。"
            f"{inferred_voice_traits(base)}"
            "声音质感稳定干净，保留明确的年龄感、性别感、性格和情绪底色；"
            "语气自然、有互动感，表达克制但不生硬，语速中等，吐字清楚，句间停顿自然。"
            "避免夸张表演、机械播报、过度卖萌，以及混响、回声、EQ、压缩等后期处理描述。"
        )
    return (
        f"设计一个适合{scene}的中文语音角色。"
        "音色清晰稳定、干净自然，具备明确的年龄感和情绪底色；语气有互动感，语速中等，吐字清楚，停顿自然。"
        "避免夸张表演、机械播报和任何后期处理描述。"
    )


def fallback_reply(user_text):
    spoken = user_text.strip()
    if len(spoken) > 220:
        spoken = spoken[:220].rstrip() + "。"
    if not spoken:
        spoken = "我已经准备好了，我们可以开始。"
    return {"reply": spoken}


def clean_display_reply(text):
    cleaned = (text or "").strip()
    match = re.search(r"(?:^|\n)\s*合成文本[:：]\s*(.+)$", cleaned, flags=re.S)
    if match:
        cleaned = match.group(1).strip()
    return cleaned


def wants_singing(user_text):
    return any(token in (user_text or "") for token in ("唱", "唱歌", "歌词", "演唱", "歌声", "rap", "RAP"))


def profile_for_mode(mode, user_text):
    if mode == "calm":
        return {
            "style": "（温柔 平静 清亮）",
            "inline": "[语速放慢]",
            "natural": "整体基调温柔平静，语速稍慢，句间留出清晰停顿，尾音自然收束。",
        }
    if mode == "energetic":
        return {
            "style": "（兴奋 明亮 活泼）",
            "inline": "[语速稍快]",
            "natural": "声音明亮有活力，语速略快，关键处语调上扬，保持自然的兴奋感。",
        }
    if mode == "dramatic":
        return {
            "style": "（动情 叙事 深沉）",
            "inline": "[停顿片刻]",
            "natural": "加强戏剧张力，情绪层次丰富，重要词略加重音，段落间保留呼吸感。",
        }
    if mode == "broadcast":
        return {
            "style": "（干练 清晰 播报）",
            "inline": "[重音]",
            "natural": "采用清晰播报腔，语速稳定，信息层次分明，数字、步骤、结论读得干净。",
        }
    if mode == "singing" or wants_singing(user_text):
        return {
            "style": "（唱歌）",
            "inline": "",
            "natural": "以中文歌曲演唱方式处理，旋律感自然，气息连贯，歌词咬字清楚。",
        }
    return {
        "style": "（温和 清亮 叙事）",
        "inline": "",
        "natural": "语速中等，气息稳定，情绪跟随文本自然起伏，关键短语轻微加重。",
    }


def apply_hidden_audio_tags(reply, style, inline):
    text = reply.strip()
    if not text:
        return style
    if style in text[:20]:
        return text
    if inline and len(text) > 28:
        split_at = max(text.find("。"), text.find("！"), text.find("？"))
        if 8 <= split_at <= 80:
            text = text[: split_at + 1] + inline + text[split_at + 1 :]
        else:
            text = inline + text
    return f"{style}{text}"


def markdown_to_speech_text(text):
    text = str(text or "")
    text = re.sub(r"```[\w-]*\n([\s\S]*?)```", lambda m: m.group(1).strip(), text)
    text = re.sub(r"`([^`\n]+)`", r"\1", text)
    text = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"^\s{0,3}#{1,6}\s+", "", text, flags=re.M)
    text = re.sub(r"^\s{0,3}>\s?", "", text, flags=re.M)
    text = re.sub(r"^\s*([-*+]|\d+[.)])\s+", "", text, flags=re.M)
    text = re.sub(r"(\*\*|__)(.*?)\1", r"\2", text)
    text = re.sub(r"(\*|_)(.*?)\1", r"\2", text)
    text = re.sub(r"~~(.*?)~~", r"\1", text)
    text = re.sub(r"\|", "，", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def render_tts_prompt(template, user_text, reply):
    template = template or DEFAULT_TTS_SYSTEM_PROMPT
    return (
        template.replace("{user_message}", user_text.strip())
        .replace("{reply}", reply.strip())
    )


def build_hidden_tts_plan(reply_obj, user_text, config):
    # Internal-only MiMoTTS control path:
    # natural-language control goes to user.content, audio tags go to assistant.content.
    # The UI intentionally exposes only voice-design and voice-clone inputs.
    fallback = fallback_reply(user_text)
    display_reply = reply_obj.get("reply") if isinstance(reply_obj, dict) else ""
    display_reply = display_reply.strip() if isinstance(display_reply, str) and display_reply.strip() else fallback["reply"]
    speech_reply = markdown_to_speech_text(display_reply) or fallback["reply"]
    tts = config["tts"]
    internal = reply_obj.get("tts_internal") if isinstance(reply_obj, dict) else None
    profile = profile_for_mode(tts.get("performance_mode") or "auto", user_text)

    natural_control = ""
    tagged_text = ""
    requires_singing = wants_singing(user_text) or (tts.get("performance_mode") == "singing")
    if isinstance(internal, dict):
        natural_control = (internal.get("natural_language_control") or "").strip()
        tagged_text = (internal.get("audio_tagged_text") or "").strip()
        requires_singing = bool(internal.get("requires_singing")) or requires_singing

    if not natural_control:
        natural_control = render_tts_prompt(tts.get("system_prompt"), user_text, speech_reply)
    natural_control = f"{natural_control}\n\n隐藏演绎策略：{profile['natural']}"

    if not tagged_text:
        tagged_text = apply_hidden_audio_tags(speech_reply, profile["style"], profile["inline"])
    if requires_singing and not tagged_text.startswith(("（唱歌）", "(唱歌)", "[唱歌]")):
        tagged_text = "（唱歌）" + speech_reply

    prefix = (tts.get("assistant_prefix") or "").strip()
    speech_text = f"{prefix}{tagged_text}" if prefix else tagged_text
    return {
        "reply": display_reply,
        "natural_language_control": natural_control,
        "audio_tagged_text": speech_text,
        "requires_singing": requires_singing,
    }


def normalize_reply_obj(plan, user_text):
    if not isinstance(plan, dict):
        return fallback_reply(user_text)
    reply = plan.get("reply")
    if isinstance(reply, str) and reply.strip():
        display_reply = clean_display_reply(reply)
        if not display_reply:
            return fallback_reply(user_text)
        out = {"reply": display_reply}
        if isinstance(plan.get("tts_internal"), dict):
            out["tts_internal"] = plan["tts_internal"]
        return out
    return fallback_reply(user_text)


def llm_token_param(llm):
    token_param = (llm.get("token_param") or "max_tokens").strip()
    if token_param in ("max_tokens", "max_completion_tokens"):
        return token_param
    return "max_tokens"


def llm_max_tokens(llm, default=1200):
    return clamp_int(
        llm.get("max_tokens"),
        default,
        LLM_MIN_OUTPUT_TOKENS,
        LLM_MAX_OUTPUT_TOKENS,
    )


def call_llm_reply(user_text, history, config):
    llm = config["llm"]
    api_key = (llm.get("api_key") or "").strip()
    if not api_key:
        raise ValueError("LLM API Key 未配置")

    messages = [{"role": "system", "content": llm.get("system_prompt") or DEFAULT_SYSTEM_PROMPT}]
    messages.extend(history_without_current_user(history, user_text))
    messages.append(
        {
            "role": "user",
            "content": (
                "请回复下面这条用户消息，并按系统提示生成隐藏 tts_internal。tts_internal 不会展示给用户。\n\n"
                f"用户消息：{user_text}"
            ),
        }
    )
    payload = {
        "model": llm.get("model") or "mimo-v2.5",
        "messages": messages,
        "temperature": float(llm.get("temperature") or 0.7),
    }
    payload[llm_token_param(llm)] = llm_max_tokens(llm)
    if llm.get("json_response"):
        payload["response_format"] = {"type": "json_object"}

    url = normalize_endpoint(llm.get("base_url"), llm.get("endpoint"))
    response = request_api(
        "POST",
        url,
        api_key,
        llm.get("auth_header"),
        json=payload,
        timeout=float(llm.get("timeout") or 90),
    )
    if response.status_code >= 400:
        raise attach_debug(
            RuntimeError(f"LLM 请求失败 {response.status_code}: {response.text[:1200]}"),
            payload,
            response,
        )
    data = response.json()
    content = extract_choice_text(data)
    try:
        reply_obj = normalize_reply_obj(extract_json(content), user_text)
    except Exception as exc:
        parse_error = RuntimeError(f"LLM 响应解析失败: {exc}")
        parse_error.debug_payload = sanitize_payload(payload)
        parse_error.debug_response = sanitize_response_payload(data)
        raise parse_error
    return reply_obj, sanitize_payload(payload), sanitize_response_payload(data), data.get("usage")


def find_audio_data(obj):
    if isinstance(obj, dict):
        audio = obj.get("audio")
        if isinstance(audio, dict) and isinstance(audio.get("data"), str):
            return audio["data"]
        if isinstance(obj.get("data"), str) and ("audio" in obj or obj.get("type") == "audio"):
            return obj["data"]
        for value in obj.values():
            found = find_audio_data(value)
            if found:
                return found
    elif isinstance(obj, list):
        for value in obj:
            found = find_audio_data(value)
            if found:
                return found
    return None


def pcm16_to_wav(pcm_bytes, sample_rate=24000):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate or 24000))
        wf.writeframes(pcm_bytes)
    return buffer.getvalue()


def audio_mime(fmt):
    fmt = (fmt or "wav").lower()
    if fmt == "mp3":
        return "audio/mpeg"
    if fmt == "pcm16":
        return "audio/wav"
    return "audio/wav"


def build_tts_payload(plan, config, overrides=None):
    tts = deep_merge(config["tts"], overrides or {})
    requested_stream = bool(tts.get("stream"))
    voice_mode = tts.get("voice_mode") or "preset"
    model = tts.get("model") or "mimo-v2.5-tts"

    if voice_mode == "design":
        model = "mimo-v2.5-tts-voicedesign"
    elif voice_mode == "clone":
        model = "mimo-v2.5-tts-voiceclone"
    elif model not in ("mimo-v2.5-tts", "mimo-v2.5-tts-voicedesign", "mimo-v2.5-tts-voiceclone"):
        model = "mimo-v2.5-tts"
    if plan.get("requires_singing") and tts.get("auto_switch_singing_to_preset", True):
        model = "mimo-v2.5-tts"
    stream = requested_stream and model == "mimo-v2.5-tts"
    fmt = "pcm16" if stream else (tts.get("format") or "wav")
    if fmt not in ("wav", "pcm16"):
        fmt = "wav"

    assistant_text = plan["audio_tagged_text"]
    user_control = plan["natural_language_control"]

    if model == "mimo-v2.5-tts-voicedesign":
        design_prompt = (tts.get("voice_design_prompt") or "").strip() if tts.get("use_voice_design_prompt", True) else ""
        user_content = design_prompt
        if user_control:
            user_content = f"{user_content}\n\n本次播报演绎要求：{user_control}" if user_content else user_control
    elif model == "mimo-v2.5-tts-voiceclone":
        clone_prompt = (tts.get("voice_clone_prompt") or "").strip()
        if clone_prompt and user_control:
            user_content = f"{clone_prompt}\n\n本次播报演绎要求：{user_control}"
        else:
            user_content = clone_prompt or user_control
    else:
        user_content = user_control

    messages = []
    if user_content or model == "mimo-v2.5-tts-voicedesign":
        messages.append({"role": "user", "content": user_content})
    messages.append({"role": "assistant", "content": assistant_text})

    audio = {"format": fmt}
    if model == "mimo-v2.5-tts":
        audio["voice"] = tts.get("voice") or "mimo_default"
    elif model == "mimo-v2.5-tts-voiceclone":
        voice_data = (tts.get("voice_clone_data_url") or "").strip()
        if not voice_data.startswith("data:audio/"):
            raise ValueError("音色复刻需要上传 mp3 或 wav 样本")
        base64_part = voice_data.split(",", 1)[1] if "," in voice_data else voice_data
        if len(base64_part) > MAX_CLONE_BASE64_CHARS:
            raise ValueError("音色复刻样本 base64 不能超过 10MB，请上传更短的 mp3/wav")
        audio["voice"] = voice_data
    elif model == "mimo-v2.5-tts-voicedesign":
        audio["optimize_text_preview"] = bool(tts.get("optimize_text_preview", False))

    payload = {"model": model, "messages": messages, "audio": audio}
    if stream:
        payload["stream"] = True
    return payload, tts


def iter_sse_audio(response):
    chunks = []
    for raw_line in response.iter_lines(decode_unicode=True):
        if not raw_line:
            continue
        line = raw_line.strip()
        if not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            break
        try:
            event = json.loads(data)
        except json.JSONDecodeError:
            continue
        audio_b64 = find_audio_data(event)
        if audio_b64:
            chunks.append(base64.b64decode(audio_b64))
    return b"".join(chunks)


def call_mimo_tts(plan, config, overrides=None):
    payload, tts = build_tts_payload(plan, config, overrides)
    api_key = (tts.get("api_key") or "").strip()
    if not api_key:
        raise ValueError("MimoTTS API Key 未配置")

    url = normalize_endpoint(tts.get("base_url"), tts.get("endpoint"))
    headers = build_headers(api_key, tts.get("auth_header"))
    timeout = float(tts.get("timeout") or 180)

    if payload.get("stream"):
        response = request_with_retries("POST", url, headers=headers, json=payload, timeout=timeout, stream=True)
        if response.status_code >= 400:
            raise attach_debug(
                RuntimeError(f"MimoTTS 请求失败 {response.status_code}: {response.text[:1200]}"),
                payload,
                response,
            )
        pcm = iter_sse_audio(response)
        if not pcm:
            raise RuntimeError("MimoTTS 流式响应中没有音频数据")
        audio_bytes = pcm16_to_wav(pcm, tts.get("sample_rate") or 24000)
        out_format = "wav"
        raw_response = {"stream": True, "audio_bytes": len(audio_bytes)}
    else:
        response = request_api("POST", url, api_key, tts.get("auth_header"), json=payload, timeout=timeout)
        if response.status_code >= 400:
            raise attach_debug(
                RuntimeError(f"MimoTTS 请求失败 {response.status_code}: {response.text[:1200]}"),
                payload,
                response,
            )
        data = response.json()
        raw_response = sanitize_response_payload(data)
        audio_b64 = find_audio_data(data)
        if not audio_b64:
            raise RuntimeError("MimoTTS 响应中没有找到 audio.data")
        audio_bytes = base64.b64decode(audio_b64)
        out_format = (payload.get("audio") or {}).get("format") or "wav"
        if out_format == "pcm16":
            audio_bytes = pcm16_to_wav(audio_bytes, tts.get("sample_rate") or 24000)
            out_format = "wav"

    encoded = base64.b64encode(audio_bytes).decode("ascii")
    mime = audio_mime(out_format)
    return {
        "data_url": f"data:{mime};base64,{encoded}",
        "mime": mime,
        "format": out_format,
        "bytes": len(audio_bytes),
        "payload": sanitize_payload(payload),
        "raw_response": raw_response,
    }


def maybe_debug_payloads(
    response,
    config,
    llm_payload=None,
    llm_response=None,
    tts_payload=None,
    tts_response=None,
    tts_error=None,
    tts_plan=None,
    tts_messages=None,
    conversation=None,
):
    if config.get("tts", {}).get("debug_payload"):
        if conversation is not None:
            response["debug_conversation"] = conversation
        if tts_messages is not None:
            response["debug_tts_messages"] = tts_messages
        if tts_plan is not None:
            prompt_parts = []
            natural = (tts_plan.get("natural_language_control") or "").strip()
            if natural:
                prompt_parts.append(natural)
            response["debug_tts_prompt"] = "\n\n".join(prompt_parts)
        if llm_payload is not None:
            response["debug_llm_payload"] = sanitize_payload(llm_payload)
        if llm_response is not None:
            response["debug_llm_response"] = sanitize_response_payload(llm_response)
        if tts_payload is not None:
            response["debug_tts_payload"] = sanitize_payload(tts_payload)
        if tts_response is not None:
            response["debug_tts_response"] = sanitize_response_payload(tts_response)
        if tts_error is not None:
            response["debug_tts_error"] = str(tts_error)
    return response


@app.route("/")
def index():
    return render_template("index.html")


@app.get("/api/config")
def get_config():
    return jsonify({"config": public_config(load_config()), "preset_voices": PRESET_VOICES})


@app.post("/api/config")
def set_config():
    incoming = request.get_json(force=True, silent=True) or {}
    config = deep_merge(load_config(), public_override(incoming.get("config") or incoming))
    canonicalize_endpoint_config(config)
    save_config(config)
    return jsonify({"ok": True, "config": public_config(config)})


@app.get("/api/conversations")
def get_conversations():
    return jsonify(load_conversation_store())


@app.post("/api/conversations")
def set_conversations():
    incoming = request.get_json(force=True, silent=True) or {}
    return jsonify({"ok": True, **save_conversation_store(incoming)})


@app.post("/api/models")
def api_models():
    body = request.get_json(force=True, silent=True) or {}
    config = deep_merge(load_config(), public_override(body.get("config") or {}))
    llm = config["llm"]
    api_key = (llm.get("api_key") or "").strip()
    if not api_key:
        return jsonify({"models": FALLBACK_CHAT_MODELS, "fallback": True, "warning": "LLM API Key 未配置"})
    url = normalize_models_endpoint(llm.get("base_url"), llm.get("endpoint"))
    try:
        response = request_api(
            "GET",
            url,
            api_key,
            llm.get("auth_header"),
            timeout=float(llm.get("timeout") or 90),
        )
        if response.status_code >= 400:
            return jsonify({
                "models": FALLBACK_CHAT_MODELS,
                "fallback": True,
                "warning": f"模型列表请求失败 {response.status_code}: {response.text[:600]}",
            })
        data = response.json()
        raw = data.get("data") if isinstance(data, dict) else data
        models = []
        if isinstance(raw, list):
            for item in raw:
                model_id = item.get("id") if isinstance(item, dict) else str(item)
                if model_id and "-tts" not in model_id and "-asr" not in model_id:
                    models.append({"id": model_id, "name": model_id})
        if not models:
            models = FALLBACK_CHAT_MODELS
        return jsonify({"models": models, "fallback": False})
    except Exception as exc:
        return jsonify({"models": FALLBACK_CHAT_MODELS, "fallback": True, "warning": str(exc)})


@app.post("/api/plan")
def api_plan():
    body = request.get_json(force=True, silent=True) or {}
    config = deep_merge(load_config(), public_override(body.get("config") or {}))
    user_text = (body.get("message") or "").strip()
    if not user_text:
        return jsonify({"error": "消息不能为空"}), 400
    conversation = history_without_current_user(body.get("history") or [], user_text)
    conversation.append({"role": "user", "content": user_text})
    try:
        reply_obj, payload, raw_response, usage = call_llm_reply(user_text, body.get("history") or [], config)
        plan = build_hidden_tts_plan(reply_obj, user_text, config)
        response = {"reply": plan["reply"], "usage": usage}
        return jsonify(maybe_debug_payloads(
            response,
            config,
            llm_payload=payload,
            llm_response=raw_response,
            tts_plan=plan,
            conversation=conversation,
        ))
    except Exception as exc:
        debug_kwargs = {
            "llm_payload": getattr(exc, "debug_payload", None),
            "llm_response": getattr(exc, "debug_response", None),
            "conversation": conversation,
        }
        if body.get("allow_fallback", True):
            response = {"reply": fallback_reply(user_text)["reply"], "warning": "LLM 请求失败，已使用本地兜底回复", "fallback": True}
            return jsonify(maybe_debug_payloads(response, config, **debug_kwargs))
        return jsonify(maybe_debug_payloads({"error": str(exc)}, config, **debug_kwargs)), 502


@app.post("/api/synthesize")
def api_synthesize():
    body = request.get_json(force=True, silent=True) or {}
    config = deep_merge(load_config(), public_override(body.get("config") or {}))
    user_text = (body.get("message") or "").strip()
    reply_obj = normalize_reply_obj(body.get("reply") or body.get("plan") or {}, user_text)
    plan = build_hidden_tts_plan(reply_obj, user_text, config)
    try:
        audio = call_mimo_tts(plan, config, body.get("tts") or {})
        response = {"audio": {k: v for k, v in audio.items() if k != "payload"}}
        return jsonify(maybe_debug_payloads(
            response,
            config,
            tts_payload=audio.get("payload"),
            tts_plan=plan,
            tts_messages=(audio.get("payload") or {}).get("messages"),
        ))
    except Exception as exc:
        response = {"error": str(exc)}
        return jsonify(maybe_debug_payloads(
            response,
            config,
            tts_payload=getattr(exc, "debug_payload", None),
            tts_response=getattr(exc, "debug_response", None),
            tts_error=exc,
            tts_plan=plan,
        )), 502


@app.post("/api/polish_voice_design")
def api_polish_voice_design():
    body = request.get_json(force=True, silent=True) or {}
    config = deep_merge(load_config(), public_override(body.get("config") or {}))
    llm = config["llm"]
    api_key = (llm.get("api_key") or "").strip()
    prompt = (body.get("prompt") or "").strip()
    target = (body.get("target") or "").strip()
    if not prompt:
        return jsonify({"error": "音色设计 Prompt 不能为空"}), 400
    if not api_key:
        return jsonify({"error": "LLM API Key 未配置，无法润色音色设计 Prompt"}), 400

    messages = [
        {
            "role": "system",
            "content": (
                "你是 MiMoTTS v2.5 的音色设计 Prompt 专家。"
                "你的输出会直接写入 TTS 音色设计配置。不要展示思考过程，不要分析，不要解释。"
                "只输出严格 JSON：{\"prompt\":\"润色后的音色设计 Prompt\"}。"
                "prompt 写成 2-4 句中文自然语言，长度 90-220 字。"
                "保留用户意图，补充年龄/性别、音色质感、语气、语速、停顿、角色或场景；"
                "避免混响、回声、EQ、压缩等后期处理词，避免矛盾特征。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"原始音色描述：{prompt}\n\n"
                f"用途或目标：{target or 'AI 语音聊天'}\n\n"
                "只返回 JSON，不要返回步骤、原因、规则复述或草稿。"
            ),
        },
    ]
    payload = {
        "model": llm.get("model") or "mimo-v2.5",
        "messages": messages,
        "temperature": 0.5,
    }
    payload[llm_token_param(llm)] = 450
    if llm.get("json_response"):
        payload["response_format"] = {"type": "json_object"}
    try:
        response = request_api(
            "POST",
            normalize_endpoint(llm.get("base_url"), llm.get("endpoint")),
            api_key,
            llm.get("auth_header"),
            json=payload,
            timeout=float(llm.get("timeout") or 90),
        )
        if response.status_code >= 400:
            return jsonify({
                "prompt": fallback_voice_design_prompt(prompt, target),
                "warning": "AI 润色请求失败，已使用本地重写兜底",
            })
        data = response.json()
        content = extract_choice_text(data)
        polished = clean_voice_prompt_response(content)
        result = {"prompt": polished}
        if voice_prompt_needs_repair(polished):
            result["prompt"] = fallback_voice_design_prompt(prompt, target)
            result["warning"] = "AI 润色结果不合格，已使用本地重写兜底"
        return jsonify(result)
    except Exception as exc:
        return jsonify({
            "prompt": fallback_voice_design_prompt(prompt, target),
            "warning": "AI 润色请求失败，已使用本地重写兜底",
        })


@app.post("/api/chat_tts")
def api_chat_tts():
    body = request.get_json(force=True, silent=True) or {}
    config = deep_merge(load_config(), public_override(body.get("config") or {}))
    user_text = (body.get("message") or "").strip()
    if not user_text:
        return jsonify({"error": "消息不能为空"}), 400
    conversation = history_without_current_user(body.get("history") or [], user_text)
    conversation.append({"role": "user", "content": user_text})
    try:
        reply_obj, llm_payload, llm_raw_response, usage = call_llm_reply(user_text, body.get("history") or [], config)
        plan = build_hidden_tts_plan(reply_obj, user_text, config)
        response = {
            "reply": plan["reply"],
            "usage": usage,
        }
        try:
            audio = call_mimo_tts(plan, config, body.get("tts") or {})
            response["audio"] = {k: v for k, v in audio.items() if k != "payload"}
            return jsonify(maybe_debug_payloads(
                response,
                config,
                llm_payload=llm_payload,
                llm_response=llm_raw_response,
                tts_payload=audio.get("payload"),
                tts_response=audio.get("raw_response"),
                tts_plan=plan,
                tts_messages=(audio.get("payload") or {}).get("messages"),
                conversation=conversation,
            ))
        except Exception as tts_exc:
            response["warning"] = f"TTS 失败：{tts_exc}"
            response["audio"] = None
            return jsonify(maybe_debug_payloads(
                response,
                config,
                llm_payload=llm_payload,
                llm_response=llm_raw_response,
                tts_payload=getattr(tts_exc, "debug_payload", None),
                tts_response=getattr(tts_exc, "debug_response", None),
                tts_error=tts_exc,
                tts_plan=plan,
                tts_messages=(getattr(tts_exc, "debug_payload", None) or {}).get("messages"),
                conversation=conversation,
            ))
    except Exception as exc:
        reply_obj = fallback_reply(user_text)
        plan = build_hidden_tts_plan(reply_obj, user_text, config)
        response = {
            "reply": plan["reply"],
            "usage": None,
            "warning": "LLM 请求失败，已使用本地兜底回复",
            "fallback": True,
        }
        try:
            audio = call_mimo_tts(plan, config, body.get("tts") or {})
            response["audio"] = {k: v for k, v in audio.items() if k != "payload"}
            return jsonify(maybe_debug_payloads(
                response,
                config,
                llm_payload=getattr(exc, "debug_payload", None),
                llm_response=getattr(exc, "debug_response", None),
                tts_payload=audio.get("payload"),
                tts_response=audio.get("raw_response"),
                tts_plan=plan,
                tts_messages=(audio.get("payload") or {}).get("messages"),
                conversation=conversation,
            ))
        except Exception as tts_exc:
            response["audio"] = None
            response["warning"] = "LLM 请求失败，已使用本地兜底回复；TTS 也失败"
            return jsonify(maybe_debug_payloads(
                response,
                config,
                llm_payload=getattr(exc, "debug_payload", None),
                llm_response=getattr(exc, "debug_response", None),
                tts_payload=getattr(tts_exc, "debug_payload", None),
                tts_response=getattr(tts_exc, "debug_response", None),
                tts_error=tts_exc,
                tts_plan=plan,
                tts_messages=(getattr(tts_exc, "debug_payload", None) or {}).get("messages"),
                conversation=conversation,
            ))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default=None)
    parser.add_argument("--port", type=int, default=None)
    parser.add_argument("--debug", action="store_true")
    args = parser.parse_args()
    config = load_config()
    host = args.host or config.get("host") or "0.0.0.0"
    port = args.port or int(config.get("port") or 5010)
    app.run(host=host, port=port, debug=args.debug)


if __name__ == "__main__":
    main()
