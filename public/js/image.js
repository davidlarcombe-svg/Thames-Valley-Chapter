// Shrinks a photo picked on a phone to a sensible size before it is saved (phone photos are several MB).
// Browser only.

/** Returns { blob, dataUrl } as a JPEG no bigger than maxEdge pixels on its longest side. */
export async function shrinkPhoto(file, { maxEdge = 1200, quality = 0.8 } = {}) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Please choose a photo.');
  if (file.size > 30 * 1024 * 1024) throw new Error('That photo is too large.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    bitmap = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That file isn't a photo this device can read."));
      img.src = URL.createObjectURL(file);
    });
  }
  const w = bitmap.width || bitmap.naturalWidth;
  const h = bitmap.height || bitmap.naturalHeight;
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error("Couldn't prepare that photo.");
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return { blob, dataUrl };
}
