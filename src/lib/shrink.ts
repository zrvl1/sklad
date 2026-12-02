/** Зменшити фото в браузері до 1600 px по довшій стороні, JPEG 85% — швидше вантажиться і менше місця */
export async function shrink(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.85));
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

/**
 * Фото товару для сайтів і реклами: квадрат 1200×1200 на білому фоні.
 * whiten — освітлити сіруватий фон із фотобокса (підтягнути рівні так, щоб фон став білим, і прибрати майже-білі плями);
 * товар обрізається по краях і займає ~85% кадру (так рекомендує Google Покупки).
 */
export async function squareProduct(file: File, opts: { size?: number; whiten?: boolean } = {}): Promise<File> {
  const size = opts.size ?? 1200;
  const bmp = await createImageBitmap(file);
  const k0 = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k0);
  const h = Math.round(bmp.height * k0);
  const src = document.createElement("canvas");
  src.width = w;
  src.height = h;
  const sctx = src.getContext("2d", { willReadFrequently: true })!;
  sctx.fillStyle = "#fff";
  sctx.fillRect(0, 0, w, h);
  sctx.drawImage(bmp, 0, 0, w, h);
  const img = sctx.getImageData(0, 0, w, h);
  const d = img.data;
  const lum = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

  // фон = медіана яскравості по краях кадру
  const edge: number[] = [];
  const step = Math.max(1, Math.round(Math.min(w, h) / 200));
  for (let x = 0; x < w; x += step) edge.push(lum((0 * w + x) * 4), lum(((h - 1) * w + x) * 4));
  for (let y = 0; y < h; y += step) edge.push(lum((y * w + 0) * 4), lum((y * w + w - 1) * 4));
  edge.sort((a, b) => a - b);
  const bg = edge[Math.floor(edge.length / 2)] || 255;

  if (opts.whiten !== false && bg > 110 && bg < 250) {
    const gain = Math.min(1.9, 252 / bg);
    for (let i = 0; i < d.length; i += 4) {
      const r = Math.min(255, d[i] * gain);
      const g = Math.min(255, d[i + 1] * gain);
      const b = Math.min(255, d[i + 2] * gain);
      // майже білий (фон, світлі плями) → чисто білий
      if (r > 238 && g > 238 && b > 238) {
        d[i] = d[i + 1] = d[i + 2] = 255;
      } else {
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
      }
    }
    sctx.putImageData(img, 0, 0);
  }

  // межі товару: рядки/стовпці, де достатньо «не білих» пікселів
  const dark = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return 255 - Math.min(d[i], d[i + 1], d[i + 2]) > 28;
  };
  const minRun = (n: number) => Math.max(2, Math.round(n * 0.004));
  let top = 0,
    bottom = h - 1,
    left = 0,
    right = w - 1;
  const rowDark = (y: number) => {
    let c = 0;
    for (let x = 0; x < w; x += 2) if (dark(x, y)) c++;
    return c >= minRun(w / 2);
  };
  const colDark = (x: number) => {
    let c = 0;
    for (let y = 0; y < h; y += 2) if (dark(x, y)) c++;
    return c >= minRun(h / 2);
  };
  while (top < h - 1 && !rowDark(top)) top++;
  while (bottom > top && !rowDark(bottom)) bottom--;
  while (left < w - 1 && !colDark(left)) left++;
  while (right > left && !colDark(right)) right--;
  let bw = right - left + 1;
  let bh = bottom - top + 1;
  if (bw < w * 0.05 || bh < h * 0.05) {
    // не знайшли товар — беремо весь кадр
    left = 0;
    top = 0;
    bw = w;
    bh = h;
  }

  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const octx = out.getContext("2d")!;
  octx.fillStyle = "#fff";
  octx.fillRect(0, 0, size, size);
  const fit = (size * 0.86) / Math.max(bw, bh);
  const dw = Math.round(bw * fit);
  const dh = Math.round(bh * fit);
  octx.imageSmoothingQuality = "high";
  octx.drawImage(src, left, top, bw, bh, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
  const blob: Blob = await new Promise((res) => out.toBlob((b) => res(b!), "image/jpeg", 0.88));
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}
