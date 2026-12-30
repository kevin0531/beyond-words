export interface CompressOptions {
  maxDimension?: number;
  quality?: number;
  maxDataUrlChars?: number;
}

/**
 * Compresses an uploaded or camera-captured image into a lightweight JPEG
 * data URL (~35-95 KB) suitable for fast WebRTC P2P sync and IndexedDB storage.
 */
export async function compressImageFile(
  file: File,
  options: CompressOptions = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? 760;
  const initialQuality = options.quality ?? 0.72;
  const maxDataUrlChars = options.maxDataUrlChars ?? 135_000; // ~100 KB binary

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('無法讀取圖片檔案'));
      }
    };
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('圖片格式無法解析'));
    element.src = dataUrl;
  });

  const renderAt = (maxDim: number, quality: number): string => {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    ctx.fillStyle = '#141923';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  };

  let result = renderAt(maxDimension, initialQuality);
  if (result.length > maxDataUrlChars) {
    result = renderAt(Math.min(maxDimension, 640), 0.62);
  }
  if (result.length > maxDataUrlChars) {
    result = renderAt(520, 0.54);
  }
  return result;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入圖片'));
    img.src = src;
  });
}
