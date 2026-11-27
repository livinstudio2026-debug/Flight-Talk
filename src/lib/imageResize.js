// Browser-side: shrink a photo before upload so it is quick on a ground-staff phone connection and
// always under the server's 4 MB limit. Re-drawing the picture also drops its hidden metadata
// (EXIF, including GPS location). Output is always JPEG.

export const MAX_EDGE = 1600;
const HARD_LIMIT_BYTES = 3.5 * 1024 * 1024;
const FORMAT_ERROR = 'This photo could not be read. Use a JPEG, PNG or WebP picture.';

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

const readAsDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** File from the picker -> { blob, width, height, dataUrl } ready to upload. Throws Error with a friendly message. */
export async function prepareImage(file) {
  if (!file || !/^image\//i.test(file.type)) throw new Error('Choose a photo (JPEG, PNG or WebP).');

  let source;
  try {
    source = await decode(file);
  } catch {
    throw new Error(FORMAT_ERROR);
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // PNG transparency -> white (JPEG has none)
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  if (typeof source.close === 'function') source.close();

  let blob = await toBlob(canvas, 0.85);
  if (blob && blob.size > HARD_LIMIT_BYTES) blob = await toBlob(canvas, 0.6);
  if (!blob || blob.size > HARD_LIMIT_BYTES) throw new Error('This photo is too large. Try a smaller one.');

  return { blob, width, height, dataUrl: await readAsDataUrl(blob) };
}
