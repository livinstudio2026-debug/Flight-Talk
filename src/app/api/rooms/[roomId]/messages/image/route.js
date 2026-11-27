import { ApiError, json, validate } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toMessage } from '@/lib/dto';
import { isAllowedImageMime, sniffImage } from '@/lib/imageSniff';
import { IMAGE_MAX_BYTES, imageFieldsSchema } from '@/lib/validators/image';
import { sendImageMessage } from '@/services/imageService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OVERHEAD_BYTES = 64 * 1024;

// Send a photo (multipart/form-data: "image" file + optional "clientId"). ACTIVE rooms only.
// 201 when saved, 200 with created:false when the same clientId was already saved (a retry).
export const POST = withAuth(
  async (request, { user, room }) => {
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > IMAGE_MAX_BYTES + OVERHEAD_BYTES) {
      throw new ApiError(413, 'Photo is too large (max 4 MB)');
    }

    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new ApiError(415, 'Send the photo as multipart/form-data');
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      throw new ApiError(400, 'Request body must be valid form data');
    }

    const file = form.get('image');
    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
      throw new ApiError(400, 'An "image" file is required');
    }
    if (file.size === 0) throw new ApiError(400, 'The photo is empty');
    if (file.size > IMAGE_MAX_BYTES) throw new ApiError(413, 'Photo is too large (max 4 MB)');
    if (!isAllowedImageMime(file.type)) {
      throw new ApiError(415, 'Unsupported image format (use JPEG, PNG or WebP)');
    }

    const fields = {};
    for (const [key, value] of form.entries()) {
      if (key !== 'image' && typeof value === 'string' && value !== '') fields[key] = value;
    }
    const { clientId, replyTo } = validate(imageFieldsSchema, fields);

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!sniffImage(buffer)) {
      throw new ApiError(415, 'This file does not look like a JPEG, PNG or WebP photo');
    }

    const { message, created } = await sendImageMessage(user, room, { buffer, clientId, replyTo });
    return json({ message: toMessage(message), created }, created ? 201 : 200);
  },
  { room: { param: 'roomId', write: true } },
);
