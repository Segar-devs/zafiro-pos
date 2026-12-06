/* global __dirname */
/* Genera iconos y splash de Zafiro POS (zafiro + oro). */
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const SAPPHIRE_TOP = [15, 82, 186];
const SAPPHIRE_BOTTOM = [8, 38, 92];
const GOLD = [245, 179, 1];
const WHITE = [255, 255, 255];

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function createCanvas(size) {
  const png = new PNG({ width: size, height: size });
  return png;
}

function fillGradient(png, top, bottom) {
  const { width, height, data } = png;
  for (let y = 0; y < height; y += 1) {
    const t = y / Math.max(1, height - 1);
    const r = lerp(top[0], bottom[0], t);
    const g = lerp(top[1], bottom[1], t);
    const b = lerp(top[2], bottom[2], t);
    for (let x = 0; x < width; x += 1) {
      const i = (width * y + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
}

function setPixel(png, x, y, color) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const i = (png.width * y + x) * 4;
  png.data[i] = color[0];
  png.data[i + 1] = color[1];
  png.data[i + 2] = color[2];
  png.data[i + 3] = 255;
}

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const xi = points[i][0];
    const yi = points[i][1];
    const xj = points[j][0];
    const yj = points[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function fillPolygon(png, points, color) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.max(0, Math.floor(Math.min(...xs)));
  const maxX = Math.min(png.width - 1, Math.ceil(Math.max(...xs)));
  const minY = Math.max(0, Math.floor(Math.min(...ys)));
  const maxY = Math.min(png.height - 1, Math.ceil(Math.max(...ys)));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (pointInPolygon(x + 0.5, y + 0.5, points)) {
        setPixel(png, x, y, color);
      }
    }
  }
}

function strokeCircle(png, cx, cy, radius, thickness, color) {
  const inner = radius - thickness / 2;
  const outer = radius + thickness / 2;
  const minX = Math.max(0, Math.floor(cx - outer - 2));
  const maxX = Math.min(png.width - 1, Math.ceil(cx + outer + 2));
  const minY = Math.max(0, Math.floor(cy - outer - 2));
  const maxY = Math.min(png.height - 1, Math.ceil(cy + outer + 2));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d >= inner && d <= outer) {
        setPixel(png, x, y, color);
      }
    }
  }
}

function drawMark(png, color) {
  const s = png.width;
  const circleRadius = s * 0.325;
  strokeCircle(png, s / 2, s / 2, circleRadius, s * 0.011, color);
  fillPolygon(
    png,
    [
      [s * 0.335, s * 0.35],
      [s * 0.665, s * 0.35],
      [s * 0.665, s * 0.415],
      [s * 0.335, s * 0.415],
    ],
    color,
  );
  fillPolygon(
    png,
    [
      [s * 0.60, s * 0.415],
      [s * 0.665, s * 0.415],
      [s * 0.40, s * 0.585],
      [s * 0.335, s * 0.585],
    ],
    color,
  );
  fillPolygon(
    png,
    [
      [s * 0.335, s * 0.585],
      [s * 0.665, s * 0.585],
      [s * 0.665, s * 0.65],
      [s * 0.335, s * 0.65],
    ],
    color,
  );
}

function downsample(source, targetSize) {
  const target = new PNG({ width: targetSize, height: targetSize });
  const scale = source.width / targetSize;
  for (let y = 0; y < targetSize; y += 1) {
    for (let x = 0; x < targetSize; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      const startX = Math.floor(x * scale);
      const startY = Math.floor(y * scale);
      const endX = Math.floor((x + 1) * scale);
      const endY = Math.floor((y + 1) * scale);
      for (let sy = startY; sy < endY; sy += 1) {
        for (let sx = startX; sx < endX; sx += 1) {
          const i = (source.width * sy + sx) * 4;
          r += source.data[i];
          g += source.data[i + 1];
          b += source.data[i + 2];
          a += source.data[i + 3];
          count += 1;
        }
      }
      const i = (targetSize * y + x) * 4;
      target.data[i] = Math.round(r / count);
      target.data[i + 1] = Math.round(g / count);
      target.data[i + 2] = Math.round(b / count);
      target.data[i + 3] = Math.round(a / count);
    }
  }
  return target;
}

function make(size, background, markColor, draw = true) {
  const scale = 2;
  const canvas = createCanvas(size * scale);
  if (background) {
    fillGradient(canvas, SAPPHIRE_TOP, SAPPHIRE_BOTTOM);
  }
  if (draw) {
    drawMark(canvas, markColor);
  }
  const result = downsample(canvas, size);
  return PNG.sync.write(result);
}

function out(name, bytes) {
  const target = path.join(__dirname, '..', 'assets', 'images', name);
  fs.writeFileSync(target, bytes);
  console.log('wrote', target);
}

out('icon.png', make(1024, true, GOLD));
out('android-icon-background.png', make(1024, true, GOLD, false));
out('android-icon-foreground.png', make(1024, false, GOLD));
out('android-icon-monochrome.png', make(1024, false, WHITE));
out('splash-icon.png', make(512, false, GOLD));
out('favicon.png', make(196, true, GOLD));
