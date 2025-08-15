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
      data = await res.json();
    } else {
      res = await fetch('/generate-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: userMessage, context })
      });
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
  chatBox.appendChild(msg);
  chatBox.scrollTop = chatBox.scrollHeight;
  if (sender === 'bot' && !isThinking) {
    typingInProgress = true;
    stopTyping = false;
    sendBtn.textContent = 'Stop';
    sendBtn.disabled = false;
    typeMessage(msg, text, () => {
      typingInProgress = false;
      sendBtn.textContent = 'Send';
      sendBtn.disabled = false;
    });
  } else if (sender === 'bot' && isThinking) {
    msg.textContent = text;
  } else {
    msg.textContent = text;
  }
}

function showInterruptedMessage() {
  // Remove 'Gemini is thinking...' if present
  const botMsgs = chatBox.querySelectorAll('.message.bot');
  if (botMsgs.length) {
    const lastMsg = botMsgs[botMsgs.length-1];
    if (lastMsg.textContent === 'Gemini is thinking...') {
      lastMsg.remove();
    }
  }
  // Prevent duplicate interrupted messages
  const lastMsg = chatBox.lastElementChild;
  if (lastMsg && lastMsg.classList.contains('bot') && lastMsg.textContent === 'Response has been interrupted.') return;
  const stoppedMsg = document.createElement('div');
  stoppedMsg.classList.add('message', 'bot');
  stoppedMsg.textContent = 'Response has been interrupted.';
  chatBox.appendChild(stoppedMsg);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function typeMessage(container, text, onDone) {
  // Preserve paragraph breaks and spacing
  const html = text.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
  const words = html.split(/(\s+)/); // Split by whitespace, keep spaces
  let i = 0;
  container.innerHTML = '';
  function typeNext() {
    if (stopTyping) {
      // Stop typing, leave message as is
      typingInProgress = false;
      sendBtn.textContent = 'Send';
      sendBtn.disabled = false;
      stopTyping = false;
      typingTimeout = null;
      showInterruptedMessage();
      if (typeof onDone === 'function') onDone();
      return;
    }
    if (i < words.length) {
      container.innerHTML += words[i];
      i++;
      chatBox.scrollTop = chatBox.scrollHeight;
      typingTimeout = setTimeout(typeNext, words[i-1].trim() === '' ? 0 : 60);
    } else if (typeof onDone === 'function') {
      typingTimeout = null;
      onDone();
    }
  }
  typeNext();
}
