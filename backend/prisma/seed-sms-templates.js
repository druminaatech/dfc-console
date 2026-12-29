/**
 * prisma/seed-sms-templates.js
 * Seeds default SMS templates matching notification service template keys.
 * Run: node prisma/seed-sms-templates.js
 */
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg'
import 'dotenv/config';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

// Variables use {variable} syntax (single braces) — matches sms-template.service.js
const SMS_TEMPLATES = [
  {
    name: 'CUSTOMER_REGISTERED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, welcome to Dada Finance. Your account has been created. App No: {appNo}. For assistance, contact your nearest branch.',
  },
  {
    name: 'LOAN_SUBMITTED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your loan application {loanNo} has been received. Our team is reviewing it and will update you soon. - Dada Finance',
  },
  {
    name: 'LOAN_APPROVED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your loan {loanNo} of Rs.{amount} has been approved. Please visit your branch to proceed with disbursement. - Dada Finance',
  },
  {
    name: 'LOAN_REJECTED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your loan application {loanNo} could not be approved. Reason: {reason}. Please visit your branch for more details. - Dada Finance',
  },
  {
    name: 'LOAN_DISBURSED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, Rs.{amount} has been disbursed for loan {loanNo}. Kindly ensure timely EMI payments. Thank you. - Dada Finance',
  },
  {
    name: 'EMI_REMINDER',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your EMI of Rs.{emiAmount} for loan {loanNo} is due on {dueDate}. Please pay on time to avoid late charges. - Dada Finance',
  },
  {
    name: 'EMI_OVERDUE',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your EMI of Rs.{emiAmount} for loan {loanNo} was due on {dueDate} and is still unpaid. Please pay immediately to avoid penalties. - Dada Finance',
  },
  {
    name: 'PAYMENT_RECEIVED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, payment of Rs.{amount} received for loan {loanNo}. Receipt No: {receiptNo}. Thank you for your timely payment. - Dada Finance',
  },
  {
    name: 'LOAN_COMPLETED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, congratulations! Your loan {loanNo} has been fully repaid. We appreciate your trust in Dada Finance. - Dada Finance',
  },
  {
    name: 'LOAN_CLOSED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your loan account {loanNo} is now closed. Please collect your original documents from your branch. Thank you. - Dada Finance',
  },
  {
    name: 'LOAN_RENEWAL',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your loan {loanNo} has been renewed. Amount: Rs.{newAmount}, Tenure: {newTenure} months. Your new schedule will be shared soon. - Dada Finance',
  },
  {
    name: 'OTP',
    messageType: 'TRANSACTIONAL',
    content: '{otp} is your OTP for {purpose} at Dada Finance. It is valid for 10 minutes. Do not share this OTP with anyone. - Dada Finance',
  },
  {
    name: 'KYC_VERIFIED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your KYC for App No. {appNo} has been verified successfully. You may now apply for a loan. - Dada Finance',
  },
  {
    name: 'KYC_REJECTED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, KYC for App No. {appNo} could not be verified. Reason: {reason}. Please visit your branch with valid documents. - Dada Finance',
  },
  {
    name: 'EMPLOYEE_CREDENTIALS',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your Dada Finance account is ready. Email: {email}, Password: {password}. Please change your password on first login. - Dada Finance',
  },
  {
    name: 'PASSWORD_CHANGED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your Dada Finance account password has been changed. If this was not done by you, please contact your branch immediately. - Dada Finance',
  },
  {
    name: 'ACCOUNT_DEACTIVATED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your Dada Finance account has been deactivated. If this is an error, please contact your branch immediately. - Dada Finance',
  },
  {
    name: 'DOCUMENT_UPLOADED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your document {documentType} has been received and is under review. We will update you shortly. - Dada Finance',
  },
  {
    name: 'SUPPORT_TICKET_CREATED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your support request has been registered. Ticket No: #{ticketId}. Our team will reach out to you within 24 hours. - Dada Finance',
  },
  {
    name: 'SUPPORT_TICKET_RESOLVED',
    messageType: 'TRANSACTIONAL',
    content: 'Dear {name}, your support ticket #{ticketId} has been resolved. For further assistance, please contact your branch. - Dada Finance',
  },
];

function extractVars(content) {
  const matches = content.match(/\{(\w+)\}/g) || [];
  return [...new Set(matches.map((m) => m.slice(1, -1)))];
}

function calcCreditCost(content) {
  return content.length <= 160 ? 1 : Math.ceil(content.length / 153);
}

async function main() {
  console.log('\n📱 Seeding SMS Templates...\n');

  for (const tpl of SMS_TEMPLATES) {
    const variables = extractVars(tpl.content);
    const creditCost = calcCreditCost(tpl.content);

    await prisma.smsTemplate.upsert({
      where: { id: (await prisma.smsTemplate.findFirst({ where: { name: tpl.name } }))?.id ?? 'new' },
      update: { content: tpl.content, variables, charCount: tpl.content.length, creditCost, messageType: tpl.messageType },
      create: {
        name: tpl.name,
        messageType: tpl.messageType,
        encoding: 'GSM',
        content: tpl.content,
        variables,
        charCount: tpl.content.length,
        creditCost,
        isActive: true,
      },
    });
    console.log(`  ✓ ${tpl.name} (${tpl.content.length} chars, ${creditCost} credit)`);
  }

  console.log(`\n✅ ${SMS_TEMPLATES.length} SMS templates seeded.\n`);
}

main()
  .catch((e) => { console.error('\n❌ SMS template seed failed:', e.message); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
