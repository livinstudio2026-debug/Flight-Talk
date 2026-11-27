import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/lib/db.js';
import { FlightRoom, Message, RateLimit, RoomMember, ROOM_STATUS, User } from '../src/models/index.js';
import { deleteVoiceAsset, isCloudinaryConfigured } from '../src/lib/cloudinary.js';
import { sniffAudioContainer, isAllowedAudioMime } from '../src/lib/audioSniff.js';
import { BASE, call, callForm, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-08-01';
const DEPARTURE = new Date('2099-08-01T12:00:00.000Z');
const CONFIGURED = isCloudinaryConfigured();
const SHORT = readFileSync(new URL('./fixtures/tone-2s.mp3', import.meta.url));
const LONG = readFileSync(new URL('./fixtures/tone-65s.mp3', import.meta.url));
const ghostId = String(new mongoose.Types.ObjectId());
const createdAssets = new Set();

const audioForm = (buffer, { type = 'audio/mpeg', name = 'voice.mp3', clientId, duration } = {}) => {
  const form = new FormData();
  form.append('audio', new Blob([buffer], { type }), name);
  if (clientId) form.append('clientId', clientId);
  if (duration !== undefined) form.append('duration', String(duration));
  return form;
};

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT12/ });
  const roomIds = rooms.map((r) => r._id);
  const voice = await Message.find({ roomId: { $in: roomIds }, type: 'VOICE' }).select('audioPublicId');
  for (const m of voice) createdAssets.add(m.audioPublicId);
  for (const id of createdAssets) await deleteVoiceAsset(id);
  createdAssets.clear();
  await Message.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await RateLimit.deleteMany({ key: { $regex: /^(login|msg|voice):/ } });
}

async function main() {
  section('0. Pure checks (no server needed)');
  check('mp3 (ID3) is recognised', sniffAudioContainer(SHORT) === 'mp3');
  check('webm header is recognised', sniffAudioContainer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0])) === 'webm');
  check('ogg header is recognised', sniffAudioContainer(Buffer.from('OggS\0\0\0\0\0\0\0\0')) === 'ogg');
  check('mp4/m4a header is recognised', sniffAudioContainer(Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0])) === 'mp4');
  check('plain text is rejected', sniffAudioContainer(Buffer.from('hello world, not audio')) === null);
  check('MIME with codecs is accepted', isAllowedAudioMime('audio/webm;codecs=opus'));
  check('image MIME is rejected', !isAllowedAudioMime('image/png'));

  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();
  await Message.syncIndexes();

  const u = {};
  for (const id of ['EMP001', 'EMP002', 'EMP101', 'EMP102', 'EMP103']) {
    u[id] = await User.findOne({ employeeId: id });
    if (!u[id]) {
      console.error(`Seed user ${id} missing. Run:  npm run seed`);
      process.exit(1);
    }
  }
  await cleanup();
  await User.updateMany({ employeeId: { $in: Object.keys(u) } }, { $set: { mustChangePassword: false, isActive: true } });

  const mkRoom = (flightNumber, extra = {}) =>
    FlightRoom.create({
      flightNumber,
      flightDate: DATE,
      origin: 'CJB',
      destination: 'DXB',
      scheduledDeparture: DEPARTURE,
      createdBy: u.EMP001._id,
      ...extra,
    });
  const assign = (room, user) => RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: u.EMP001._id });

  const roomA = await mkRoom('ZT12A');
  const roomB = await mkRoom('ZT12B', { status: ROOM_STATUS.ARCHIVED, archivedAt: new Date(), archivedBy: u.EMP001._id });
  await assign(roomA, u.EMP101);
  await assign(roomA, u.EMP102);
  await assign(roomB, u.EMP101);
  const [A, B] = [String(roomA._id), String(roomB._id)];

  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s103 = await loginAs('EMP103');
  const voicePath = (roomId) => `/api/rooms/${roomId}/messages/voice`;
  const upload = (roomId, jar, buffer, opts) => callForm(voicePath(roomId), { jar, form: audioForm(buffer, opts) });

  section('1. Unauthenticated and access');
  check('upload without login -> 401', (await upload(A, undefined, SHORT)).status === 401);
  check('media without login -> 401', (await call(`/api/media/${ghostId}`)).status === 401);
  check('unassigned staff upload -> 404', (await upload(A, s103.jar, SHORT)).status === 404);
  check('unknown room upload -> 404', (await upload(ghostId, s101.jar, SHORT)).status === 404);
  check('staff upload to archived room -> 404', (await upload(B, s101.jar, SHORT)).status === 404);
  check('manager upload to archived room -> 409', (await upload(B, mgr.jar, SHORT)).status === 409);
  check('supervisor upload to archived room -> 409', (await upload(B, sup.jar, SHORT)).status === 409);

  section('2. Validation (rejected before anything is stored)');
  const countBefore = await Message.countDocuments({ roomId: roomA._id });
  const noFile = new FormData();
  noFile.append('clientId', 'abcdefgh1234');
  check('no audio field -> 400', (await callForm(voicePath(A), { jar: s101.jar, form: noFile })).status === 400);
  check('empty file -> 400', (await upload(A, s101.jar, Buffer.alloc(0))).status === 400);
  check('image MIME -> 415', (await upload(A, s101.jar, SHORT, { type: 'image/png', name: 'x.png' })).status === 415);
  check('text disguised as audio -> 415', (await upload(A, s101.jar, Buffer.from('this is definitely not audio data'), { type: 'audio/mpeg' })).status === 415);
  check('file over 2 MB -> 413', (await upload(A, s101.jar, Buffer.alloc(2 * 1024 * 1024 + 1, 0x49), { type: 'audio/mpeg' })).status === 413);
  check('bad clientId -> 400', (await upload(A, s101.jar, SHORT, { clientId: 'no spaces' })).status === 400);
  check('client duration over 62s -> 400', (await upload(A, s101.jar, SHORT, { duration: 120 })).status === 400);
  const json415 = await call(voicePath(A), { method: 'POST', jar: s101.jar, body: { x: 1 } });
  check('JSON body instead of form data -> 415', json415.status === 415, json415.status);
  check('nothing was saved by the rejected uploads', (await Message.countDocuments({ roomId: roomA._id })) === countBefore);

  section('3. Media route access');
  check('unknown message id -> 404', (await call(`/api/media/${ghostId}`, { jar: s101.jar })).status === 404);
  check('malformed message id -> 404', (await call('/api/media/not-an-id', { jar: s101.jar })).status === 404);
  const textMsg = await Message.create({ roomId: roomA._id, senderId: u.EMP101._id, type: 'TEXT', body: 'plain' });
  check('a TEXT message id -> 404', (await call(`/api/media/${textMsg._id}`, { jar: s101.jar })).status === 404);

  if (!CONFIGURED) {
    section('4. Upload, playback, limits');
    console.log('  (skipped: CLOUDINARY_* keys not set in .env.local)');
    const res = await upload(A, s101.jar, SHORT);
    check('valid upload without Cloudinary keys -> 503 (clean message, nothing saved)', res.status === 503 && (await Message.countDocuments({ roomId: roomA._id, type: 'VOICE' })) === 0, res.status);
    return;
  }

  section('4. Upload');
  let r = await upload(A, s101.jar, SHORT, { clientId: 'voice-test-0001', duration: 2 });
  check('assigned staff upload -> 201', r.status === 201, `${r.status} ${r.text.slice(0, 200)}`);
  const msg = r.json?.message;
  check('type is VOICE, created:true', msg?.type === 'VOICE' && r.json?.created === true);
  check('duration comes back (about 2 s)', msg?.audioDuration > 1 && msg.audioDuration < 3.5, msg?.audioDuration);
  check('sender name, role and time are present', msg?.sender?.name === u.EMP101.name && msg.sender.role === 'STAFF' && Boolean(msg.createdAt));
  check('response never exposes the Cloudinary public id or a URL', !/audioPublicId|cloudinary|http/i.test(r.text), r.text.slice(0, 200));
  const row = await Message.findById(msg?.id);
  check('row stores audioPublicId under flight-talk/voice/', row?.audioPublicId?.startsWith('flight-talk/voice/') && row.body === '', row?.audioPublicId);
  if (row?.audioPublicId) createdAssets.add(row.audioPublicId);

  const again = await upload(A, s101.jar, SHORT, { clientId: 'voice-test-0001', duration: 2 });
  check('same clientId again -> 200 created:false, same id', again.status === 200 && again.json?.created === false && again.json.message.id === msg?.id);
  check('only one voice row exists', (await Message.countDocuments({ roomId: roomA._id, type: 'VOICE' })) === 1);

  const listed = await call(`/api/rooms/${A}/messages`, { jar: s101.jar });
  const inList = listed.json?.messages?.find((x) => x.id === msg?.id);
  check('voice message shows in chat history with its duration', inList?.type === 'VOICE' && inList.audioDuration === msg?.audioDuration);

  const mp = await upload(A, mgr.jar, SHORT, { duration: 2 });
  check('manager can send a voice note in any room -> 201', mp.status === 201, mp.status);
  if (mp.json?.message?.id) {
    const mr = await Message.findById(mp.json.message.id);
    if (mr?.audioPublicId) createdAssets.add(mr.audioPublicId);
  }

  section('5. Too long');
  const countLong = await Message.countDocuments({ roomId: roomA._id, type: 'VOICE' });
  r = await upload(A, s101.jar, LONG);
  check('65-second recording -> 400 (length read from Cloudinary, not the client)', r.status === 400, `${r.status} ${r.text.slice(0, 160)}`);
  r = await upload(A, s101.jar, LONG, { duration: 5 });
  check('lying about the length does not help -> 400', r.status === 400, r.status);
  check('nothing was saved for the long ones', (await Message.countDocuments({ roomId: roomA._id, type: 'VOICE' })) === countLong);

  section('6. Playback through /api/media');
  const media = (jar) => call(`/api/media/${msg.id}`, { jar });
  r = await media(s101.jar);
  const location = r.headers.get('location') ?? '';
  check('assigned staff -> 302', r.status === 302, r.status);
  check('redirects to a SIGNED authenticated Cloudinary URL', /res\.cloudinary\.com/.test(location) && /\/video\/authenticated\/s--[\w-]+--\//.test(location), location);
  check('redirect is not cacheable', /no-store/.test(r.headers.get('cache-control') ?? ''));
  const unsigned = location.replace(/\/s--[\w-]+--\//, '/');
  const bare = await fetch(unsigned, { method: 'HEAD' });
  check('the same URL WITHOUT the signature is refused by Cloudinary', bare.status >= 400, bare.status);
  const signedGet = await fetch(location, { headers: { Range: 'bytes=0-99' } });
  check('signed URL plays (200/206 audio)', [200, 206].includes(signedGet.status) && /audio|video|octet/.test(signedGet.headers.get('content-type') ?? ''), `${signedGet.status} ${signedGet.headers.get('content-type')}`);
  check('manager -> 302', (await media(mgr.jar)).status === 302);
  check('supervisor -> 302', (await media(sup.jar)).status === 302);
  check('unassigned staff -> 403', (await media(s103.jar)).status === 403);
  await RoomMember.updateOne({ roomId: roomA._id, userId: u.EMP101._id }, { $set: { removedAt: new Date() } });
  check('removed staff -> 403 immediately', (await media(s101.jar)).status === 403);
  await RoomMember.updateOne({ roomId: roomA._id, userId: u.EMP101._id }, { $set: { removedAt: null } });
  check('re-assigned staff -> 302 again', (await media(s101.jar)).status === 302);

  section('7. Rate limit (10 voice notes per minute per person per room)');
  const burst = [];
  for (let i = 0; i < 12; i += 1) burst.push((await upload(A, mgr.jar, SHORT, { duration: 2 })).status);
  check('first ones accepted, later ones -> 429', burst.includes(429) && burst[0] === 201, burst.join());
  const created = await Message.find({ roomId: roomA._id, type: 'VOICE' }).select('audioPublicId');
  for (const m of created) createdAssets.add(m.audioPublicId);
}

process.on('SIGINT', async () => {
  console.log('\nInterrupted: cleaning up...');
  try {
    await cleanup();
  } finally {
    process.exit(1);
  }
});

main()
  .catch((error) => {
    state.failed += 1;
    console.error('\nTest run crashed:', error);
  })
  .finally(async () => {
    try {
      await cleanup();
    } catch (error) {
      console.error('Cleanup failed:', error.message);
    }
    await disconnectDB().catch(() => {});
    console.log(`\n${state.failed === 0 ? 'ALL PASSED' : 'FAILURES'}: ${state.passed} passed, ${state.failed} failed`);
    process.exit(state.failed === 0 ? 0 : 1);
  });
