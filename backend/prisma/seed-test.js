import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import * as dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import argon2 from 'argon2'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '../.env') })

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })
const BATCH = process.env.TEST_SEED_BATCH || 'DLF_TEST_2026_01'
const PASSWORD = process.env.TEST_USER_PASSWORD || 'Test@1234'
const FAKE_DOMAIN = '@test-batch.local'

async function main() {
  console.log('────────────────────────────────────────────────────────────────────────')
  console.log('DLF LOAN MANAGEMENT SYSTEM - REALISTIC TEST DATA SEED')
  console.log('────────────────────────────────────────────────────────────────────────')

  const env = process.env.NODE_ENV || 'development'
  const appEnv = process.env.APP_ENV || 'development'
  if (env === 'production' || appEnv === 'production') {
    console.error('❌ CRITICAL ERROR: Cannot seed test data in production.')
    process.exit(1)
  }
  if (process.env.ALLOW_TEST_DATA_SEED !== 'true') {
    console.error('❌ ERROR: Explicit confirmation required. Set ALLOW_TEST_DATA_SEED=true in .env')
    process.exit(1)
  }
  const dbUrl = process.env.DATABASE_URL || ''
  if (dbUrl.includes('prod') || dbUrl.includes('production')) {
    console.error('❌ CRITICAL ERROR: DB URL suggests production. Aborting.')
    process.exit(1)
  }

  console.log(`✅ Environment verified: ${env}`)
  console.log(`✅ Target DB: ${dbUrl.split('@')[1]?.split('/')[0] || 'Local/Unknown'}`)
  console.log(`✅ Batch ID: ${BATCH}\n`)

  const manifest = {}
  try {
    const pwdHash = await argon2.hash(PASSWORD)

    // PHASE 1: Master Data
    console.log('-> Seeding Master Data...')
    const state = await prisma.state.upsert({
      where: { code: 'TS_01' },
      update: {},
      create: { name: '[TEST] Maharashtra', code: 'TS_01' }
    })
    
    const city = await prisma.city.upsert({
      where: { name_stateId: { name: '[TEST] Mumbai', stateId: state.id } },
      update: {},
      create: { name: '[TEST] Mumbai', stateId: state.id }
    })
    
    const area = await prisma.area.upsert({
      where: { name_cityId: { name: '[TEST] Andheri', cityId: city.id } },
      update: {},
      create: { name: '[TEST] Andheri', cityId: city.id, pincode: '400053' }
    })

    const branchArr = []
    for (let i = 1; i <= 4; i++) {
      const b = await prisma.branch.upsert({
        where: { code: `TEST-BR-00${i}` },
        update: {},
        create: { name: `[TEST] Branch ${i}`, code: `TEST-BR-00${i}`, address: `Test Area ${i}`, phone: `999990000${i}` }
      })
      branchArr.push(b)
    }

    const loanType = await prisma.loanType.upsert({
      where: { name: '[TEST] Personal Loan' },
      update: {},
      create: { name: '[TEST] Personal Loan', minAmount: 10000, maxAmount: 500000, minInterestRate: 10, maxInterestRate: 24, minTenure: 3, maxTenure: 60 }
    })

    const bank = await prisma.bank.upsert({
      where: { name: '[TEST] Test Bank' },
      update: {},
      create: { name: '[TEST] Test Bank', ifscPrefix: 'TEST' }
    })

    // PHASE 2 & 3: Users & Employees
    console.log('-> Seeding Users & Employees...')
    const roles = ['ADMIN', 'MANAGER', 'EMPLOYEE']
    const users = []
    
    for (let i = 1; i <= 30; i++) {
      const empCode = `TEST-EMP-${i.toString().padStart(3, '0')}`
      const role = i === 1 ? 'ADMIN' : (i <= 5 ? 'MANAGER' : 'EMPLOYEE')
      const branchId = branchArr[i % branchArr.length].id
      
      const u = await prisma.user.upsert({
        where: { employeeCode: empCode },
        update: {},
        create: {
          email: `employee${i}${FAKE_DOMAIN}`,
          password: pwdHash,
          name: `Test Employee ${i}`,
          phone: `99999100${i.toString().padStart(2, '0')}`,
          role: role,
          branchId: branchId,
          employeeCode: empCode,
          designation: role === 'MANAGER' ? 'Branch Manager' : 'Loan Officer'
        }
      })
      users.push(u)
    }
    manifest.adminUser = users[0].email

    // PHASE 4: Customers
    console.log('-> Seeding Customers...')
    const customers = []
    for (let i = 1; i <= 100; i++) {
      const appNo = `TEST-CUS-${i.toString().padStart(4, '0')}`
      const branchId = branchArr[i % branchArr.length].id
      const creator = users[i % users.length].id
      
      const c = await prisma.customer.upsert({
        where: { appNo },
        update: {},
        create: {
          appNo,
          name: `Test Customer ${i}`,
          phone: `9999920${i.toString().padStart(3, '0')}`,
          email: `customer${i}${FAKE_DOMAIN}`,
          aadhaar: `XXXX-XXXX-${(1000 + i).toString()}`,
          pan: `TESTP${(1000 + i).toString()}A`,
          address: 'Test Street, Test Area',
          branchId: branchId,
          createdBy: creator,
          kycVerified: i % 5 !== 0,
          isActive: true
        }
      })
      customers.push(c)
    }
    manifest.sampleCustomer = customers[0].appNo

    // PHASE 5: Loans & EMIs
    console.log('-> Seeding Loans & Payments...')
    const statuses = ['PENDING_VERIFICATION', 'APPROVED', 'ACTIVE', 'CLOSED', 'DEFAULTED']
    let dueTodayLoan, overdueLoan, closedLoan, activeLoan
    
    for (let i = 1; i <= 150; i++) {
      const loanNo = `TEST-LN-${i.toString().padStart(4, '0')}`
      const c = customers[i % customers.length]
      const status = statuses[i % statuses.length]
      
      const l = await prisma.loan.upsert({
        where: { loanNo },
        update: {},
        create: {
          loanNo,
          customerId: c.id,
          loanTypeId: loanType.id,
          amount: 50000,
          interestRate: 12,
          tenure: 12,
          emiAmount: 4442.44, // Flat approx for 12% 1 year
          totalAmount: 53309.28,
          status: status,
          createdBy: users[0].id,
          disbursedAt: status === 'ACTIVE' || status === 'CLOSED' ? new Date() : null,
        }
      })

      if (status === 'ACTIVE' || status === 'CLOSED') {
        if (!activeLoan) activeLoan = l.loanNo
        if (status === 'CLOSED' && !closedLoan) closedLoan = l.loanNo

        // Generate EMI Schedule
        let isOverdue = false
        let isDueToday = false
        for (let e = 1; e <= 12; e++) {
          const dueDate = new Date()
          dueDate.setMonth(dueDate.getMonth() + (e - 6)) // Spread past & future

          let emiStatus = 'PENDING'
          let paidAmount = 0
          let paidDate = null
          
          if (dueDate < new Date()) {
            if (e % 3 === 0 && status !== 'CLOSED') {
              emiStatus = 'OVERDUE'
              isOverdue = true
            } else {
              emiStatus = 'PAID'
              paidAmount = l.emiAmount
              paidDate = new Date(dueDate)
            }
          }

          if (dueDate.toDateString() === new Date().toDateString()) {
            isDueToday = true
          }
          
          const emi = await prisma.eMISchedule.upsert({
            where: { loanId_emiNumber: { loanId: l.id, emiNumber: e } },
            update: {},
            create: {
              loanId: l.id,
              emiNumber: e,
              dueDate: dueDate,
              amount: l.emiAmount,
              principal: l.amount / 12,
              interest: (l.totalAmount - l.amount) / 12,
              status: emiStatus,
              paidAmount,
              paidDate
            }
          })

          // Add Payment if paid
          if (emiStatus === 'PAID') {
            await prisma.payment.upsert({
              where: { receiptNo: `TEST-RCP-${l.loanNo}-${e}` },
              update: {},
              create: {
                emiId: emi.id,
                amount: paidAmount,
                paymentMode: 'CASH',
                receiptNo: `TEST-RCP-${l.loanNo}-${e}`,
                paidAt: paidDate || new Date()
              }
            })
          }
        }
        if (isOverdue && !overdueLoan) overdueLoan = l.loanNo
        if (isDueToday && !dueTodayLoan) dueTodayLoan = l.loanNo
      }
    }

    manifest.activeLoan = activeLoan
    manifest.closedLoan = closedLoan
    manifest.overdueLoan = overdueLoan
    manifest.dueTodayLoan = dueTodayLoan

    fs.writeFileSync(path.join(__dirname, 'seed-test-manifest.json'), JSON.stringify(manifest, null, 2))
    console.log('\n✅ Seeding complete. Manifest written to seed-test-manifest.json')
    console.log(`\nTo login, use:\nEmail: ${manifest.adminUser}\nPassword: ${PASSWORD}\n`)

  } catch (error) {
    console.error('\n❌ Seeding failed.', error)
    process.exit(1)
  } finally {
    await prisma.$disconnect()
  }
}

main()
