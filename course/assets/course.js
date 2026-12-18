// OpenCode SDK로 배우는 Agent Engineering — 공용 스크립트 (외부 의존성 없음)
(() => {
  const MODULES = [
    { file: "index.html", num: "00", title: "커리큘럼 개요" },
    { file: "01-agent-engineering.html", num: "01", title: "Agent Engineering이란 무엇인가" },
    { file: "02-agent-patterns.html", num: "02", title: "Agent 패턴" },
    { file: "03-orchestration-patterns.html", num: "03", title: "Agent Orchestration 패턴" },
    { file: "04-agent-architecture.html", num: "04", title: "에이전트 아키텍처" },
    { file: "05-opencode-architecture.html", num: "05", title: "OpenCode 아키텍처" },
    { file: "06-opencode-sdk.html", num: "06", title: "OpenCode SDK 아키텍처" },
    { file: "07-capstone.html", num: "07", title: "패턴 구현 실습과 캡스톤" },
  ]
  const STORE = "oc-agent-course"
  const current = (location.pathname.split("/").pop() || "index.html").toLowerCase()
  const index = Math.max(0, MODULES.findIndex((m) => m.file === current))

  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(STORE) || "{}")
    } catch {
      return {}
    }
  }
  const save = (state) => {
    try {
      localStorage.setItem(STORE, JSON.stringify(state))
    } catch {
      /* 저장소를 쓸 수 없으면 진행 상태만 유지되지 않는다 */
    }
  }
  const state = load()
  state.done ??= {}
  state.checks ??= {}

  // ----- 테마 -----
  const applyTheme = (theme) => document.documentElement.setAttribute("data-theme", theme)
  applyTheme(state.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"))

  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs)) {
      if (key === "class") node.className = value
      else if (key === "text") node.textContent = value
      else node.setAttribute(key, value)
    }
    for (const child of children) node.append(child)
    return node
  }

  // ----- 상단 바 -----
  const topbar = el("header", { class: "topbar" })
  const menuBtn = el("button", { class: "icon-btn", id: "menu-btn", type: "button", text: "목차" })
  menuBtn.addEventListener("click", () => document.body.classList.toggle("nav-open"))
  const brand = el("a", { class: "brand", href: "index.html" })
  brand.append("Agent Engineering ", el("span", { text: "with OpenCode SDK" }))
  const crumb = el("span", { class: "crumb", text: `${MODULES[index].num} · ${MODULES[index].title}` })
  const themeBtn = el("button", { class: "icon-btn", type: "button", text: "테마 전환" })
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"
    applyTheme(next)
    state.theme = next
    save(state)
  })
  topbar.append(menuBtn, brand, crumb, el("span", { class: "spacer" }), themeBtn)
  document.body.prepend(el("div", { class: "read-progress", id: "read-progress" }))
  document.body.prepend(topbar)

  // ----- 사이드바 -----
  const sidebar = document.querySelector(".sidebar")
  const renderSidebar = () => {
    if (!sidebar) return
    sidebar.textContent = ""
    const list = el("ol")
    MODULES.forEach((m, i) => {
      const link = el("a", { href: m.file, class: i === index ? "current" : "" })
      link.append(el("span", { class: "num", text: m.num }), el("span", { text: m.title }))
      if (state.done[m.file]) link.append(el("span", { class: "done-mark", text: "✓", title: "학습 완료" }))
      list.append(el("li", {}, [link]))
    })
    const total = MODULES.length - 1
    const finished = MODULES.slice(1).filter((m) => state.done[m.file]).length
    sidebar.append(el("h4", { text: "과정 목차" }), list, el("p", { class: "meta", text: `진행률 ${finished} / ${total} 모듈` }))
  }
  renderSidebar()

  // ----- 인덱스 진행률 -----
  const renderProgress = () => {
    const box = document.querySelector("[data-course-progress]")
    if (!box) return
    const total = MODULES.length - 1
    const finished = MODULES.slice(1).filter((m) => state.done[m.file]).length
    box.querySelector("i").style.width = `${Math.round((finished / total) * 100)}%`
    box.querySelector("span").textContent = `${finished} / ${total} 모듈 완료`
    document.querySelectorAll("a.module[href]").forEach((a) => {
      const side = a.querySelector(".side b")
      if (side && state.done[a.getAttribute("href")]) side.textContent = "✓ 완료"
    })
  }
  renderProgress()

  // ----- 본문 목차(TOC) + 스크롤 스파이 -----
  const toc = document.querySelector(".toc")
  const headings = [...document.querySelectorAll(".content h2, .content h3")].filter((h) => !h.closest(".lab, .quiz, details, .card, .module"))
  if (toc && headings.length) {
    const list = el("ul")
    headings.forEach((h, i) => {
      if (!h.id) h.id = `sec-${i + 1}`
      list.append(el("li", { class: h.tagName.toLowerCase() }, [el("a", { href: `#${h.id}`, text: h.textContent })]))
    })
    toc.append(el("h4", { text: "이 페이지" }), list)
    const links = [...list.querySelectorAll("a")]
    const spy = () => {
      let active = 0
      headings.forEach((h, i) => {
        if (h.getBoundingClientRect().top < 120) active = i
      })
      links.forEach((a, i) => a.classList.toggle("active", i === active))
      const doc = document.documentElement
      const ratio = doc.scrollTop / Math.max(1, doc.scrollHeight - doc.clientHeight)
      document.getElementById("read-progress").style.width = `${Math.min(100, ratio * 100)}%`
    }
    addEventListener("scroll", spy, { passive: true })
    spy()
  }

  // ----- 코드 블록: 하이라이트 + 복사 -----
  const KEYWORDS = new Set(
    "import export from const let var function async await return if else for of in while new type interface extends implements class throw try catch finally typeof as satisfies default break continue switch case void null undefined true false readonly using".split(" "),
  )
  const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const highlight = (source, lang) => {
    if (lang === "text") return escapeHtml(source)
    const hashComments = lang === "bash" || lang === "yaml" || lang === "md"
    const pattern = hashComments
      ? /(#[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$-]*)/g
      : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$]*)/g
    let out = ""
    let last = 0
    for (const match of source.matchAll(pattern)) {
      out += escapeHtml(source.slice(last, match.index))
      const [token, comment, string, number, word] = match
      if (comment) out += `<span class="tok-c">${escapeHtml(token)}</span>`
      else if (string) {
        const isKey = /^\s*:/.test(source.slice(match.index + token.length, match.index + token.length + 3)) && (lang === "json" || lang === "jsonc")
        out += `<span class="${isKey ? "tok-p" : "tok-s"}">${escapeHtml(token)}</span>`
      } else if (number) out += `<span class="tok-n">${escapeHtml(token)}</span>`
      else if (word && KEYWORDS.has(token) && !hashComments && lang !== "json" && lang !== "jsonc") out += `<span class="tok-k">${escapeHtml(token)}</span>`
      else out += escapeHtml(token)
      last = match.index + token.length
    }
    return out + escapeHtml(source.slice(last))
  }

  document.querySelectorAll("pre > code").forEach((code) => {
    const pre = code.parentElement
    const lang = (code.className.match(/language-(\w+)/) || [])[1] || "text"
    const source = code.textContent.replace(/^\n/, "").replace(/\s+$/, "")
    code.innerHTML = highlight(source, lang)
    const wrap = el("div", { class: "code" })
    const bar = el("div", { class: "bar" })
    bar.append(el("span", { class: "file", text: code.dataset.file || lang }))
    if (code.dataset.verified !== undefined) bar.append(el("span", { class: "ok", text: "✓ 실행 검증됨", title: "SDK 2.6.3 · Node 24 환경에서 실행해 확인한 코드" }))
    const copy = el("button", { class: "copy", type: "button", text: "복사" })
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(source + "\n")
        copy.textContent = "복사됨"
      } catch {
        copy.textContent = "복사 실패"
      }
      setTimeout(() => (copy.textContent = "복사"), 1400)
    })
    bar.append(copy)
    pre.replaceWith(wrap)
    wrap.append(bar, pre)
  })

  // ----- 체크리스트 / 모듈 완료 -----
  document.querySelectorAll(".checklist input[type=checkbox]").forEach((box, i) => {
    const key = `${current}#${box.id || i}`
    box.checked = Boolean(state.checks[key])
    box.addEventListener("change", () => {
      state.checks[key] = box.checked
      save(state)
    })
  })
  const doneBox = document.querySelector("[data-module-done]")
  if (doneBox) {
    doneBox.checked = Boolean(state.done[current])
    doneBox.addEventListener("change", () => {
      state.done[current] = doneBox.checked
      save(state)
      renderSidebar()
    })
  }

  // ----- 이전/다음 -----
  const pager = document.querySelector(".pager")
  if (pager) {
    const prev = MODULES[index - 1]
    const next = MODULES[index + 1]
    const link = (m, cls, label) => {
      if (!m) return el("span")
      const a = el("a", { href: m.file, class: cls })
      a.append(el("small", { text: label }), el("b", { text: `${m.num} · ${m.title}` }))
      return a
    }
    pager.append(link(prev, "prev", "← 이전"), link(next, "next", "다음 →"))
  }
})()
