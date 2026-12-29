import pino from 'pino';

const isDev = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: isDev ? 'debug' : 'info',
  ...(isDev && {
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
    },
  }),
  redact: {
    // Top-level keys plus the same keys one level down (e.g. { body: { otp } })
    paths: ['password', 'currentPassword', 'newPassword', 'token', 'refreshToken', 'accessToken', 'secret', 'apiKey',
      'otp', 'totpCode', 'recoveryCode', 'code', 'phone', 'mobile', 'recipient', 'number', 'aadhaar', 'pan', 'bankAccountNo',
      'authorization', 'cookie']
      .flatMap((k) => [k, `*.${k}`]),
    censor: '[REDACTED]',
  },
});

/**
 * Log auth events for audit trail.
 * @param {string} event
 * @param {object} meta
 */
export const logAuthEvent = (event, meta = {}) => {
  const safe = { ...meta };
  if (safe.email) {
    const [local, domain] = safe.email.split('@');
    safe.email = `${local.slice(0, 2)}***@${domain}`;
  }
  logger.info({ event, ...safe }, `AUTH:${event}`);
};
