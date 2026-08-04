/* ============================================================
 * 《从零构建 AI Agent》教程站 交互脚本
 * 维护者：site-engineer
 * 约束：file:// 协议下可用——零网络请求（无 fetch/XHR），
 *       导航数据用下方内联常量；组件用法见 assets/README.md
 * 页面约定：
 *   <body data-root="./|../" data-chapter="chNN-slug（章节页必填）">
 * ============================================================ */
(function () {
  "use strict";

  /* ---------- 1. 课程与章节配置（唯一数据源） ---------- */
  var COURSE = {
    name: "从零构建 AI Agent",
    subtitle: "手写极简内核，长出你自己的 Agent 框架",
    parts: [
      {
        name: "基础篇",
        desc: "内核成型并冻结：从 Messages API 到极简扩展 API",
        chapters: [
          { slug: "ch00-intro", num: "00", title: "导论：Agent = Model + Harness", version: "—", published: true },
          { slug: "ch01-model-api", num: "01", title: "与模型对话", version: "v0.0", published: true },
          { slug: "ch02-agent-loop", num: "02", title: "最小 Agent Loop", version: "v0.1", published: true },
          { slug: "ch03-tools-extensions", num: "03", title: "工具系统与扩展机制", version: "v0.2", published: true }
        ]
      },
      {
        name: "进阶篇",
        desc: "Harness 子系统逐一实现为内置扩展，评测达标后基座发布 v1.0",
        chapters: [
          { slug: "ch04-prompt-memory", num: "04", title: "System Prompt 与记忆", version: "v0.3", published: true },
          { slug: "ch05-context", num: "05", title: "上下文工程", version: "v0.4", published: true },
          { slug: "ch06-permissions", num: "06", title: "权限与安全", version: "v0.5", published: true },
          { slug: "ch07-subagent", num: "07", title: "规划与 Subagent", version: "v0.6", published: true },
          { slug: "ch08-mcp", num: "08", title: "MCP 与外部集成", version: "v0.7", published: true },
          { slug: "ch09-evals", num: "09", title: "评测与可观测性", version: "v1.0", published: true }
        ]
      },
      {
        name: "高级篇",
        desc: "方向产品化：把通用基座演化为特定方向的 Agent 产品",
        chapters: [
          { slug: "ch10-coding", num: "10", title: "方向一：代码编程专精", version: "基于 v1.0", published: true },
          { slug: "ch11-data-analysis", num: "11", title: "方向二：数据分析", version: "基于 v1.0", published: true }
        ]
      },
      {
        name: "收官",
        desc: "对照真实项目逐模块比较 + 毕业项目",
        chapters: [
          { slug: "ch12-graduation", num: "12", title: "收官与毕业项目", version: "—", published: false }
        ]
      }
    ]
  };

  var ALL_CHAPTERS = [];
  COURSE.parts.forEach(function (part) {
    part.chapters.forEach(function (ch) {
      ch.part = part.name;
      ALL_CHAPTERS.push(ch);
    });
  });

  /* 顶层静态资源页（D18 承诺的四页；非学习单元，刻意不计入 ALL_CHAPTERS，
     因此不进总进度、不进上一/下一章、不写 mh:visited） */
  var RESOURCES = [
    { slug: "glossary", mark: "术", title: "术语表", desc: "全书中英对照术语，可搜索、可直链" },
    { slug: "faq", mark: "问", title: "常见问题", desc: "学习与运行中真实出现过的问题" },
    { slug: "reading-map", mark: "读", title: "延伸阅读地图", desc: "各章延伸阅读的全量汇总索引" },
    { slug: "showcase", mark: "展", title: "毕业项目展示", desc: "作品展示位与投稿说明" }
  ];

  /* ---------- 2. 基础工具 ---------- */
  var ROOT = document.body.getAttribute("data-root") || "./";
  var CURRENT = document.body.getAttribute("data-chapter") || null;
  /* 静态资源页用 data-page 标识自己（章节页不写这个属性） */
  var CURRENT_PAGE = document.body.getAttribute("data-page") || null;

  function chapterUrl(ch) {
    return ROOT + "chapters/" + ch.slug + ".html";
  }
  function resourceUrl(r) {
    return ROOT + r.slug + ".html";
  }
  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* localStorage 封装（file:// 下个别浏览器可能禁用，全部 try 包裹降级为不持久化） */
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

  /* ---------- 3. 主题切换（localStorage 持久化，data-theme 覆盖系统偏好） ---------- */
  function initTheme() {
    var saved = store.get("theme", null);
    if (saved === "light" || saved === "dark") {
      document.documentElement.setAttribute("data-theme", saved);
    }
    $all(".theme-toggle").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var html = document.documentElement;
        var current = html.getAttribute("data-theme");
        if (!current) {
          current = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark" : "light";
        }
        var next = current === "dark" ? "light" : "dark";
        html.setAttribute("data-theme", next);
        store.set("theme", next);
      });
    });
  }

  /* ---------- 4. 侧边栏章节导航（由配置生成） ---------- */
  function initSidebar() {
    var sidebar = $("[data-sidebar]");
    if (!sidebar) return;

    var home = el("div", "side-home");
    var homeLink = el("a", "side-link", null);
    homeLink.href = ROOT + "index.html";
    homeLink.appendChild(el("span", "side-num", "⌂"));
    homeLink.appendChild(el("span", null, "课程首页"));
    home.appendChild(homeLink);
    sidebar.appendChild(home);

    COURSE.parts.forEach(function (part) {
      var group = el("div", "side-group");
      group.appendChild(el("div", "side-group-title", part.name));
      part.chapters.forEach(function (ch) {
        var link;
        if (ch.published) {
          link = el("a", "side-link");
          link.href = chapterUrl(ch);
          if (CURRENT === ch.slug) link.className += " active";
        } else {
          link = el("span", "side-link pending");
          link.setAttribute("aria-disabled", "true");
        }
        link.appendChild(el("span", "side-num", ch.num));
        link.appendChild(el("span", null, ch.title));
        if (!ch.published) link.appendChild(el("span", "side-soon", "待发布"));
        group.appendChild(link);
      });
      sidebar.appendChild(group);
    });

    /* 参考资料（四个顶层静态页，D18）——追加在章节分组之后 */
    var resGroup = el("div", "side-group");
    resGroup.appendChild(el("div", "side-group-title", "参考资料"));
    RESOURCES.forEach(function (r) {
      var link = el("a", "side-link");
      link.href = resourceUrl(r);
      if (CURRENT_PAGE === r.slug) link.className += " active";
      link.appendChild(el("span", "side-num", r.mark));
      link.appendChild(el("span", null, r.title));
      resGroup.appendChild(link);
    });
    sidebar.appendChild(resGroup);

    /* 移动端抽屉 */
    var toggle = $(".nav-toggle");
    if (toggle) {
      toggle.addEventListener("click", function () {
        var open = document.body.classList.toggle("nav-open");
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
    }
    var backdrop = $(".backdrop");
    if (backdrop) {
      backdrop.addEventListener("click", function () {
        document.body.classList.remove("nav-open");
        if (toggle) toggle.setAttribute("aria-expanded", "false");
      });
    }
    sidebar.addEventListener("click", function (e) {
      if (e.target.closest("a")) document.body.classList.remove("nav-open");
    });
  }

  /* ---------- 5. 右侧页内 TOC（从正文 h2 生成 + 滚动高亮） ---------- */
  function initPageToc() {
    var toc = $("[data-page-toc]");
    if (!toc) return;
    var headings = $all(".content-inner h2");
    if (headings.length < 2) { toc.remove(); document.body.classList.remove("has-toc"); return; }

    toc.appendChild(el("div", "toc-title", "本页目录"));
    var list = el("ul");
    var links = headings.map(function (h, i) {
      if (!h.id) h.id = "sec-" + (i + 1);
      var li = el("li");
      var a = el("a", null, h.textContent);
      a.href = "#" + h.id;
      li.appendChild(a);
      list.appendChild(li);
      return a;
    });
    toc.appendChild(list);

    var ticking = false;
    function highlight() {
      ticking = false;
      var fromTop = window.scrollY + 100;
      var activeIdx = 0;
      for (var i = 0; i < headings.length; i++) {
        if (headings[i].offsetTop <= fromTop) activeIdx = i;
      }
      links.forEach(function (a, i) {
        a.classList.toggle("active", i === activeIdx);
      });
    }
    window.addEventListener("scroll", function () {
      if (!ticking) { ticking = true; requestAnimationFrame(highlight); }
    }, { passive: true });
    highlight();
  }

  /* ---------- 6. 轻量语法高亮器（正则实现，支持 ts/js、json、bash、powershell、text；
   *              未知语言自动降级为纯转义无高亮） ---------- */
  var RULES = {
    ts: [
      { re: /\/\*[\s\S]*?\*\//y, cls: "tok-com" },
      { re: /\/\/[^\n]*/y, cls: "tok-com" },
      { re: /`(?:\\[\s\S]|[^`\\])*`/y, cls: "tok-str" },
      { re: /"(?:\\.|[^"\\\n])*"/y, cls: "tok-str" },
      { re: /'(?:\\.|[^'\\\n])*'/y, cls: "tok-str" },
      { re: /\b(?:true|false|null|undefined|NaN|Infinity)\b/y, cls: "tok-lit" },
      { re: /\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b/y, cls: "tok-num" },
      { re: /\b(?:abstract|any|as|async|await|boolean|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|finally|for|from|function|if|implements|import|in|instanceof|interface|keyof|let|namespace|never|new|number|of|private|protected|public|readonly|return|satisfies|static|string|super|switch|this|throw|try|type|typeof|unknown|var|void|while|yield)\b/y, cls: "tok-kw" },
      { re: /[A-Za-z_$][\w$]*(?=\s*\()/y, cls: "tok-fn" },
      { re: /[A-Za-z_$][\w$]*(?=\s*:)/y, cls: "tok-prop" }
    ],
    json: [
      { re: /"(?:\\.|[^"\\])*"(?=\s*:)/y, cls: "tok-prop" },
      { re: /"(?:\\.|[^"\\])*"/y, cls: "tok-str" },
      { re: /\b(?:true|false|null)\b/y, cls: "tok-lit" },
      { re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, cls: "tok-num" }
    ],
    bash: [
      { re: /#[^\n]*/y, cls: "tok-com" },
      { re: /"(?:\\.|[^"\\])*"/y, cls: "tok-str" },
      { re: /'[^']*'/y, cls: "tok-str" },
      { re: /\$\{?[A-Za-z_]\w*\}?/y, cls: "tok-prop" },
      { re: /\b(?:cd|ls|cat|echo|export|set|source|mkdir|touch|rm|cp|mv|git|curl|node|npm|npx|tsc|tsx|pnpm)\b/y, cls: "tok-fn" },
      { re: /(?:\s|^)--?[\w-]+/y, cls: "tok-kw" },
      { re: /\b\d+\b/y, cls: "tok-num" }
    ],
    powershell: [
      { re: /<#[\s\S]*?#>/y, cls: "tok-com" },
      { re: /#[^\n]*/y, cls: "tok-com" },
      { re: /@"[\s\S]*?\n"@/y, cls: "tok-str" },
      { re: /@'[\s\S]*?\n'@/y, cls: "tok-str" },
      { re: /"(?:`[\s\S]|[^"`])*"/y, cls: "tok-str" },
      { re: /'(?:''|[^'])*'/y, cls: "tok-str" },
      { re: /\$(?:true|false|null)\b/iy, cls: "tok-lit" },
      { re: /\$(?:\{[^}\n]*\}|(?:[A-Za-z]\w*:)?[A-Za-z_]\w*|[?^$])/y, cls: "tok-prop" },
      { re: /\b[A-Z]\w*(?:-[A-Z]\w*)+\b/y, cls: "tok-fn" },
      { re: /\b(?:if|elseif|else|switch|foreach|for|while|do|until|break|continue|return|function|filter|param|begin|process|end|try|catch|finally|throw|trap|in|class|enum|using)\b/iy, cls: "tok-kw" },
      { re: /\b(?:cd|ls|cat|echo|git|curl|node|npm|npx|tsc|tsx|pnpm|winget|setx|fnm|nvm)\b/y, cls: "tok-fn" },
      { re: /(?:\s|^)--?[\w-]+/y, cls: "tok-kw" },
      { re: /\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:[kmgtp]b)?\b/iy, cls: "tok-num" }
    ]
  };
  RULES.js = RULES.ts;
  RULES.sh = RULES.bash;
  RULES.shell = RULES.bash;
  RULES.ps1 = RULES.powershell;
  RULES.pwsh = RULES.powershell;
  /* text：显式纯文本（目录树、原样输出等）——空规则集 = 只转义不高亮；
     任何未登记的语言名同样降级为纯转义（见 highlight() 的 !rules 分支） */
  RULES.text = [];

  /* 把 token 按行拆分包裹，保证多行 token（块注释等）不会让标签跨行 */
  function wrapTok(cls, text) {
    return text.split("\n").map(function (part) {
      return part ? '<span class="' + cls + '">' + escapeHtml(part) + "</span>" : "";
    }).join("\n");
  }

  function highlight(code, lang) {
    var rules = RULES[lang];
    if (!rules) return escapeHtml(code);
    var out = [];
    var pos = 0;
    var plain = "";
    outer:
    while (pos < code.length) {
      for (var i = 0; i < rules.length; i++) {
        rules[i].re.lastIndex = pos;
        var m = rules[i].re.exec(code);
        if (m && m[0]) {
          if (plain) { out.push(escapeHtml(plain)); plain = ""; }
          out.push(wrapTok(rules[i].cls, m[0]));
          pos += m[0].length;
          continue outer;
        }
      }
      plain += code[pos];
      pos++;
    }
    if (plain) out.push(escapeHtml(plain));
    return out.join("");
  }

  /* ---------- 7. 代码块：高亮 + 行包裹 + diff 高亮 + 折叠 + 复制 ---------- */
  function parseLineRanges(spec) {
    var set = {};
    if (!spec) return set;
    spec.split(",").forEach(function (part) {
      var m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
      if (!m) return;
      var from = parseInt(m[1], 10);
      var to = m[2] ? parseInt(m[2], 10) : from;
      for (var n = from; n <= to; n++) set[n] = true;
    });
    return set;
  }

  function copyText(text, onDone) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onDone, function () { fallbackCopy(text, onDone); });
    } else {
      fallbackCopy(text, onDone);
    }
  }
  function fallbackCopy(text, onDone) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) { /* 忽略 */ }
    document.body.removeChild(ta);
    onDone();
  }

  function initCodeBlocks() {
    $all(".code-block").forEach(function (block) {
      var pre = $("pre", block);
      if (!pre) return;
      var codeEl = $("code", pre) || pre;
      var langMatch = (codeEl.className || "").match(/language-([\w-]+)/);
      var lang = block.getAttribute("data-lang") || (langMatch ? langMatch[1] : "");
      var raw = codeEl.textContent.replace(/^\n/, "").replace(/\n\s*$/, "");

      /* 高亮 + 按行包裹 */
      var added = parseLineRanges(block.getAttribute("data-add"));
      var lines = highlight(raw, lang).split("\n");
      codeEl.innerHTML = lines.map(function (l, i) {
        var cls = "code-line" + (added[i + 1] ? " added" : "");
        return '<span class="' + cls + '">' + (l || "&nbsp;") + "</span>";
      }).join("");

      /* 头部：补 copy 按钮（无头部时自动创建极简头部） */
      var head = $(".code-head", block);
      if (!head) {
        head = el("figcaption", "code-head");
        if (lang) head.appendChild(el("span", "code-lang", lang));
        block.insertBefore(head, pre);
      }
      var copyBtn = el("button", "code-copy", "复制");
      copyBtn.type = "button";
      copyBtn.setAttribute("aria-label", "复制代码");
      copyBtn.addEventListener("click", function () {
        copyText(raw, function () {
          copyBtn.textContent = "已复制";
          copyBtn.classList.add("copied");
          setTimeout(function () {
            copyBtn.textContent = "复制";
            copyBtn.classList.remove("copied");
          }, 1600);
        });
      });
      head.appendChild(copyBtn);

      /* 超长代码折叠 */
      if (block.hasAttribute("data-collapse")) {
        var visible = parseInt(block.getAttribute("data-collapse"), 10) || 20;
        var lineEls = $all(".code-line", codeEl);
        if (lineEls.length > visible + 5) {
          lineEls.forEach(function (le, i) {
            if (i >= visible) le.classList.add("folded");
          });
          block.classList.add("collapsed");
          var btn = el("button", "code-expand",
            "展开完整代码（共 " + lineEls.length + " 行）");
          btn.type = "button";
          btn.addEventListener("click", function () {
            var collapsed = block.classList.toggle("collapsed");
            btn.textContent = collapsed
              ? "展开完整代码（共 " + lineEls.length + " 行）"
              : "收起（仅显示前 " + visible + " 行）";
          });
          block.appendChild(btn);
        }
      }
    });
  }

  /* ---------- 8. Quiz 单选判定 ---------- */
  function initQuiz() {
    $all("[data-quiz]").forEach(function (quiz) {
      var options = $all(".quiz-option", quiz);
      var feedback = $(".quiz-feedback", quiz);
      options.forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (quiz.classList.contains("answered")) return;
          quiz.classList.add("answered");
          var isCorrect = btn.hasAttribute("data-correct");
          if (!isCorrect) btn.classList.add("wrong");
          options.forEach(function (o) {
            if (o.hasAttribute("data-correct")) o.classList.add("correct");
          });
          if (feedback) {
            feedback.hidden = false;
            feedback.classList.add(isCorrect ? "ok" : "no");
            var explain = quiz.getAttribute("data-explain") || "";
            feedback.textContent =
              (isCorrect ? "回答正确。" : "回答错误，正确答案已标出。") +
              (explain ? "　" + explain : "");
          }
        });
      });
    });
  }

  /* ---------- 9. 验收清单：勾选持久化（localStorage，按章节 key） ---------- */
  function initChecklist() {
    $all("[data-checklist]").forEach(function (list) {
      var key = "checklist:" +
        (list.getAttribute("data-checklist") || CURRENT || location.pathname);
      var boxes = $all('input[type="checkbox"]', list);
      var saved = store.get(key, []);
      boxes.forEach(function (box, i) {
        if (saved.indexOf(i) !== -1) box.checked = true;
        box.addEventListener("change", function () {
          var checked = [];
          boxes.forEach(function (b, j) { if (b.checked) checked.push(j); });
          store.set(key, checked);
        });
      });
    });
  }

  /* ---------- 10. 上一章 / 下一章导航（由配置生成） ---------- */
  function initChapterNav() {
    var nav = $("[data-chapter-nav]");
    if (!nav || !CURRENT) return;
    var idx = -1;
    ALL_CHAPTERS.forEach(function (ch, i) { if (ch.slug === CURRENT) idx = i; });
    if (idx === -1) return;

    function card(ch, dir) {
      var isNext = dir === "next";
      var node;
      if (ch.published) {
        node = el("a", "nav-card " + dir);
        node.href = chapterUrl(ch);
      } else {
        node = el("span", "nav-card " + dir + " disabled");
      }
      node.appendChild(el("span", "nav-dir", isNext ? "下一章 →" : "← 上一章"));
      node.appendChild(el("span", "nav-title",
        ch.num + " " + ch.title + (ch.published ? "" : "（待发布）")));
      return node;
    }
    if (idx > 0) nav.appendChild(card(ALL_CHAPTERS[idx - 1], "prev"));
    if (idx < ALL_CHAPTERS.length - 1) nav.appendChild(card(ALL_CHAPTERS[idx + 1], "next"));
  }

  /* ---------- 11. 访问记录（供首页进度条与「继续学习」） ---------- */
  function initVisited() {
    if (!CURRENT) return;
    var visited = store.get("visited", []);
    if (visited.indexOf(CURRENT) === -1) {
      visited.push(CURRENT);
      store.set("visited", visited);
    }
    store.set("last", CURRENT);
  }

  /* ---------- 12. 首页：章节卡片、总进度条、「继续学习」 ---------- */
  function initHome() {
    var visited = store.get("visited", []);

    /* 章节卡片（按篇分组） */
    var cardsRoot = $("[data-chapter-cards]");
    if (cardsRoot) {
      COURSE.parts.forEach(function (part) {
        var section = el("section", "part-section");
        section.appendChild(el("h2", "part-title", part.name));
        section.appendChild(el("p", "part-desc", part.desc));
        var grid = el("div", "chapter-grid");
        part.chapters.forEach(function (ch) {
          var card;
          if (ch.published) {
            card = el("a", "chapter-card");
            card.href = chapterUrl(ch);
          } else {
            card = el("div", "chapter-card pending");
          }
          var top = el("div", "card-top");
          top.appendChild(el("span", "card-num", "ch" + ch.num));
          top.appendChild(el("span",
            "badge card-badge " + (ch.published ? "badge-published" : "badge-pending"),
            ch.published ? "已发布" : "待发布"));
          card.appendChild(top);
          card.appendChild(el("div", "card-title", ch.title));
          card.appendChild(el("div", "card-meta", "框架版本 " + ch.version));
          if (visited.indexOf(ch.slug) !== -1) {
            card.appendChild(el("div", "card-visited", "✓ 已学过"));
          }
          grid.appendChild(card);
        });
        section.appendChild(grid);
        cardsRoot.appendChild(section);
      });
    }

    /* 总进度条 */
    var bar = $("[data-progress-bar]");
    if (bar) {
      var total = ALL_CHAPTERS.length;
      var done = visited.filter(function (slug) {
        return ALL_CHAPTERS.some(function (ch) { return ch.slug === slug; });
      }).length;
      bar.style.width = Math.round((done / total) * 100) + "%";
      var label = $("[data-progress-label]");
      if (label) label.textContent = "学习进度：已学 " + done + " / " + total + " 章";
    }

    /* 「继续学习」入口 */
    var cont = $("[data-continue]");
    if (cont) {
      var last = store.get("last", null);
      var target = null;
      ALL_CHAPTERS.forEach(function (ch) {
        if (ch.slug === last && ch.published) target = ch;
      });
      if (target) {
        cont.href = chapterUrl(target);
        cont.textContent = "继续学习：" + target.num + " " + target.title;
      } else {
        var first = ALL_CHAPTERS.filter(function (ch) { return ch.published; })[0];
        if (!first) return;
        cont.href = chapterUrl(first);
        cont.textContent = "开始学习：" + first.num + " " + first.title;
      }
      cont.hidden = false;
    }
  }

  /* ---------- 13. 资源页入口卡片（空容器 data-resource-cards，由 RESOURCES 生成） ----------
   *   <div data-resource-cards></div>          → 四页全列
   *   <div data-resource-cards="others"></div> → 排除当前页（用于四页之间互链）
   */
  function initResourceLinks() {
    $all("[data-resource-cards]").forEach(function (host) {
      var mode = (host.getAttribute("data-resource-cards") || "").trim();
      var wrap = el("div", "link-cards");
      RESOURCES.forEach(function (r) {
        if (mode === "others" && r.slug === CURRENT_PAGE) return;
        var a = el("a", "link-card");
        a.href = resourceUrl(r);
        a.appendChild(el("span", "link-card-mark", r.mark));
        var body = el("span", "link-card-body");
        body.appendChild(el("span", "link-card-title", r.title));
        body.appendChild(el("span", "link-card-desc", r.desc));
        a.appendChild(body);
        wrap.appendChild(a);
      });
      host.appendChild(wrap);
    });
  }

  /* ---------- 14. 术语表：锚点注入 + 实时检索（glossary.html） ---------- */
  function initGlossary() {
    var root = $("[data-glossary]");
    if (!root) return;

    var items = $all(".glossary-item", root);
    var groups = $all(".glossary-group", root);

    /* 每条词条补一个可直链的锚点符号（作者不手写） */
    items.forEach(function (item) {
      if (!item.id) return;
      var term = $(".g-term", item);
      if (!term || $(".g-anchor", term)) return;
      var a = el("a", "g-anchor", "#");
      a.href = "#" + item.id;
      a.title = "本词条的直接链接";
      a.setAttribute("aria-label", "本词条的直接链接");
      term.appendChild(a);
    });

    /* 检索用文本预计算：中文名 + 英文名 + 释义 + 出处 + data-alias 别名 */
    var haystacks = items.map(function (item) {
      return (item.textContent + " " + (item.getAttribute("data-alias") || ""))
        .replace(/\s+/g, " ").toLowerCase();
    });

    var countEl = $("[data-glossary-count]");
    var emptyEl = $("[data-glossary-empty]");
    var input = $("[data-glossary-search]");
    var total = items.length;

    function render(q) {
      var key = (q || "").trim().toLowerCase();
      var matched = 0;
      items.forEach(function (item, i) {
        var hit = !key || haystacks[i].indexOf(key) !== -1;
        item.hidden = !hit;
        if (hit) matched++;
      });
      groups.forEach(function (g) {
        var any = $all(".glossary-item", g).some(function (it) { return !it.hidden; });
        g.hidden = !any;
        /* 右侧 TOC 同步隐藏空分组，避免点进去什么都没有 */
        var h = $("h2", g);
        if (h && h.id) {
          var tocLink = $('[data-page-toc] a[href="#' + h.id + '"]');
          if (tocLink && tocLink.parentNode) tocLink.parentNode.hidden = !any;
        }
      });
      if (countEl) {
        countEl.textContent = key
          ? "匹配 " + matched + " / 共 " + total + " 条"
          : "共 " + total + " 条";
      }
      /* 空状态只在「搜了但没搜到」时出现；词表本身为空不算空状态 */
      if (emptyEl) emptyEl.hidden = !(key && matched === 0);
    }

    render("");
    if (input) {
      input.addEventListener("input", function () { render(input.value); });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { input.value = ""; render(""); }
      });
    }
  }

  /* ---------- 15. FAQ：问题锚点注入（faq.html） ---------- */
  function initFaq() {
    $all("details.faq-item").forEach(function (item) {
      if (!item.id) return;
      var summary = $("summary", item);
      if (!summary || $(".faq-anchor", summary)) return;
      var a = el("a", "faq-anchor", "#");
      a.href = "#" + item.id;
      a.title = "本条的直接链接";
      a.setAttribute("aria-label", "本条的直接链接");
      a.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        item.open = true;
        location.hash = "#" + item.id;
      });
      summary.appendChild(a);
    });
  }

  /* ---------- 16. 带 hash 直链时自动展开目标所在的 <details> ----------
   * 通用增强：对练习折叠、通用折叠、FAQ 一律生效；无匹配时静默跳过。 */
  function initHashDetails() {
    function openFromHash() {
      var raw = (location.hash || "").slice(1);
      if (!raw) return;
      var id;
      try { id = decodeURIComponent(raw); } catch (e) { id = raw; }
      var node = document.getElementById(id);
      if (!node) return;
      var d = node.tagName === "DETAILS" ? node : (node.closest ? node.closest("details") : null);
      var opened = false;
      while (d) {
        if (!d.open) { d.open = true; opened = true; }
        d = d.parentElement && d.parentElement.closest ? d.parentElement.closest("details") : null;
      }
      /* 只有真的展开了折叠块（页面高度因此变化）才补一次定位；
         其余情况完全不介入浏览器默认的锚点跳转行为，已发布章节的表现零变化 */
      if (opened) setTimeout(function () { node.scrollIntoView({ block: "start" }); }, 0);
    }
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
  }

  /* 主题需在首帧前尽早应用，避免闪烁（脚本置于 body 末尾即可） */
  (function applyThemeEarly() {
    var saved = store.get("theme", null);
    if (saved === "light" || saved === "dark") {
      document.documentElement.setAttribute("data-theme", saved);
    }
  })();

  /* ---------- 启动 ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initSidebar();
    initPageToc();
    initCodeBlocks();
    initQuiz();
    initChecklist();
    initChapterNav();
    initVisited();
    initHome();
    initResourceLinks();
    initGlossary();
    initFaq();
    initHashDetails();
  });
})();
