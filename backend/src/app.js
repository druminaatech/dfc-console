import express from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import helmet from 'helmet';
import cors from 'cors';
import path from 'path';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { v4 as uuidv4 } from 'uuid';
import config from './config/env.js';
import prisma from './config/database.js';
import redis from './config/redis.js';
import { logger } from './utils/logger.js';
import errorHandler from './middlewares/errorHandler.js';
import { corsOptions, helmetOptions } from './middlewares/security.js';
import { verifyOrigin } from './middlewares/csrf.js';

// Route imports
import authRoutes from './modules/auth/auth.routes.js';
import accountSecurityRoutes from './modules/auth/account-security.routes.js';
import securityAdminRoutes from './modules/security-admin/security-admin.routes.js';
import notificationPrefsRoutes from './modules/me/notification-prefs.routes.js';
import userRoutes from './modules/users/user.routes.js';
import customerRoutes from './modules/customers/customer.routes.js';
import loanRoutes from './modules/loans/loan.routes.js';
import loanDraftRoutes from './modules/loan-drafts/loan-draft.routes.js';
import emiRoutes from './modules/emi/emi.routes.js';
import guarantorRoutes from './modules/guarantors/guarantor.routes.js';
import nomineeRoutes from './modules/nominees/nominee.routes.js';
import documentRoutes from './modules/documents/document.routes.js';
import reportRoutes from './modules/reports/report.routes.js';
import masterRoutes from './modules/master/master.routes.js';
import branchRoutes from './modules/branches/branch.routes.js';
import employeeRoutes from './modules/employees/employee.routes.js';
import profileRequestRoutes from './modules/profile-requests/profile-request.routes.js';
import roleRoutes from './modules/roles/role.routes.js';
import auditRoutes from './modules/audit-logs/audit.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import notificationRoutes from './modules/notifications/notification.routes.js';
import renewalRoutes from './modules/renewals/renewal.routes.js';
import creditReportRoutes from './modules/credit-reports/credit-report.routes.js';
import settingsRoutes from './modules/settings/settings.routes.js';
import kycRoutes from './modules/kyc/kyc.routes.js';
import aadhaarOfflineKycRoutes from './modules/kyc/aadhaarOfflineKyc.routes.js';
import digilockerRoutes from './modules/digilocker/digilocker.routes.js';
import customerDraftRoutes from './modules/customer-drafts/customer-draft.routes.js';
import supportRoutes from './modules/support/support.routes.js';
import chatRoutes from './modules/chat/chat.routes.js';
import photoRoutes from './modules/photos/photo.routes.js';
import loanDocumentRoutes from './modules/loan-documents/loan-document.routes.js';
import smsTemplateRoutes from './modules/sms-templates/sms-template.routes.js';
import smsRoutes from './modules/sms/sms.routes.js';
import clientErrorRoutes from './modules/client-errors/client-error.routes.js';
import swaggerRouter from './config/swagger.js';

const app = express();

// Behind our own reverse proxy (Caddy) only: TRUST_PROXY = number of proxy hops, so req.ip / rate limits
// use the real client IP. 0 = trust nothing (X-Forwarded-For is then ignored and can't be spoofed).
app.set('trust proxy', config.trustProxyHops);

// ── 1. Request ID ─────────────────────────────────────────────────────────────
app.use((req, res, next) => {
  // Keep a caller's ID only if it is short and plain: it goes into logs and responses as-is
  const sent = req.headers['x-request-id'];
  res.locals.requestId = typeof sent === 'string' && /^[\w-]{1,64}$/.test(sent) ? sent : uuidv4();
  res.setHeader('X-Request-Id', res.locals.requestId);
  next();
});

// ── 2. Security headers ───────────────────────────────────────────────────────
app.use(helmet(helmetOptions));

// ── 3. CORS ───────────────────────────────────────────────────────────────────
app.use(cors(corsOptions));

// ── 4. Compression ────────────────────────────────────────────────────────────
app.use(compression());

// ── 5. HTTP request logging ───────────────────────────────────────────────────
app.use(
  pinoHttp({
    logger,
    customLogLevel: (_req, res) => (res.statusCode >= 500 ? 'error' : 'info'),
    customSuccessMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
    // set-cookie carries the refresh token on login/refresh responses
    redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-csrf-token"]', 'res.headers["set-cookie"]'],
    autoLogging: { ignore: (req) => req.url === '/health/live' || req.url === '/favicon.ico' },
  })
);

// ── 6. Cookie parser ──────────────────────────────────────────────────────────
app.use(cookieParser());

// ── 7. Body parsing ───────────────────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
// Photos and documents are uploaded as files, so no route needs a bigger JSON body.
// A route that ever does must get its own parser placed before the two lines above.

// ── 7c. CSRF: reject unsafe requests from untrusted browser origins ──────────
app.use('/api', verifyOrigin);

// ── 8. Global rate limiter ────────────────────────────────────────────────────
const globalLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again later.' },
  skip: (req) => {
    if (req.path.startsWith('/health')) return true
    // In development skip rate limiting entirely so KYC testing and polling don't get blocked
    if (!config.isProduction) return true
    return false
  },
});
app.use('/api', globalLimiter);

// ── 9. Health endpoints ───────────────────────────────────────────────────────
app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));

app.get('/health/ready', async (_req, res) => {
  const checks = { database: 'unknown', redis: 'unknown' };
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = 'ok';
  } catch {
    checks.database = 'error';
  }
  try {
    await redis.ping();
    // The in-memory fallback also answers PONG, but sessions, limits and queues are not shared then
    checks.redis = redis.status === 'memory' ? 'memory fallback' : 'ok';
  } catch {
    checks.redis = 'error';
  }
  const healthy = Object.values(checks).every((v) => v === 'ok');
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ready' : 'not ready', checks });
});

// ── 10. Swagger docs ──────────────────────────────────────────────────────────
if (!config.isProduction) app.use('/api-docs', swaggerRouter);

// ── 11. API v1 routes ─────────────────────────────────────────────────────────
const v1 = express.Router();

// Own sessions, sign-in history and 2FA: separate from authRoutes so its strict login limiter doesn't apply
v1.use('/auth', accountSecurityRoutes);
v1.use('/auth', authRoutes);
v1.use('/admin', securityAdminRoutes);
v1.use('/me', notificationPrefsRoutes);
v1.use('/users', userRoutes);
v1.use('/customers', customerRoutes);
v1.use('/loans', loanRoutes);
v1.use('/loan-drafts', loanDraftRoutes);
v1.use('/emi', emiRoutes);
v1.use('/guarantors', guarantorRoutes);
v1.use('/nominees', nomineeRoutes);
v1.use('/documents', documentRoutes);
v1.use('/reports', reportRoutes);
v1.use('/master', masterRoutes);
v1.use('/branches', branchRoutes);
v1.use('/employees', employeeRoutes);
v1.use('/profile-requests', profileRequestRoutes);
v1.use('/roles', roleRoutes);
v1.use('/audit-logs', auditRoutes);
v1.use('/dashboard', dashboardRoutes);
v1.use('/notifications', notificationRoutes);
v1.use('/renewals', renewalRoutes);
v1.use('/credit-reports', creditReportRoutes);
v1.use('/settings', settingsRoutes);
v1.use('/kyc', kycRoutes);
v1.use('/kyc', aadhaarOfflineKycRoutes);
v1.use('/digilocker', digilockerRoutes);
v1.use('/customer-drafts', customerDraftRoutes);
v1.use('/support', supportRoutes);
v1.use('/chat', chatRoutes);
v1.use('/photos', photoRoutes);
v1.use('/loan-documents', loanDocumentRoutes);
v1.use('/sms-templates', smsTemplateRoutes);
v1.use('/sms', smsRoutes);
v1.use('/client-errors', clientErrorRoutes);
app.use('/api/v1', v1);

// ── 12. Static uploads (employee photos, etc.) ───────────────────────────────
app.use('/uploads', (req, res, next) => {
  // Receipt PDFs hold customer details and have guessable names: they are served only by the
  // authenticated receipt route, never from this public folder. Normalise first so
  // //receipts, %2e segments and upper-case variants cannot slip past.
  let requested;
  try { requested = path.posix.normalize(decodeURIComponent(req.path)); } catch { return res.status(400).end(); }
  // customers/ holds KYC files (Aadhaar, PAN, bank proof) when S3 is not configured: never public either
  if (/^\/+(receipts|customers)(\/|$)/i.test(requested)) return res.status(404).json({ success: false, message: 'Route not found' });
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
  next()
}, express.static(path.resolve('uploads')))

// ── 13. Favicon suppression ──────────────────────────────────────────────────
app.get('/favicon.ico', (_req, res) => res.status(204).end());

// ── 13. 404 handler ───────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
    requestId: res.locals.requestId,
  });
});

// ── 13. Global error handler ──────────────────────────────────────────────────
app.use(errorHandler);

export default app;
