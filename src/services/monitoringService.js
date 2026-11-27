import FlightRoom from '../models/FlightRoom.js';
import User from '../models/User.js';
import { CHECKLIST_STATUS, ROOM_STATUS } from '../models/constants.js';
import { connectDB } from '../lib/db.js';
import { isDelayed, minutesToDeparture } from '../lib/monitor.js';
import { toMonitorRoom } from '../lib/dto.js';

const MAX_ROOMS = 500;
const RESET_GAP_MS = 1000;

export async function activeBoard(now = new Date()) {
  await connectDB();
  const rows = await FlightRoom.aggregate([
    { $match: { status: ROOM_STATUS.ACTIVE, deletedAt: null } },
    { $sort: { scheduledDeparture: 1, _id: 1 } },
    { $limit: MAX_ROOMS },
    {
      $lookup: {
        from: 'roomChecklistItems',
        localField: '_id',
        foreignField: 'roomId',
        pipeline: [
          { $project: { label: 1, status: 1, sortOrder: 1, completedBy: 1, createdAt: 1, updatedAt: 1 } },
        ],
        as: 'items',
      },
    },
  ]);

  const latestByRoom = new Map();
  const userIds = new Set();
  for (const row of rows) {
    row.items.sort((a, b) => a.sortOrder - b.sortOrder || String(a._id).localeCompare(String(b._id)));
    const latest = row.items.reduce((best, item) => (!best || item.updatedAt > best.updatedAt ? item : best), null);
    latestByRoom.set(String(row._id), latest);
    if (latest?.status === CHECKLIST_STATUS.DONE && latest.completedBy) userIds.add(String(latest.completedBy));
  }

  const users = userIds.size
    ? await User.find({ _id: { $in: [...userIds] } }).select('name employeeId')
    : [];
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const nowMs = now.getTime();

  return rows.map((row) => {
    const total = row.items.length;
    const done = row.items.filter((i) => i.status === CHECKLIST_STATUS.DONE).length;
    const pendingLabels = row.items.filter((i) => i.status === CHECKLIST_STATUS.PENDING).map((i) => i.label);
    const latest = latestByRoom.get(String(row._id));

    let lastUpdate = null;
    if (latest?.status === CHECKLIST_STATUS.DONE) {
      const by = userById.get(String(latest.completedBy));
      lastUpdate = {
        kind: 'completed',
        label: latest.label,
        by: by ? { id: String(by._id), name: by.name } : null,
        at: latest.updatedAt,
      };
    } else if (latest && latest.updatedAt.getTime() - latest.createdAt.getTime() > RESET_GAP_MS) {
      lastUpdate = { kind: 'reset', label: latest.label, by: null, at: latest.updatedAt };
    }

    return toMonitorRoom({
      room: row,
      checklist: { total, done, pending: total - done },
      pendingLabels,
      lastUpdate,
      minutesToDeparture: minutesToDeparture(row.scheduledDeparture, nowMs),
      delayed: isDelayed({ scheduledDeparture: row.scheduledDeparture, done, total }, nowMs),
    });
  });
}

export async function dashboardSummary(date, now = new Date()) {
  await connectDB();
  const [flightsToday, archived, board] = await Promise.all([
    FlightRoom.countDocuments({ deletedAt: null, flightDate: date }),
    FlightRoom.countDocuments({ deletedAt: null, status: ROOM_STATUS.ARCHIVED, flightDate: date }),
    activeBoard(now),
  ]);
  return {
    date,
    flightsToday,
    active: board.length,
    archived,
    pendingOperations: board.reduce((sum, r) => sum + r.checklist.pending, 0),
    delayed: board.filter((r) => r.delayed).length,
  };
}
