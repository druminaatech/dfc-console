// The business runs on Indian time, the server and DB on UTC
const IST_MS = 330 * 60 * 1000;

export const todayIST = (now = Date.now()) => new Date(new Date(now).getTime() + IST_MS).toISOString().slice(0, 10);
export const dayStart = (s) => new Date(`${s}T00:00:00+05:30`);
export const dayEnd = (s) => new Date(`${s}T23:59:59.999+05:30`);
