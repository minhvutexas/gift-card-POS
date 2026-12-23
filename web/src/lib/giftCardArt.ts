import JsBarcode from 'jsbarcode';

/**
 * Shareable gift card image (PNG), drawn on a canvas — our own art, no stock photos.
 * Credit-card proportions (1.586 : 1). Layout, in a 1500 × 946 space:
 *  - ribbon cross + bow on the left
 *  - salon name, "Gift Card", amount on the right
 *  - white panel at the bottom right with the Code 128 barcode + card number
 *  - To / message and the balance-check link at the bottom left
 */
export const CARD_W = 1500;
export const CARD_H = 946;

export type DesignId = 'ribbon' | 'midnight' | 'blush' | 'mint';

interface Design {
  name: string;
  bg: string;
  ribbon: string;
  ribbonDark: string;
  ribbonLight: string;
  title: string;
  text: string;
  muted: string;
  border: string;
  footer: string;
}

export const DESIGNS: Record<DesignId, Design> = {
  ribbon: { name: 'Red', bg: '#fbfbfa', ribbon: '#d92b2b', ribbonDark: '#a51d1f', ribbonLight: '#ee5a52', title: '#3f3f46', text: '#18181b', muted: '#52525b', border: '#e4e4e7', footer: '#f1f1f2' },
  midnight: { name: 'Gold', bg: '#18181b', ribbon: '#c9a24a', ribbonDark: '#9c7a2e', ribbonLight: '#e2c278', title: '#f4e6c3', text: '#ffffff', muted: '#d4d4d8', border: '#27272a', footer: '#26262a' },
  blush: { name: 'Blush', bg: '#f9e4e4', ribbon: '#ffffff', ribbonDark: '#ead0d0', ribbonLight: '#ffffff', title: '#7a2e3b', text: '#3b1219', muted: '#6b3a43', border: '#efcfcf', footer: '#f3d2d4' },
  mint: { name: 'Mint', bg: '#0f766e', ribbon: '#f5f5f4', ribbonDark: '#cfd8d6', ribbonLight: '#ffffff', title: '#ffffff', text: '#ffffff', muted: '#ccfbf1', border: '#115e59', footer: '#115e59' },
};

export interface GiftCardImage {
  design: DesignId;
  salon: string;
  amount: string; // already formatted, e.g. "$100.00"
  cardNumber: string;
  balanceUrl: string; // e.g. "giftcards.unijv.com/k/amazing-salon"
  expires?: string | null; // formatted date
  to?: string;
  message?: string;
}

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const SCRIPT = '"Snell Roundhand", "Apple Chancery", "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive';

/* Bow geometry is drawn around (345, 295) and shifted up by BOW_DY. */
const RIBBON_X = 300;
const BOW_DY = -60;
const RIBBON_Y = 250 + BOW_DY;
export const FOOTER_Y = 650;
const RIBBON_W = 92;
const BOW = {
  tailL: 'M332 300 L238 500 L276 486 L292 530 L366 318 Z',
  tailR: 'M358 300 L456 494 L416 484 L404 528 L326 318 Z',
  loopL: 'M345 295 C292 208 168 168 146 232 C128 288 214 336 345 295 Z',
  loopR: 'M345 295 C398 208 522 168 544 232 C562 288 476 336 345 295 Z',
  foldL: 'M345 295 C300 252 222 236 204 262 C236 284 292 296 345 295 Z',
  foldR: 'M345 295 C390 252 468 236 486 262 C454 284 398 296 345 295 Z',
  shineL: 'M300 236 C262 208 196 192 176 222 C206 210 254 218 300 236 Z',
  shineR: 'M390 236 C428 208 494 192 514 222 C484 210 436 218 390 236 Z',
};

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shrinks the font until the text fits maxWidth. Returns the size used. */
function fitText(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, min: number, maxWidth: number) {
  let px = start;
  ctx.font = font(px);
  while (px > min && ctx.measureText(text).width > maxWidth) {
    px -= 2;
    ctx.font = font(px);
  }
  return px;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth) line = next;
    else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ') !== lines.join(' ')) {
    let last = lines[maxLines - 1]!;
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

/** Draws only the art (background, ribbon, bow) — used for previews and the full card. */
export function drawArt(ctx: CanvasRenderingContext2D, d: Design) {
  ctx.fillStyle = d.bg;
  roundRect(ctx, 0, 0, CARD_W, CARD_H, 48);
  ctx.fill();
  ctx.save();
  roundRect(ctx, 0, 0, CARD_W, CARD_H, 48);
  ctx.clip();
  // ribbon cross, with a thin darker edge
  ctx.fillStyle = d.ribbon;
  ctx.fillRect(RIBBON_X, 0, RIBBON_W, CARD_H);
  ctx.fillRect(0, RIBBON_Y, CARD_W, RIBBON_W);
  ctx.fillStyle = d.ribbonDark;
  ctx.fillRect(RIBBON_X + RIBBON_W - 8, 0, 8, CARD_H);
  ctx.fillRect(0, RIBBON_Y + RIBBON_W - 8, CARD_W, 8);
  ctx.fillStyle = d.ribbonLight;
  ctx.fillRect(RIBBON_X + 10, 0, 6, CARD_H);
  ctx.fillRect(0, RIBBON_Y + 10, CARD_W, 6);
  // footer band: the ribbon tucks under it
  ctx.fillStyle = d.footer;
  ctx.fillRect(0, FOOTER_Y, CARD_W, CARD_H - FOOTER_Y);
  // bow
  const fill = (p: string, c: string) => {
    ctx.fillStyle = c;
    ctx.fill(new Path2D(p));
  };
  ctx.save();
  ctx.translate(0, BOW_DY);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  fill(BOW.tailL, d.ribbonDark);
  fill(BOW.tailR, d.ribbon);
  fill(BOW.loopL, d.ribbon);
  fill(BOW.loopR, d.ribbon);
  ctx.restore();
  fill(BOW.foldL, d.ribbonDark);
  fill(BOW.foldR, d.ribbonDark);
  fill(BOW.shineL, d.ribbonLight);
  fill(BOW.shineR, d.ribbonLight);
  // knot
  ctx.fillStyle = d.ribbonDark;
  roundRect(ctx, 318, 262, 54, 66, 16);
  ctx.fill();
  ctx.fillStyle = d.ribbon;
  roundRect(ctx, 324, 266, 42, 58, 13);
  ctx.fill();
  ctx.restore();
  ctx.restore();
  // edge
  ctx.strokeStyle = d.border;
  ctx.lineWidth = 3;
  roundRect(ctx, 1.5, 1.5, CARD_W - 3, CARD_H - 3, 47);
  ctx.stroke();
}

/** Renders the full card. `scale` 1 = 1500 × 946 px. */
export function renderGiftCard(o: GiftCardImage, scale = 1): HTMLCanvasElement {
  const d = DESIGNS[o.design];
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(CARD_W * scale);
  canvas.height = Math.round(CARD_H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  drawArt(ctx, d);

  const R = 1410; // right text edge
  const L = 660; // right column start
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'right';

  // salon name
  ctx.fillStyle = d.text;
  fitText(ctx, o.salon, (px) => `700 ${px}px ${SANS}`, 52, 28, R - L);
  ctx.fillText(o.salon, R, 128);

  // "Gift Card" in script
  ctx.fillStyle = d.title;
  ctx.font = `italic 400 132px ${SCRIPT}`;
  ctx.fillText('Gift Card', R, 410);

  // amount
  ctx.fillStyle = d.text;
  fitText(ctx, o.amount, (px) => `800 ${px}px ${SANS}`, 120, 60, R - L);
  ctx.fillText(o.amount, R, 560);
  if (o.expires) {
    ctx.fillStyle = d.muted;
    ctx.font = `500 30px ${SANS}`;
    ctx.fillText(`Expires ${o.expires}`, R, 608);
  }

  // barcode panel
  const px0 = 760;
  const py0 = FOOTER_Y + 34;
  const pw = R - px0;
  const ph = 230;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, px0, py0, pw, ph, 22);
  ctx.fill();
  const bc = document.createElement('canvas');
  try {
    JsBarcode(bc, o.cardNumber, { format: 'CODE128', width: 4, height: 120, margin: 0, displayValue: false, background: '#ffffff', lineColor: '#000000' });
    const maxW = pw - 60;
    const w = Math.min(maxW, bc.width);
    const h = 120;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bc, px0 + (pw - w) / 2, py0 + 28, w, h);
    ctx.imageSmoothingEnabled = true;
  } catch {
    /* number below is still readable */
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#18181b';
  fitText(ctx, o.cardNumber, (px) => `700 ${px}px ui-monospace, Menlo, Consolas, monospace`, 46, 24, pw - 40);
  ctx.fillText(o.cardNumber, px0 + pw / 2, py0 + 198);

  // bottom-left: to / message / balance link
  ctx.textAlign = 'left';
  const LX = 90;
  const LW = px0 - LX - 50;
  let y = FOOTER_Y + 66;
  if (o.to?.trim()) {
    ctx.fillStyle = d.text;
    fitText(ctx, `For ${o.to.trim()}`, (px) => `700 ${px}px ${SANS}`, 44, 26, LW);
    ctx.fillText(`For ${o.to.trim()}`, LX, y);
    y += 46;
  }
  if (o.message?.trim()) {
    ctx.fillStyle = d.muted;
    ctx.font = `italic 400 28px ${SANS}`;
    for (const line of wrap(ctx, o.message, LW, 2)) {
      ctx.fillText(line, LX, y);
      y += 36;
    }
  }
  ctx.fillStyle = d.muted;
  ctx.font = `500 26px ${SANS}`;
  ctx.fillText('Check your balance', LX, 856);
  ctx.fillStyle = d.text;
  fitText(ctx, o.balanceUrl, (px) => `700 ${px}px ${SANS}`, 30, 18, LW);
  ctx.fillText(o.balanceUrl, LX, 896);
  return canvas;
}

export function canvasToBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image'))), 'image/png'));
}
