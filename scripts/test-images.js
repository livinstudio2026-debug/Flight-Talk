import { deflateSync, crc32 } from 'node:zlib';
import mongoose from 'mongoose';
import { connectDB } from '../src/lib/db.js';
import { FlightRoom, Message, RateLimit, RoomMember, ROOM_STATUS, User } from '../src/models/index.js';
import { deleteImageAsset, isCloudinaryConfigured } from '../src/lib/cloudinary.js';
import { isAllowedImageMime, sniffImage } from '../src/lib/imageSniff.js';
import { BASE, call, callForm, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-10-01';
const DEPARTURE = new Date('2099-10-01T12:00:00.000Z');
const CONFIGURED = isCloudinaryConfigured();
const ghostId = String(new mongoose.Types.ObjectId());
const createdAssets = new Set();

/** A real, valid PNG (solid colour) built in memory, so the test needs no fixture files. */
function makePng(width = 16, height = 12) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x55)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = makePng();

const imageForm = (buffer, { type = 'image/png', name = 'photo.png', clientId, field = 'image' } = {}) => {
  const form = new FormData();
  form.append(field, new Blob([buffer], { type }), name);
  if (clientId) form.append('clientId', clientId);
  return form;
};

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT14/ });
  const roomIds = rooms.map((r) => r._id);
  const images = await Message.find({ roomId: { $in: roomIds }, type: 'IMAGE' }).select('imagePublicId');
  for (const m of images) createdAssets.add(m.imagePublicId);
  for (const id of createdAssets) await deleteImageAsset(id);
  createdAssets.clear();
  await Message.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await RateLimit.deleteMany({ key: { $regex: /^(login|msg|img):/ } });
}

async function main() {
  section('0. Pure checks (no server needed)');
  check('PNG is recognised', sniffImage(PNG) === 'png');
  check('JPEG header is recognised', sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])) === 'jpeg');
  check('WebP header is recognised', sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')) === 'webp');
  check('SVG text is rejected', sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')) === null);
  check('plain text is rejected', sniffImage(Buffer.from('definitely not an image')) === null);
  check('GIF is rejected (photos only)', sniffImage(Buffer.from('GIF89a\x01\0\x01\0\0\0\0\0')) === null);
  check('image MIME types: jpeg/png/webp ok, svg/gif/audio not', isAllowedImageMime('image/jpeg') && isAllowedImageMime('image/png') && isAllowedImageMime('image/webp') && !isAllowedImageMime('image/svg+xml') && !isAllowedImageMime('image/gif') && !isAllowedImageMime('audio/mpeg'));

  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();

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

  const roomA = await mkRoom('ZT14A');
  const roomB = await mkRoom('ZT14B', { status: ROOM_STATUS.ARCHIVED, archivedAt: new Date(), archivedBy: u.EMP001._id });
  await assign(roomA, u.EMP101);
  await assign(roomA, u.EMP102);
  await assign(roomB, u.EMP101);
  const [A, B] = [String(roomA._id), String(roomB._id)];

  const mgr = await loginAs('EMP001');
  const sup = await loginAs('EMP002');
  const s101 = await loginAs('EMP101');
  const s103 = await loginAs('EMP103');
  const path = (roomId) => `/api/rooms/${roomId}/messages/image`;
  const upload = (roomId, jar, buffer, opts) => callForm(path(roomId), { jar, form: imageForm(buffer, opts) });

  section('1. Unauthenticated and access');
  check('upload without login -> 401', (await upload(A, undefined, PNG)).status === 401);
  check('unassigned staff upload -> 404', (await upload(A, s103.jar, PNG)).status === 404);
  check('unknown room upload -> 404', (await upload(ghostId, s101.jar, PNG)).status === 404);
  check('staff upload to archived room -> 404', (await upload(B, s101.jar, PNG)).status === 404);
  check('manager upload to archived room -> 409', (await upload(B, mgr.jar, PNG)).status === 409);
  check('supervisor upload to archived room -> 409', (await upload(B, sup.jar, PNG)).status === 409);

  section('2. Validation (rejected before anything is stored)');
  const before = await Message.countDocuments({ roomId: roomA._id });
  const noFile = new FormData();
  noFile.append('clientId', 'abcdefgh1234');
  check('no image field -> 400', (await callForm(path(A), { jar: s101.jar, form: noFile })).status === 400);
  check('wrong field name (audio) -> 400', (await callForm(path(A), { jar: s101.jar, form: imageForm(PNG, { field: 'audio' }) })).status === 400);
  check('empty file -> 400', (await upload(A, s101.jar, Buffer.alloc(0))).status === 400);
  check('SVG -> 415', (await upload(A, s101.jar, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { type: 'image/svg+xml', name: 'x.svg' })).status === 415);
  check('GIF -> 415', (await upload(A, s101.jar, PNG, { type: 'image/gif', name: 'x.gif' })).status === 415);
  check('audio MIME -> 415', (await upload(A, s101.jar, PNG, { type: 'audio/mpeg', name: 'x.mp3' })).status === 415);
  check('text disguised as PNG -> 415', (await upload(A, s101.jar, Buffer.from('this is definitely not an image at all'), { type: 'image/png' })).status === 415);
  check('file over 4 MB -> 413', (await upload(A, s101.jar, Buffer.alloc(4 * 1024 * 1024 + 1, 0x41), { type: 'image/png' })).status === 413);
  check('bad clientId -> 400', (await upload(A, s101.jar, PNG, { clientId: 'no spaces' })).status === 400);
  const asJson = await call(path(A), { method: 'POST', jar: s101.jar, body: { x: 1 } });
  check('JSON body instead of form data -> 415', asJson.status === 415, asJson.status);
  check('nothing was saved by the rejected uploads', (await Message.countDocuments({ roomId: roomA._id })) === before);

  section('3. Media route access');
  check('media without login -> 401', (await call(`/api/media/${ghostId}`)).status === 401);
  check('unknown message id -> 404', (await call(`/api/media/${ghostId}`, { jar: s101.jar })).status === 404);
  check('malformed message id -> 404', (await call('/api/media/not-an-id', { jar: s101.jar })).status === 404);
  const textMsg = await Message.create({ roomId: roomA._id, senderId: u.EMP101._id, type: 'TEXT', body: 'plain' });
  check('a TEXT message id -> 404', (await call(`/api/media/${textMsg._id}`, { jar: s101.jar })).status === 404);

  if (!CONFIGURED) {
    section('4. Upload, viewing, limits');
    console.log('  (skipped: CLOUDINARY_* keys not set in .env.local)');
    const res = await upload(A, s101.jar, PNG);
    check('valid upload without Cloudinary keys -> 503 (clean message, nothing saved)', res.status === 503 && (await Message.countDocuments({ roomId: roomA._id, type: 'IMAGE' })) === 0, res.status);
    return;
  }

  section('4. Upload');
  let r = await upload(A, s101.jar, PNG, { clientId: 'image-test-0001' });
  check('assigned staff upload -> 201', r.status === 201, `${r.status} ${r.text.slice(0, 200)}`);
  const msg = r.json?.message;
  check('type is IMAGE, created:true', msg?.type === 'IMAGE' && r.json?.created === true);
  check('width and height come back (16 x 12)', msg?.imageWidth === 16 && msg?.imageHeight === 12, `${msg?.imageWidth}x${msg?.imageHeight}`);
  check('sender name, role and time are present', msg?.sender?.name === u.EMP101.name && msg.sender.role === 'STAFF' && Boolean(msg.createdAt));
  check('response never exposes the Cloudinary id or a URL', !/imagePublicId|cloudinary|http/i.test(r.text), r.text.slice(0, 200));

  const stored = await Message.findById(msg.id);
  if (stored?.imagePublicId) createdAssets.add(stored.imagePublicId);
  check('stored with a private (authenticated) Cloudinary id', /^flight-talk\/images\//.test(stored?.imagePublicId ?? ''));

  const again = await upload(A, s101.jar, PNG, { clientId: 'image-test-0001' });
  check('retry with the same clientId -> 200, created:false, same message', again.status === 200 && again.json?.created === false && again.json.message.id === msg.id);
  check('no duplicate saved', (await Message.countDocuments({ roomId: roomA._id, type: 'IMAGE' })) === 1);

  const hist = await call(`/api/rooms/${A}/messages`, { jar: s101.jar });
  check('history lists the photo', hist.json?.messages?.some((m) => m.id === msg.id && m.type === 'IMAGE'));

  section('5. Viewing the photo');
  const full = await call(`/api/media/${msg.id}`, { jar: s101.jar });
  const fullUrl = full.headers.get('location') ?? '';
  check('member -> 302 to a signed Cloudinary image link', full.status === 302 && /res\.cloudinary\.com/.test(fullUrl) && /\/image\/authenticated\//.test(fullUrl) && /s--/.test(fullUrl), `${full.status} ${fullUrl}`);
  const thumb = await call(`/api/media/${msg.id}?size=thumb`, { jar: s101.jar });
  const thumbUrl = thumb.headers.get('location') ?? '';
  check('?size=thumb -> signed link with a width limit', thumb.status === 302 && /w_480/.test(thumbUrl), thumbUrl);
  check('the link is private to the browser (not shared cache)', /private/.test(full.headers.get('cache-control') ?? ''));
  check('other member of the room can view', (await call(`/api/media/${msg.id}`, { jar: (await loginAs('EMP102')).jar })).status === 302);
  check('manager can view', (await call(`/api/media/${msg.id}`, { jar: mgr.jar })).status === 302);
  check('supervisor can view', (await call(`/api/media/${msg.id}`, { jar: sup.jar })).status === 302);
  check('staff NOT in the room -> 403', (await call(`/api/media/${msg.id}`, { jar: s103.jar })).status === 403);
  const removed = await RoomMember.updateOne({ roomId: roomA._id, userId: u.EMP102._id }, { $set: { removedAt: new Date() } });
  check('removed member -> 403 straight away', removed.modifiedCount === 1 && (await call(`/api/media/${msg.id}`, { jar: (await loginAs('EMP102')).jar })).status === 403);
  await RoomMember.updateOne({ roomId: roomA._id, userId: u.EMP102._id }, { $set: { removedAt: null } });

  section('6. Rate limit');
  let limited = null;
  for (let i = 0; i < 12 && !limited; i += 1) {
    const res = await upload(A, s101.jar, PNG, { clientId: `image-rate-${String(i).padStart(4, '0')}` });
    if (res.status === 429) limited = res;
  }
  check('too many photos -> 429 with Retry-After', limited?.status === 429 && Boolean(limited.headers.get('retry-after')));
}

main()
  .catch((error) => {
    console.error(error);
    state.failed += 1;
  })
  .finally(async () => {
    try {
      await cleanup();
    } catch {
      /* ignore */
    }
    console.log(`\n${state.passed} passed, ${state.failed} failed`);
    console.log(state.failed === 0 ? 'ALL PASSED' : 'SOME FAILED');
    await mongoose.disconnect();
    process.exit(state.failed === 0 ? 0 : 1);
  });
