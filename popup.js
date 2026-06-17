const MSG = {
  START_CAPTURE: 'START_CAPTURE',
  CAPTURE_PROGRESS: 'CAPTURE_PROGRESS',
  CAPTURE_SUCCESS: 'CAPTURE_SUCCESS',
  CAPTURE_ERROR: 'CAPTURE_ERROR',
  GET_STATUS: 'GET_STATUS'
};

const captureBtn = document.getElementById('captureBtn');
const statusText = document.getElementById('statusText');

function setStatus(text, type = '') {
  statusText.textContent = text;
  statusText.className = 'status' + (type ? ` ${type}` : '');
}

function setCapturing(isCapturing) {
  captureBtn.disabled = isCapturing;
}

async function loadLastStatus() {
  try {
    const data = await chrome.storage.session.get(['captureStatus', 'isCapturing']);
    if (data.captureStatus) {
      const { message, type } = data.captureStatus;
      setStatus(message, type);
    }
    setCapturing(!!data.isCapturing);
  } catch {
    setStatus('Ready');
  }
}

captureBtn.addEventListener('click', async () => {
  setCapturing(true);
  setStatus('Preparing page…', 'active');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      setStatus('No active tab found.', 'error');
      setCapturing(false);
      return;
    }

    window.close();

    chrome.runtime.sendMessage({
      type: MSG.START_CAPTURE,
      tabId: tab.id
    });
  } catch (err) {
    setStatus(err.message || 'Capture failed', 'error');
    setCapturing(false);
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === MSG.CAPTURE_PROGRESS) {
    setStatus(message.text, 'active');
    setCapturing(true);
  } else if (message.type === MSG.CAPTURE_SUCCESS) {
    setStatus(message.text || 'Download complete', 'success');
    setCapturing(false);
  } else if (message.type === MSG.CAPTURE_ERROR) {
    setStatus(message.text || 'Capture failed', 'error');
    setCapturing(false);
  }
});

loadLastStatus();
