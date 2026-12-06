export async function cropAndCompressFaceIcon(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPG, PNG, or WebP).');
  }

  const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode the selected image.'));
    };
    img.src = url;
  });

  const size = 180;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable.');
  }

  // Center-crop to a clean square
  const minDim = Math.min(bitmap.naturalWidth, bitmap.naturalHeight);
  const sx = (bitmap.naturalWidth - minDim) / 2;
  const sy = (bitmap.naturalHeight - minDim) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Clip into a plump heart shape matching the app emblem
  const s = size / 256;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(128 * s, 48 * s);
  ctx.bezierCurveTo(108 * s, 12 * s, 14 * s, 12 * s, 14 * s, 90 * s);
  ctx.bezierCurveTo(14 * s, 156 * s, 72 * s, 204 * s, 128 * s, 244 * s);
  ctx.bezierCurveTo(184 * s, 204 * s, 242 * s, 156 * s, 242 * s, 90 * s);
  ctx.bezierCurveTo(242 * s, 12 * s, 148 * s, 12 * s, 128 * s, 48 * s);
  ctx.closePath();
  ctx.clip();

  ctx.drawImage(bitmap, sx, sy, minDim, minDim, 0, 0, size, size);
  ctx.restore();

  // Crisp emerald heart border
  ctx.beginPath();
  ctx.moveTo(128 * s, 48 * s);
  ctx.bezierCurveTo(108 * s, 12 * s, 14 * s, 12 * s, 14 * s, 90 * s);
  ctx.bezierCurveTo(14 * s, 156 * s, 72 * s, 204 * s, 128 * s, 244 * s);
  ctx.bezierCurveTo(184 * s, 204 * s, 242 * s, 156 * s, 242 * s, 90 * s);
  ctx.bezierCurveTo(242 * s, 12 * s, 148 * s, 12 * s, 128 * s, 48 * s);
  ctx.closePath();
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  const dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length <= 78000) {
    return dataUrl;
  }
  return canvas.toDataURL('image/webp', 0.85);
}

const DEFAULT_FAVICON_URL = '/assets/son-heart-icon.png?v=2';

export function updateBrowserFavicon(iconDataUrl?: string): void {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = iconDataUrl || DEFAULT_FAVICON_URL;
}
