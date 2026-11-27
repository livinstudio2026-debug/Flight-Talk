import { MONITOR_DELAY } from '../models/constants.js';

export function minutesToDeparture(scheduledDeparture, now = Date.now()) {
  return Math.round((new Date(scheduledDeparture).getTime() - now) / 60000);
}

export function isDelayed({ scheduledDeparture, done, total }, now = Date.now(), config = MONITOR_DELAY) {
  if (!total || done >= total) return false;
  if (minutesToDeparture(scheduledDeparture, now) > config.windowMinutes) return false;
  return (done / total) * 100 < config.minProgressPct;
}

export function describeDeparture(minutes) {
  const abs = Math.abs(minutes);
  const text = abs >= 120 ? `${Math.floor(abs / 60)} h ${abs % 60} min` : `${abs} min`;
  if (minutes < 0) return `Overdue by ${text}`;
  if (minutes === 0) return 'Departing now';
  return `Departs in ${text}`;
}
