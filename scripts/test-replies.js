import mongoose from 'mongoose';
import { connectDB } from '../src/lib/db.js';
import { FlightRoom, Message, RateLimit, RoomMember, User } from '../src/models/index.js';
import { BASE, call, callForm, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-11-01';
const DEPARTURE = new Date('2099-11-01T12:00:00.000Z');
const ghostId = String(new mongoose.Types.ObjectId());

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT15/ });
  const roomIds = rooms.map((r) => r._id);
  await Message.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await RateLimit.deleteMany({ key: { $regex: /^(login|msg|img|voice):/ } });
}

async function main() {
  try {
    await fetch(`${BASE}/api/health`);
  } catch {
    console.error(`Cannot reach ${BASE}. Start the app first:  npm run dev`);
    process.exit(1);
  }
  await connectDB();

  const u = {};
  for (const id of ['EMP001', 'EMP101', 'EMP102', 'EMP103']) {
    u[id] = await User.findOne({ employeeId: id });
    if (!u[id]) {
      console.error(`Seed user ${id} missing. Run:  npm run seed`);
      process.exit(1);
    }
  }
  await cleanup();
  await User.updateMany({ employeeId: { $in: Object.keys(u) } }, { $set: { mustChangePassword: false, isActive: true } });

  const mk = (flightNumber) =>
    FlightRoom.create({ flightNumber, flightDate: DATE, origin: 'CJB', destination: 'DXB', scheduledDeparture: DEPARTURE, createdBy: u.EMP001._id });
  const roomA = await mk('ZT15A');
  const roomB = await mk('ZT15B');
  for (const room of [roomA, roomB]) {
    for (const id of ['EMP101', 'EMP102']) await RoomMember.create({ roomId: room._id, userId: u[id]._id, assignedBy: u.EMP001._id });
  }
  const [A, B] = [String(roomA._id), String(roomB._id)];
  const [arun, bala] = [u.EMP101, u.EMP102];

  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const s103 = await loginAs('EMP103');
  const post = (roomId, jar, body) => call(`/api/rooms/${roomId}/messages`, { method: 'POST', jar, body });

  section('1. Replying to a text message');
  const original = await post(A, s101.jar, { body: 'Fuel truck is at bay 4' });
  const originalId = original.json?.message?.id;
  check('original message sent', original.status === 201 && Boolean(originalId));
  check('a normal message has replyTo: null', original.json?.message?.replyTo === null);

  let r = await post(A, s102.jar, { body: 'Thanks, loading now', replyTo: originalId, clientId: 'reply-test-0001' });
  const reply = r.json?.message;
  check('reply -> 201', r.status === 201, `${r.status} ${r.text.slice(0, 200)}`);
  check('reply carries who/what it answers', reply?.replyTo?.messageId === originalId && reply.replyTo.senderName === arun.name && reply.replyTo.type === 'TEXT' && reply.replyTo.preview === 'Fuel truck is at bay 4', JSON.stringify(reply?.replyTo));
  check('reply has its own sender and text', reply?.sender?.name === bala.name && reply.body === 'Thanks, loading now');

  const again = await post(A, s102.jar, { body: 'Thanks, loading now', replyTo: originalId, clientId: 'reply-test-0001' });
  check('retry with the same clientId -> 200, same message, no duplicate', again.status === 200 && again.json?.created === false && again.json.message.id === reply.id && (await Message.countDocuments({ roomId: roomA._id, body: 'Thanks, loading now' })) === 1);

  const hist = await call(`/api/rooms/${A}/messages`, { jar: s101.jar });
  const fromHistory = hist.json?.messages?.find((m) => m.id === reply.id);
  check('history returns the quote', fromHistory?.replyTo?.messageId === originalId && fromHistory.replyTo.preview === 'Fuel truck is at bay 4');

  r = await post(A, s101.jar, { body: 'Reply to a reply', replyTo: reply.id });
  check('a reply can answer a reply (quotes only that one message)', r.status === 201 && r.json.message.replyTo.messageId === reply.id && r.json.message.replyTo.senderName === bala.name);

  section('2. Previews');
  const long = await post(A, s101.jar, { body: `${'word '.repeat(60)}\n\nend` });
  r = await post(A, s102.jar, { body: 'ok', replyTo: long.json?.message?.id });
  check('long text is cut to about 120 characters, on one line', r.json?.message?.replyTo?.preview.length <= 121 && r.json.message.replyTo.preview.endsWith('…') && !r.json.message.replyTo.preview.includes('\n'), r.json?.message?.replyTo?.preview?.length);
  const voice = await Message.create({ roomId: roomA._id, senderId: arun._id, type: 'VOICE', body: '', audioPublicId: 'flight-talk/voice/test-reply', audioDuration: 3 });
  r = await post(A, s102.jar, { body: 'heard it', replyTo: String(voice._id) });
  check('replying to a voice note: type VOICE, empty preview, no audio id leaked', r.status === 201 && r.json.message.replyTo.type === 'VOICE' && r.json.message.replyTo.preview === '' && !JSON.stringify(r.json).includes('flight-talk/voice'));

  section('3. Replies that must be refused');
  const before = await Message.countDocuments({ roomId: roomA._id });
  const inB = (await post(B, s101.jar, { body: 'message in another room' })).json?.message?.id;
  check('reply to a message in ANOTHER room -> 400', (await post(A, s101.jar, { body: 'x', replyTo: inB })).status === 400);
  check('reply to a message that does not exist -> 400', (await post(A, s101.jar, { body: 'x', replyTo: ghostId })).status === 400);
  check('malformed replyTo -> 400', (await post(A, s101.jar, { body: 'x', replyTo: 'nope' })).status === 400);
  check('nothing saved by the refused replies', (await Message.countDocuments({ roomId: roomA._id })) === before);
  check('staff NOT in the room cannot reply -> 404', (await post(A, s103.jar, { body: 'x', replyTo: originalId })).status === 404);

  section('4. Replies on voice and photo uploads (rejected before any upload)');
  const imgForm = (replyTo) => {
    const f = new FormData();
    f.append('image', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], { type: 'image/png' }), 'p.png');
    f.append('replyTo', replyTo);
    return f;
  };
  check('photo with replyTo from another room -> 400', (await callForm(`/api/rooms/${A}/messages/image`, { jar: s101.jar, form: imgForm(inB) })).status === 400);
  check('photo with malformed replyTo -> 400', (await callForm(`/api/rooms/${A}/messages/image`, { jar: s101.jar, form: imgForm('nope') })).status === 400);
  const audioForm = (replyTo) => {
    const f = new FormData();
    f.append('audio', new Blob([Buffer.from('ID3\x03\0\0\0\0\0\0\0\0\0\0')], { type: 'audio/mpeg' }), 'v.mp3');
    f.append('replyTo', replyTo);
    return f;
  };
  check('voice with replyTo from another room -> 400', (await callForm(`/api/rooms/${A}/messages/voice`, { jar: s101.jar, form: audioForm(inB) })).status === 400);
  check('voice with malformed replyTo -> 400', (await callForm(`/api/rooms/${A}/messages/voice`, { jar: s101.jar, form: audioForm('nope') })).status === 400);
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
