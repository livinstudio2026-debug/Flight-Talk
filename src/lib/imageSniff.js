// Photos only: JPEG, PNG or WebP. We check the file's first bytes, not just what the browser says
// it is, so a renamed .exe or an SVG (which can carry scripts) is rejected.
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const baseImageMime = (type) => String(type ?? '').split(';')[0].trim().toLowerCase();
export const isAllowedImageMime = (type) => ALLOWED_MIME.has(baseImageMime(type));

/** 'jpeg' | 'png' | 'webp' | null */
export function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'png';
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'webp';
  return null;
}
