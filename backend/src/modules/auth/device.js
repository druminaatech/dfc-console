// shortcut: tiny UA sniffing for a human label only, never for security decisions; swap for a UA parser if labels prove wrong
const BROWSERS = [[/Edg\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']];
const SYSTEMS = [[/Windows/, 'Windows'], [/Android/, 'Android'], [/iPhone|iPad|iPod/, 'iOS'], [/Mac OS X|Macintosh/, 'macOS'], [/Linux/, 'Linux']];

const pick = (list, ua) => list.find(([re]) => re.test(ua))?.[1];

/** "Edge on Windows", plus 'phone' or 'desktop' for the icon. */
export const describeDevice = (ua = '') => {
  const browser = pick(BROWSERS, ua);
  const os = pick(SYSTEMS, ua);
  const label = browser && os ? `${browser} on ${os}` : browser || os || 'Unknown device';
  return { label, kind: /Mobi|Android|iPhone|iPod/.test(ua) ? 'phone' : 'desktop' };
};

/** '::ffff:1.2.3.4' → '1.2.3.4'; anything else unchanged. */
export const normalizeIp = (ip) => (ip ? String(ip).replace(/^::ffff:/i, '') : null);

/** Network part used to recognise a device: IPv4 /24, IPv6 /48. */
export const ipPrefix = (ip) => {
  const v = normalizeIp(ip);
  if (!v) return null;
  if (v.includes('.')) return v.split('.').slice(0, 3).join('.');
  return v.toLowerCase().split(':').slice(0, 3).join(':');
};

/** '103.21.4.9' → '103.21.x.x'; IPv6 keeps the first two groups. */
export const maskIp = (ip) => {
  const v = normalizeIp(ip);
  if (!v) return null;
  if (v.includes('.')) return `${v.split('.').slice(0, 2).join('.')}.x.x`;
  return `${v.split(':').slice(0, 2).join(':')}:x:x`;
};
