import { encodeCollage, readFrame } from './camera.js?v=5e4304b37644';

export const defaultEvent = Object.freeze({
  name: '活動特刊',
  headline: '今日主角登上頭版',
  description: '一起拍下今天的笑容，留住活動的精彩時刻。',
});

const WIDTH = 1440;
const HEIGHT = 2040;
const MARGIN = 64;
const COLUMN = WIDTH - 2 * MARGIN;
const INK = '#142c48';
const RED = '#a8363e';
const FONT = '"PingFang HK", "Microsoft JhengHei", "Noto Sans TC", sans-serif';
const DATE = new Intl.DateTimeFormat('zh-HK', { year: 'numeric', month: 'long', day: 'numeric' });
const fields = [
  { key: 'name', label: '報紙名稱', width: 980, max: 106, min: 54, rows: 1, weight: 900 },
  { key: 'headline', label: '頭版大標題', width: COLUMN - 120, max: 111, maxWrapped: 86, min: 55, rows: 2, weight: 900 },
  { key: 'description', label: '活動短文', width: COLUMN, max: 42, min: 32, rows: 3, weight: 500 },
];

export function captureDate(date) {
  return DATE.format(date);
}

function font(weight, size) {
  return weight + ' ' + size + 'px ' + FONT;
}

function fitText(context, text, field) {
  const { width, max, maxWrapped = max, min, rows, weight } = field;
  const words = text.match(/[\p{Script=Latin}\p{Number}’'-]+[,.!?]?|\S|\s+/gu) ?? [];
  const measures = (line) => context.measureText(line.trimEnd()).width;
  for (let size = max; size >= min; size -= 1) {
    context.font = font(weight, size);
    if (measures(text) <= width) return { lines: [text], size, weight };
    if (rows === 1 || size > maxWrapped) continue;
    const lines = [];
    let line = '';
    for (const word of words) {
      if (line && measures(line + word) > width) {
        if (/^[，。！？、；：）》」』】]$/u.test(word)) {
          const letters = Array.from(line.trimEnd());
          line = letters.pop();
          lines.push(letters.join('').trimEnd());
        } else {
          lines.push(line.trimEnd());
          line = '';
        }
      }
      line = (line + word).trimStart();
    }
    lines.push(line.trimEnd());
    if (lines.length <= rows && lines.every((row) => measures(row) <= width)) {
      return { lines, size, weight };
    }
  }
  return null;
}

export function validateEvent(values) {
  const context = document.createElement('canvas').getContext('2d');
  const settings = {};
  for (const field of fields) {
    const value = values[field.key].trim().replace(/\s+/gu, ' ');
    if (!value) return { field: field.key, error: '請填寫' + field.label + '。' };
    if (!fitText(context, value, field)) return { field: field.key, error: field.label + '太長，請縮短文字。' };
    settings[field.key] = value;
  }
  return { settings };
}

function paintText(context, layout, x, y, color) {
  const { lines, size, weight } = layout;
  context.font = font(weight, size);
  context.fillStyle = color;
  lines.forEach((line, index) => context.fillText(line, x, y + index * size * 1.12));
}

function paintPhoto(context, image, x, y, width, height) {
  const border = 4;
  const scale = Math.min((width - 2 * border) / image.naturalWidth, (height - 2 * border) / image.naturalHeight);
  const imageWidth = image.naturalWidth * scale;
  const imageHeight = image.naturalHeight * scale;
  context.fillStyle = INK;
  context.fillRect(x, y, width, height);
  context.drawImage(image, x + (width - imageWidth) / 2, y + (height - imageHeight) / 2, imageWidth, imageHeight);
}

export async function makeNewspaper(photos, mainIndex, edition, date) {
  const images = await Promise.all(photos.map(readFrame));
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d', { alpha: false });
  const layouts = Object.fromEntries(fields.map((field) => [field.key, fitText(context, edition[field.key], field)]));
  if (Object.values(layouts).some((layout) => !layout)) throw new Error('headline_does_not_fit');

  context.fillStyle = '#faf0dd';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = RED;
  context.fillRect(MARGIN, 54, COLUMN, 9);
  context.fillRect(MARGIN, 179, COLUMN, 3);
  context.textBaseline = 'middle';
  paintText(context, layouts.name, MARGIN, 125, INK);
  context.textAlign = 'right';
  context.font = font(700, 34);
  context.fillStyle = INK;
  context.fillText(date, WIDTH - MARGIN, 130);

  context.fillRect(MARGIN, 205, COLUMN, 216);
  context.textAlign = 'center';
  const gap = (layouts.headline.lines.length - 1) * layouts.headline.size * 1.12;
  paintText(context, layouts.headline, WIDTH / 2, 313 - gap / 2, '#ffd182');

  paintPhoto(context, images[mainIndex], MARGIN, 448, COLUMN, 916);
  const smallWidth = (COLUMN - 36) / 3;
  images.filter((_, index) => index !== mainIndex).forEach((image, index) => {
    paintPhoto(context, image, MARGIN + index * (smallWidth + 18), 1390, smallWidth, 294);
  });

  context.fillStyle = RED;
  context.fillRect(MARGIN, 1725, COLUMN, 3);
  context.textAlign = 'left';
  paintText(context, { lines: ['活動紀事'], size: 41, weight: 900 }, MARGIN, 1777, INK);
  paintText(context, layouts.description, MARGIN, 1841, INK);
  context.fillStyle = INK;
  context.fillRect(MARGIN, 1968, COLUMN, 4);
  context.fillRect(MARGIN, 1980, COLUMN, 1);
  return encodeCollage(canvas);
}
