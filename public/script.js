(() => {
  "use strict";

  const STORAGE_SESSIONS_KEY = "neuralfolio_sessions_v1";
  const STORAGE_ACTIVE_KEY = "neuralfolio_active_session_v1";
  const STORAGE_THEME_KEY = "neuralfolio_theme_v1";
  const MAX_STORED_SESSIONS = 25;

  
  // DOM Elements
  const appShell = document.querySelector(".app-shell");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const openSidebarBtn = document.getElementById("open-sidebar-btn");
  const closeSidebarBtn = document.getElementById("close-sidebar-btn");

  const newChatBtn = document.getElementById("new-chat-btn");
  const clearAllSessionsBtn = document.getElementById("clear-all-sessions-btn");
  const sessionListEl = document.getElementById("session-list");
  const sessionBadgeEl = document.getElementById("session-badge");
  const messageCountEl = document.getElementById("message-count");

  const chatTitleEl = document.getElementById("chat-title");
  const statusPillEl = document.getElementById("status-pill");
  const statusTextEl = document.getElementById("status-text");
  const exportBtn = document.getElementById("export-btn");
  const clearChatBtn = document.getElementById("clear-chat-btn");
  const themeToggleBtn = document.getElementById("theme-toggle-btn");

  const chatViewport = document.getElementById("chat-viewport");
  const welcomeScreen = document.getElementById("welcome-screen");
  const starterPromptsEl = document.getElementById("starter-prompts");
  const chatMessagesEl = document.getElementById("chat-messages");
  const scrollBottomBtn = document.getElementById("scroll-bottom-btn");

  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const sendBtn = document.getElementById("send-btn");
  const charCountEl = document.getElementById("char-count");
  const latencyReadoutEl = document.getElementById("latency-readout");
  const toastEl = document.getElementById("toast");

  // App State
  let sessions = [];
  let activeSessionId = null;
  let isSending = false;
  let toastTimer = null;

  // =========================================================================
  // Utilities
  // =========================================================================

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "sess-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function safeStorageGet(key, fallback = null) {
    try {
      const value = localStorage.getItem(key);
      return value !== null ? value : fallback;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }

  function formatTime(isoString) {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("visible");
    }, 2400);
  }

  function escapeHtml(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatInlineMarkdown(text) {
    let out = text;
    // Inline code
    out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
    // Bold
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // Italic
    out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    return out;
  }

  /**
   * Converts plain/markdown bot output into safe HTML after escaping raw HTML.
   */
  function renderMarkdownSafe(rawText) {
    const normalized = String(rawText || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];

    // Extract fenced code blocks before escaping and inline formatting
    const withPlaceholders = normalized.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
      const index = codeBlocks.length;
      codeBlocks.push(`<pre><code>${escapeHtml(code.trimEnd())}</code></pre>`);
      return `\n@@CODEBLOCK_${index}@@\n`;
    });

    const lines = withPlaceholders.split("\n");
    const htmlParts = [];
    let listType = null; // "ul" | "ol" | null
    let paragraphBuffer = [];

    function flushParagraph() {
      if (paragraphBuffer.length > 0) {
        const joined = paragraphBuffer.map((l) => formatInlineMarkdown(escapeHtml(l))).join("<br>");
        htmlParts.push(`<p>${joined}</p>`);
        paragraphBuffer = [];
      }
    }

    function closeList() {
      if (listType) {
        htmlParts.push(`</${listType}>`);
        listType = null;
      }
    }

    for (const line of lines) {
      const trimmed = line.trim();

      if (!trimmed) {
        flushParagraph();
        closeList();
        continue;
      }

      const codeMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
      if (codeMatch) {
        flushParagraph();
        closeList();
        htmlParts.push(codeBlocks[Number(codeMatch[1])]);
        continue;
      }

      // Headings
      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        flushParagraph();
        closeList();
        const level = headingMatch[1].length;
        htmlParts.push(`<h${level}>${formatInlineMarkdown(escapeHtml(headingMatch[2]))}</h${level}>`);
        continue;
      }

      // Blockquote
      const quoteMatch = trimmed.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        flushParagraph();
        closeList();
        htmlParts.push(`<blockquote>${formatInlineMarkdown(escapeHtml(quoteMatch[1]))}</blockquote>`);
        continue;
      }

      // Unordered list item (-, *, •)
      const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
      if (ulMatch) {
        flushParagraph();
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          htmlParts.push("<ul>");
        }
        htmlParts.push(`<li>${formatInlineMarkdown(escapeHtml(ulMatch[1]))}</li>`);
        continue;
      }

      // Ordered list item (1., 2., ...)
      const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
      if (olMatch) {
        flushParagraph();
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          htmlParts.push("<ol>");
        }
        htmlParts.push(`<li>${formatInlineMarkdown(escapeHtml(olMatch[1]))}</li>`);
        continue;
      }

      closeList();
      paragraphBuffer.push(trimmed);
    }

    flushParagraph();
    closeList();

    return htmlParts.join("");
  }

  // =========================================================================
  // Session Management
  // =========================================================================

  function createSessionObject() {
    return {
      id: generateId(),
      title: "New Research Session",
      createdAt: new Date().toISOString(),
      messages: []
    };
  }

  function loadSessions() {
    const raw = safeStorageGet(STORAGE_SESSIONS_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          sessions = parsed;
        }
      } catch {
        sessions = [];
      }
    }

    if (sessions.length === 0) {
      sessions = [createSessionObject()];
    }

    const savedActive = safeStorageGet(STORAGE_ACTIVE_KEY);
    const found = sessions.find((s) => s.id === savedActive);
    activeSessionId = found ? found.id : sessions[0].id;
    persistSessions();
  }

  function persistSessions() {
    const trimmed = sessions.slice(0, MAX_STORED_SESSIONS);
    sessions = trimmed;
    safeStorageSet(STORAGE_SESSIONS_KEY, JSON.stringify(sessions));
    if (activeSessionId) {
      safeStorageSet(STORAGE_ACTIVE_KEY, activeSessionId);
    }
  }

  function getActiveSession() {
    let session = sessions.find((s) => s.id === activeSessionId);
    if (!session) {
      session = createSessionObject();
      sessions.unshift(session);
      activeSessionId = session.id;
      persistSessions();
    }
    return session;
  }

  function startNewSession() {
    if (isSending) return;
    const current = getActiveSession();
    // Reuse current session if it is already empty
    if (current.messages.length === 0) {
      closeMobileSidebar();
      chatInput.focus();
      return;
    }
    const fresh = createSessionObject();
    sessions.unshift(fresh);
    activeSessionId = fresh.id;
    persistSessions();
    renderAll();
    closeMobileSidebar();
    chatInput.focus();
  }

  function switchSession(id) {
    if (isSending || id === activeSessionId) {
      closeMobileSidebar();
      return;
    }
    activeSessionId = id;
    persistSessions();
    renderAll();
    closeMobileSidebar();
  }

  function deleteSession(id) {
    if (isSending) return;
    sessions = sessions.filter((s) => s.id !== id);
    if (sessions.length === 0) {
      sessions = [createSessionObject()];
    }
    if (!sessions.some((s) => s.id === activeSessionId)) {
      activeSessionId = sessions[0].id;
    }
    persistSessions();
    renderAll();
  }

  function clearCurrentChat() {
    if (isSending) return;
    const active = getActiveSession();
    if (active.messages.length === 0) return;

    // Assign a fresh backend session_id so server-side history resets too
    active.id = generateId();
    active.title = "New Research Session";
    active.messages = [];
    activeSessionId = active.id;
    latencyReadoutEl.textContent = "";
    persistSessions();
    renderAll();
    showToast("Conversation reset");
    chatInput.focus();
  }

  function clearAllSessions() {
    if (isSending) return;
    sessions = [createSessionObject()];
    activeSessionId = sessions[0].id;
    latencyReadoutEl.textContent = "";
    persistSessions();
    renderAll();
    showToast("Session history cleared");
  }

  // =========================================================================
  // Rendering
  // =========================================================================

  function renderSidebar() {
    const active = getActiveSession();
    sessionListEl.innerHTML = "";

    const nonEmptyCount = sessions.filter((s) => s.messages.length > 0).length;
    if (nonEmptyCount === 0 && sessions.length === 1 && active.messages.length === 0) {
      const emptyNote = document.createElement("div");
      emptyNote.className = "session-empty";
      emptyNote.textContent = "Your conversations will appear here.";
      sessionListEl.appendChild(emptyNote);
    } else {
      for (const session of sessions) {
        const item = document.createElement("div");
        item.className = "session-item" + (session.id === activeSessionId ? " active" : "");
        item.setAttribute("role", "button");
        item.setAttribute("tabindex", "0");

        const info = document.createElement("div");
        info.className = "session-item-info";

        const title = document.createElement("span");
        title.className = "session-item-title";
        title.textContent = session.title;

        const meta = document.createElement("span");
        meta.className = "session-item-meta";
        const count = session.messages.length;
        meta.textContent = count === 0 ? "Empty session" : `${count} message${count === 1 ? "" : "s"}`;

        info.appendChild(title);
        info.appendChild(meta);
        item.appendChild(info);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "session-delete-btn";
        delBtn.title = "Delete session";
        delBtn.setAttribute("aria-label", `Delete ${session.title}`);
        delBtn.innerHTML =
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

        delBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          deleteSession(session.id);
        });

        item.addEventListener("click", () => switchSession(session.id));
        item.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            switchSession(session.id);
          }
        });

        item.appendChild(delBtn);
        sessionListEl.appendChild(item);
      }
    }

    sessionBadgeEl.textContent = active.id.slice(0, 8);
    messageCountEl.textContent = String(active.messages.length);
    chatTitleEl.textContent = active.title;
  }

  function createCopyButton(rawText) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "msg-action-btn";
    btn.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span>Copy</span>';

    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(rawText);
        btn.classList.add("copied");
        btn.querySelector("span").textContent = "Copied";
        setTimeout(() => {
          btn.classList.remove("copied");
          btn.querySelector("span").textContent = "Copy";
        }, 1800);
      } catch {
        showToast("Unable to copy to clipboard");
      }
    });
    return btn;
  }

  function buildMessageNode(msg) {
    const row = document.createElement("div");
    row.className = `message-row ${msg.role}` + (msg.isError ? " is-error" : "");

    const card = document.createElement("div");
    card.className = "message-card";

    if (msg.role === "bot") {
      const header = document.createElement("div");
      header.className = "message-header";

      const author = document.createElement("div");
      author.className = "message-author";

      const badge = document.createElement("span");
      badge.className = "author-badge";
      badge.textContent = "AI";

      const name = document.createElement("span");
      name.className = "author-name";
      name.textContent = "PDF Assistant";

      const time = document.createElement("span");
      time.className = "message-time";
      time.textContent = formatTime(msg.timestamp);

      author.appendChild(badge);
      author.appendChild(name);
      author.appendChild(time);

      const actions = document.createElement("div");
      actions.className = "message-actions";

      if (msg.isError && msg.retryPrompt) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "msg-action-btn";
        retryBtn.textContent = "Retry";
        retryBtn.addEventListener("click", () => {
          if (!isSending) sendMessage(msg.retryPrompt);
        });
        actions.appendChild(retryBtn);
      } else {
        actions.appendChild(createCopyButton(msg.text));
      }

      header.appendChild(author);
      header.appendChild(actions);
      card.appendChild(header);
    }

    const body = document.createElement("div");
    body.className = "message-body";
    if (msg.role === "user") {
      body.textContent = msg.text;
    } else {
      body.innerHTML = renderMarkdownSafe(msg.text);
    }
    card.appendChild(body);
    row.appendChild(card);

    if (msg.role === "user") {
      const footer = document.createElement("div");
      footer.className = "user-meta-footer";
      footer.textContent = formatTime(msg.timestamp);
      row.appendChild(footer);
    }

    return row;
  }

  function buildThinkingNode() {
    const row = document.createElement("div");
    row.className = "message-row bot";
    row.id = "thinking-row";

    const card = document.createElement("div");
    card.className = "message-card";

    const header = document.createElement("div");
    header.className = "message-header";

    const author = document.createElement("div");
    author.className = "message-author";

    const badge = document.createElement("span");
    badge.className = "author-badge";
    badge.textContent = "AI";

    const name = document.createElement("span");
    name.className = "author-name";
    name.textContent = "PDF Assistant";

    author.appendChild(badge);
    author.appendChild(name);
    header.appendChild(author);
    card.appendChild(header);

    const indicator = document.createElement("div");
    indicator.className = "thinking-indicator";
    indicator.innerHTML =
      '<span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span><span>Searching document context...</span>';
    card.appendChild(indicator);

    row.appendChild(card);
    return row;
  }

  function renderMessages() {
    const active = getActiveSession();
    chatMessagesEl.innerHTML = "";

    if (active.messages.length === 0) {
      welcomeScreen.classList.remove("hidden");
    } else {
      welcomeScreen.classList.add("hidden");
      for (const msg of active.messages) {
        chatMessagesEl.appendChild(buildMessageNode(msg));
      }
    }
    scrollToBottom(false);
  }

  function renderAll() {
    renderSidebar();
    renderMessages();
    updateSendButtonState();
  }

  // =========================================================================
  // Chat API Interaction
  // =========================================================================

  function setBusyState(busy) {
    isSending = busy;
    statusPillEl.classList.toggle("busy", busy);
    statusTextEl.textContent = busy ? "Thinking..." : "Ready";
    updateSendButtonState();
  }

  async function sendMessage(rawPrompt) {
    const text = (rawPrompt !== undefined ? rawPrompt : chatInput.value).trim();
    if (!text || isSending) return;

    const session = getActiveSession();

    // Update session title from first user message
    if (session.messages.length === 0) {
      session.title = text.length > 44 ? text.slice(0, 44).trim() + "..." : text;
    }

    const userMsg = {
      role: "user",
      text,
      timestamp: new Date().toISOString()
    };
    session.messages.push(userMsg);
    persistSessions();

    if (rawPrompt === undefined) {
      chatInput.value = "";
      resizeComposer();
      updateCharCount();
    }

    welcomeScreen.classList.add("hidden");
    chatMessagesEl.appendChild(buildMessageNode(userMsg));
    const thinkingNode = buildThinkingNode();
    chatMessagesEl.appendChild(thinkingNode);
    renderSidebar();
    scrollToBottom(true);

    setBusyState(true);
    const startTime = performance.now();

    try {
      const response = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          session_id: session.id
        })
      });

      if (!response.ok) {
        throw new Error(`Server responded with status ${response.status}`);
      }

      const data = await response.json();
      if (!data || typeof data.answer !== "string") {
        throw new Error("Invalid response format from /chat");
      }

      const elapsedSec = ((performance.now() - startTime) / 1000).toFixed(2);
      latencyReadoutEl.textContent = `Last reply: ${elapsedSec}s`;

      const botMsg = {
        role: "bot",
        text: data.answer,
        timestamp: new Date().toISOString(),
        isError: false
      };
      session.messages.push(botMsg);
      persistSessions();

      thinkingNode.replaceWith(buildMessageNode(botMsg));
    } catch (err) {
      const errorMsg = {
        role: "bot",
        text: `Unable to reach the assistant (${err.message}). Make sure the backend server is running and try again.`,
        timestamp: new Date().toISOString(),
        isError: true,
        retryPrompt: text
      };
      session.messages.push(errorMsg);
      persistSessions();
      thinkingNode.replaceWith(buildMessageNode(errorMsg));
    } finally {
      setBusyState(false);
      renderSidebar();
      scrollToBottom(true);
      chatInput.focus();
    }
  }

  // =========================================================================
  // Composer, Scroll, Export & Theme Controls
  // =========================================================================

  function resizeComposer() {
    chatInput.style.height = "auto";
    const nextHeight = Math.min(chatInput.scrollHeight, 170);
    chatInput.style.height = nextHeight + "px";
  }

  function updateCharCount() {
    const len = chatInput.value.length;
    charCountEl.textContent = `${len} / 4000`;
  }

  function updateSendButtonState() {
    const hasText = chatInput.value.trim().length > 0;
    sendBtn.disabled = isSending || !hasText;
  }

  function scrollToBottom(smooth = true) {
    chatViewport.scrollTo({
      top: chatViewport.scrollHeight,
      behavior: smooth ? "smooth" : "auto"
    });
  }

  function updateScrollBottomVisibility() {
    const distanceFromBottom =
      chatViewport.scrollHeight - chatViewport.scrollTop - chatViewport.clientHeight;
    if (distanceFromBottom > 140) {
      scrollBottomBtn.classList.remove("hidden");
    } else {
      scrollBottomBtn.classList.add("hidden");
    }
  }

  function exportActiveConversation() {
    const active = getActiveSession();
    if (active.messages.length === 0) {
      showToast("Nothing to export yet");
      return;
    }

    const lines = [
      `# ${active.title}`,
      `Session ID: ${active.id}`,
      `Exported: ${new Date().toLocaleString()}`,
      ""
    ];

    for (const msg of active.messages) {
      const speaker = msg.role === "user" ? "You" : "PDF Assistant";
      lines.push(`## ${speaker} (${formatTime(msg.timestamp)})`);
      lines.push(msg.text);
      lines.push("");
    }

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pdf-chat-${active.id.slice(0, 8)}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("Exported conversation as Markdown");
  }

  function applyTheme(theme) {
    const resolved = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", resolved);
    safeStorageSet(STORAGE_THEME_KEY, resolved);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme");
    applyTheme(current === "light" ? "dark" : "light");
  }

  function closeMobileSidebar() {
    appShell.classList.remove("sidebar-open");
  }

  function toggleSidebar() {
    if (window.innerWidth <= 900) {
      appShell.classList.toggle("sidebar-open");
    } else {
      appShell.classList.toggle("sidebar-collapsed");
    }
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================

  function bindEvents() {
    openSidebarBtn.addEventListener("click", toggleSidebar);
    closeSidebarBtn.addEventListener("click", closeMobileSidebar);
    sidebarBackdrop.addEventListener("click", closeMobileSidebar);

    newChatBtn.addEventListener("click", startNewSession);
    clearAllSessionsBtn.addEventListener("click", clearAllSessions);
    clearChatBtn.addEventListener("click", clearCurrentChat);
    exportBtn.addEventListener("click", exportActiveConversation);
    themeToggleBtn.addEventListener("click", toggleTheme);

    starterPromptsEl.addEventListener("click", (e) => {
      const card = e.target.closest(".prompt-card");
      if (!card || isSending) return;
      const prompt = card.getAttribute("data-prompt");
      if (prompt) sendMessage(prompt);
    });

    chatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      sendMessage();
    });

    chatInput.addEventListener("input", () => {
      resizeComposer();
      updateCharCount();
      updateSendButtonState();
    });

    chatInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!sendBtn.disabled) sendMessage();
      }
    });

    chatViewport.addEventListener("scroll", updateScrollBottomVisibility);
    scrollBottomBtn.addEventListener("click", () => scrollToBottom(true));
  }

  // =========================================================================
  // Init
  // =========================================================================

  function init() {
    const savedTheme = safeStorageGet(STORAGE_THEME_KEY, "dark");
    applyTheme(savedTheme);
    loadSessions();
    bindEvents();
    renderAll();
    updateCharCount();
    chatInput.focus();
  }

  init();
})();
