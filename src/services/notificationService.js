import Notification from '../models/Notification.js';
import { connectDB } from '../lib/db.js';
import { emitNotificationNew } from './realtimeService.js';

export async function createNotification(userId, type, payload) {
  try {
    await connectDB();
    const notification = await Notification.create({ userId, type, payload });
    await emitNotificationNew(notification);
    return notification;
  } catch (error) {
    console.error(`[notification] failed to create ${type}:`, error.message);
    return null;
  }
}

export async function listNotifications(user, { limit, unreadOnly }) {
  await connectDB();
  const filter = { userId: user._id, ...(unreadOnly ? { readAt: null } : {}) };
  const [items, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit),
    Notification.countDocuments({ userId: user._id, readAt: null }),
  ]);
  return { items, unread };
}

export async function markNotificationsRead(user, ids) {
  await connectDB();
  await Notification.updateMany(
    { userId: user._id, readAt: null, ...(ids ? { _id: { $in: ids } } : {}) },
    { $set: { readAt: new Date() } },
  );
  return { unread: await Notification.countDocuments({ userId: user._id, readAt: null }) };
}
