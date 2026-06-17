/**
 * Generates Konselit Capture extension icons.
 * Run: node generate-icons.js
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const COLORS = {
  bg: [18, 24, 38, 255],
  white: [255, 255, 255, 255],
  yellow: [240, 180, 41, 255]
};

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createBuffer(size) {
  const data = Buffer.alloc((size * 4 + 1) * size, 0);
  for (let y = 0; y < size; y++) {
    data[y * (size * 4 + 1)] = 0;
  }
  return data;
}

function setPixel(data, size, x, y, color) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= size || py >= size) {
    return;
  }
  const rowStart = py * (size * 4 + 1) + 1;
  const i = rowStart + px * 4;
  data[i] = color[0];
  data[i + 1] = color[1];
  data[i + 2] = color[2];
  data[i + 3] = color[3];
}

function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

function drawDisk(data, size, cx, cy, radius, color) {
  const r = Math.max(0.5, radius);
  const minX = Math.floor(cx - r - 1);
  const maxX = Math.ceil(cx + r + 1);
  const minY = Math.floor(cy - r - 1);
  const maxY = Math.ceil(cy + r + 1);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (dist(x + 0.5, y + 0.5, cx, cy) <= r) {
        setPixel(data, size, x, y, color);
      }
    }
  }
}

function drawRoundedRect(data, size, x, y, w, h, radius, color) {
  const r = Math.min(radius, w / 2, h / 2);
  for (let py = Math.floor(y); py < Math.ceil(y + h); py++) {
    for (let px = Math.floor(x); px < Math.ceil(x + w); px++) {
      const left = x + r;
      const right = x + w - r;
      const top = y + r;
      const bottom = y + h - r;
      let inside = false;

      if (px >= left && px < right && py >= y && py < y + h) {
        inside = true;
      } else if (py >= top && py < bottom) {
        inside = px >= x && px < x + w;
      } else if (px < left && py < top) {
        inside = dist(px + 0.5, py + 0.5, left, top) <= r;
      } else if (px >= right && py < top) {
        inside = dist(px + 0.5, py + 0.5, right, top) <= r;
      } else if (px < left && py >= bottom) {
        inside = dist(px + 0.5, py + 0.5, left, bottom) <= r;
      } else if (px >= right && py >= bottom) {
        inside = dist(px + 0.5, py + 0.5, right, bottom) <= r;
      }

      if (inside) {
        setPixel(data, size, px, py, color);
      }
    }
  }
}

function drawThickSegment(data, size, x1, y1, x2, y2, thickness, color) {
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1) * 4;
  const radius = thickness / 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = x1 + (x2 - x1) * t;
    const cy = y1 + (y2 - y1) * t;
    drawDisk(data, size, cx, cy, radius, color);
  }
}

function drawCornerBrackets(data, size, frame, stroke) {
  const { x, y, w, h } = frame;
  const arm = Math.max(2, Math.round(Math.min(w, h) * 0.18));
  const color = COLORS.white;

  drawThickSegment(data, size, x, y + arm, x, y, stroke, color);
  drawThickSegment(data, size, x, y, x + arm, y, stroke, color);

  drawThickSegment(data, size, x + w - arm, y, x + w, y, stroke, color);
  drawThickSegment(data, size, x + w, y, x + w, y + arm, stroke, color);

  drawThickSegment(data, size, x, y + h - arm, x, y + h, stroke, color);
  drawThickSegment(data, size, x, y + h, x + arm, y + h, stroke, color);

  drawThickSegment(data, size, x + w - arm, y + h, x + w, y + h, stroke, color);
  drawThickSegment(data, size, x + w, y + h - arm, x + w, y + h, stroke, color);
}

function drawLetterK(data, size, cx, cy, kHeight, stroke) {
  const half = kHeight / 2;
  const stemX = cx - kHeight * 0.18;
  const joinY = cy;
  const tipX = cx + kHeight * 0.34;

  drawThickSegment(data, size, stemX, cy - half, stemX, cy + half, stroke, COLORS.white);
  drawThickSegment(data, size, stemX, joinY, tipX, cy - half, stroke, COLORS.white);
  drawThickSegment(data, size, stemX, joinY, tipX, cy + half, stroke, COLORS.white);
}

function drawRoundedBar(data, size, centerX, centerY, barWidth, thickness, color) {
  const halfW = barWidth / 2;
  const radius = thickness / 2;
  const left = centerX - halfW + radius;
  const right = centerX + halfW - radius;

  drawDisk(data, size, left, centerY, radius, color);
  drawDisk(data, size, right, centerY, radius, color);

  for (let x = Math.floor(left); x <= Math.ceil(right); x++) {
    for (let y = Math.floor(centerY - radius); y <= Math.ceil(centerY + radius - 0.01); y++) {
      setPixel(data, size, x, y, color);
    }
  }
}

function createIcon(size) {
  const data = createBuffer(size);
  const margin = Math.max(1, Math.round(size * 0.06));
  const radius = Math.max(2, Math.round(size * 0.18));
  const stroke = Math.max(1, Math.round(size / 16));

  drawRoundedRect(
    data,
    size,
    margin,
    margin,
    size - margin * 2,
    size - margin * 2,
    radius,
    COLORS.bg
  );

  const innerPad = Math.max(2, Math.round(size * 0.16));
  const barThickness = Math.max(1, Math.round(size / 16));
  const yellowGap = Math.max(2, Math.round(size * 0.08));
  const yellowZone = barThickness + yellowGap;

  const frame = {
    x: margin + innerPad,
    y: margin + innerPad,
    w: size - (margin + innerPad) * 2,
    h: size - (margin + innerPad) * 2 - yellowZone
  };

  const kHeight = frame.h * 0.44;
  const kCenterY = frame.y + frame.h * 0.48;
  const kCenterX = frame.x + frame.w * 0.5;

  drawCornerBrackets(data, size, frame, Math.max(1, stroke * 0.85));
  drawLetterK(data, size, kCenterX, kCenterY, kHeight, stroke);

  const barWidth = size * 0.6;
  const barY = size - margin - Math.round(size * 0.1);

  drawRoundedBar(data, size, size / 2, barY, barWidth, barThickness, COLORS.yellow);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(data, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const iconsDir = path.join(__dirname, 'icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir);
}

for (const size of [16, 32, 48, 128]) {
  const filePath = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(filePath, createIcon(size));
  console.log(`Created ${filePath}`);
}
