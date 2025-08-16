const form = document.getElementById('chat-form');
const input = document.getElementById('user-input');
const chatBox = document.getElementById('chat-box');
const fileInput = document.getElementById('file-input');
const plusBtn = document.getElementById('plus-btn');
const fileRemark = document.getElementById('file-remark');
const filePreview = document.getElementById('file-preview');
const sendBtn = form.querySelector('button[type="submit"]');
let conversation = [];
let typingInProgress = false;
let stopTyping = false;
let typingTimeout = null;
let requestAborted = false;

// Show a remark below the form when a file is selected, hide it when cleared.
fileInput.addEventListener('change', () => {
  filePreview.innerHTML = '';
  fileRemark.textContent = '';
  fileRemark.style.display = 'none';
  const file = fileInput.files[0];
  if (file) {
    fileRemark.textContent = `Selected file: ${file.name}`;
    fileRemark.style.display = '';
    // Preview image
    if (file.type.startsWith('image/')) {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(file);
      img.style.maxWidth = '120px';
      img.style.maxHeight = '120px';
      img.style.borderRadius = '8px';
      filePreview.appendChild(img);
    } else if (file.type.startsWith('audio/')) {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.src = URL.createObjectURL(file);
      filePreview.appendChild(audio);
    } else {
      // Document icon
      const icon = document.createElement('span');
      icon.textContent = '📄';
      icon.style.fontSize = '48px';
      filePreview.appendChild(icon);
    }
  }
});

// Plus button opens file picker
plusBtn.addEventListener('click', () => fileInput.click());

// Render text into an element, preserving newlines as <br> elements
function renderTextWithBreaks(el, text) {
  el.innerHTML = '';
  if (!text && text !== 0) return;
  const parts = String(text).split('\n');
  for (let i = 0; i < parts.length; i++) {
    el.appendChild(document.createTextNode(parts[i]));
    if (i < parts.length - 1) el.appendChild(document.createElement('br'));
  }
}

form.addEventListener('submit', async function (e) {
  e.preventDefault();

  if (typingInProgress) {
    // Stop typing effect
    stopTyping = true;
    requestAborted = true;
    if (typingTimeout) {
      clearTimeout(typingTimeout);
      typingTimeout = null;
    }
    typingInProgress = false;
    sendBtn.textContent = 'Send';
    sendBtn.disabled = false;
    // Show interrupted message immediately
    showInterruptedMessage();
    return;
  }

  requestAborted = false;

  const userMessage = input.value.trim();
  const file = fileInput.files[0];

  if (!userMessage && !file) return;

  // Store user message in conversation history
  if (userMessage) {
    conversation.push({ role: 'user', content: userMessage });
    appendMessage('user', userMessage);
  }
  if (file) {
    conversation.push({ role: 'user', content: `[File uploaded: ${file.name}]` });
    appendMessage('user', `[File uploaded: ${file.name}]`);
  }
  input.value = '';
  fileInput.value = '';
  fileRemark.textContent = '';
  fileRemark.style.display = 'none';
  filePreview.innerHTML = '';

  // Show "Gemini is thinking..." and change button to Stop
  typingInProgress = true;
  stopTyping = false;
  sendBtn.textContent = 'Stop';
  sendBtn.disabled = false;
  appendMessage('bot', 'Gemini is thinking...', true);

  try {
    let res, data;
    let context = conversation.slice(-6); // Last 6 messages for context
    if (file) {
      // Determine endpoint by file type
      const formData = new FormData();
      formData.append('prompt', userMessage || 'Describe this file');
      formData.append('context', JSON.stringify(context));
      let endpoint = '/generate-document';
      if (file.type.startsWith('image/')) endpoint = '/generate-image';
      else if (file.type.startsWith('audio/')) endpoint = '/generate-audio';
      formData.append(endpoint === '/generate-image' ? 'image' : endpoint === '/generate-audio' ? 'audio' : 'document', file);
      res = await fetch(endpoint, {
        method: 'POST',
        body: formData
      });
      if (!res.ok) {
        // try to extract error body
        let body = null;
        try { body = await res.json(); } catch (_) { try { body = await res.text(); } catch (_) { body = null; } }
        const rawMsg = (typeof body === 'string') ? body : parseErrorMessage(body) || JSON.stringify(body);
        removeThinkingIfPresent();
        if (requestAborted) return;
        showBotError(rawMsg);
        return;
      }
      data = await res.json();
    } else {
      res = await fetch('/generate-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: userMessage, context })
      });
      if (!res.ok) {
        let body = null;
        try { body = await res.json(); } catch (_) { try { body = await res.text(); } catch (_) { body = null; } }
        const rawMsg = (typeof body === 'string') ? body : parseErrorMessage(body) || JSON.stringify(body);
        removeThinkingIfPresent();
        if (requestAborted) return;
        showBotError(rawMsg);
        return;
      }
      data = await res.json();
    }
    // Remove the 'thinking...' message ONLY if it's still present
    const botMsgs = chatBox.querySelectorAll('.message.bot');
    if (botMsgs.length) {
      const lastMsg = botMsgs[botMsgs.length-1];
      if (lastMsg.textContent === 'Gemini is thinking...') {
        lastMsg.remove();
      }
    }
    if (requestAborted) return; // Do not show response if stopped
    if (data.text) {
      conversation.push({ role: 'bot', content: data.text });
      appendMessage('bot', data.text);
    } else {
      appendMessage('bot', data.error || 'No response from Gemini');
    }
  } catch (err) {
    // Remove the 'thinking...' message
    const botMsgs = chatBox.querySelectorAll('.message.bot');
    if (botMsgs.length) botMsgs[botMsgs.length-1].remove();
    if (requestAborted) return;
    appendMessage('bot', 'Error: ' + err.message);
  }
});

function appendMessage(sender, text, isThinking) {
  const msg = document.createElement('div');
  msg.classList.add('message', sender);
  if (sender === 'bot' && !isThinking) {
    chatBox.appendChild(msg);
    chatBox.scrollTop = chatBox.scrollHeight;
    typingInProgress = true;
    stopTyping = false;
    sendBtn.textContent = 'Stop';
    sendBtn.disabled = false;
    typeMessage(msg, text, () => {
      typingInProgress = false;
      sendBtn.textContent = 'Send';
      sendBtn.disabled = false;
    });
  } else {
    // thinking or user message: show immediately (preserve newlines)
    renderTextWithBreaks(msg, text);
    chatBox.appendChild(msg);
    chatBox.scrollTop = chatBox.scrollHeight;
  }
}

function showInterruptedMessage() {
  const msg = document.createElement('div');
  msg.classList.add('message', 'bot');
  renderTextWithBreaks(msg, 'Response has been interrupted.');
  chatBox.appendChild(msg);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function typeMessage(container, text, onDone) {
  // DOM-based tokenizer and renderer: create pieces (text or link) and insert
  // them using DOM nodes so we never inject raw HTML attributes.
  function createPieces(raw) {
    if (!raw) return [];
    let s = String(raw);
    // Remove any existing anchor tags but keep inner text
    s = s.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1');
    // Replace stray href="..." occurrences with the URL
    s = s.replace(/href=["']([^"']+)["']/gi, '$1');
    // Remove other common attribute fragments
    s = s.replace(/\b(target|rel)=["'][^"']*["']/gi, '');

    const links = [];
    // Extract markdown links first
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, (m, label, url) => {
      const idx = links.length;
      links.push({ label, url });
      return `\u0000LINK${idx}\u0000`;
    });

    const rawTokens = s.split(/(\s+|\u0000LINK\d+\u0000)/g).filter(Boolean);
    const pieces = [];
    const urlRegexLocal = /^(?:https?:\/\/|www\.)[\w\-@:%_\+.~#?&//=;:,]+$/i;
    for (const t of rawTokens) {
      const mdMatch = t.match(/^\u0000LINK(\d+)\u0000$/);
      if (mdMatch) {
        const id = Number(mdMatch[1]);
        const { label, url } = links[id];
        pieces.push({ type: 'link', text: label, href: url });
        continue;
      }
      if (/^\s+$/.test(t)) {
        pieces.push({ type: 'text', text: t });
        continue;
      }
      if (urlRegexLocal.test(t)) {
        let href = t;
        if (href.toLowerCase().startsWith('www.')) href = 'http://' + href;
        pieces.push({ type: 'link', text: t, href });
      } else {
        pieces.push({ type: 'text', text: t });
      }
    }
    return pieces;
  }

  const pieces = createPieces(text);
  container.innerHTML = '';
  let p = 0;

  function appendTextFragment(str) {
      // Preserve newline characters within a fragment
      if (String(str).includes('\n')) {
        const parts = String(str).split('\n');
        for (let i = 0; i < parts.length; i++) {
          container.appendChild(document.createTextNode(parts[i]));
          if (i < parts.length - 1) container.appendChild(document.createElement('br'));
        }
      } else {
        container.appendChild(document.createTextNode(str));
      }
  }

  function appendLink(href, label) {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = label;
    container.appendChild(a);
  }

  function typeNextPiece() {
    if (stopTyping) {
      typingInProgress = false;
      sendBtn.textContent = 'Send';
      sendBtn.disabled = false;
      stopTyping = false;
      typingTimeout = null;
      showInterruptedMessage();
      if (typeof onDone === 'function') onDone();
      return;
    }
    if (p >= pieces.length) {
      typingTimeout = null;
      if (typeof onDone === 'function') onDone();
      return;
    }

    const piece = pieces[p++];
    if (piece.type === 'link') {
      appendLink(piece.href, piece.text);
      chatBox.scrollTop = chatBox.scrollHeight;
      typingTimeout = setTimeout(typeNextPiece, 80);
      return;
    }

    const parts = piece.text.split(/(\s+)/g).filter(Boolean);
    let j = 0;
    function typeWord() {
      if (stopTyping) {
        typingInProgress = false;
        sendBtn.textContent = 'Send';
        sendBtn.disabled = false;
        stopTyping = false;
        typingTimeout = null;
        showInterruptedMessage();
        if (typeof onDone === 'function') onDone();
        return;
      }
      if (j < parts.length) {
        appendTextFragment(parts[j]);
        j++;
        chatBox.scrollTop = chatBox.scrollHeight;
        typingTimeout = setTimeout(typeWord, parts[j-1].trim() === '' ? 0 : 25);
      } else {
        typingTimeout = setTimeout(typeNextPiece, 0);
      }
    }
    typeWord();
  }

  typeNextPiece();
}

// Parse nested error bodies from the API into a friendly message
function parseErrorMessage(errBody) {
  if (!errBody) return null;
  if (typeof errBody === 'object') {
    if (errBody.error && typeof errBody.error === 'object') {
      return errBody.error.message || errBody.error.message?.toString() || null;
    }
    if (errBody.message) return errBody.message;
    if (errBody.error?.message) return errBody.error.message;
  }
  try { return JSON.stringify(errBody); } catch (_) { return String(errBody); }
}

// Helper: remove the 'thinking' message if still present and reset UI state
function removeThinkingIfPresent() {
  const botMsgs = chatBox.querySelectorAll('.message.bot');
  if (botMsgs.length) {
    const lastMsg = botMsgs[botMsgs.length-1];
    if (lastMsg.textContent === 'Gemini is thinking...') {
      lastMsg.remove();
    }
  }
  typingInProgress = false;
  stopTyping = false;
  if (typingTimeout) {
    clearTimeout(typingTimeout);
    typingTimeout = null;
  }
  sendBtn.textContent = 'Send';
  sendBtn.disabled = false;
}

// Helper: show an immediate bot error (no typing effect)
function showBotError(msg) {
  const friendly = formatFriendlyError(msg);
  const errMsg = document.createElement('div');
  errMsg.classList.add('message', 'bot');
  renderTextWithBreaks(errMsg, `Error: ${friendly}`);
  chatBox.appendChild(errMsg);
  chatBox.scrollTop = chatBox.scrollHeight;
}

// Convert raw API error text into a short, friendly message
function formatFriendlyError(raw) {
  if (!raw) return 'Unknown error';
  const low = String(raw).toLowerCase();
  if (low.includes('mime') && low.includes('application/octet-stream')) {
    return 'Upload failed: unsupported file type. Try JPG, PNG, MP3, or PDF.';
  }
  if (low.includes('bad request') || low.includes('400')) {
    return 'Bad request. Please check your input and try again.';
  }
  if (low.includes('quota') || low.includes('limit')) {
    return 'Request failed: quota or rate limit exceeded. Try again later.';
  }
  if (low.includes('server error') || low.includes('500')) {
    return 'Server error. Please try again later.';
  }
  if (String(raw).length > 200) return String(raw).slice(0, 200) + '...';
  return raw;
}
