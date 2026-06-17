/**
 * Generates Konselit Capture extension icons.
 * Block-style K with integrated yellow lower arm (brand accent).
 * Run: node generate-icons.js
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const COLORS = {
  bg: [13, 13, 12, 255],
  white: [255, 255, 255, 255],
  bracket: [168, 166, 160, 255],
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

function fillRect(data, size, x, y, w, h, color) {
  for (let py = Math.floor(y); py < Math.ceil(y + h); py++) {
    for (let px = Math.floor(x); px < Math.ceil(x + w); px++) {
      setPixel(data, size, px, py, color);
    }
  }
}

function fillPolygon(data, size, points, color) {
  if (points.length < 3) {
    return;
  }

  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const scanY = y + 0.5;
    const intersections = [];

    for (let i = 0; i < points.length; i++) {
      const p1 = points[i];
      const p2 = points[(i + 1) % points.length];
      const y1 = p1.y;
      const y2 = p2.y;

      if ((y1 <= scanY && y2 > scanY) || (y2 <= scanY && y1 > scanY)) {
        const x = p1.x + ((scanY - y1) / (y2 - y1)) * (p2.x - p1.x);
        intersections.push(x);
      }
    }

    intersections.sort((a, b) => a - b);

    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const xStart = Math.ceil(intersections[i]);
      const xEnd = Math.floor(intersections[i + 1]);
      for (let x = xStart; x <= xEnd; x++) {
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

function drawSubtleBrackets(data, size, frame, thickness) {
  const { x, y, w, h } = frame;
  const arm = Math.max(2, Math.round(Math.min(w, h) * 0.11));
  const t = Math.max(1, thickness);
  const color = COLORS.bracket;

  fillRect(data, size, x, y, arm, t, color);
  fillRect(data, size, x, y, t, arm, color);

  fillRect(data, size, x + w - arm, y, arm, t, color);
  fillRect(data, size, x + w - t, y, t, arm, color);

  fillRect(data, size, x, y + h - t, arm, t, color);
  fillRect(data, size, x, y + h - arm, t, arm, color);

  fillRect(data, size, x + w - arm, y + h - t, arm, t, color);
  fillRect(data, size, x + w - t, y + h - arm, t, arm, color);
}

/**
 * Block K: white stem + white upper arm + yellow lower arm/base.
 * Yellow is part of the letter, not a separate accent bar.
 */
function drawBrandK(data, size, boxX, boxY, boxW, boxH) {
  const stemW = Math.max(2, Math.round(boxW * 0.3));
  const joinY = boxY + boxH * 0.46;
  const notch = Math.max(1, Math.round(stemW * 0.35));

  const upperArm = [
    { x: boxX + stemW - notch, y: joinY - notch },
    { x: boxX + boxW, y: boxY },
    { x: boxX + boxW, y: boxY + boxH * 0.22 },
    { x: boxX + stemW + notch, y: joinY + notch * 0.5 }
  ];

  const lowerArm = [
    { x: boxX, y: joinY + notch },
    { x: boxX + stemW - notch, y: joinY - notch * 0.25 },
    { x: boxX + boxW, y: boxY + boxH * 0.7 },
    { x: boxX + boxW, y: boxY + boxH },
    { x: boxX, y: boxY + boxH }
  ];

  fillPolygon(data, size, lowerArm, COLORS.yellow);
  fillRect(data, size, boxX, boxY, stemW, boxH, COLORS.white);
  fillPolygon(data, size, upperArm, COLORS.white);

  const stemCoverH = joinY - boxY + notch;
  fillRect(data, size, boxX, boxY, stemW, stemCoverH, COLORS.white);
}

function createIcon(size) {
  const data = createBuffer(size);
  const margin = Math.max(1, Math.round(size * 0.0625));
  const radius = Math.max(2, Math.round(size * 0.17));
  const bracketStroke = Math.max(1, Math.round(size / 32));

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

  const innerPad = Math.max(2, Math.round(size * 0.14));
  const frame = {
    x: margin + innerPad,
    y: margin + innerPad,
    w: size - (margin + innerPad) * 2,
    h: size - (margin + innerPad) * 2
  };

  const kW = frame.w * 0.52;
  const kH = frame.h * 0.56;
  const kX = frame.x + (frame.w - kW) / 2;
  const kY = frame.y + (frame.h - kH) / 2 + size * 0.01;

  drawSubtleBrackets(data, size, frame, bracketStroke);
  drawBrandK(data, size, kX, kY, kW, kH);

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
