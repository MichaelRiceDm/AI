/* ============================================================
 * 《从零构建 AI Agent》教程站 —— AI 助教（D19）
 * 维护者：site-engineer
 *
 * 定位：页面级悬浮聊天助教。学员自带 API key，浏览器**直连**模型端点，
 *       请求不经过教程站任何服务器。这是 D1「站点资源零网络」的**唯一例外**——
 *       仅在学员主动发问时发起可选网络请求，默认不激活、失败不影响任何学习功能。
 *
 * 约束：
 *   - 零外部依赖 / 零 CDN；本文件不在加载时发起任何网络请求（只在用户点「发送」时 fetch）。
 *   - fetch 一律用默认凭据模式（omit），绝不加 credentials:"include"。
 *   - DeepSeek / 智谱 / Qwen 走 OpenAI 兼容格式，CORS 白名单只有 content-type,authorization，
 *     **绝不给这三家加任何自定义头**；anthropic-* 三个头只对 Anthropic 装配。
 *   - localStorage 键统一 mh: 前缀，与 main.js 同构。
 *
 * 复用：核心装配/解析函数以 window.MiniAssistant（与 module.exports）导出，
 *       供 ch05「上下文工程」作为活教材引用，也供 Node 自测打桩断言（不调外网）。
 *
 * 挂载：各页面在 </body> 前引入本脚本即可（无需占位容器，UI 由 JS 注入 body）：
 *   <script src="../assets/js/assistant.js"></script>   ← 章节页
 *   <script src="./assets/js/assistant.js"></script>    ← 首页
 * ============================================================ */
(function (global) {
  "use strict";

  /* ---------- 1. Provider 配置（唯一数据源） ----------
   * format:
   *   "openai"    —— OpenAI ChatCompletion 风格；头仅 content-type + authorization
   *   "anthropic" —— Messages 风格；头含 x-api-key + anthropic-version + dangerous-direct-browser-access
   */
  var PROVIDERS = {
    deepseek: {
      label: "DeepSeek（推荐）",
      url: "https://api.deepseek.com/chat/completions",
      defaultModel: "deepseek-chat",
      format: "openai",
      webUrl: "https://chat.deepseek.com/",
      webName: "DeepSeek 网页版",
      keyHint: "platform.deepseek.com 创建 key"
    },
    zhipu: {
      label: "智谱 GLM",
      url: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
      defaultModel: "glm-4-plus",
      format: "openai",
      webUrl: "https://chatglm.cn/",
      webName: "智谱清言网页版",
      keyHint: "open.bigmodel.cn 创建 key"
    },
    qwen: {
      label: "Qwen 百炼",
      url: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
      defaultModel: "qwen-plus",
      format: "openai",
      webUrl: "https://tongyi.aliyun.com/qianwen/",
      webName: "通义千问网页版",
      keyHint: "bailian.console.aliyun.com 创建 key"
    },
    anthropic: {
      label: "Anthropic Claude",
      url: "https://api.anthropic.com/v1/messages",
      defaultModel: "claude-sonnet-5",
      format: "anthropic",
      webUrl: "https://claude.ai/",
      webName: "Claude.ai 网页版",
      keyHint: "platform.claude.com 创建 key（需国际支付）"
    }
  };
  var PROVIDER_ORDER = ["deepseek", "zhipu", "qwen", "anthropic"];

  /* 助教是即时问答场景：正文答复通常一两百字，1024 偏紧。提到 2048 给正文留足空间，
   * 又不至于放任长篇。配合下方 anthropic 分支显式关思考（见 buildRequest），
   * 避免自适应思考吃掉这份 max_tokens 预算导致正文被截断。 */
  var ANTHROPIC_MAX_TOKENS = 2048;

  /* ---------- 2. 助教人设（课程口径 system prompt） ---------- */
  var PERSONA =
    "你是「AI 助教」，服务于《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》这门课的学员。\n" +
    "课程主张 Agent = Model + Harness：Model 是可替换的大模型，Harness（agent loop、工具系统、上下文管理、权限、扩展 API）才是工程核心；学员亲手写的这个极简框架叫 miniharness。\n" +
    "回答风格要求：\n" +
    "1. 使用课程口径与术语（miniharness、agent loop、基础工具 read_file/list_files/run_command、Model+Harness、扩展/register(api)、上下文工程 等），与教程正文保持一致；\n" +
    "2. 回答简洁、聚焦，优先讲清「为什么这么设计」，鼓励学员自己动手推导；\n" +
    "3. 面对练习题或作业，只给思路、提示与自查点，**不要直接给出完整答案代码**；\n" +
    "4. 不确定或超出课程范围时如实说明，不臆造 API 细节或不存在的模型行为。";

  /* buildSystemPrompt: 把当前学习上下文拼进人设。
   * ctx = { chapter, section, selection }（任意字段可空）。纯函数，供自测与 ch05 引用。 */
  function buildSystemPrompt(ctx) {
    ctx = ctx || {};
    var lines = [PERSONA, "", "【当前学习上下文】"];
    lines.push("- 章节：" + (ctx.chapter ? String(ctx.chapter).trim() : "（未知）"));
    if (ctx.section) lines.push("- 当前小节：" + String(ctx.section).trim());
    if (ctx.selection && String(ctx.selection).trim()) {
      /* 纯函数自洽：这里做防御性截断，不依赖调用方裁剪也绝不拼出超长 prompt——
       * 因为 ch05 会把本函数源码当「活教材」直接引用。DOM 层已有的 600 字符截断保留不动，
       * 双层保险无害；此处放宽到 800，覆盖直接调用（如自测/教学）传入超长 selection 的情况。 */
      var SELECTION_MAX = 800;
      var sel = String(ctx.selection).trim();
      if (sel.length > SELECTION_MAX) sel = sel.slice(0, SELECTION_MAX) + "…（片段过长已截断）";
      lines.push("- 学员选中的正文片段：「" + sel + "」");
    }
    lines.push("学员的提问通常与以上上下文相关，请结合作答；上下文与提问冲突时以提问为准。");
    return lines.join("\n");
  }

  /* ---------- 3. 请求装配（按 provider 分流；核心可测点） ----------
   * 返回 { url, headers, body }。history 为 [{role,content}, ...]（不含 system）。
   * 关键纪律：
   *   - openai 三家：headers 恰为 { content-type, authorization }，不多一个键；
   *   - anthropic：额外三头，其中 anthropic-dangerous-direct-browser-access 漏带会静默失败。
   */
  function buildRequest(provider, key, model, systemPrompt, history) {
    var p = PROVIDERS[provider];
    if (!p) throw new Error("未知的 provider：" + provider);
    var useModel = model || p.defaultModel;
    history = history || [];

    if (p.format === "anthropic") {
      return {
        url: p.url,
        headers: {
          "content-type": "application/json",
          "x-api-key": key || "",
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: {
          model: useModel,
          max_tokens: ANTHROPIC_MAX_TOKENS,
          /* 助教场景显式关闭自适应思考：即时问答要的是更快、更省、更可预测的短答复，
           * 关思考换取这三点；也避免思考 token 吃掉上面的 max_tokens 预算把正文截断
           * （呼应课程 ch05/llm.ts 对 thinking 的处理）。sonnet-5 接受 disabled 值；
           * 注意：thinking 仅属于 Anthropic Messages 格式，绝不外泄到下方 openai 兼容三家。 */
          thinking: { type: "disabled" },
          system: systemPrompt,
          messages: history
        }
      };
    }

    /* openai 兼容（deepseek / zhipu / qwen）：只允许白名单两头 */
    return {
      url: p.url,
      headers: {
        "content-type": "application/json",
        "authorization": "Bearer " + (key || "")
      },
      body: {
        model: useModel,
        messages: [{ role: "system", content: systemPrompt }].concat(history)
      }
    };
  }

  /* ---------- 4. 响应归一化（两种格式 → 统一 {text, usage}） ---------- */
  function normalizeResponse(provider, data) {
    var p = PROVIDERS[provider];
    var text = "";
    var usage = null;
    data = data || {};

    if (p && p.format === "anthropic") {
      var blocks = data.content || [];
      text = blocks
        .filter(function (b) { return b && b.type === "text"; })
        .map(function (b) { return b.text || ""; })
        .join("");
      if (data.usage) {
        var inp = data.usage.input_tokens || 0;
        var outp = data.usage.output_tokens || 0;
        usage = { prompt: inp, completion: outp, total: inp + outp };
      }
    } else {
      var choice = (data.choices && data.choices[0]) || null;
      text = (choice && choice.message && choice.message.content) || "";
      if (data.usage) {
        usage = {
          prompt: data.usage.prompt_tokens || 0,
          completion: data.usage.completion_tokens || 0,
          total: data.usage.total_tokens ||
            ((data.usage.prompt_tokens || 0) + (data.usage.completion_tokens || 0))
        };
      }
    }
    return { text: text, usage: usage };
  }

  /* ---------- 5. 友好错误文案 ---------- */
  function httpErrorMessage(provider, status, rawBody) {
    var hint = "";
    if (status === 401 || status === 403) {
      hint = "看起来是 API key 无效或没有权限，请检查设置区里的 key。";
    } else if (status === 402 || status === 429) {
      hint = "触发了额度或频率限制，请稍后再试或检查平台余额。";
    } else if (status >= 500) {
      hint = "平台服务端暂时出错，稍后重试即可。";
    } else {
      hint = "平台返回了错误状态。";
    }
    var detail = "";
    if (rawBody) {
      var snippet = String(rawBody).replace(/\s+/g, " ").slice(0, 160);
      if (snippet) detail = "（平台原文：" + snippet + "）";
    }
    return "请求失败：HTTP " + status + "。" + hint + detail;
  }

  function networkErrorMessage(provider) {
    var p = PROVIDERS[provider];
    if (p && p.format === "anthropic") {
      return "无法连接 Anthropic（浏览器只报到不透明的 Failed to fetch）。" +
        "最常见的原因是漏带 anthropic-dangerous-direct-browser-access 头、key 无效或当前网络不可达。" +
        "可改用下方「复制问题去网页版」兜底。";
    }
    return "无法连接该平台（Failed to fetch）。可能是网络不可达、被拦截或 CORS 变化；" +
      "请检查网络，或用下方「复制问题去网页版」兜底。";
  }

  /* ---------- 6. 一次对话请求（纯逻辑，fetch 可注入，供自测打桩） ----------
   * opts = { provider, key, model, systemPrompt, history, fetchImpl }
   * 成功 resolve { text, usage, raw }；失败 reject Error（message 已是友好文案）。
   * 注意：不设置 credentials（默认 omit）。
   */
  function sendChat(opts) {
    var provider = opts.provider;
    var req = buildRequest(provider, opts.key, opts.model, opts.systemPrompt, opts.history);
    var doFetch = opts.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    if (!doFetch) return Promise.reject(new Error("当前环境不支持 fetch。"));

    return doFetch(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify(req.body)
    }).then(function (res) {
      return res.text().then(function (raw) {
        if (!res.ok) throw new Error(httpErrorMessage(provider, res.status, raw));
        var data;
        try { data = JSON.parse(raw); }
        catch (e) { throw new Error("平台返回的内容无法解析为 JSON，可能不是预期的响应。"); }
        var norm = normalizeResponse(provider, data);
        norm.raw = data;
        return norm;
      });
    }, function () {
      /* fetch 直接抛异常：网络/CORS/不透明失败 */
      throw new Error(networkErrorMessage(provider));
    });
  }

  /* ---------- 7. 用量文案 ---------- */
  function formatUsage(usage, totalTokens) {
    var parts = [];
    if (usage && usage.total) {
      parts.push("本次约 " + usage.total + " tokens");
    } else {
      parts.push("本次用量未提供");
    }
    if (totalTokens) parts.push("本会话累计约 " + totalTokens + " tokens");
    return parts.join(" · ");
  }

  /* ============================================================
   * 导出核心逻辑（供 Node 自测断言 + ch05 教学引用）。
   * 以下皆为无 DOM 依赖的纯函数/数据。
   * ============================================================ */
  var API = {
    PROVIDERS: PROVIDERS,
    PROVIDER_ORDER: PROVIDER_ORDER,
    PERSONA: PERSONA,
    buildSystemPrompt: buildSystemPrompt,
    buildRequest: buildRequest,
    normalizeResponse: normalizeResponse,
    sendChat: sendChat,
    formatUsage: formatUsage,
    httpErrorMessage: httpErrorMessage,
    networkErrorMessage: networkErrorMessage
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (typeof window !== "undefined" && window) window.MiniAssistant = API;

  /* ============================================================
   * 以下为浏览器 UI 层：仅在有 document 时启动，Node 自测不触发。
   * ============================================================ */
  if (typeof document === "undefined" || !document.addEventListener) return;

  /* ---------- storage：mh: 前缀，key/model 按 provider 隔离（切换不互相覆盖） ---------- */
  var store = {
    get: function (key, fallback) {
      try {
        var raw = localStorage.getItem("mh:" + key);
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem("mh:" + key, JSON.stringify(value)); } catch (e) { /* 忽略 */ }
    }
  };
  function getSavedProvider() {
    var p = store.get("assistant:provider", "deepseek");
    return PROVIDERS[p] ? p : "deepseek";
  }
  function getSavedKey(provider) { return store.get("assistant:key:" + provider, "") || ""; }
  function getSavedModel(provider) { return store.get("assistant:model:" + provider, "") || ""; }

  /* ---------- 小工具 ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function copyText(text, onDone) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onDone, function () { fallbackCopy(text, onDone); });
    } else { fallbackCopy(text, onDone); }
  }
  function fallbackCopy(text, onDone) {
    var ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) { /* 忽略 */ }
    document.body.removeChild(ta);
    if (onDone) onDone();
  }

  /* ---------- 上下文抽取（DOM 层） ---------- */
  function getChapterTitle() {
    var h = document.querySelector(".chapter-header h1") || document.querySelector(".hero h1");
    if (h && h.textContent.trim()) return h.textContent.trim();
    return (document.title || "").split("·")[0].trim() || "从零构建 AI Agent";
  }
  function getVisibleSection() {
    var hs = Array.prototype.slice.call(document.querySelectorAll(".content-inner h2"));
    if (!hs.length) return "";
    var fromTop = (window.scrollY || window.pageYOffset || 0) + 120;
    var current = hs[0];
    for (var i = 0; i < hs.length; i++) {
      if (hs[i].offsetTop <= fromTop) current = hs[i];
    }
    return current ? current.textContent.trim() : "";
  }
  function getLiveSelection() {
    try {
      var sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return "";
      var t = sel.toString().replace(/\s+/g, " ").trim();
      return t.length > 600 ? t.slice(0, 600) + "…" : t;
    } catch (e) { return ""; }
  }

  /* ---------- UI 状态 ---------- */
  var ui = null;          // 组件引用集合
  var history = [];       // 多轮对话（不含 system）
  var totalTokens = 0;    // 本会话累计
  var quotedText = "";    // 「就这段提问」捕获的引用文本
  var sending = false;

  function currentProvider() { return ui.providerSel.value; }
  function currentContext() {
    return {
      chapter: getChapterTitle(),
      section: getVisibleSection(),
      selection: quotedText || getLiveSelection()
    };
  }

  /* ---------- 构建面板 DOM ---------- */
  function buildUI() {
    var fab = el("button", "mh-asst-fab", null);
    fab.type = "button";
    fab.setAttribute("aria-label", "打开 AI 助教");
    fab.innerHTML = '<span class="mh-asst-fab-ico" aria-hidden="true">💬</span><span class="mh-asst-fab-txt">问助教</span>';

    var panel = el("section", "mh-asst-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "AI 助教");
    panel.hidden = true;

    /* 头部 */
    var head = el("div", "mh-asst-head");
    head.appendChild(el("span", "mh-asst-title", "AI 助教"));
    var btnSettings = el("button", "mh-asst-icon-btn", "⚙");
    btnSettings.type = "button"; btnSettings.title = "设置"; btnSettings.setAttribute("aria-label", "设置");
    var btnMin = el("button", "mh-asst-icon-btn", "—");
    btnMin.type = "button"; btnMin.title = "最小化"; btnMin.setAttribute("aria-label", "最小化");
    var btnClose = el("button", "mh-asst-icon-btn", "✕");
    btnClose.type = "button"; btnClose.title = "关闭"; btnClose.setAttribute("aria-label", "关闭");
    head.appendChild(btnSettings); head.appendChild(btnMin); head.appendChild(btnClose);
    panel.appendChild(head);

    /* 设置区（默认展开一次，之后可折叠） */
    var settings = el("div", "mh-asst-settings");
    var rowP = el("label", "mh-asst-field");
    rowP.appendChild(el("span", "mh-asst-field-label", "模型平台"));
    var providerSel = el("select", "mh-asst-select");
    PROVIDER_ORDER.forEach(function (pid) {
      var opt = el("option", null, PROVIDERS[pid].label);
      opt.value = pid;
      providerSel.appendChild(opt);
    });
    rowP.appendChild(providerSel);
    settings.appendChild(rowP);

    var rowK = el("label", "mh-asst-field");
    rowK.appendChild(el("span", "mh-asst-field-label", "API key"));
    var keyInput = el("input", "mh-asst-input-text");
    keyInput.type = "password"; keyInput.autocomplete = "off"; keyInput.spellcheck = false;
    keyInput.placeholder = "粘贴你的 key";
    rowK.appendChild(keyInput);
    settings.appendChild(rowK);

    var rowM = el("label", "mh-asst-field");
    rowM.appendChild(el("span", "mh-asst-field-label", "模型"));
    var modelInput = el("input", "mh-asst-input-text");
    modelInput.type = "text"; modelInput.autocomplete = "off"; modelInput.spellcheck = false;
    rowM.appendChild(modelInput);
    settings.appendChild(rowM);

    var keyHint = el("p", "mh-asst-keyhint", "");
    settings.appendChild(keyHint);

    var privacy = el("p", "mh-asst-privacy",
      "🔒 key 仅保存在你的浏览器本地（localStorage），经 HTTPS 直发所选平台，不经过教程站任何服务器。");
    settings.appendChild(privacy);
    panel.appendChild(settings);

    /* 消息区 */
    var msgs = el("div", "mh-asst-msgs");
    msgs.setAttribute("aria-live", "polite");
    panel.appendChild(msgs);

    /* 引用条（就这段提问） */
    var quote = el("div", "mh-asst-quote");
    quote.hidden = true;
    var quoteText = el("span", "mh-asst-quote-text", "");
    var quoteClear = el("button", "mh-asst-quote-clear", "✕");
    quoteClear.type = "button"; quoteClear.setAttribute("aria-label", "取消引用");
    quote.appendChild(el("span", "mh-asst-quote-tag", "引用"));
    quote.appendChild(quoteText);
    quote.appendChild(quoteClear);
    panel.appendChild(quote);

    /* 输入区 */
    var inputWrap = el("div", "mh-asst-inputbar");
    var textarea = el("textarea", "mh-asst-textarea");
    textarea.rows = 2; textarea.placeholder = "问点什么（Enter 发送 · Shift+Enter 换行）";
    var sendBtn = el("button", "mh-asst-send", "发送");
    sendBtn.type = "button";
    inputWrap.appendChild(textarea);
    inputWrap.appendChild(sendBtn);
    panel.appendChild(inputWrap);

    var usage = el("p", "mh-asst-usage", "");
    usage.hidden = true;
    panel.appendChild(usage);

    /* 选中正文时浮现的「就这段提问」小药丸 */
    var pill = el("button", "mh-asst-pill", "💬 就这段提问");
    pill.type = "button"; pill.hidden = true;

    document.body.appendChild(fab);
    document.body.appendChild(panel);
    document.body.appendChild(pill);

    return {
      fab: fab, panel: panel, head: head,
      btnSettings: btnSettings, btnMin: btnMin, btnClose: btnClose,
      settings: settings, providerSel: providerSel, keyInput: keyInput,
      modelInput: modelInput, keyHint: keyHint,
      msgs: msgs, quote: quote, quoteText: quoteText, quoteClear: quoteClear,
      textarea: textarea, sendBtn: sendBtn, usage: usage, pill: pill
    };
  }

  /* ---------- 渲染 / 交互 ---------- */
  function openPanel() {
    ui.panel.hidden = false;
    document.body.classList.add("mh-asst-open");
    setTimeout(function () { ui.textarea.focus(); }, 0);
  }
  function closePanel() {
    ui.panel.hidden = true;
    document.body.classList.remove("mh-asst-open");
  }

  function syncProviderFields() {
    var pid = currentProvider();
    var p = PROVIDERS[pid];
    ui.keyInput.value = getSavedKey(pid);
    var savedModel = getSavedModel(pid);
    ui.modelInput.value = savedModel;
    ui.modelInput.placeholder = p.defaultModel;
    ui.keyHint.textContent = "获取方式：" + p.keyHint + "。默认模型：" + p.defaultModel + "（可改）。";
  }

  function addMsg(role, text) {
    var m = el("div", "mh-asst-msg mh-asst-" + role);
    m.textContent = text;
    ui.msgs.appendChild(m);
    ui.msgs.scrollTop = ui.msgs.scrollHeight;
    return m;
  }
  function addRich(role) {
    var m = el("div", "mh-asst-msg mh-asst-" + role);
    ui.msgs.appendChild(m);
    ui.msgs.scrollTop = ui.msgs.scrollHeight;
    return m;
  }

  /* 无 key / 出错时的外链兜底块 */
  function renderFallback(container, question) {
    var pid = currentProvider();
    var p = PROVIDERS[pid];
    var box = el("div", "mh-asst-fallback");
    box.appendChild(el("p", "mh-asst-fallback-tip",
      "没配 key 或直连不通？可以把问题复制去平台网页版继续问："));
    var actions = el("div", "mh-asst-fallback-actions");
    var copyBtn = el("button", "mh-asst-mini-btn", "复制问题");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", function () {
      copyText(question || ui.textarea.value || "", function () {
        copyBtn.textContent = "已复制";
        setTimeout(function () { copyBtn.textContent = "复制问题"; }, 1500);
      });
    });
    var link = el("a", "mh-asst-mini-btn mh-asst-mini-link", "打开 " + p.webName + " ↗");
    link.href = p.webUrl; link.target = "_blank"; link.rel = "noopener";
    actions.appendChild(copyBtn);
    actions.appendChild(link);
    box.appendChild(actions);
    container.appendChild(box);
    ui.msgs.scrollTop = ui.msgs.scrollHeight;
  }

  function setSending(on) {
    sending = on;
    ui.sendBtn.disabled = on;
    ui.sendBtn.textContent = on ? "发送中…" : "发送";
  }

  function clearQuote() {
    quotedText = "";
    ui.quote.hidden = true;
    ui.quoteText.textContent = "";
  }

  function doSend() {
    if (sending) return;
    var text = ui.textarea.value.trim();
    if (!text) return;

    var pid = currentProvider();
    var key = ui.keyInput.value.trim();

    /* 降级 1：离线 —— 入口仍在，但发送时提示不可用，绝不影响学习功能 */
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      addMsg("user", text);
      var offBox = addRich("error");
      offBox.textContent = "当前处于离线状态，AI 助教暂不可用。你可以继续正常学习，联网后再回来提问。";
      ui.textarea.value = "";
      return;
    }

    /* 降级 2：未配 key —— 配置引导 + 外链兜底 */
    if (!key) {
      addMsg("user", text);
      var noKeyBox = addRich("error");
      noKeyBox.textContent = "还没填 API key。在上方设置区（⚙）填入所选平台的 key 即可开始；key 只存在你本机。";
      renderFallback(noKeyBox, buildFallbackQuestion(text));
      ui.settings.classList.add("mh-asst-settings-flash");
      setTimeout(function () { ui.settings.classList.remove("mh-asst-settings-flash"); }, 1200);
      return;
    }

    /* 正常直连 */
    store.set("assistant:key:" + pid, key);
    var model = ui.modelInput.value.trim();
    if (model) store.set("assistant:model:" + pid, model);

    var ctx = currentContext();
    addMsg("user", text);
    history.push({ role: "user", content: text });
    ui.textarea.value = "";
    clearQuote();

    var pendingBox = addRich("assistant");
    pendingBox.classList.add("mh-asst-pending");
    pendingBox.textContent = "助教思考中…";
    setSending(true);

    sendChat({
      provider: pid,
      key: key,
      model: model,
      systemPrompt: buildSystemPrompt(ctx),
      history: history.slice()
    }).then(function (res) {
      setSending(false);
      pendingBox.classList.remove("mh-asst-pending");
      var replyText = res.text || "";
      pendingBox.textContent = replyText || "（模型没有返回文本内容）";
      /* 空回复不入历史：只有拿到非空 assistant 文本才压栈。空字符串若入栈，
       * 下一轮会把 content 为空的 assistant 消息一并发出，被 Anthropic 端点 400 拒绝
       * （呼应 ch02 §4.3 的空 content 防御）。此处只给用户展示兜底提示，不污染多轮历史，
       * 与错误分支回滚 user 消息的纪律对齐。 */
      if (replyText) history.push({ role: "assistant", content: replyText });
      if (res.usage && res.usage.total) totalTokens += res.usage.total;
      ui.usage.hidden = false;
      ui.usage.textContent = "💡 " + formatUsage(res.usage, totalTokens) + "（仅估算，不做限制）";
    }, function (err) {
      setSending(false);
      /* 回滚这条 user，避免污染后续多轮上下文 */
      if (history.length && history[history.length - 1].role === "user") history.pop();
      pendingBox.classList.remove("mh-asst-pending");
      pendingBox.classList.remove("mh-asst-assistant");
      pendingBox.classList.add("mh-asst-error");
      pendingBox.textContent = (err && err.message) || "请求失败。";
      renderFallback(pendingBox, buildFallbackQuestion(text));
    });
  }

  function buildFallbackQuestion(text) {
    var ctx = currentContext();
    var head = "【来自《从零构建 AI Agent》教程 · " + ctx.chapter +
      (ctx.section ? " · " + ctx.section : "") + "】\n";
    if (ctx.selection) head += "选中的正文：" + ctx.selection + "\n";
    return head + "我的问题：" + text;
  }

  /* ---------- 选中文本 → 浮现「就这段提问」药丸 ---------- */
  function positionPill() {
    var contentRoot = document.querySelector(".content-inner");
    if (!contentRoot) { ui.pill.hidden = true; return; }
    var sel;
    try { sel = window.getSelection(); } catch (e) { ui.pill.hidden = true; return; }
    if (!sel || sel.isCollapsed || !sel.rangeCount) { ui.pill.hidden = true; return; }
    var anchor = sel.anchorNode;
    if (!anchor || !contentRoot.contains(anchor.nodeType === 1 ? anchor : anchor.parentNode)) {
      ui.pill.hidden = true; return;
    }
    var txt = sel.toString().trim();
    if (txt.length < 2) { ui.pill.hidden = true; return; }
    var rect;
    try { rect = sel.getRangeAt(0).getBoundingClientRect(); } catch (e) { ui.pill.hidden = true; return; }
    if (!rect || (!rect.width && !rect.height)) { ui.pill.hidden = true; return; }
    var top = rect.top - 40;
    if (top < 8) top = rect.bottom + 8;
    var left = Math.min(rect.left, window.innerWidth - 150);
    ui.pill.style.top = Math.max(8, top) + "px";
    ui.pill.style.left = Math.max(8, left) + "px";
    ui.pill.hidden = false;
  }

  function captureQuote() {
    var t = getLiveSelection();
    if (!t) return;
    quotedText = t;
    ui.quote.hidden = false;
    ui.quoteText.textContent = t.length > 80 ? t.slice(0, 80) + "…" : t;
    ui.pill.hidden = true;
    openPanel();
    ui.textarea.focus();
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    ui.fab.addEventListener("click", function () {
      if (ui.panel.hidden) openPanel(); else closePanel();
    });
    ui.btnClose.addEventListener("click", closePanel);
    ui.btnMin.addEventListener("click", closePanel);
    ui.btnSettings.addEventListener("click", function () {
      ui.settings.classList.toggle("mh-asst-settings-collapsed");
    });

    ui.providerSel.addEventListener("change", function () {
      store.set("assistant:provider", currentProvider());
      syncProviderFields();
    });
    ui.keyInput.addEventListener("change", function () {
      store.set("assistant:key:" + currentProvider(), ui.keyInput.value.trim());
    });
    ui.modelInput.addEventListener("change", function () {
      store.set("assistant:model:" + currentProvider(), ui.modelInput.value.trim());
    });

    ui.sendBtn.addEventListener("click", doSend);
    ui.textarea.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doSend(); }
    });

    ui.quoteClear.addEventListener("click", clearQuote);
    ui.pill.addEventListener("mousedown", function (e) { e.preventDefault(); });
    ui.pill.addEventListener("click", captureQuote);

    document.addEventListener("mouseup", function () { setTimeout(positionPill, 0); });
    document.addEventListener("selectionchange", function () {
      if (window.getSelection && window.getSelection().isCollapsed) ui.pill.hidden = true;
    });
    window.addEventListener("scroll", function () { ui.pill.hidden = true; }, { passive: true });
    window.addEventListener("resize", function () { ui.pill.hidden = true; }, { passive: true });
  }

  function init() {
    ui = buildUI();
    ui.providerSel.value = getSavedProvider();
    syncProviderFields();
    bindEvents();
  }

  document.addEventListener("DOMContentLoaded", init);
})(typeof globalThis !== "undefined" ? globalThis : this);
