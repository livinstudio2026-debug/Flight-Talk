import mongoose from 'mongoose';
import { connectDB } from '../src/lib/db.js';
import { FlightRoom, Message, Notification, RateLimit, RoomMember, User } from '../src/models/index.js';
import { activeMentionQuery, filterMembers, hasTag, resolveMentions, splitByMentions } from '../src/lib/mentions.js';
import { BASE, call, loginAs, makeChecker } from './lib/http-client.js';

const { check, section, state } = makeChecker();
const DATE = '2099-09-01';
const DEPARTURE = new Date('2099-09-01T12:00:00.000Z');

async function cleanup() {
  const rooms = await FlightRoom.find({ flightNumber: /^ZT13/ });
  const roomIds = rooms.map((r) => r._id);
  await Notification.deleteMany({ 'payload.flightNumber': /^ZT13/ });
  await Message.deleteMany({ roomId: { $in: roomIds } });
  await RoomMember.deleteMany({ roomId: { $in: roomIds } });
  await FlightRoom.deleteMany({ _id: { $in: roomIds } });
  await RateLimit.deleteMany({ key: { $regex: /^(login|msg):/ } });
}

async function main() {
  section('0. Pure checks (no server needed)');
  const members = [
    { userId: 'a', name: 'Bala Kumar' },
    { userId: 'b', name: 'Bala' },
    { userId: 'c', name: 'Arun' },
  ];
  check('hasTag finds a whole tag, any case', hasTag('hi @arun!', 'Arun'));
  check('hasTag does not match inside a longer word', !hasTag('hi @Balaji', 'Bala'));
  check('hasTag is false when the name is not in the text', !hasTag('hello', 'Arun'));
  const kept = resolveMentions({ body: 'hi @Bala Kumar @Arun', requested: ['a', 'c', 'c', 'zz', 'x'], members, selfId: 'x' });
  check('resolveMentions keeps members once, drops unknown and self', kept.length === 2 && kept[0].userId === 'a' && kept[1].userId === 'c');
  const parts = splitByMentions('yo @Bala Kumar ok', [{ id: 'a', name: 'Bala Kumar' }, { id: 'b', name: 'Bala' }]);
  check('longest name wins when drawing a tag', parts.length === 3 && parts[1].mention?.id === 'a' && parts[1].text === '@Bala Kumar');
  check('picker opens after "@"', activeMentionQuery('hello @ba', 9)?.query === 'ba');
  check('picker stays closed inside an e-mail address', activeMentionQuery('mail a@b.com', 12) === null);
  check('filterMembers matches the start of any word', filterMembers(members, 'ku')[0]?.name === 'Bala Kumar');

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

  const room = await FlightRoom.create({
    flightNumber: 'ZT13A',
    flightDate: DATE,
    origin: 'CJB',
    destination: 'DXB',
    scheduledDeparture: DEPARTURE,
    createdBy: u.EMP001._id,
  });
  const assign = (user) => RoomMember.create({ roomId: room._id, userId: user._id, assignedBy: u.EMP001._id });
  await assign(u.EMP101); // Arun
  await assign(u.EMP102); // Bala
  const R = String(room._id);
  const [arun, bala, charan] = [u.EMP101, u.EMP102, u.EMP103];

  const s101 = await loginAs('EMP101');
  const s102 = await loginAs('EMP102');
  const mgr = await loginAs('EMP001');
  const post = (jar, body) => call(`/api/rooms/${R}/messages`, { method: 'POST', jar, body });
  const mentioned = async (user) => Notification.countDocuments({ userId: user._id, type: 'MENTIONED', 'payload.flightNumber': 'ZT13A' });

  section('1. Tagging a member');
  let r = await post(s101.jar, { body: `Please check the doors @${bala.name}`, mentions: [String(bala._id)], clientId: 'mention-test-01' });
  check('send with a tag -> 201', r.status === 201, `${r.status} ${r.text.slice(0, 200)}`);
  check('message carries the tag (id + name)', r.json?.message?.mentions?.length === 1 && r.json.message.mentions[0].id === String(bala._id) && r.json.message.mentions[0].name === bala.name, JSON.stringify(r.json?.message?.mentions));
  check('tagged person got one MENTIONED notification', (await mentioned(bala)) === 1);
  const note = await Notification.findOne({ userId: bala._id, type: 'MENTIONED', 'payload.flightNumber': 'ZT13A' });
  check('notification names who tagged them and links the message', note?.payload?.mentionedBy === arun.name && String(note.payload.messageId) === r.json?.message?.id && note.payload.roomId === R);
  check('the sender is not notified about their own message', (await mentioned(arun)) === 0);

  const retry = await post(s101.jar, { body: `Please check the doors @${bala.name}`, mentions: [String(bala._id)], clientId: 'mention-test-01' });
  check('retry with the same clientId -> 200, created:false', retry.status === 200 && retry.json?.created === false);
  check('a retry does not notify again', (await mentioned(bala)) === 1);

  const hist = await call(`/api/rooms/${R}/messages`, { jar: s102.jar });
  const saved = hist.json?.messages?.find((m) => m.clientId === 'mention-test-01');
  check('history returns the tag', saved?.mentions?.[0]?.id === String(bala._id));

  const bell = await call('/api/notifications', { jar: s102.jar });
  const bellItem = bell.json?.notifications?.find((n) => n.type === 'MENTIONED');
  check('tagged person sees it in their notifications', Boolean(bellItem) && bellItem.payload.mentionedBy === arun.name, bell.text.slice(0, 200));

  section('2. Tags that must be ignored (message still sends)');
  r = await post(s101.jar, { body: `hello @${charan.name}`, mentions: [String(charan._id)] });
  check('tagging someone NOT in the room -> sent, tag dropped', r.status === 201 && r.json.message.mentions.length === 0);
  check('...and they are not notified', (await mentioned(charan)) === 0);
  r = await post(s101.jar, { body: 'no tag in this text', mentions: [String(bala._id)] });
  check('id sent but "@name" not in the text -> tag dropped', r.status === 201 && r.json.message.mentions.length === 0);
  r = await post(s101.jar, { body: `note to self @${arun.name}`, mentions: [String(arun._id)] });
  check('tagging yourself -> tag dropped', r.status === 201 && r.json.message.mentions.length === 0);
  r = await post(mgr.jar, { body: `@${u.EMP001.name} is the manager`, mentions: [String(u.EMP001._id)] });
  check('manager (not a room member) cannot be tagged', r.status === 201 && r.json.message.mentions.length === 0);
  r = await post(s101.jar, { body: `@${bala.name} @${bala.name} again`, mentions: [String(bala._id), String(bala._id)] });
  check('same person twice -> one tag', r.status === 201 && r.json.message.mentions.length === 1);

  section('3. Who can tag, and validation');
  r = await post(mgr.jar, { body: `@${bala.name} please call me`, mentions: [String(bala._id)] });
  check('manager can tag a member', r.status === 201 && r.json.message.mentions.length === 1);
  r = await post(s101.jar, { body: 'x', mentions: ['not-an-id'] });
  check('malformed id -> 400', r.status === 400);
  r = await post(s101.jar, { body: 'x', mentions: Array.from({ length: 11 }, () => String(new mongoose.Types.ObjectId())) });
  check('more than 10 tags -> 400', r.status === 400);
  r = await post(s101.jar, { body: 'x', mentions: 'bala' });
  check('mentions must be a list -> 400', r.status === 400);

  section('4. Members who left or were switched off cannot be tagged');
  await User.updateOne({ _id: bala._id }, { $set: { isActive: false } });
  r = await post(s101.jar, { body: `@${bala.name} hi`, mentions: [String(bala._id)] });
  check('deactivated account -> tag dropped', r.status === 201 && r.json.message.mentions.length === 0);
  await User.updateOne({ _id: bala._id }, { $set: { isActive: true } });
  await RoomMember.updateOne({ roomId: room._id, userId: bala._id }, { $set: { removedAt: new Date() } });
  r = await post(s101.jar, { body: `@${bala.name} hi`, mentions: [String(bala._id)] });
  check('removed from the room -> tag dropped', r.status === 201 && r.json.message.mentions.length === 0);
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
