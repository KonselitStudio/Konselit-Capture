if (window.__konselitCaptureLoaded) {
  // Prevent duplicate listeners when the script is injected more than once.
} else {
  window.__konselitCaptureLoaded = true;

const MSG = {
  GET_PAGE_INFO: 'GET_PAGE_INFO',
  PREPARE_PAGE: 'PREPARE_PAGE',
  SCROLL_TO: 'SCROLL_TO',
  HIDE_FIXED_STICKY: 'HIDE_FIXED_STICKY',
  RESTORE_PAGE: 'RESTORE_PAGE'
};

const MAX_MEDIA_WAIT_MS = 2000;
const SCROLL_STEP_MIN_WAIT_MS = 700;
const SCROLL_SETTLE_MS = 100;
const SCROLL_VERIFY_ATTEMPTS = 15;
const SCROLL_HEIGHT_STABLE_CHECKS = 2;
const MIN_SCROLL_EXCESS = 50;
const MIN_VISIBLE_AREA_RATIO = 0.12;
const MAX_HEIGHT_GROWTH_RATIO = 1.5;
const SCROLL_OVERFLOW_VALUES = ['auto', 'scroll', 'overlay'];

let savedState = null;
let scrollTarget = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isElementVisible(el) {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
    return false;
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return rect.bottom > 0 && rect.right > 0 && rect.top < vh && rect.left < vw;
}

function getDocumentScrollMetrics() {
  const scrollingEl = document.scrollingElement || document.documentElement;
  const body = document.body;

  const scrollHeight = Math.max(
    scrollingEl.scrollHeight,
    body ? body.scrollHeight : 0,
    document.documentElement.scrollHeight
  );

  const clientHeight = scrollingEl.clientHeight || window.innerHeight;
  const scrollable = scrollHeight > clientHeight + MIN_SCROLL_EXCESS;

  return { scrollingEl, scrollHeight, clientHeight, scrollable };
}

function findNestedScrollCandidates() {
  const candidates = [];
  const viewportArea = window.innerWidth * window.innerHeight;

  for (const el of document.querySelectorAll('*')) {
    if (el === document.documentElement || el === document.body) {
      continue;
    }

    const style = window.getComputedStyle(el);
    if (!SCROLL_OVERFLOW_VALUES.includes(style.overflowY)) {
      continue;
    }

    const scrollHeight = el.scrollHeight;
    const clientHeight = el.clientHeight;

    if (scrollHeight <= clientHeight + MIN_SCROLL_EXCESS) {
      continue;
    }

    if (!isElementVisible(el)) {
      continue;
    }

    const rect = el.getBoundingClientRect();
    const visibleArea = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0))
      * Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));

    if (visibleArea < viewportArea * MIN_VISIBLE_AREA_RATIO) {
      continue;
    }

    candidates.push({
      element: el,
      scrollHeight,
      clientHeight,
      visibleArea,
      score: scrollHeight * visibleArea
    });
  }

  return candidates;
}

function canElementScroll(el) {
  const maxScroll = el.scrollHeight - el.clientHeight;
  if (maxScroll <= MIN_SCROLL_EXCESS) {
    return false;
  }

  const saved = el.scrollTop;
  el.scrollTop = saved + Math.min(100, maxScroll);
  const moved = el.scrollTop !== saved;
  el.scrollTop = saved;
  return moved;
}

function isDocumentScrollable() {
  const scrollingEl = document.scrollingElement || document.documentElement;
  const docMetrics = getDocumentScrollMetrics();

  if (!docMetrics.scrollable) {
    return false;
  }

  return canElementScroll(scrollingEl);
}

function detectScrollTarget() {
  if (isDocumentScrollable()) {
    return { type: 'window', element: null };
  }

  const candidates = findNestedScrollCandidates();
  if (candidates.length === 0) {
    return { type: 'window', element: null };
  }

  candidates.sort((a, b) => b.score - a.score);
  return { type: 'element', element: candidates[0].element };
}

function logScrollTargetDebug(target) {
  if (target.type === 'window') {
    const se = document.scrollingElement || document.documentElement;
    const rect = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    console.log('[Konselit Capture] Scroll target:', {
      tagName: se.tagName,
      id: se.id || '',
      className: se.className || '',
      scrollHeight: getCurrentScrollHeight(),
      clientHeight: se.clientHeight || window.innerHeight,
      scrollTop: window.scrollY,
      boundingClientRect: rect,
      targetType: 'window'
    });
    return;
  }

  const el = target.element;
  const rect = el.getBoundingClientRect();
  console.log('[Konselit Capture] Scroll target:', {
    tagName: el.tagName,
    id: el.id || '',
    className: el.className || '',
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollTop: el.scrollTop,
    boundingClientRect: {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    },
    targetType: 'element'
  });
}

function getCropRect() {
  if (!scrollTarget || scrollTarget.type === 'window') {
    return {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight
    };
  }

  const rect = scrollTarget.element.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height
  };
}

function getCurrentScrollTop() {
  if (!scrollTarget || scrollTarget.type === 'window') {
    return window.scrollY;
  }
  return scrollTarget.element.scrollTop;
}

function getCurrentScrollHeight() {
  if (!scrollTarget || scrollTarget.type === 'window') {
    const docEl = document.documentElement;
    const body = document.body;
    return Math.max(
      docEl.scrollHeight,
      body ? body.scrollHeight : 0,
      docEl.offsetHeight,
      body ? body.offsetHeight : 0
    );
  }
  return scrollTarget.element.scrollHeight;
}

function getCappedPageHeight() {
  const current = getCurrentScrollHeight();
  if (!savedState?.maxCaptureHeight) {
    return current;
  }
  return Math.min(current, savedState.maxCaptureHeight);
}

function getMediaRoot() {
  if (scrollTarget?.type === 'element') {
    return scrollTarget.element;
  }
  return document;
}

function hasPendingMedia(root) {
  for (const img of root.querySelectorAll('img')) {
    if (!img.complete || (img.naturalHeight === 0 && img.getAttribute('src'))) {
      return true;
    }
  }

  for (const video of root.querySelectorAll('video')) {
    if (video.readyState < 3) {
      return true;
    }
  }

  for (const iframe of root.querySelectorAll('iframe')) {
    const rect = iframe.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) {
      continue;
    }
    try {
      const doc = iframe.contentDocument;
      if (doc && doc.readyState !== 'complete') {
        return true;
      }
    } catch {
      // Cross-origin iframe; cannot inspect.
    }
  }

  return false;
}

async function waitForPendingMedia(deadline) {
  const root = getMediaRoot();

  while (Date.now() < deadline) {
    if (!hasPendingMedia(root)) {
      return;
    }
    await sleep(100);
  }
}

async function waitForScrollHeightStable(deadline) {
  let stableCount = 0;
  let lastHeight = -1;

  while (Date.now() < deadline) {
    const currentHeight = getCurrentScrollHeight();

    if (currentHeight === lastHeight) {
      stableCount += 1;
      if (stableCount >= SCROLL_HEIGHT_STABLE_CHECKS) {
        return;
      }
    } else {
      stableCount = 0;
      lastHeight = currentHeight;
    }

    await sleep(100);
  }
}

function hasVisibleContentInViewport() {
  const crop = getCropRect();
  const root = getMediaRoot();
  const nodes = root === document ? document.body.querySelectorAll('*') : root.querySelectorAll('*');

  for (const el of nodes) {
    if (el === scrollTarget?.element) {
      continue;
    }

    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
      continue;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) {
      continue;
    }

    const overlaps = rect.bottom > crop.top + 4
      && rect.top < crop.top + crop.height - 4
      && rect.right > crop.left + 4
      && rect.left < crop.left + crop.width - 4;

    if (overlaps) {
      return true;
    }
  }

  return false;
}

async function waitForContentSettled() {
  const start = Date.now();
  const deadline = start + MAX_MEDIA_WAIT_MS;

  await sleep(SCROLL_STEP_MIN_WAIT_MS);

  await waitForPendingMedia(deadline);
  await waitForScrollHeightStable(deadline);

  let verifyAttempts = 0;
  while (verifyAttempts < 5 && Date.now() < deadline) {
    const scrollTop = getCurrentScrollTop();
    if (hasVisibleContentInViewport() || scrollTop <= 0) {
      return;
    }
    await sleep(150);
    verifyAttempts += 1;
  }
}

function getPageDimensions() {
  if (!scrollTarget) {
    scrollTarget = detectScrollTarget();
  }

  const dpr = window.devicePixelRatio || 1;
  const title = document.title || '';
  const hostname = location.hostname || 'page';
  const rawHeight = getCurrentScrollHeight();
  const pageHeight = savedState?.maxCaptureHeight
    ? Math.min(rawHeight, savedState.maxCaptureHeight)
    : rawHeight;

  if (scrollTarget.type === 'element') {
    const el = scrollTarget.element;

    return {
      scrollTargetType: 'element',
      pageWidth: el.clientWidth,
      pageHeight,
      scrollHeight: rawHeight,
      viewportWidth: el.clientWidth,
      viewportHeight: el.clientHeight,
      dpr,
      cropRect: getCropRect(),
      scrollTop: el.scrollTop,
      initialScrollHeight: savedState?.initialScrollHeight ?? rawHeight,
      maxCaptureHeight: savedState?.maxCaptureHeight ?? Math.round(rawHeight * MAX_HEIGHT_GROWTH_RATIO),
      title,
      hostname
    };
  }

  const docEl = document.documentElement;
  const body = document.body;

  const widths = [
    docEl.scrollWidth,
    body ? body.scrollWidth : 0,
    docEl.offsetWidth,
    body ? body.offsetWidth : 0,
    window.innerWidth
  ];

  return {
    scrollTargetType: 'window',
    pageWidth: Math.max(...widths),
    pageHeight,
    scrollHeight: rawHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    dpr,
    cropRect: getCropRect(),
    scrollTop: window.scrollY,
    initialScrollHeight: savedState?.initialScrollHeight ?? rawHeight,
    maxCaptureHeight: savedState?.maxCaptureHeight ?? Math.round(rawHeight * MAX_HEIGHT_GROWTH_RATIO),
    title,
    hostname
  };
}

function saveElementInlineStyle(el) {
  return {
    el,
    cssText: el.style.cssText
  };
}

function isOutsideContainerOnRight(el, rect, crop) {
  const containerRight = crop.left + crop.width;
  return rect.left >= containerRight - 24 && rect.width <= 160 && rect.height <= 160;
}

function findElementsToHide() {
  const toHide = [];
  const seen = new Set();
  const crop = getCropRect();

  for (const el of document.querySelectorAll('*')) {
    if (seen.has(el) || !isElementVisible(el)) {
      continue;
    }

    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const isFixedOrSticky = style.position === 'fixed' || style.position === 'sticky';

    if (isFixedOrSticky) {
      seen.add(el);
      toHide.push(saveElementInlineStyle(el));
      continue;
    }

    if (isOutsideContainerOnRight(el, rect, crop)) {
      const isFloating = style.position === 'fixed'
        || style.position === 'absolute'
        || parseInt(style.zIndex, 10) > 10;

      if (isFloating) {
        seen.add(el);
        toHide.push(saveElementInlineStyle(el));
      }
    }
  }

  return toHide;
}

function preparePage() {
  if (savedState) {
    restorePage();
  }

  scrollTarget = detectScrollTarget();
  logScrollTargetDebug(scrollTarget);

  const initialScrollHeight = getCurrentScrollHeight();
  const maxCaptureHeight = Math.round(initialScrollHeight * MAX_HEIGHT_GROWTH_RATIO);
  const elementsToHide = findElementsToHide();
  const element = scrollTarget.type === 'element' ? scrollTarget.element : null;

  savedState = {
    scrollTarget: { type: scrollTarget.type, element },
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    elementScrollTop: element ? element.scrollTop : 0,
    elementScrollLeft: element ? element.scrollLeft : 0,
    htmlScrollBehavior: document.documentElement.style.scrollBehavior,
    bodyScrollBehavior: document.body ? document.body.style.scrollBehavior : '',
    elementScrollBehavior: element ? element.style.scrollBehavior : '',
    initialScrollHeight,
    maxCaptureHeight,
    elementsToHide,
    disableStyleEl: null
  };

  document.documentElement.style.scrollBehavior = 'auto';
  if (document.body) {
    document.body.style.scrollBehavior = 'auto';
  }
  if (element) {
    element.style.scrollBehavior = 'auto';
  }

  const styleEl = document.createElement('style');
  styleEl.id = 'konselit-capture-disable-motion';
  styleEl.textContent = `
    *, *::before, *::after {
      animation: none !important;
      transition: none !important;
      scroll-behavior: auto !important;
    }
  `;
  document.documentElement.appendChild(styleEl);
  savedState.disableStyleEl = styleEl;

  return getPageDimensions();
}

function hideFixedStickyElements() {
  if (!savedState) {
    return;
  }

  for (const item of savedState.elementsToHide) {
    if (item.el.isConnected) {
      item.el.style.visibility = 'hidden';
    }
  }
}

async function scrollToPosition(y) {
  const targetY = Math.max(0, Math.round(y));

  if (scrollTarget.type === 'window') {
    window.scrollTo(window.scrollX, targetY);

    for (let attempt = 0; attempt < SCROLL_VERIFY_ATTEMPTS; attempt++) {
      await sleep(SCROLL_SETTLE_MS);
      if (Math.abs(window.scrollY - targetY) <= 1) {
        break;
      }
      window.scrollTo(window.scrollX, targetY);
    }
  } else {
    const el = scrollTarget.element;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const clampedY = Math.min(targetY, maxScroll);
    el.scrollTop = clampedY;

    for (let attempt = 0; attempt < SCROLL_VERIFY_ATTEMPTS; attempt++) {
      await sleep(SCROLL_SETTLE_MS);
      if (Math.abs(el.scrollTop - clampedY) <= 1) {
        break;
      }
      el.scrollTop = clampedY;
    }
  }

  await waitForContentSettled();

  return {
    scrollTop: getCurrentScrollTop(),
    cropRect: getCropRect(),
    scrollHeight: getCurrentScrollHeight(),
    pageHeight: getCappedPageHeight()
  };
}

function restorePage() {
  if (!savedState) {
    return;
  }

  for (const item of savedState.elementsToHide) {
    if (item.el.isConnected) {
      item.el.style.cssText = item.cssText;
    }
  }

  if (savedState.disableStyleEl && savedState.disableStyleEl.isConnected) {
    savedState.disableStyleEl.remove();
  }

  document.documentElement.style.scrollBehavior = savedState.htmlScrollBehavior;
  if (document.body) {
    document.body.style.scrollBehavior = savedState.bodyScrollBehavior;
  }

  if (savedState.scrollTarget.type === 'element' && savedState.scrollTarget.element?.isConnected) {
    const el = savedState.scrollTarget.element;
    el.style.scrollBehavior = savedState.elementScrollBehavior;
    el.scrollTop = savedState.elementScrollTop;
    el.scrollLeft = savedState.elementScrollLeft;
  }

  window.scrollTo(savedState.scrollX, savedState.scrollY);
  scrollTarget = null;
  savedState = null;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case MSG.GET_PAGE_INFO:
          scrollTarget = detectScrollTarget();
          sendResponse({ success: true, data: getPageDimensions() });
          break;

        case MSG.PREPARE_PAGE:
          sendResponse({ success: true, data: preparePage() });
          break;

        case MSG.SCROLL_TO: {
          const scrollResult = await scrollToPosition(message.y);
          sendResponse({
            success: true,
            scrollTop: scrollResult.scrollTop,
            cropRect: scrollResult.cropRect,
            scrollHeight: scrollResult.scrollHeight,
            pageHeight: scrollResult.pageHeight
          });
          break;
        }

        case MSG.HIDE_FIXED_STICKY:
          hideFixedStickyElements();
          sendResponse({ success: true });
          break;

        case MSG.RESTORE_PAGE:
          restorePage();
          sendResponse({ success: true });
          break;

        default:
          sendResponse({ success: false, error: 'Unknown message type.' });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message || 'Content script error.' });
    }
  })();

  return true;
});

}
