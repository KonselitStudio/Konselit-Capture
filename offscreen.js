const MSG = {
  STITCH_IMAGES: 'STITCH_IMAGES'
};

const MAX_CANVAS_DIMENSION = 30000;
const PHYSICAL_PIXEL_OVERLAP = 2;

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode screenshot image.'));
    img.src = dataUrl;
  });
}

function clampCropRect(crop, imgWidth, imgHeight, dpr) {
  const left = Math.max(0, Math.round(crop.left * dpr));
  const top = Math.max(0, Math.round(crop.top * dpr));
  const width = Math.min(Math.round(crop.width * dpr), imgWidth - left);
  const height = Math.min(Math.round(crop.height * dpr), imgHeight - top);

  return { left, top, width, height };
}

async function stitchImages(payload) {
  const { frames, pageWidth, pageHeight, viewportHeight, dpr } = payload;

  const physicalWidth = Math.round(pageWidth * dpr);
  const physicalHeight = Math.round(pageHeight * dpr);
  const viewportHeightPx = Math.round(viewportHeight * dpr);

  if (physicalWidth > MAX_CANVAS_DIMENSION || physicalHeight > MAX_CANVAS_DIMENSION) {
    throw new Error('CANVAS_TOO_LARGE');
  }

  if (physicalWidth <= 0 || physicalHeight <= 0) {
    throw new Error('Invalid page dimensions.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = physicalWidth;
  canvas.height = physicalHeight;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Canvas is not available.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, physicalWidth, physicalHeight);

  let lastDrawnBottomPx = 0;

  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const img = await loadImage(frame.dataUrl);
    const crop = clampCropRect(frame.cropRect, img.width, img.height, dpr);

    if (crop.width <= 0 || crop.height <= 0) {
      continue;
    }

    const actualScrollTopPx = Math.round(frame.scrollTop * dpr);
    const contentEndPx = Math.min(actualScrollTopPx + viewportHeightPx, physicalHeight);

    let drawStartPx = actualScrollTopPx;
    if (lastDrawnBottomPx > 0) {
      drawStartPx = Math.max(actualScrollTopPx, lastDrawnBottomPx - PHYSICAL_PIXEL_OVERLAP);
    }

    if (drawStartPx >= contentEndPx) {
      continue;
    }

    const destY = Math.round(drawStartPx);
    const destH = Math.round(contentEndPx - drawStartPx);
    const sourceYOffsetPx = Math.round(drawStartPx - actualScrollTopPx);
    const sourceX = Math.round(crop.left);
    const sourceY = Math.round(crop.top + sourceYOffsetPx);
    const sourceW = Math.round(Math.min(crop.width, physicalWidth));
    const sourceH = Math.round(Math.min(destH, crop.height - sourceYOffsetPx));

    if (sourceH <= 0 || sourceW <= 0 || destH <= 0) {
      continue;
    }

    const destX = 0;
    const destW = physicalWidth;

    ctx.drawImage(
      img,
      sourceX, sourceY,
      sourceW, sourceH,
      destX, destY,
      destW, destH
    );

    lastDrawnBottomPx = contentEndPx;
  }

  return canvas.toDataURL('image/png');
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.target !== 'offscreen' || message.type !== MSG.STITCH_IMAGES) {
    return false;
  }

  stitchImages(message.payload)
    .then((dataUrl) => sendResponse({ success: true, dataUrl }))
    .catch((err) => sendResponse({ success: false, error: err.message }));

  return true;
});
