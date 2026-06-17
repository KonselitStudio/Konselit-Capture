const MSG = {
  START_CAPTURE: 'START_CAPTURE',
  GET_PAGE_INFO: 'GET_PAGE_INFO',
  PREPARE_PAGE: 'PREPARE_PAGE',
  SCROLL_TO: 'SCROLL_TO',
  HIDE_FIXED_STICKY: 'HIDE_FIXED_STICKY',
  RESTORE_PAGE: 'RESTORE_PAGE',
  STITCH_IMAGES: 'STITCH_IMAGES',
  CAPTURE_PROGRESS: 'CAPTURE_PROGRESS',
  CAPTURE_SUCCESS: 'CAPTURE_SUCCESS',
  CAPTURE_ERROR: 'CAPTURE_ERROR'
};

const CAPTURE_DELAY_MS = 300;
const MAX_CANVAS_DIMENSION = 30000;
const MAX_TITLE_LENGTH = 80;

let captureInProgress = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRestrictedUrl(url) {
  if (!url) {
    return true;
  }
  const restricted = [
    /^chrome:\/\//i,
    /^chrome-extension:\/\//i,
    /^chrome-devtools:\/\//i,
    /^edge:\/\//i,
    /^about:/i,
    /^view-source:/i,
    /^data:/i,
    /^file:\/\//i
  ];
  if (restricted.some((pattern) => pattern.test(url))) {
    return true;
  }
  if (/chrome\.google\.com\/webstore/i.test(url)) {
    return true;
  }
  return false;
}

function getUserFriendlyError(err) {
  const code = err?.code || err?.message || String(err);

  if (code === 'CANVAS_TOO_LARGE' || /too large/i.test(code)) {
    return 'This page is too large to capture as a single image.';
  }
  if (code === 'TAB_CLOSED' || /No tab with id/i.test(code)) {
    return 'The tab was closed during capture.';
  }
  if (/cannot access|Cannot access|restricted/i.test(code)) {
    return 'This page cannot be captured. Try a regular website.';
  }
  if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota|rate/i.test(code)) {
    return 'Capture rate limit reached. Please wait a moment and try again.';
  }
  if (/Receiving end does not exist|Could not establish connection/i.test(code)) {
    return 'The page was reloaded during capture. Please try again.';
  }
  if (/decode|image/i.test(code)) {
    return 'Failed to process a screenshot. Please try again.';
  }
  if (/download/i.test(code)) {
    return 'Download failed. Check your browser download settings.';
  }

  return 'Capture failed. Please try again on a standard web page.';
}

async function updateStatus(message, type = '', isCapturing = false) {
  await chrome.storage.session.set({
    captureStatus: { message, type },
    isCapturing
  });

  try {
    chrome.runtime.sendMessage({
      type: isCapturing ? MSG.CAPTURE_PROGRESS : (type === 'error' ? MSG.CAPTURE_ERROR : MSG.CAPTURE_SUCCESS),
      text: message
    });
  } catch {
    // Popup may be closed.
  }
}

async function sendTabMessage(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    throw new Error(err.message || 'Content script communication failed.');
  }
}

async function injectContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });
}

async function ensureContentScript(tabId) {
  const ping = await sendTabMessage(tabId, { type: MSG.GET_PAGE_INFO }).catch(() => null);
  if (ping?.success) {
    return;
  }
  await injectContentScript(tabId);
  await sleep(100);
}

async function ensureOffscreenDocument() {
  if (chrome.offscreen.hasDocument) {
    const hasDoc = await chrome.offscreen.hasDocument();
    if (hasDoc) {
      return;
    }
  }

  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['BLOBS'],
    justification: 'Stitch captured screenshots into a single PNG using Canvas.'
  });
}

async function closeOffscreenDocument() {
  if (!chrome.offscreen.hasDocument) {
    return;
  }
  const hasDoc = await chrome.offscreen.hasDocument();
  if (hasDoc) {
    await chrome.offscreen.closeDocument();
  }
}

function sanitizeFilename(title, hostname) {
  let base = (title || '').trim();
  if (!base) {
    base = hostname || 'page';
  }
  if (base.length > MAX_TITLE_LENGTH) {
    base = base.slice(0, MAX_TITLE_LENGTH);
  }

  base = base
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base) {
    base = hostname || 'page';
  }

  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const timePart = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

  return `${base}_${datePart}_${timePart}.png`;
}

async function captureVisibleTab(windowId) {
  return chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
}

async function restorePageSafe(tabId) {
  try {
    await sendTabMessage(tabId, { type: MSG.RESTORE_PAGE });
  } catch {
    // Tab may be gone or reloaded.
  }
}

async function runCapture(tabId) {
  if (captureInProgress) {
    return;
  }

  captureInProgress = true;

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    captureInProgress = false;
    await updateStatus('The tab was closed during capture.', 'error', false);
    return;
  }

  if (isRestrictedUrl(tab.url)) {
    captureInProgress = false;
    await updateStatus('This page cannot be captured. Try a regular website.', 'error', false);
    return;
  }

  await updateStatus('Preparing page…', 'active', true);

  try {
    await ensureContentScript(tabId);

    const prepareResult = await sendTabMessage(tabId, { type: MSG.PREPARE_PAGE });
    if (!prepareResult?.success) {
      throw new Error(prepareResult?.error || 'Failed to prepare page.');
    }

    const pageInfo = prepareResult.data;
    let pageHeight = pageInfo.pageHeight;
    const {
      pageWidth,
      viewportHeight,
      dpr,
      title,
      hostname,
      scrollTargetType,
      maxCaptureHeight
    } = pageInfo;

    const physicalWidth = Math.round(pageWidth * dpr);
    let physicalHeight = Math.round(pageHeight * dpr);

    if (physicalWidth > MAX_CANVAS_DIMENSION || physicalHeight > MAX_CANVAS_DIMENSION) {
      throw new Error('CANVAS_TOO_LARGE');
    }

    const frames = [];
    let frameIndex = 0;
    let scrollPosition = 0;

    while (scrollPosition < pageHeight) {
      tab = await chrome.tabs.get(tabId).catch(() => {
        throw new Error('TAB_CLOSED');
      });

      const estimatedTotal = Math.max(1, Math.ceil(pageHeight / viewportHeight));
      await updateStatus(`Capturing ${frameIndex + 1} / ${estimatedTotal}…`, 'active', true);

      const scrollResult = await sendTabMessage(tabId, {
        type: MSG.SCROLL_TO,
        y: scrollPosition
      });

      if (!scrollResult?.success) {
        throw new Error(scrollResult?.error || 'Failed to scroll page.');
      }

      pageHeight = Math.min(
        scrollResult.pageHeight ?? pageHeight,
        maxCaptureHeight ?? pageHeight
      );
      physicalHeight = Math.round(pageHeight * dpr);

      if (physicalWidth > MAX_CANVAS_DIMENSION || physicalHeight > MAX_CANVAS_DIMENSION) {
        throw new Error('CANVAS_TOO_LARGE');
      }

      const actualScrollTop = scrollResult.scrollTop ?? scrollPosition;

      await sleep(CAPTURE_DELAY_MS);

      let dataUrl;
      try {
        dataUrl = await captureVisibleTab(tab.windowId);
      } catch (err) {
        throw new Error(err.message || 'captureVisibleTab failed.');
      }

      if (!dataUrl) {
        throw new Error('Empty screenshot received.');
      }

      frames.push({
        dataUrl,
        scrollTop: actualScrollTop,
        cropRect: scrollResult.cropRect ?? pageInfo.cropRect
      });

      if (frameIndex === 0) {
        await sendTabMessage(tabId, { type: MSG.HIDE_FIXED_STICKY });
        await sleep(150);
      }

      if (actualScrollTop + viewportHeight >= pageHeight - 1) {
        break;
      }

      scrollPosition = actualScrollTop + viewportHeight;
      frameIndex += 1;

      await sleep(CAPTURE_DELAY_MS);
    }

    await updateStatus('Stitching image…', 'active', true);

    await ensureOffscreenDocument();

    const stitchResponse = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: MSG.STITCH_IMAGES,
      payload: {
        frames,
        pageWidth,
        pageHeight,
        viewportHeight,
        dpr,
        scrollTargetType
      }
    });

    if (!stitchResponse?.success) {
      throw new Error(stitchResponse?.error || 'Failed to stitch images.');
    }

    const filename = sanitizeFilename(title, hostname);

    await new Promise((resolve, reject) => {
      chrome.downloads.download(
        {
          url: stitchResponse.dataUrl,
          filename,
          saveAs: false
        },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (!downloadId) {
            reject(new Error('Download failed.'));
            return;
          }
          resolve(downloadId);
        }
      );
    });

    await restorePageSafe(tabId);
    await updateStatus('Download complete', 'success', false);
  } catch (err) {
    await restorePageSafe(tabId);
    await updateStatus(getUserFriendlyError(err), 'error', false);
  } finally {
    captureInProgress = false;
    await closeOffscreenDocument().catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.target === 'offscreen') {
    return false;
  }

  if (message.type === MSG.START_CAPTURE && message.tabId) {
    runCapture(message.tabId);
    sendResponse({ started: true });
    return false;
  }
  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (captureInProgress) {
    restorePageSafe(tabId);
  }
});
