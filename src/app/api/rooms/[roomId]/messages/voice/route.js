import { ApiError, json, validate } from '@/lib/http';
import { withAuth } from '@/lib/withAuth';
import { toMessage } from '@/lib/dto';
import { isAllowedAudioMime, sniffAudioContainer } from '@/lib/audioSniff';
import { VOICE_MAX_BYTES, voiceFieldsSchema } from '@/lib/validators/voice';
import { sendVoiceMessage } from '@/services/voiceService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const OVERHEAD_BYTES = 64 * 1024;

export const POST = withAuth(
  async (request, { user, room }) => {
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > VOICE_MAX_BYTES + OVERHEAD_BYTES) {
      throw new ApiError(413, 'Voice note is too large (max 2 MB)');
    }

    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new ApiError(415, 'Send the voice note as multipart/form-data');
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      throw new ApiError(400, 'Request body must be valid form data');
    }

    const file = form.get('audio');
    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
      throw new ApiError(400, 'An "audio" file is required');
    }
    if (file.size === 0) throw new ApiError(400, 'The recording is empty');
    if (file.size > VOICE_MAX_BYTES) throw new ApiError(413, 'Voice note is too large (max 2 MB)');
    if (!isAllowedAudioMime(file.type)) {
      throw new ApiError(415, 'Unsupported audio format (use webm, ogg, mp3 or m4a)');
    }

    const fields = {};
    for (const [key, value] of form.entries()) {
      if (key !== 'audio' && typeof value === 'string' && value !== '') fields[key] = value;
    }
    const { clientId, duration, replyTo } = validate(voiceFieldsSchema, fields);

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!sniffAudioContainer(buffer)) {
      throw new ApiError(415, 'This file does not look like a supported audio recording');
    }

    const { message, created } = await sendVoiceMessage(user, room, {
      buffer,
      clientId,
      clientDuration: duration,
      replyTo,
    });
    return json({ message: toMessage(message), created }, created ? 201 : 200);
  },
  { room: { param: 'roomId', write: true } },
);
