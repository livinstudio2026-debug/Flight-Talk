import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';

const VOICE_FOLDER = 'flight-talk/voice';
const IMAGE_FOLDER = 'flight-talk/images';
const DELIVERY_FORMAT = 'mp3';
const THUMB_WIDTH = 480;

export function isCloudinaryConfigured() {
  return Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
}

function client() {
  if (!isCloudinaryConfigured()) return null;
  if (!globalThis.__flightTalkCloudinaryReady) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    globalThis.__flightTalkCloudinaryReady = true;
  }
  return cloudinary;
}

export function uploadVoiceBuffer(buffer) {
  const sdk = client();
  if (!sdk) return Promise.reject(new Error('Cloudinary is not configured'));
  return new Promise((resolve, reject) => {
    const stream = sdk.uploader.upload_stream(
      {
        resource_type: 'video',
        type: 'authenticated',
        public_id: `${VOICE_FOLDER}/${randomUUID()}`,
        overwrite: false,
      },
      (error, result) => (error || !result ? reject(error ?? new Error('Empty upload result')) : resolve(result)),
    );
    stream.end(buffer);
  });
}

export async function deleteVoiceAsset(publicId) {
  const sdk = client();
  if (!sdk || !publicId) return false;
  try {
    await sdk.uploader.destroy(publicId, {
      resource_type: 'video',
      type: 'authenticated',
      invalidate: true,
    });
    return true;
  } catch (error) {
    console.error('[cloudinary] failed to delete asset:', error?.message ?? error);
    return false;
  }
}

export function signedVoiceUrl(publicId) {
  const sdk = client();
  if (!sdk) return null;
  return sdk.url(publicId, {
    resource_type: 'video',
    type: 'authenticated',
    sign_url: true,
    secure: true,
    format: DELIVERY_FORMAT,
  });
}

export function uploadImageBuffer(buffer) {
  const sdk = client();
  if (!sdk) return Promise.reject(new Error('Cloudinary is not configured'));
  return new Promise((resolve, reject) => {
    const stream = sdk.uploader.upload_stream(
      {
        resource_type: 'image',
        type: 'authenticated',
        public_id: `${IMAGE_FOLDER}/${randomUUID()}`,
        overwrite: false,
      },
      (error, result) => (error || !result ? reject(error ?? new Error('Empty upload result')) : resolve(result)),
    );
    stream.end(buffer);
  });
}

export async function deleteImageAsset(publicId) {
  const sdk = client();
  if (!sdk || !publicId) return false;
  try {
    await sdk.uploader.destroy(publicId, { resource_type: 'image', type: 'authenticated', invalidate: true });
    return true;
  } catch (error) {
    console.error('[cloudinary] failed to delete image:', error?.message ?? error);
    return false;
  }
}

/** Signed link to the image. `thumb: true` gives a small version for the chat bubble. */
export function signedImageUrl(publicId, { thumb = false } = {}) {
  const sdk = client();
  if (!sdk) return null;
  return sdk.url(publicId, {
    resource_type: 'image',
    type: 'authenticated',
    sign_url: true,
    secure: true,
    ...(thumb ? { transformation: [{ width: THUMB_WIDTH, crop: 'limit', quality: 'auto', fetch_format: 'auto' }] } : {}),
  });
}
