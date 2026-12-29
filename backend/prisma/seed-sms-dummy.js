// Dummy SMS history for previewing the "SMS Delivery" settings tab.
// Every row has idempotencyKey "dummy:*". Remove with: npm run seed:sms-dummy:cleanup
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg'

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const cleanup = process.argv.includes('--cleanup');

const ago = (min) => new Date(Date.now() - min * 60000);
const rows = [
  ['LOAN_SUBMITTED', '9876543210', 'ACCEPTED', 'f2s-req-001', 1, null, null, 5],
  ['LOAN_APPROVED', '9876543211', 'ACCEPTED', 'f2s-req-002', 1, null, null, 15],
  ['LOAN_DISBURSED', '9876543212', 'ACCEPTED', 'f2s-req-003', 1, null, null, 40],
  ['PAYMENT_RECEIVED', '9876543213', 'ACCEPTED', 'f2s-req-004', 1, null, null, 90],
  ['EMI_REMINDER', '9876543214', 'ACCEPTED', 'f2s-req-005', 2, null, null, 180],
  ['EMI_DUE_TODAY', '9876543215', 'QUEUED', null, 1, 'PROVIDER_ERROR', 'Temporary provider error, retrying', 1],
  ['EMI_OVERDUE', '9876543216', 'FAILED', null, 3, 'INSUFFICIENT_BALANCE', "You don't have sufficient wallet balance", 240],
  ['EMI_OVERDUE', '9876543217', 'FAILED', null, 1, 'INVALID_NUMBER', 'Invalid Numbers', 300],
  ['LOAN_REJECTED', '9876543218', 'FAILED', null, 3, 'TIMEOUT', 'Fast2SMS request timed out', 360],
  ['KYC_VERIFIED', '9876543219', 'DRY_RUN', null, 1, null, null, 420],
  ['LOAN_CLOSED', '9876543220', 'SKIPPED', null, 0, 'SMS_DISABLED', null, 500],
  ['EMI_REMINDER', '9876543221', 'SKIPPED', null, 0, 'EMI_ALREADY_SETTLED', null, 600],
  ['OTP', '9876543222', 'ACCEPTED', 'f2s-otp-006', 1, null, null, 700],
];

if (cleanup) {
  const r = await prisma.smsMessage.deleteMany({ where: { idempotencyKey: { startsWith: 'dummy:' } } });
  console.log(`Deleted ${r.count} dummy SMS rows`);
} else {
  const r = await prisma.smsMessage.createMany({
    skipDuplicates: true,
    data: rows.map(([templateKey, recipient, status, providerRequestId, attempts, errorCode, errorMessage, min], i) => ({
      templateKey, recipient, status, providerRequestId, attempts, errorCode, errorMessage,
      idempotencyKey: `dummy:${i}`,
      queuedAt: ago(min),
      sentAt: status === 'ACCEPTED' ? ago(min) : null,
    })),
  });
  console.log(`Inserted ${r.count} dummy SMS rows`);
}
await prisma.$disconnect();
