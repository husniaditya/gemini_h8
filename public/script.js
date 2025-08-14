const form = document.getElementById('chat-form');
const input = document.getElementById('user-input');
const chatBox = document.getElementById('chat-box');
const fileInput = document.getElementById('file-input');
const plusBtn = document.getElementById('plus-btn');
const fileRemark = document.getElementById('file-remark');
const filePreview = document.getElementById('file-preview');
let conversation = [];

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

  appendMessage('bot', 'Gemini is thinking...');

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
    // Remove the 'thinking...' message
    const botMsgs = chatBox.querySelectorAll('.message.bot');
    if (botMsgs.length) botMsgs[botMsgs.length-1].remove();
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
    appendMessage('bot', 'Error: ' + err.message);
  }
});

function appendMessage(sender, text) {
  const msg = document.createElement('div');
  msg.classList.add('message', sender);
  if (sender === 'bot') {
    // Preserve paragraph breaks and spacing for Gemini responses
    msg.innerHTML = text.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
  } else {
    msg.textContent = text;
  }
  chatBox.appendChild(msg);
  chatBox.scrollTop = chatBox.scrollHeight;
}
