import 'dotenv/config';
import crypto from 'crypto';

const REQUIRED = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'];

const missing = REQUIRED.filter((k) => !process.env[k]);
if (missing.length > 0) {
  console.error(`[FATAL] Missing required env vars: ${missing.join(', ')}`);
  process.exit(1);
}

if (process.env.NODE_ENV === 'production') {
  const weak = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'CSRF_SECRET'].filter(
    (k) => !process.env[k] || process.env[k].length < 32
  );
  if (weak.length > 0) {
    console.error(`[FATAL] Weak secrets: ${weak.join(', ')} — use ≥32 chars`);
    process.exit(1);
  }
  // Without S3, customer KYC files fall back to local disk (draft-files.js): never acceptable in production
  const s3Key = process.env.S3_ACCESS_KEY || '';
  if (s3Key.length <= 10 || s3Key.startsWith('your_') || !process.env.S3_SECRET_KEY) {
    console.error('[FATAL] S3_ACCESS_KEY / S3_SECRET_KEY must be set in production (customer documents are stored there)');
    process.exit(1);
  }
}

// Every environment: without it Aadhaar and bank numbers would be saved unencrypted
if (!process.env.ENCRYPTION_KEY) {
  console.error('[FATAL] ENCRYPTION_KEY must be set (openssl rand -hex 32)');
  process.exit(1);
}
// Not fatal: an existing shorter key still decrypts stored data, and changing it would lock that data out
if (!/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY)) {
  console.warn('[WARN] ENCRYPTION_KEY is not 64 hex characters; it is padded, which is weaker');
}

// Every environment: admins must set up 2FA, and without this key setup fails, locking them out
if (!/^[0-9a-fA-F]{64}$/.test(process.env.TOTP_ENC_KEY || '')) {
  console.error('[FATAL] TOTP_ENC_KEY must be 64 hex characters (openssl rand -hex 32)');
  process.exit(1);
}

// DigiLocker uses Surepass too, but without these it only answers "not set up": manual KYC still works
if (process.env.CREDIT_SCORE_PROVIDER === 'surepass' && (!process.env.SUREPASS_API_URL || !process.env.SUREPASS_TOKEN)) {
  console.error('[FATAL] SUREPASS_API_URL and SUREPASS_TOKEN must be set when CREDIT_SCORE_PROVIDER is "surepass"');
  process.exit(1);
}

// Production defaults to 1 hop (Caddy), as before; anywhere else nothing is trusted unless set.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? '1' : '0'), 10) || 0;

const config = {
  port: parseInt(process.env.PORT, 10) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  appUrl: process.env.APP_URL || 'http://localhost:5000',
  trustProxyHops,

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || '15m',
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || '7d',
  },

  csrf: {
    // Required in production (checked above). Dev/test derive a stable key so restarts keep sessions valid.
    secret: process.env.CSRF_SECRET
      || crypto.createHmac('sha256', process.env.JWT_REFRESH_SECRET).update('csrf-dev-key').digest('hex'),
  },

  cors: {
    origins: (process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim()),
  },

  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 900000,
    max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 1000,
    authMax: parseInt(process.env.AUTH_RATE_LIMIT_MAX, 10) || 5,
  },

  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
    password: process.env.REDIS_PASSWORD || undefined,
  },

  upload: {
    maxFileSizeMb: parseInt(process.env.MAX_FILE_SIZE_MB, 10) || 10,
    allowedMimeTypes: (
      process.env.ALLOWED_MIME_TYPES || 'image/jpeg,image/png,image/webp,application/pdf'
    ).split(','),
  },

  s3: {
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION || 'ap-south-1',
    bucket: process.env.S3_BUCKET || 'drumina-loan-documents',
    accessKey: process.env.S3_ACCESS_KEY,
    secretKey: process.env.S3_SECRET_KEY,
    presignExpiry: parseInt(process.env.S3_PRESIGN_EXPIRY_SECONDS, 10) || 900, // short: a leaked document link stops working soon
  },

  email: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.EMAIL_FROM || 'Drumina Loan Finance <noreply@druminafinance.com>',
  },

  sms: {
    enabled:                  process.env.FAST2SMS_ENABLED === 'true',
    schedulerEnabled:         process.env.SMS_SCHEDULER_ENABLED === 'true',
    schedulerIntervalMinutes: parseInt(process.env.SMS_SCHEDULER_INTERVAL_MINUTES, 10) || 60,
    reminderDaysBefore:       parseInt(process.env.SMS_REMINDER_DAYS_BEFORE, 10) || 3,
    // 0 turns a cap off. Over a cap, a message is recorded as SKIPPED and not sent.
    perNumberDailyMax:        parseInt(process.env.SMS_PER_NUMBER_DAILY_MAX ?? '10', 10) || 0,
    dailyMaxMessages:         parseInt(process.env.SMS_DAILY_MAX_MESSAGES ?? '2000', 10) || 0,
    testBlastsPerUserPerDay:  parseInt(process.env.TEST_SMS_DAILY_MAX ?? '3', 10) || 0,
  },

  // Fast2SMS (DLT). Per-template Message IDs are read from FAST2SMS_MSG_<TEMPLATE_KEY> (see sms.templates.js).
  fast2sms: {
    apiKey:      process.env.FAST2SMS_API_KEY,
    baseUrl:     (process.env.FAST2SMS_BASE_URL || 'https://www.fast2sms.com/dev').replace(/\/+$/, ''),
    senderId:    process.env.FAST2SMS_SENDER_ID,
    enabled:     process.env.FAST2SMS_ENABLED === 'true',
    // Safe by default: nothing leaves the server until FAST2SMS_DRY_RUN=false is set explicitly.
    dryRun:      process.env.FAST2SMS_DRY_RUN !== 'false',
    otpId:       process.env.FAST2SMS_OTP_ID,
    timeoutMs:   parseInt(process.env.FAST2SMS_TIMEOUT_MS, 10) || 10000,
    maxAttempts: parseInt(process.env.FAST2SMS_MAX_ATTEMPTS, 10) || 3,
  },

  creditScore: {
    provider: process.env.CREDIT_SCORE_PROVIDER || 'mock',
    apiUrl: process.env.CREDIT_SCORE_API_URL,
    apiKey: process.env.CREDIT_SCORE_API_KEY,
    apiSecret: process.env.CREDIT_SCORE_API_SECRET,
    decentroClientId: process.env.DECENTRO_CLIENT_ID,
    decentroClientSecret: process.env.DECENTRO_CLIENT_SECRET,
    decentroApiUrl: process.env.DECENTRO_API_URL,
  },

  kyc: {
    provider:          process.env.KYC_PROVIDER || 'internal_mock',
    sessionTtlMinutes: parseInt(process.env.KYC_SESSION_TTL_MINUTES, 10) || 15,
  },

  sandbox: {
    apiUrl:     process.env.SANDBOX_API_URL     || 'https://test-api.sandbox.co.in',
    apiKey:     process.env.SANDBOX_API_KEY,
    apiSecret:  process.env.SANDBOX_API_SECRET,
    apiVersion: process.env.SANDBOX_API_VERSION || '1.0.0',
  },

  // Never sent to the frontend or logged
  surepass: {
    apiUrl: (process.env.SUREPASS_API_URL || '').replace(/\/+$/, ''),
    token:  process.env.SUREPASS_TOKEN,
  },

  encryption: {
    key: process.env.ENCRYPTION_KEY,
  },

  lockout: {
    maxAttempts: parseInt(process.env.MAX_LOGIN_ATTEMPTS, 10) || 5,
    durationMs: (parseInt(process.env.LOCKOUT_DURATION_MINUTES, 10) || 15) * 60 * 1000,
  },
};

export default config;
