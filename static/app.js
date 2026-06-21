const SK = {
  settings: "voiceui-settings-v1",
  messages: "voiceui-messages-v1",
  conversations: "voiceui-conversations-v1",
  activeConversation: "voiceui-active-conversation-v1",
  personal: "voiceui-personal-v1",
  historyCollapsed: "voiceui-history-collapsed-v1",
};

let config = null;
let presetVoices = [];
let conversations = [];
let activeConversationId = "";
let messages = [];
let historyCollapsed = false;
let busy = false;
let lastUserText = "";
let lastReply = null;
let llmModels = [];
let currentAudio = null;
let currentAudioUrl = "";
let assetCache = {};
let assetObjectUrls = {};
let conversationSaveTimer = null;
let conversationSaveInFlight = null;
let conversationSavePending = false;
let localHistoryMigrated = false;
let personal = {
  bg: "warm-cream",
  bgCustom: "",
  opacity: 70,
  userName: "You",
  userAvatar: "你",
  userAvatarImage: "",
  aiName: "MiMo",
  aiAvatar: "AI",
  aiAvatarImage: "",
  waitingText: "正在思考...",
};

const PRESETS = [
  { id: "warm-cream", name: "暖米", css: "linear-gradient(135deg, #f8edd1 0%, #f0dfb8 50%, #e8d3a3 100%)" },
  { id: "peach-sun", name: "蜜桃", css: "linear-gradient(135deg, #fde6c5 0%, #f7c9a3 50%, #efb38a 100%)" },
  { id: "sand-rose", name: "沙玫", css: "linear-gradient(135deg, #fbe7d0 0%, #f0c9b9 50%, #d9a597 100%)" },
  { id: "olive-honey", name: "橄榄蜜", css: "linear-gradient(135deg, #f3ecc4 0%, #e2d089 50%, #c0a657 100%)" },
  { id: "linen", name: "亚麻", css: "linear-gradient(135deg, #f7efe1 0%, #ece1cb 50%, #ddcfb3 100%)" },
  { id: "paper-grid", name: "纸纹", css: "repeating-linear-gradient(0deg, #f6ecd2 0px, #f6ecd2 24px, #f0e4c4 25px), repeating-linear-gradient(90deg, transparent 0px, transparent 24px, rgba(122,95,60,0.05) 25px)" },
];

const DEFAULT_API_BASE_URL = "https://api.xiaomimimo.com";
const DEFAULT_CHAT_ENDPOINT = "/v1/chat/completions";
const ASSET_DB_NAME = "voiceui-assets-v1";
const ASSET_STORE = "assets";
const ASSET_FIELDS = ["bgCustom", "userAvatarImage", "aiAvatarImage"];

const $ = (id) => document.getElementById(id);
const els = {
  bgLayer: document.querySelector(".bg-layer"),
  historyList: $("historyList"),
  statusText: $("statusText"),
  messages: $("messages"),
  input: $("input"),
  sendBtn: $("sendBtn"),
  planOnlyBtn: $("planOnlyBtn"),
  newChatBtn: $("newChatBtn"),
  historyToggleBtn: $("historyToggleBtn"),
  settingsBtn: $("settingsBtn"),
  modalRoot: $("modalRoot"),
  toast: $("toast"),
};

const ICON = {
  trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M6 6h12v12H6z"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>',
  volume: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 21v-5h5"/><path d="M3 12A9 9 0 0 1 18.5 5.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.33 1.82 2 2 0 1 1-3.34 0A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1.82-.33 2 2 0 1 1 0-3.34A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06A2 2 0 1 1 7.04 4.3l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .33-1.82 2 2 0 1 1 3.34 0A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.27.38.62.7 1 .94.38.24.83.36 1.28.33a2 2 0 1 1 0 3.46A1.65 1.65 0 0 0 19.4 15Z"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>',
  chevronUp: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m18 15-6-6-6 6"/></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m6 9 6 6 6-6"/></svg>',
  chevronLeft: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m15 18-6-6 6-6"/></svg>',
  chevronRight: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m9 18 6-6-6-6"/></svg>',
};

const escapeHtml = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[c]));

function safeHref(url) {
  const value = String(url || "").trim().replace(/[\u0000-\u001F\u007F]+/g, "");
  if (/^(https?:|mailto:|tel:)/i.test(value) || value.startsWith("/")) return value;
  return "#";
}

function renderInlineMarkdown(text) {
  const codeSpans = [];
  let out = String(text || "").replace(/`([^`\n]+)`/g, (_, code) => {
    const token = `\uE000${codeSpans.length}\uE001`;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });
  out = escapeHtml(out);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, label, url) => {
    const href = safeHref(url.replace(/&amp;/g, "&").replace(/&quot;/g, '"'));
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  out = out
    .replace(/(\*\*|__)(.+?)\1/g, "<strong>$2</strong>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>")
    .replace(/(^|[^\*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");
  codeSpans.forEach((html, i) => {
    out = out.replaceAll(`\uE000${i}\uE001`, html);
  });
  return out;
}

function splitTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function isTableDivider(line) {
  return /^:?-{3,}:?(\s*\|\s*:?-{3,}:?)+$/.test(line.trim().replace(/^\|/, "").replace(/\|$/, ""));
}

function isMarkdownBlockStart(line, nextLine = "") {
  const trimmed = line.trim();
  return /^```/.test(trimmed)
    || /^#{1,6}\s+/.test(trimmed)
    || /^>\s?/.test(trimmed)
    || /^([-*+])\s+/.test(trimmed)
    || /^\d+[.)]\s+/.test(trimmed)
    || /^-{3,}$/.test(trimmed)
    || (trimmed.includes("|") && isTableDivider(nextLine));
}

function renderMarkdown(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const fence = trimmed.match(/^```([\w-]*)\s*$/);
    if (fence) {
      const lang = fence[1] || "";
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      html.push(`<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 6);
      html.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      html.push("<hr>");
      i += 1;
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      html.push(`<blockquote>${renderMarkdown(quote.join("\n"))}</blockquote>`);
      continue;
    }

    if (trimmed.includes("|") && isTableDivider(lines[i + 1] || "")) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const headHtml = headers.map((cell) => `<th>${renderInlineMarkdown(cell)}</th>`).join("");
      const bodyHtml = rows.map((row) => `<tr>${row.map((cell) => `<td>${renderInlineMarkdown(cell)}</td>`).join("")}</tr>`).join("");
      html.push(`<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`);
      continue;
    }

    const unordered = trimmed.match(/^([-*+])\s+(.+)$/);
    if (unordered) {
      const items = [];
      while (i < lines.length) {
        const item = lines[i].trim().match(/^([-*+])\s+(.+)$/);
        if (!item) break;
        items.push(`<li>${renderInlineMarkdown(item[2])}</li>`);
        i += 1;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (ordered) {
      const items = [];
      while (i < lines.length) {
        const item = lines[i].trim().match(/^\d+[.)]\s+(.+)$/);
        if (!item) break;
        items.push(`<li>${renderInlineMarkdown(item[1])}</li>`);
        i += 1;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !isMarkdownBlockStart(lines[i], lines[i + 1] || "")) {
      para.push(lines[i]);
      i += 1;
    }
    html.push(`<p>${renderInlineMarkdown(para.join("\n")).replace(/\n/g, "<br>")}</p>`);
  }
  return html.join("");
}

function showToast(text, type = "") {
  els.toast.textContent = text;
  els.toast.className = "toast show" + (type ? " " + type : "");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.remove("show"), 2400);
}

function setStatus(text) {
  const label = text || "等待输入";
  const isError = label === "初始化失败";
  const isBusy = label !== "等待输入" && !isError;
  els.statusText.setAttribute("aria-label", label);
  els.statusText.classList.toggle("busy", isBusy);
  els.statusText.classList.toggle("error", isError);
}

function readLocalConversationState() {
  let storedConversations = [];
  try { storedConversations = JSON.parse(localStorage.getItem(SK.conversations) || "[]"); } catch { storedConversations = []; }
  storedConversations = Array.isArray(storedConversations) ? storedConversations.filter((c) => c && Array.isArray(c.messages)) : [];
  const legacyMessages = (() => {
    try { return JSON.parse(localStorage.getItem(SK.messages) || "[]"); } catch { return []; }
  })();
  if (!storedConversations.length && Array.isArray(legacyMessages) && legacyMessages.length) {
    storedConversations = [makeConversation(legacyMessages)];
  }
  return {
    conversations: storedConversations,
    activeConversationId: localStorage.getItem(SK.activeConversation) || "",
  };
}

function normalizeConversationState() {
  conversations = Array.isArray(conversations) ? conversations.filter((c) => c && Array.isArray(c.messages)) : [];
  if (!conversations.length) conversations = [makeConversation([])];
  for (const conversation of conversations) {
    if (!conversation.id) conversation.id = newId();
    if (!conversation.createdAt) conversation.createdAt = Date.now();
    if (!conversation.updatedAt) conversation.updatedAt = conversation.createdAt;
    normalizeMessages(conversation.messages);
    conversation.title = conversationTitle(conversation);
  }
  if (!activeConversationId || !conversations.some((c) => c.id === activeConversationId)) {
    activeConversationId = conversations[0].id;
  }
  messages = currentConversation()?.messages || [];
}

function mergeConversationLists(serverList, localList) {
  const byId = new Map();
  for (const conversation of Array.isArray(serverList) ? serverList : []) {
    if (conversation?.id) byId.set(conversation.id, conversation);
  }
  for (const conversation of Array.isArray(localList) ? localList : []) {
    if (!conversation?.id) continue;
    const existing = byId.get(conversation.id);
    if (!existing || Number(conversation.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
      byId.set(conversation.id, conversation);
    }
  }
  return [...byId.values()].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

function conversationPayload() {
  return {
    conversations,
    active_conversation: activeConversationId,
  };
}

function clearBrowserConversationCache() {
  try {
    localStorage.removeItem(SK.messages);
    localStorage.removeItem(SK.conversations);
    localStorage.setItem(SK.activeConversation, activeConversationId);
  } catch {}
}

async function fetchServerConversations() {
  const res = await fetch("/api/conversations");
  if (!res.ok) throw new Error(`历史读取失败 ${res.status}`);
  const data = await res.json();
  return {
    conversations: Array.isArray(data.conversations) ? data.conversations : [],
    activeConversationId: data.active_conversation || "",
  };
}

async function flushConversationSave() {
  if (conversationSaveInFlight) {
    conversationSavePending = true;
    return conversationSaveInFlight;
  }
  const payload = conversationPayload();
  conversationSaveInFlight = fetch("/api/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then((res) => {
      if (!res.ok) throw new Error(`历史保存失败 ${res.status}`);
      clearBrowserConversationCache();
    })
    .catch((err) => {
      console.warn("conversation persistence failed", err);
      showToast("后端历史保存失败，本次会话暂存在当前页面", "warn");
    })
    .finally(() => {
      conversationSaveInFlight = null;
      if (conversationSavePending) {
        conversationSavePending = false;
        queueConversationSave(0);
      }
    });
  return conversationSaveInFlight;
}

function queueConversationSave(delay = 180) {
  clearTimeout(conversationSaveTimer);
  conversationSaveTimer = setTimeout(flushConversationSave, delay);
}

function saveLocal() {
  const conversation = currentConversation();
  if (!conversation) return;
  conversation.messages = messages;
  conversation.updatedAt = Date.now();
  conversation.title = conversationTitle(conversation);
  saveConversations();
}

async function loadLocal() {
  const localState = readLocalConversationState();
  try {
    const serverState = await fetchServerConversations();
    if (serverState.conversations.length || localState.conversations.length) {
      conversations = mergeConversationLists(serverState.conversations, localState.conversations);
      activeConversationId = localState.activeConversationId || serverState.activeConversationId;
      localHistoryMigrated = !!localState.conversations.length;
    } else {
      conversations = [];
      activeConversationId = "";
    }
  } catch (err) {
    console.warn("server conversation load failed", err);
    conversations = localState.conversations;
    activeConversationId = localState.activeConversationId;
    showToast("后端历史读取失败，已使用浏览器旧历史", "warn");
  }
  normalizeConversationState();
  if (localHistoryMigrated) saveConversations();
  try { personal = mergeDeep(personal, JSON.parse(localStorage.getItem(SK.personal) || "{}")); } catch {}
}

function normalizeMessages(list) {
  for (const m of list) {
    if (!m.id) m.id = newId();
    if (!("history" in m)) m.history = null;
    if (!("historyIndex" in m)) m.historyIndex = 0;
  }
}

function conversationTitle(conversation) {
  const firstUser = (conversation.messages || []).find((m) => m.role === "user" && m.content?.trim());
  return (firstUser?.content || "新对话").trim().replace(/\s+/g, " ").slice(0, 48);
}

function makeConversation(initialMessages = []) {
  normalizeMessages(initialMessages);
  const now = Date.now();
  const conversation = {
    id: newId(),
    title: "新对话",
    messages: initialMessages,
    createdAt: now,
    updatedAt: now,
  };
  conversation.title = conversationTitle(conversation);
  return conversation;
}

function currentConversation() {
  return conversations.find((c) => c.id === activeConversationId) || null;
}

function saveConversations() {
  conversations.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  messages = currentConversation()?.messages || messages;
  queueConversationSave();
}

function switchConversation(id) {
  if (busy || id === activeConversationId) return;
  const conversation = conversations.find((c) => c.id === id);
  if (!conversation) return;
  stopAudio();
  activeConversationId = id;
  messages = conversation.messages;
  lastReply = null;
  lastUserText = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  saveConversations();
  renderMessages();
}

function createConversation() {
  stopAudio();
  const conversation = makeConversation([]);
  conversations.unshift(conversation);
  activeConversationId = conversation.id;
  messages = conversation.messages;
  lastReply = null;
  lastUserText = "";
  saveConversations();
  renderMessages();
}

function deleteConversation(id) {
  if (busy) return;
  conversations = conversations.filter((c) => c.id !== id);
  if (!conversations.length) conversations = [makeConversation([])];
  if (activeConversationId === id || !conversations.some((c) => c.id === activeConversationId)) {
    activeConversationId = conversations[0].id;
    messages = conversations[0].messages;
  }
  saveConversations();
  renderMessages();
}

function savePersonal() {
  try {
    localStorage.setItem(SK.personal, JSON.stringify(personal));
    return true;
  } catch (err) {
    showToast("浏览器本地存储写入失败，图片会改用本地资源库保存", "error");
    return false;
  }
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function isAssetRef(value) {
  return typeof value === "string" && value.startsWith("idb:");
}

function isDataUrl(value) {
  return typeof value === "string" && value.startsWith("data:image/");
}

function openAssetDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("当前浏览器不支持 IndexedDB"));
      return;
    }
    const req = indexedDB.open(ASSET_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(ASSET_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB 打开失败"));
  });
}

async function idbGet(key) {
  const db = await openAssetDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE, "readonly");
    const req = tx.objectStore(ASSET_STORE).get(key);
    req.onsuccess = () => resolve(req.result || "");
    req.onerror = () => reject(req.error || new Error("读取本地资源失败"));
    tx.oncomplete = () => db.close();
  });
}

async function idbPut(key, value) {
  const db = await openAssetDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ASSET_STORE, "readwrite");
    tx.objectStore(ASSET_STORE).put(value, key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("写入本地资源失败")); };
  });
}

async function idbDelete(key) {
  if (!key) return;
  try {
    const db = await openAssetDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ASSET_STORE, "readwrite");
      tx.objectStore(ASSET_STORE).delete(key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error || new Error("删除本地资源失败")); };
    });
  } catch {}
}

function assetRef(field) {
  return `idb:${field}`;
}

function personalAsset(field) {
  const value = personal[field] || "";
  if (isAssetRef(value)) return assetCache[value] || "";
  return value;
}

function cacheAssetValue(ref, value) {
  if (assetObjectUrls[ref]) {
    URL.revokeObjectURL(assetObjectUrls[ref]);
    delete assetObjectUrls[ref];
  }
  if (value instanceof Blob) {
    const url = URL.createObjectURL(value);
    assetObjectUrls[ref] = url;
    assetCache[ref] = url;
  } else {
    assetCache[ref] = value || "";
  }
}

async function setPersonalAsset(field, value) {
  const ref = assetRef(field);
  await idbPut(ref, value);
  cacheAssetValue(ref, value);
  personal[field] = ref;
  savePersonal();
}

async function clearPersonalAsset(field) {
  const value = personal[field] || "";
  if (isAssetRef(value)) await idbDelete(value);
  if (assetObjectUrls[value]) {
    URL.revokeObjectURL(assetObjectUrls[value]);
    delete assetObjectUrls[value];
  }
  delete assetCache[value];
  personal[field] = "";
  savePersonal();
}

async function hydratePersonalAssets() {
  historyCollapsed = localStorage.getItem(SK.historyCollapsed) === "1";
  for (const field of ASSET_FIELDS) {
    const value = personal[field] || "";
    if (isDataUrl(value) && value.length > 100000) {
      try {
        await setPersonalAsset(field, value);
      } catch (err) {
        showToast("图片迁移到本地资源库失败", "error");
      }
    } else if (isAssetRef(value)) {
      try {
        cacheAssetValue(value, await idbGet(value));
      } catch {
        personal[field] = "";
      }
    }
  }
  savePersonal();
}

async function api(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const err = new Error(data.error || `请求失败 ${res.status}`);
    err.data = data;
    throw err;
  }
  return data;
}

function collectDebug(data) {
  if (!data || typeof data !== "object") return null;
  const debug = {};
  if (data.debug_tts_messages) debug.ttsMessages = data.debug_tts_messages;
  if (data.debug_tts_prompt) debug.ttsPrompt = data.debug_tts_prompt;
  if (data.debug_conversation) debug.conversation = data.debug_conversation;
  const raw = {};
  if (data.debug_llm_payload) raw.llmPayload = data.debug_llm_payload;
  if (data.debug_llm_response) raw.llmResponse = data.debug_llm_response;
  if (data.debug_tts_payload) raw.ttsPayload = data.debug_tts_payload;
  if (data.debug_tts_response) raw.ttsResponse = data.debug_tts_response;
  if (data.debug_tts_error) raw.ttsError = data.debug_tts_error;
  if (Object.keys(raw).length) debug.raw = raw;
  return Object.keys(debug).length ? debug : null;
}

function mergeDebug(current, next) {
  if (!next) return current || null;
  return { ...(current || {}), ...next };
}

async function loadConfig() {
  const res = await fetch("/api/config");
  const data = await res.json();
  config = mergeDeep(data.config, loadLocalSettings());
  canonicalizeApiSettings(config);
  presetVoices = data.preset_voices || [];
  syncConfigToUi();
}

function mergeDeep(base, override) {
  const out = Array.isArray(base) ? base.slice() : { ...(base || {}) };
  if (!override || typeof override !== "object") return out;
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object") {
      out[k] = mergeDeep(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function loadLocalSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SK.settings) || "{}");
    if (saved?.tts?.voice_clone_data_url) {
      delete saved.tts.voice_clone_data_url;
      try { localStorage.setItem(SK.settings, JSON.stringify(saved)); } catch {}
    }
    return saved;
  } catch {
    return {};
  }
}

function persistSettings() {
  const saved = mergeDeep({}, config);
  if (saved.tts) saved.tts.voice_clone_data_url = "";
  try {
    localStorage.setItem(SK.settings, JSON.stringify(saved));
  } catch (err) {
    console.warn("settings persistence failed", err);
    showToast("浏览器设置缓存已满，设置仍会保存到后端", "warn");
  }
}

async function saveServerConfig() {
  canonicalizeApiSettings(config);
  persistSettings();
  await api("/api/config", { config });
}

function canonicalizeApiSettings(nextConfig) {
  for (const section of ["llm", "tts"]) {
    const item = nextConfig?.[section];
    if (!item) continue;
    const base = String(item.base_url || "").trim().replace(/\/+$/, "");
    const endpoint = String(item.endpoint || "").trim();
    if (base.endsWith("/v1") && (!endpoint || endpoint === "/chat/completions" || endpoint === "chat/completions")) {
      item.base_url = base.slice(0, -3) || DEFAULT_API_BASE_URL;
      item.endpoint = DEFAULT_CHAT_ENDPOINT;
    } else {
      item.base_url = base || DEFAULT_API_BASE_URL;
      item.endpoint = endpoint || DEFAULT_CHAT_ENDPOINT;
    }
  }
  if (nextConfig?.tts && !("use_voice_design_prompt" in nextConfig.tts)) {
    nextConfig.tts.use_voice_design_prompt = true;
  }
}

function fillVoiceSelect(select) {
  select.innerHTML = presetVoices.map((v) => (
    `<option value="${escapeHtml(v.id)}">${escapeHtml(v.name)} · ${escapeHtml(v.id)}</option>`
  )).join("");
}

function fillModelSelect(select, models = llmModels) {
  const current = config?.llm?.model || "mimo-v2.5";
  const ids = Array.from(new Set([current, ...models.map((m) => m.id || m.name || m).filter(Boolean)]));
  select.innerHTML = ids.map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(id)}</option>`).join("");
  select.value = current;
}

function syncConfigToUi() {
  updateCloneStatus();
  applyPersonal();
}

function normalizeTtsModelFromMode() {
  config.tts.model = {
    preset: "mimo-v2.5-tts",
    design: "mimo-v2.5-tts-voicedesign",
    clone: "mimo-v2.5-tts-voiceclone",
  }[config.tts.voice_mode] || "mimo-v2.5-tts";
}

function renderDebugBlock(debug) {
  if (!debug) return "";
  const ttsMessages = Array.isArray(debug.ttsMessages) && debug.ttsMessages.length ? `
      <section class="debug-section">
        <h4>TTS user</h4>
        <pre>${escapeHtml(debug.ttsMessages.filter((item) => item.role === "user").map((item) => item.content || "").join("\n\n"))}</pre>
      </section>
      <section class="debug-section">
        <h4>TTS assistant</h4>
        <pre>${escapeHtml(debug.ttsMessages.filter((item) => item.role === "assistant").map((item) => item.content || "").join("\n\n"))}</pre>
      </section>
    ` : "";
  const ttsPrompt = !ttsMessages && debug.ttsPrompt ? `
      <section class="debug-section">
        <h4>TTS 提示词</h4>
        <pre>${escapeHtml(debug.ttsPrompt)}</pre>
      </section>
    ` : "";
  const conversation = Array.isArray(debug.conversation) && debug.conversation.length ? `
      <section class="debug-section">
        <h4>对话内容</h4>
        <div class="debug-conversation">
          ${debug.conversation.map((item) => `
            <div class="debug-turn">
              <span>${escapeHtml(item.role || "")}</span>
              <p>${escapeHtml(item.content || "")}</p>
            </div>
          `).join("")}
        </div>
      </section>
    ` : "";
  const raw = debug.raw ? `
      <details class="debug-raw">
        <summary>原始请求/响应</summary>
        <pre>${escapeHtml(JSON.stringify(debug.raw, null, 2))}</pre>
      </details>
    ` : "";
  return `
    <details class="debug-block">
      <summary>调试</summary>
      ${ttsMessages}
      ${ttsPrompt}
      ${conversation}
      ${raw}
    </details>
  `;
}

function renderMessages() {
  if (!messages.length) {
    els.messages.innerHTML = `<div class="empty-state">输入一条消息开始对话。</div>`;
  } else {
    els.messages.innerHTML = messages.map((m) => {
      const isUser = m.role === "user";
      const name = isUser ? personal.userName : personal.aiName;
      const avatarText = isUser ? personal.userAvatar : personal.aiAvatar;
      const avatarImage = isUser ? personalAsset("userAvatarImage") : personalAsset("aiAvatarImage");
      const avatarStyle = avatarImage ? ` style="background-image:url('${escapeHtml(avatarImage)}')"` : "";
      const avatarBody = avatarImage ? "" : escapeHtml(avatarText || (isUser ? "你" : "AI"));
      const audioTools = !isUser && m.audio ? `
          <button class="icon" data-action="play" data-id="${m.id}" title="播放/暂停">${ICON.play}</button>
          <button class="icon" data-action="stop" data-id="${m.id}" title="停止">${ICON.stop}</button>
          <button class="icon" data-action="download" data-id="${m.id}" title="下载音频">${ICON.download}</button>
        ` : "";
      const retryTool = isUser
        ? `<button class="icon" data-action="resend" data-id="${m.id}" title="重发（截断到这里）">${ICON.refresh}</button>`
        : `<button class="icon" data-action="regenerate" data-id="${m.id}" title="重新生成这条回复">${ICON.refresh}</button>`;
      const regenTool = !isUser ? `<button class="icon" data-action="respeak" data-id="${m.id}" title="重新合成语音">${ICON.volume}</button>` : "";
      const historyTools = m.history && m.history.length > 1 ? `
          <span class="msg-history-nav">
            <button class="hist-btn" data-action="hist-prev" data-id="${m.id}" ${m.historyIndex <= 0 ? "disabled" : ""}>‹</button>
            <span class="hist-label">${(m.historyIndex || 0) + 1}/${m.history.length}</span>
            <button class="hist-btn" data-action="hist-next" data-id="${m.id}" ${(m.historyIndex || 0) >= m.history.length - 1 ? "disabled" : ""}>›</button>
          </span>
        ` : "";
      const debugBlock = renderDebugBlock(m.debug);
      return `
      <div class="msg ${m.role}">
        <div class="avatar"${avatarStyle}>${avatarBody}</div>
        <div class="msg-body">
          <div class="msg-meta"><span class="msg-role">${escapeHtml(name)}</span></div>
          <div class="bubble">
            <div class="msg-text markdown-body">${renderMarkdown(m.content)}</div>
          </div>
          <div class="msg-actions">
            <button class="icon" data-action="edit" data-id="${m.id}" title="编辑">${ICON.edit}</button>
            ${retryTool}
            <button class="icon" data-action="copy" data-id="${m.id}" title="复制">${ICON.copy}</button>
            ${audioTools}
            ${regenTool}
            <button class="icon" data-action="delete" data-id="${m.id}" title="删除">${ICON.trash}</button>
            ${historyTools}
          </div>
          ${debugBlock}
        </div>
      </div>
    `;
    }).join("");
    els.messages.scrollTop = els.messages.scrollHeight;
  }
  renderHistory();
  updatePlaybackButtons();
}

function renderHistory() {
  document.body.classList.toggle("history-collapsed", historyCollapsed);
  if (els.historyToggleBtn) {
    els.historyToggleBtn.innerHTML = historyCollapsed ? ICON.chevronRight : ICON.chevronLeft;
    els.historyToggleBtn.title = historyCollapsed ? "展开历史" : "收起历史";
  }
  if (historyCollapsed) {
    els.historyList.innerHTML = "";
    return;
  }
  if (!conversations.length) {
    els.historyList.innerHTML = `<div class="history-empty">暂无会话</div>`;
    return;
  }
  els.historyList.innerHTML = conversations.map((c) => {
    const active = c.id === activeConversationId ? " active" : "";
    const count = (c.messages || []).length;
    return `
      <div class="history-item${active}" data-conversation-id="${escapeHtml(c.id)}" title="${escapeHtml(c.title)}">
        <button class="history-main" data-action="switch-conversation" data-id="${escapeHtml(c.id)}">
          <span class="history-title">${escapeHtml(c.title || "新对话")}</span>
          <span class="history-meta">${formatConversationTime(c.updatedAt)} · ${count} 条</span>
        </button>
        <button class="history-delete" data-action="delete-conversation" data-id="${escapeHtml(c.id)}" title="删除会话">${ICON.trash}</button>
      </div>
    `;
  }).join("");
}

function toggleHistory() {
  historyCollapsed = !historyCollapsed;
  try { localStorage.setItem(SK.historyCollapsed, historyCollapsed ? "1" : "0"); } catch {}
  renderHistory();
}

function formatConversationTime(ts) {
  if (!ts) return "";
  const date = new Date(ts);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  if (sameDay) return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return date.toLocaleDateString([], { month: "2-digit", day: "2-digit" });
}

function activePreset() {
  return PRESETS.find((p) => p.id === personal.bg) || PRESETS[0];
}

function applyPersonal(rerender = false) {
  const value = Math.max(40, Math.min(95, Number(personal.opacity || 70))) / 100;
  const chrome = 0.18 + value * 0.46;
  const bubble = 0.52 + value * 0.36;
  const input = 0.58 + value * 0.34;
  document.documentElement.style.setProperty("--glass-alpha", value.toFixed(2));
  document.documentElement.style.setProperty("--chrome-alpha", chrome.toFixed(2));
  document.documentElement.style.setProperty("--bubble-alpha", bubble.toFixed(2));
  document.documentElement.style.setProperty("--input-alpha", input.toFixed(2));
  if (els.bgLayer) {
    const bgCustom = personalAsset("bgCustom");
    els.bgLayer.style.background = bgCustom
      ? `center / cover no-repeat url("${bgCustom}")`
      : activePreset().css;
  }
  if (rerender) renderMessages();
}

function setBusy(next) {
  busy = next;
  els.sendBtn.disabled = next;
  els.planOnlyBtn.disabled = next;
  const polishBtn = $("m_polish_voice");
  if (polishBtn) polishBtn.disabled = next;
  setStatus(next ? personal.waitingText : "等待输入");
}

function getHistoryForApi(beforeIndex = messages.length) {
  return messages
    .slice(0, Math.max(0, beforeIndex))
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content }));
}

function applyAudio(audio, attachToLast = true) {
  if (!audio) return;
  if (attachToLast) {
    const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
    if (lastAssistant) {
      lastAssistant.audio = audio.data_url;
      lastAssistant.audioFormat = audio.format || "wav";
    }
    saveLocal();
    renderMessages();
  }
  playDataUrl(audio.data_url);
}

function playDataUrl(dataUrl) {
  if (!dataUrl) return;
  if (currentAudio && currentAudioUrl === dataUrl) {
    if (currentAudio.paused) {
      currentAudio.play().catch(() => showToast("浏览器阻止了播放，请再点一次播放", "warn"));
    } else {
      currentAudio.pause();
    }
    return;
  }
  stopAudio();
  currentAudio = new Audio(dataUrl);
  currentAudioUrl = dataUrl;
  currentAudio.addEventListener("play", updatePlaybackButtons);
  currentAudio.addEventListener("pause", updatePlaybackButtons);
  currentAudio.addEventListener("ended", () => {
    currentAudio = null;
    currentAudioUrl = "";
    updatePlaybackButtons();
  });
  currentAudio.play().catch(() => showToast("浏览器阻止了播放，请再点一次播放", "warn"));
}

function stopAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
  }
  currentAudio = null;
  currentAudioUrl = "";
  updatePlaybackButtons();
}

function updatePlaybackButtons() {
  els.messages.querySelectorAll('[data-action="play"]').forEach((btn) => {
    const msg = messages.find((m) => m.id === btn.dataset.id);
    const active = !!(currentAudio && msg?.audio && currentAudioUrl === msg.audio && !currentAudio.paused);
    btn.innerHTML = active ? ICON.pause : ICON.play;
    btn.title = active ? "暂停" : "播放";
  });
}

function downloadDataUrl(dataUrl, filename) {
  if (!dataUrl) return;
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function deleteMessage(id) {
  messages = messages.filter((m) => m.id !== id);
  saveLocal();
  renderMessages();
}

function snapshotMessage(m, followups = []) {
  return {
    content: m.content,
    audio: m.audio || "",
    audioFormat: m.audioFormat || "wav",
    sourceUser: m.sourceUser || "",
    debug: m.debug || null,
    followups,
  };
}

function ensureHistory(m, followups = []) {
  if (!m.history) {
    m.history = [snapshotMessage(m, followups)];
    m.historyIndex = 0;
  } else if (m.history[m.historyIndex || 0]) {
    m.history[m.historyIndex || 0].followups = followups;
  }
}

function pushHistoryVersion(m, patch, followups = []) {
  ensureHistory(m, followups);
  Object.assign(m, patch);
  m.history.push(snapshotMessage(m, []));
  m.historyIndex = m.history.length - 1;
}

function appendHistoryVersion(m, followups = []) {
  ensureHistory(m, followups);
  m.history.push(snapshotMessage(m, []));
  m.historyIndex = m.history.length - 1;
}

function navigateHistory(id, dir) {
  const msg = messages.find((m) => m.id === id);
  if (!msg || !msg.history) return;
  const idx = msg.historyIndex || 0;
  const next = idx + dir;
  if (next < 0 || next >= msg.history.length) return;
  const pos = messages.indexOf(msg);
  msg.history[idx] = snapshotMessage(msg, messages.slice(pos + 1));
  const entry = msg.history[next];
  msg.content = entry.content || "";
  msg.audio = entry.audio || "";
  msg.audioFormat = entry.audioFormat || "wav";
  msg.sourceUser = entry.sourceUser || msg.sourceUser || "";
  msg.debug = entry.debug || null;
  msg.historyIndex = next;
  messages = messages.slice(0, pos + 1).concat(entry.followups || []);
  saveLocal();
  renderMessages();
}

function copyMessage(id) {
  const msg = messages.find((m) => m.id === id);
  if (!msg?.content) return;
  navigator.clipboard.writeText(msg.content)
    .then(() => showToast("已复制"))
    .catch(() => showToast("复制失败", "error"));
}

function startEdit(id) {
  const msg = messages.find((m) => m.id === id);
  if (!msg || busy) return;
  const wrap = els.messages.querySelector(`.msg [data-action="edit"][data-id="${id}"]`)?.closest(".msg");
  if (!wrap || wrap.querySelector(".msg-edit")) return;
  const body = wrap.querySelector(".msg-body");
  const bubble = body.querySelector(".bubble");
  const oldActions = body.querySelector(".msg-actions");
  if (bubble) bubble.style.display = "none";
  if (oldActions) oldActions.style.display = "none";
  const edit = document.createElement("textarea");
  edit.className = "msg-edit";
  edit.value = msg.content || "";
  body.appendChild(edit);
  const row = document.createElement("div");
  row.className = "msg-edit-actions";
  row.innerHTML = `<button class="primary" type="button">保存</button><button class="ghost" type="button">取消</button>`;
  body.appendChild(row);
  const save = row.querySelector(".primary");
  const cancel = row.querySelector(".ghost");
  const commit = () => {
    const next = edit.value.trim();
    if (next && next !== msg.content) {
      const pos = messages.indexOf(msg);
      const followups = messages.slice(pos + 1);
      pushHistoryVersion(msg, { content: next, audio: "", audioFormat: "wav" }, followups);
      messages = messages.slice(0, pos + 1);
    }
    saveLocal();
    renderMessages();
  };
  save.addEventListener("click", commit);
  cancel.addEventListener("click", renderMessages);
  edit.addEventListener("keydown", (e) => {
    if (e.key === "Escape") renderMessages();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commit();
  });
  edit.focus();
}

async function synthesizeMessage(id) {
  const msg = messages.find((m) => m.id === id);
  if (!msg || msg.role === "user" || busy) return;
  const userText = msg.sourceUser || lastUserText || "";
  setBusy(true);
  try {
    setStatus("重新合成语音...");
    const data = await api("/api/synthesize", {
      message: userText,
      reply: { reply: msg.content },
      config,
    });
    msg.audio = data.audio?.data_url;
    msg.audioFormat = data.audio?.format || "wav";
    msg.debug = mergeDebug(msg.debug, collectDebug(data));
    saveLocal();
    renderMessages();
    playDataUrl(msg.audio);
  } catch (err) {
    const patch = {
      role: "assistant",
      content: `请求失败：${err.message}`,
      audio: "",
      audioFormat: "wav",
      sourceUser: text,
      debug: collectDebug(err.data),
    };
    if (replaceAssistant && messages.includes(replaceAssistant)) {
      pushHistoryVersion(replaceAssistant, patch, priorFollowups || []);
    } else {
      messages = messages.slice(0, userIndex + 1);
      messages.push({ id: newId(), history: null, historyIndex: 0, ...patch });
    }
    saveLocal();
    renderMessages();
    showToast(err.message, "error");
  } finally {
    setBusy(false);
  }
}

async function generateAssistantFrom(userIndex, autoSpeak = true, replaceAssistant = null, priorFollowups = null) {
  const userMsg = messages[userIndex];
  if (!userMsg || userMsg.role !== "user" || busy) return;
  const text = userMsg.content.trim();
  if (!text) return;
  setBusy(true);
  lastUserText = text;
  try {
    const history = getHistoryForApi(userIndex);
    if (autoSpeak) {
      setStatus("重新生成回复并合成语音...");
      const data = await api("/api/chat_tts", { message: text, history, config });
      const patch = {
        role: "assistant",
        content: data.reply,
        audio: data.audio?.data_url,
        audioFormat: data.audio?.format || "wav",
        sourceUser: text,
        debug: collectDebug(data),
      };
      if (replaceAssistant) {
        pushHistoryVersion(
          replaceAssistant,
          patch,
          priorFollowups ?? messages.slice(messages.indexOf(replaceAssistant) + 1)
        );
      } else {
        messages = messages.slice(0, userIndex + 1);
        messages.push({ id: newId(), history: null, historyIndex: 0, ...patch });
      }
      saveLocal();
      renderMessages();
      applyAudio(data.audio, false);
      if (data.warning) showToast(data.warning, "warn");
    } else {
      setStatus("重新生成文字回复...");
      const data = await api("/api/plan", { message: text, history, config });
      const patch = { role: "assistant", content: data.reply, audio: "", audioFormat: "wav", sourceUser: text, debug: collectDebug(data) };
      if (replaceAssistant) {
        pushHistoryVersion(
          replaceAssistant,
          patch,
          priorFollowups ?? messages.slice(messages.indexOf(replaceAssistant) + 1)
        );
      } else {
        messages = messages.slice(0, userIndex + 1);
        messages.push({ id: newId(), history: null, historyIndex: 0, ...patch });
      }
      saveLocal();
      renderMessages();
      if (data.warning) showToast(data.warning, "warn");
    }
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    setBusy(false);
  }
}

function resendFrom(id) {
  const idx = messages.findIndex((m) => m.id === id);
  if (idx < 0) return;
  const msg = messages[idx];
  const followups = messages.slice(idx + 1);
  appendHistoryVersion(msg, followups);
  messages = messages.slice(0, idx + 1);
  saveLocal();
  renderMessages();
  generateAssistantFrom(idx, true);
}

function regenerateAt(id) {
  const idx = messages.findIndex((m) => m.id === id);
  if (idx < 0) return;
  const msg = messages[idx];
  const userIndex = (() => {
    for (let i = idx - 1; i >= 0; i -= 1) if (messages[i].role === "user") return i;
    return -1;
  })();
  if (userIndex < 0) return;
  const followups = messages.slice(idx + 1);
  ensureHistory(msg, followups);
  messages = messages.slice(0, idx + 1);
  saveLocal();
  renderMessages();
  generateAssistantFrom(userIndex, true, msg, followups);
}

function handleMessageAction(e) {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  if (btn.dataset.action === "switch-conversation") {
    switchConversation(btn.dataset.id);
    return;
  }
  if (btn.dataset.action === "delete-conversation") {
    e.stopPropagation();
    deleteConversation(btn.dataset.id);
    return;
  }
  const msg = messages.find((m) => m.id === btn.dataset.id);
  if (!msg) return;
  const action = btn.dataset.action;
  if (action === "play") playDataUrl(msg.audio);
  if (action === "stop") stopAudio();
  if (action === "download") downloadDataUrl(msg.audio, `mimo-tts.${msg.audioFormat === "mp3" ? "mp3" : "wav"}`);
  if (action === "respeak") synthesizeMessage(msg.id);
  if (action === "copy") copyMessage(msg.id);
  if (action === "edit") startEdit(msg.id);
  if (action === "resend") resendFrom(msg.id);
  if (action === "regenerate") regenerateAt(msg.id);
  if (action === "hist-prev") navigateHistory(msg.id, -1);
  if (action === "hist-next") navigateHistory(msg.id, 1);
  if (action === "delete") deleteMessage(msg.id);
}

async function send(autoSpeak) {
  const text = els.input.value.trim();
  if (!text || busy) return;
  setBusy(true);
  lastUserText = text;
  const history = getHistoryForApi(messages.length);
  messages.push({ id: newId(), role: "user", content: text, history: null, historyIndex: 0 });
  els.input.value = "";
  autosizeInput();
  renderMessages();
  saveLocal();

  try {
    if (autoSpeak) {
      setStatus("生成回复并合成语音...");
      const data = await api("/api/chat_tts", {
        message: text,
        history,
        config,
      });
      lastReply = { reply: data.reply };
      messages.push({
        id: newId(),
        role: "assistant",
        content: data.reply,
        audio: data.audio?.data_url,
        audioFormat: data.audio?.format || "wav",
        sourceUser: text,
        debug: collectDebug(data),
        history: null,
        historyIndex: 0,
      });
      saveLocal();
      renderMessages();
      applyAudio(data.audio, false);
      if (data.warning) showToast(data.warning, "warn");
    } else {
      setStatus("生成文字回复...");
      const data = await api("/api/plan", {
        message: text,
        history,
        config,
      });
      lastReply = { reply: data.reply };
      messages.push({
        id: newId(),
        role: "assistant",
        content: data.reply,
        sourceUser: text,
        debug: collectDebug(data),
        history: null,
        historyIndex: 0,
      });
      saveLocal();
      renderMessages();
      if (data.warning) showToast(data.warning, "warn");
    }
  } catch (err) {
    messages.push({
      id: newId(),
      role: "assistant",
      content: `请求失败：${err.message}`,
      debug: collectDebug(err.data),
      history: null,
      historyIndex: 0,
    });
    renderMessages();
    saveLocal();
    showToast(err.message, "error");
  } finally {
    setBusy(false);
  }
}

async function polishVoiceDesign(prompt, target = "") {
  if (!prompt) {
    showToast("先输入音色设计 Prompt", "warn");
    return null;
  }
  setBusy(true);
  try {
    setStatus("AI 润色音色 Prompt...");
    const data = await api("/api/polish_voice_design", {
      prompt,
      target,
      config,
    });
    const polished = (data.prompt || "").trim();
    if (!polished) throw new Error("AI 润色返回为空");
    config.tts.voice_design_prompt = polished;
    persistSettings();
    showToast(data.warning || "已润色音色设计 Prompt", data.warning ? "warn" : "");
    return polished;
  } catch (err) {
    showToast(err.message, "error");
    return null;
  } finally {
    setBusy(false);
  }
}

function updateCloneStatus() {
  const has = !!config?.tts?.voice_clone_data_url;
  const len = has ? Math.round(config.tts.voice_clone_data_url.length / 1024) : 0;
  const text = has ? `已加载样本，约 ${len} KB base64` : "未加载样本";
  const modalStatus = $("cloneStatus");
  if (modalStatus) modalStatus.textContent = text;
}

function handleCloneFile(file) {
  if (!file) return;
  if (!/audio\/(mpeg|mp3|wav|x-wav)/.test(file.type) && !/\.(mp3|wav)$/i.test(file.name)) {
    showToast("只支持 mp3 或 wav", "error");
    return;
  }
  if (file.size > 7.5 * 1024 * 1024) {
    showToast("复刻样本转 base64 后不能超过 10MB，建议原文件不超过 7.5MB", "error");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = String(reader.result || "");
    const base64Part = dataUrl.split(",", 2)[1] || "";
    if (base64Part.length > 10 * 1024 * 1024) {
      showToast("复刻样本 base64 超过 10MB，请上传更短的 mp3/wav", "error");
      return;
    }
    config.tts.voice_clone_data_url = dataUrl;
    setVal("m_clone_data", config.tts.voice_clone_data_url);
    updateCloneStatus();
    showToast("已加载复刻样本");
  };
  reader.readAsDataURL(file);
}

function clearClone() {
  config.tts.voice_clone_data_url = "";
  updateCloneStatus();
}

async function readImageFile(file, onLoad, maxMb = 20) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showToast("只支持图片文件", "error");
    return;
  }
  if (file.size > maxMb * 1024 * 1024) {
    showToast(`图片不能超过 ${maxMb}MB`, "error");
    return;
  }
  try {
    showToast("正在保存图片...");
    await onLoad(file);
  } catch (err) {
    showToast(err.message || "图片保存失败", "error");
  }
}

function autosizeInput() {
  els.input.style.height = "auto";
  els.input.style.height = Math.min(180, els.input.scrollHeight) + "px";
}

function openModal(templateId, onReady) {
  const tpl = $(templateId);
  els.modalRoot.innerHTML = `<div class="modal-backdrop"></div>${tpl.innerHTML}`;
  els.modalRoot.classList.add("show");
  els.modalRoot.querySelectorAll("[data-close], .modal-backdrop").forEach((el) => {
    el.addEventListener("click", closeModal);
  });
  onReady?.(els.modalRoot);
}

function closeModal() {
  els.modalRoot.classList.remove("show");
  els.modalRoot.innerHTML = "";
}

function closePopover() {
  document.querySelectorAll(".popover").forEach((p) => p.remove());
}

function openSidebarMenu() {
  closePopover();
  const pop = document.createElement("div");
  pop.className = "popover glass";
  pop.style.cssText = "position:fixed;z-index:60;border-radius:10px;padding:6px;min-width:160px;box-shadow:var(--shadow-2);";
  const r = els.settingsBtn.getBoundingClientRect();
  pop.style.left = r.left + "px";
  pop.style.top = (r.top - 8) + "px";
  pop.style.transform = "translateY(-100%)";

  const items = [
    { label: "设置", icon: ICON.settings, action: openSettings },
    { label: "个性化", icon: ICON.image, action: openPersonal },
  ];
  for (const it of items) {
    const b = document.createElement("button");
    b.className = "popover-item";
    b.innerHTML = it.icon + "<span>" + it.label + "</span>";
    b.onclick = () => { closePopover(); it.action(); };
    pop.appendChild(b);
  }
  document.body.appendChild(pop);
  setTimeout(() => document.addEventListener("click", closePopover, { once: true }), 0);
}

function openPersonal() {
  openModal("personalTpl", () => {
    const renderAvatarPreview = (preview, image, fallback, role) => {
      preview.className = "avatar-preview " + role;
      if (image) {
        preview.style.backgroundImage = `url("${image}")`;
        preview.style.backgroundSize = "cover";
        preview.style.backgroundPosition = "center";
        preview.textContent = "";
      } else {
        preview.style.backgroundImage = "";
        preview.textContent = fallback || "";
      }
    };

    const renderBgPresets = () => {
      const all = PRESETS.slice();
      const bgCustom = personalAsset("bgCustom");
      if (bgCustom) all.push({ id: "custom", name: "自定义", img: bgCustom });
      $("bgGrid").innerHTML = all.map((p) => `
        <button type="button" class="bg-card ${((p.id === "custom" && bgCustom) || (personal.bg === p.id && !bgCustom)) ? "active" : ""}" data-bg="${p.id}" style="background:${p.img ? `center / cover no-repeat url('${escapeHtml(p.img)}')` : escapeHtml(p.css)}">
          <span class="bg-name">${escapeHtml(p.name)}</span>
        </button>
      `).join("");
      els.modalRoot.querySelectorAll("[data-bg]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (btn.dataset.bg !== "custom") {
            personal.bg = btn.dataset.bg;
            personal.bgCustom = "";
          } else {
            personal.bg = "custom";
          }
          savePersonal();
          applyPersonal();
          renderBgPresets();
        });
      });
    };

    setVal("opacity", personal.opacity);
    $("opVal").textContent = `${Number(personal.opacity || 70)}%`;
    setVal("m_userName", personal.userName);
    setVal("m_aiName", personal.aiName);
    setVal("m_userAvatar", personal.userAvatar);
    setVal("m_aiAvatar", personal.aiAvatar);
    setVal("m_waitingText", personal.waitingText);
    renderAvatarPreview($("m_userAvatarPreview"), personalAsset("userAvatarImage"), personal.userAvatar, "user");
    renderAvatarPreview($("m_aiAvatarPreview"), personalAsset("aiAvatarImage"), personal.aiAvatar, "assistant");
    renderBgPresets();

    $("opacity").addEventListener("input", () => {
      personal.opacity = Number(getVal("opacity") || 70);
      $("opVal").textContent = `${personal.opacity}%`;
      savePersonal();
      applyPersonal();
    });
    $("bgUpload").addEventListener("click", () => $("bgFile").click());
    $("bgFile").addEventListener("change", (e) => readImageFile(e.target.files[0], async (file) => {
      await setPersonalAsset("bgCustom", file);
      personal.bg = "custom";
      savePersonal();
      applyPersonal();
      renderBgPresets();
      e.target.value = "";
      showToast("背景已更新");
    }, 20));
    $("bgClear").addEventListener("click", async () => {
      personal.bg = "warm-cream";
      await clearPersonalAsset("bgCustom");
      savePersonal();
      applyPersonal();
      renderBgPresets();
    });
    $("m_userAvatar").addEventListener("input", () => {
      if (!personalAsset("userAvatarImage")) renderAvatarPreview($("m_userAvatarPreview"), "", getVal("m_userAvatar"), "user");
    });
    $("m_aiAvatar").addEventListener("input", () => {
      if (!personalAsset("aiAvatarImage")) renderAvatarPreview($("m_aiAvatarPreview"), "", getVal("m_aiAvatar"), "assistant");
    });
    $("m_userAvatarUpload").addEventListener("click", () => $("m_userAvatarFile").click());
    $("m_aiAvatarUpload").addEventListener("click", () => $("m_aiAvatarFile").click());
    $("m_userAvatarFile").addEventListener("change", (e) => readImageFile(e.target.files[0], async (file) => {
      await setPersonalAsset("userAvatarImage", file);
      renderAvatarPreview($("m_userAvatarPreview"), personalAsset("userAvatarImage"), getVal("m_userAvatar"), "user");
      applyPersonal(true);
      e.target.value = "";
      showToast("用户头像已更新");
    }, 20));
    $("m_aiAvatarFile").addEventListener("change", (e) => readImageFile(e.target.files[0], async (file) => {
      await setPersonalAsset("aiAvatarImage", file);
      renderAvatarPreview($("m_aiAvatarPreview"), personalAsset("aiAvatarImage"), getVal("m_aiAvatar"), "assistant");
      applyPersonal(true);
      e.target.value = "";
      showToast("AI 头像已更新");
    }, 20));
    $("m_userAvatarClear").addEventListener("click", async () => {
      await clearPersonalAsset("userAvatarImage");
      renderAvatarPreview($("m_userAvatarPreview"), "", getVal("m_userAvatar"), "user");
      applyPersonal(true);
    });
    $("m_aiAvatarClear").addEventListener("click", async () => {
      await clearPersonalAsset("aiAvatarImage");
      renderAvatarPreview($("m_aiAvatarPreview"), "", getVal("m_aiAvatar"), "assistant");
      applyPersonal(true);
    });
    $("p_save").addEventListener("click", () => {
      personal.opacity = Number(getVal("opacity") || 70);
      personal.userName = getVal("m_userName").trim() || "You";
      personal.aiName = getVal("m_aiName").trim() || "MiMo";
      personal.userAvatar = getVal("m_userAvatar").trim() || "你";
      personal.aiAvatar = getVal("m_aiAvatar").trim() || "AI";
      personal.waitingText = getVal("m_waitingText").trim() || "正在思考...";
      savePersonal();
      applyPersonal(true);
      closeModal();
      showToast("个性化已保存");
    });
  });
}

function setVal(id, value) {
  const el = $(id);
  if (!el) return;
  if (el.type === "checkbox") el.checked = !!value;
  else el.value = value ?? "";
}

function getVal(id) {
  const el = $(id);
  if (!el) return "";
  return el.type === "checkbox" ? el.checked : el.value;
}

function readSettingsDraft() {
  config.llm.base_url = getVal("m_llm_base");
  config.llm.endpoint = getVal("m_llm_endpoint");
  config.llm.api_key = getVal("m_llm_key");
  config.llm.auth_header = getVal("m_llm_auth");
  config.llm.model = getVal("m_llm_model") || config.llm.model;
  config.llm.token_param = getVal("m_llm_token_param") || config.llm.token_param || "max_tokens";
  canonicalizeApiSettings(config);
}

async function fetchModelsIntoSelect() {
  readSettingsDraft();
  const btn = $("m_fetch_models");
  if (btn) btn.disabled = true;
  try {
    const data = await api("/api/models", { config });
    llmModels = data.models || [];
    fillModelSelect($("m_llm_model"), llmModels);
    if (data.warning) showToast(data.warning, "warn");
    else showToast("模型列表已更新");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function openSettings() {
  openModal("settingsTpl", () => {
    fillVoiceSelect($("m_voice"));
    setVal("m_llm_base", config.llm.base_url);
    setVal("m_llm_endpoint", config.llm.endpoint);
    setVal("m_llm_key", config.llm.api_key);
    setVal("m_llm_auth", config.llm.auth_header);
    fillModelSelect($("m_llm_model"));
    setVal("m_llm_model", config.llm.model);
    setVal("m_llm_tokens", config.llm.max_tokens);
    setVal("m_llm_token_param", config.llm.token_param || "max_tokens");
    setVal("m_llm_temp", config.llm.temperature);
    setVal("m_llm_json", config.llm.json_response);
    setVal("m_tts_base", config.tts.base_url);
    setVal("m_tts_endpoint", config.tts.endpoint);
    setVal("m_tts_key", config.tts.api_key);
    setVal("m_tts_auth", config.tts.auth_header);
    setVal("m_tts_model", config.tts.model);
    setVal("m_tts_format", config.tts.format);
    setVal("m_tts_stream", config.tts.stream);
    setVal("m_tts_sample_rate", config.tts.sample_rate);
    setVal("m_performance_mode", config.tts.performance_mode);
    setVal("m_auto_singing", config.tts.auto_switch_singing_to_preset);
    setVal("m_optimize_preview", config.tts.optimize_text_preview);
    setVal("m_use_voice_design_prompt", config.tts.use_voice_design_prompt !== false);
    setVal("m_tts_timeout", config.tts.timeout);
    setVal("m_voice_mode", config.tts.voice_mode || modelToMode(config.tts.model));
    setVal("m_voice", config.tts.voice);
    setVal("m_voice_design", config.tts.voice_design_prompt);
    setVal("m_voice_target", "");
    setVal("m_clone_prompt", config.tts.voice_clone_prompt);
    setVal("m_clone_data", config.tts.voice_clone_data_url);
    setVal("m_host", config.host);
    setVal("m_port", config.port);
    setVal("m_debug_payload", config.tts.debug_payload);
    updateCloneStatus();

    els.modalRoot.querySelectorAll(".settings-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        els.modalRoot.querySelectorAll(".settings-tab").forEach((t) => t.classList.toggle("active", t === tab));
        els.modalRoot.querySelectorAll(".tab-panel").forEach((p) => {
          p.classList.toggle("active", p.dataset.panel === tab.dataset.tab);
        });
      });
    });

    $("m_clone_file").addEventListener("change", (e) => handleCloneFile(e.target.files[0]));
    $("m_fetch_models").addEventListener("click", fetchModelsIntoSelect);
    $("m_clear_clone").addEventListener("click", () => {
      clearClone();
      $("m_clone_file").value = "";
      setVal("m_clone_data", "");
    });
    $("m_polish_voice").addEventListener("click", async () => {
      const polished = await polishVoiceDesign(getVal("m_voice_design").trim(), getVal("m_voice_target").trim());
      if (polished) setVal("m_voice_design", polished);
    });
    $("m_voice_mode").addEventListener("change", () => {
      const model = {
        preset: "mimo-v2.5-tts",
        design: "mimo-v2.5-tts-voicedesign",
        clone: "mimo-v2.5-tts-voiceclone",
      }[getVal("m_voice_mode")] || "mimo-v2.5-tts";
      setVal("m_tts_model", model);
    });
    $("m_save").addEventListener("click", async () => {
      config.host = getVal("m_host") || "0.0.0.0";
      config.port = Number(getVal("m_port") || 5010);
      config.llm.base_url = getVal("m_llm_base");
      config.llm.endpoint = getVal("m_llm_endpoint");
      config.llm.api_key = getVal("m_llm_key");
      config.llm.auth_header = getVal("m_llm_auth");
      config.llm.model = getVal("m_llm_model");
      config.llm.max_tokens = Math.max(256, Math.min(4096, Number(getVal("m_llm_tokens") || 1200)));
      config.llm.token_param = getVal("m_llm_token_param") || "max_tokens";
      config.llm.temperature = Number(getVal("m_llm_temp") || 0.7);
      config.llm.json_response = getVal("m_llm_json");
      config.tts.base_url = getVal("m_tts_base");
      config.tts.endpoint = getVal("m_tts_endpoint");
      config.tts.api_key = getVal("m_tts_key");
      config.tts.auth_header = getVal("m_tts_auth");
      config.tts.model = getVal("m_tts_model");
      config.tts.voice_mode = getVal("m_voice_mode") || modelToMode(config.tts.model);
      normalizeTtsModelFromMode();
      config.tts.format = getVal("m_tts_format");
      config.tts.stream = getVal("m_tts_stream");
      config.tts.sample_rate = Number(getVal("m_tts_sample_rate") || 24000);
      config.tts.performance_mode = getVal("m_performance_mode");
      config.tts.auto_switch_singing_to_preset = getVal("m_auto_singing");
      config.tts.optimize_text_preview = getVal("m_optimize_preview");
      config.tts.use_voice_design_prompt = getVal("m_use_voice_design_prompt");
      config.tts.timeout = Number(getVal("m_tts_timeout") || 180);
      config.tts.voice = getVal("m_voice");
      config.tts.voice_design_prompt = getVal("m_voice_design");
      config.tts.voice_clone_prompt = getVal("m_clone_prompt");
      config.tts.voice_clone_data_url = getVal("m_clone_data") || config.tts.voice_clone_data_url || "";
      config.tts.debug_payload = getVal("m_debug_payload");
      await saveServerConfig();
      syncConfigToUi();
      closeModal();
      showToast("设置已保存");
    });
  });
}

function modelToMode(model) {
  if (model === "mimo-v2.5-tts-voicedesign") return "design";
  if (model === "mimo-v2.5-tts-voiceclone") return "clone";
  return "preset";
}

function bindEvents() {
  els.sendBtn.addEventListener("click", () => send(true));
  els.planOnlyBtn.addEventListener("click", () => send(false));
  els.messages.addEventListener("click", handleMessageAction);
  els.historyList.addEventListener("click", handleMessageAction);
  els.newChatBtn.addEventListener("click", createConversation);
  els.historyToggleBtn.addEventListener("click", toggleHistory);
  els.settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openSidebarMenu();
  });
  els.input.addEventListener("input", autosizeInput);
  els.input.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") send(true);
  });
}

async function init() {
  bindEvents();
  await loadLocal();
  await hydratePersonalAssets();
  renderMessages();
  await loadConfig();
  setBusy(false);
}

init().catch((err) => {
  showToast(err.message, "error");
  setStatus("初始化失败");
});
