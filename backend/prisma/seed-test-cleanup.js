import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import * as dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '../.env') })

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })

async function main() {
  console.log('────────────────────────────────────────────────────────────────────────')
  console.log('DLF LOAN MANAGEMENT SYSTEM - SAFE TEST DATA CLEANUP')
  console.log('────────────────────────────────────────────────────────────────────────')

  // 1. Safety Guards
  const env = process.env.NODE_ENV || 'development'
  const appEnv = process.env.APP_ENV || 'development'
  
  if (env === 'production' || appEnv === 'production') {
    console.error('❌ CRITICAL ERROR: Cannot run cleanup in production environment.')
    process.exit(1)
  }

  if (process.env.ALLOW_TEST_DATA_CLEANUP !== 'true') {
    console.error('❌ ERROR: Explicit confirmation required. Set ALLOW_TEST_DATA_CLEANUP=true in .env')
    process.exit(1)
  }

  const dbUrl = process.env.DATABASE_URL || ''
  if (dbUrl.includes('prod') || dbUrl.includes('production')) {
    console.error('❌ CRITICAL ERROR: Database URL looks like a production database. Aborting.')
    process.exit(1)
  }

  console.log(`✅ Environment verified: ${env}`)
  console.log(`✅ Target DB: ${dbUrl.split('@')[1]?.split('/')[0] || 'Local/Unknown'}`)
  console.log('⚠️ Warning: Deleting all test seed records...')

  try {
    await prisma.$transaction(async (tx) => {
      // ORDER OF DELETION MATTERS (Child -> Parent)

      // 1. Audit Logs related to test users (Clean this up via users first? Prisma SetNull will leave orphan logs. We should just delete logs related to test entities)
      // audit_logs is append-only (trigger); test data may opt out for this transaction only
      await tx.$executeRawUnsafe("SET LOCAL app.audit_purge = 'on'")
      const resAudit = await tx.auditLog.deleteMany({
        where: {
          OR: [
            { user: { employeeCode: { startsWith: 'TEST-EMP-' } } },
            { customer: { appNo: { startsWith: 'TEST-CUS-' } } },
            { loan: { loanNo: { startsWith: 'TEST-LN-' } } }
          ]
        }
      })
      console.log(`- Deleted ${resAudit.count} Audit Logs`)

      // 2. Notifications
      const resNotif = await tx.notification.deleteMany({
        where: {
          recipient: { contains: '@test-batch.local' }
        }
      })
      console.log(`- Deleted ${resNotif.count} Notifications`)

      // 3. Credit Score Requests
      const resCSR = await tx.creditScoreRequest.deleteMany({
        where: { customer: { appNo: { startsWith: 'TEST-CUS-' } } }
      })
      console.log(`- Deleted ${resCSR.count} Credit Score Requests`)

      // 4. Payments
      const resPay = await tx.payment.deleteMany({
        where: { receiptNo: { startsWith: 'TEST-RCP-' } }
      })
      console.log(`- Deleted ${resPay.count} Payments`)

      // 5. Sms Reminders
      const resSms = await tx.smsReminder.deleteMany({
        where: { phone: { startsWith: '99999' } }
      })
      console.log(`- Deleted ${resSms.count} SMS Reminders`)

      // 6. EMI Schedules
      const resEmi = await tx.eMISchedule.deleteMany({
        where: { loan: { loanNo: { startsWith: 'TEST-LN-' } } }
      })
      console.log(`- Deleted ${resEmi.count} EMI Schedules`)

      // 7. Loan Status History
      const resLsh = await tx.loanStatusHistory.deleteMany({
        where: { loan: { loanNo: { startsWith: 'TEST-LN-' } } }
      })
      console.log(`- Deleted ${resLsh.count} Loan Status History records`)

      // 8. Documents
      const resDoc = await tx.document.deleteMany({
        where: {
          OR: [
            { fileName: { startsWith: 'TEST-DOC-' } },
            { loan: { loanNo: { startsWith: 'TEST-LN-' } } },
            { customer: { appNo: { startsWith: 'TEST-CUS-' } } }
          ]
        }
      })
      console.log(`- Deleted ${resDoc.count} Documents`)

      // 9. Nominees & Guarantors
      const resNom = await tx.nominee.deleteMany({
        where: { customer: { appNo: { startsWith: 'TEST-CUS-' } } }
      })
      console.log(`- Deleted ${resNom.count} Nominees`)

      const resGuar = await tx.guarantor.deleteMany({
        where: { customer: { appNo: { startsWith: 'TEST-CUS-' } } }
      })
      console.log(`- Deleted ${resGuar.count} Guarantors`)

      // 10. Loans & Drafts
      const resLoans = await tx.loan.deleteMany({
        where: { loanNo: { startsWith: 'TEST-LN-' } }
      })
      console.log(`- Deleted ${resLoans.count} Loans`)

      const resDrafts = await tx.loanDraft.deleteMany({
        where: { draftNo: { startsWith: 'DRAFT-TEST-' } }
      })
      console.log(`- Deleted ${resDrafts.count} Loan Drafts`)

      // 11. Customers
      const resCus = await tx.customer.deleteMany({
        where: { appNo: { startsWith: 'TEST-CUS-' } }
      })
      console.log(`- Deleted ${resCus.count} Customers`)

      // 12. User Sessions & Otp Logs
      const resSess = await tx.userSession.deleteMany({
        where: { user: { employeeCode: { startsWith: 'TEST-EMP-' } } }
      })
      console.log(`- Deleted ${resSess.count} User Sessions`)

      // 13. Users
      const resUser = await tx.user.deleteMany({
        where: { email: { endsWith: '@test-batch.local' } }
      })
      console.log(`- Deleted ${resUser.count} Users`)

      // 14. Master Data
      const resBanks = await tx.bank.deleteMany({
        where: { name: { startsWith: '[TEST]' } }
      })
      console.log(`- Deleted ${resBanks.count} Banks`)

      const resLoanTypes = await tx.loanType.deleteMany({
        where: { name: { startsWith: '[TEST]' } }
      })
      console.log(`- Deleted ${resLoanTypes.count} Loan Types`)

      const resBranches = await tx.branch.deleteMany({
        where: { code: { startsWith: 'TEST-BR-' } }
      })
      console.log(`- Deleted ${resBranches.count} Branches`)

      const resAreas = await tx.area.deleteMany({
        where: { name: { startsWith: '[TEST]' } }
      })
      console.log(`- Deleted ${resAreas.count} Areas`)

      const resCities = await tx.city.deleteMany({
        where: { name: { startsWith: '[TEST]' } }
      })
      console.log(`- Deleted ${resCities.count} Cities`)

      const resStates = await tx.state.deleteMany({
        where: { name: { startsWith: '[TEST]' } }
      })
      console.log(`- Deleted ${resStates.count} States`)

    })
    console.log('\n✅ Cleanup completed successfully. All test data removed.')
  } catch (error) {
    console.error('\n❌ Cleanup failed. Transaction rolled back.')
    console.error(error)
    process.exit(1)
  } finally {
    await prisma.$disconnect()
  }
}

main()
