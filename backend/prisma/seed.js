/**
 * prisma/seed.js — Secure Database Seed with full RBAC
 */
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg'
import argon2 from 'argon2';
import 'dotenv/config';
import { ALL_PERMISSION_NAMES, ROLE_PERMISSIONS } from '../src/config/permissions.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const hash = (pwd) => argon2.hash(pwd);

// ── Helpers ───────────────────────────────────────────────────────────────────

const upsertUser = async (data) => {
  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) {
    const user = await prisma.user.update({ where: { email: data.email }, data: { password: data.password, role: data.role } });
    console.log(`  ↳ Updated: ${data.email}`);
    return user;
  }
  const user = await prisma.user.create({ data });
  console.log(`  ✓ Created: ${data.email} [${data.role}]`);
  return user;
};

/**
 * Assign default role permissions to a user via user_permissions table.
 * Idempotent — skips already-assigned permissions.
 */
const assignRolePermissions = async (userId, role, permissionMap) => {
  const perms = ROLE_PERMISSIONS[role] || [];
  for (const permName of perms) {
    const permId = permissionMap[permName];
    if (!permId) continue;
    await prisma.userPermission.upsert({
      where:  { userId_permissionId: { userId, permissionId: permId } },
      update: {},
      create: { userId, permissionId: permId },
    });
  }
};

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n🌱 Starting secure database seed...\n');

  const isProduction = process.env.NODE_ENV === 'production';

  const superAdminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD || (isProduction ? null : 'SuperAdmin@123456!');
  const adminPassword      = process.env.SEED_ADMIN_PASSWORD       || (isProduction ? null : 'Admin@123456!');
  const managerPassword    = process.env.SEED_MANAGER_PASSWORD     || (isProduction ? null : 'Manager@123456!');
  const employeePassword   = process.env.SEED_EMPLOYEE_PASSWORD    || (isProduction ? null : 'Employee@123456!');

  if (isProduction && (!superAdminPassword || !adminPassword || !managerPassword || !employeePassword)) {
    console.error('❌ All SEED_*_PASSWORD env vars must be set in production');
    process.exit(1);
  }

  // ── Phase 1: Master Data ──────────────────────────────────────────────────

  console.log('📍 Seeding States...');
  const states = [
    { name: 'Maharashtra', code: 'MH' }, { name: 'Gujarat', code: 'GJ' },
    { name: 'Rajasthan', code: 'RJ' },   { name: 'Madhya Pradesh', code: 'MP' },
    { name: 'Karnataka', code: 'KA' },   { name: 'Tamil Nadu', code: 'TN' },
    { name: 'Delhi', code: 'DL' },       { name: 'Uttar Pradesh', code: 'UP' },
  ];
  const stateMap = {};
  for (const s of states) {
    const state = await prisma.state.upsert({ where: { code: s.code }, update: {}, create: s });
    stateMap[s.code] = state.id;
    console.log(`  ✓ ${s.name}`);
  }

  console.log('\n🏙️  Seeding Cities...');
  const cities = [
    { name: 'Mumbai', stateCode: 'MH' }, { name: 'Pune', stateCode: 'MH' },
    { name: 'Nagpur', stateCode: 'MH' }, { name: 'Nashik', stateCode: 'MH' },
    { name: 'Ahmedabad', stateCode: 'GJ' }, { name: 'Surat', stateCode: 'GJ' },
    { name: 'Vadodara', stateCode: 'GJ' }, { name: 'Jaipur', stateCode: 'RJ' },
    { name: 'Jodhpur', stateCode: 'RJ' }, { name: 'Indore', stateCode: 'MP' },
    { name: 'Bhopal', stateCode: 'MP' }, { name: 'Bengaluru', stateCode: 'KA' },
    { name: 'Chennai', stateCode: 'TN' }, { name: 'New Delhi', stateCode: 'DL' },
    { name: 'Lucknow', stateCode: 'UP' },
  ];
  const cityMap = {};
  for (const c of cities) {
    const city = await prisma.city.upsert({
      where: { name_stateId: { name: c.name, stateId: stateMap[c.stateCode] } },
      update: {}, create: { name: c.name, stateId: stateMap[c.stateCode] },
    });
    cityMap[c.name] = city.id;
    console.log(`  ✓ ${c.name}`);
  }

  console.log('\n📍 Seeding Areas...');
  const areas = [
    { name: 'Andheri', city: 'Mumbai', pincode: '400053' },
    { name: 'Bandra', city: 'Mumbai', pincode: '400050' },
    { name: 'Koregaon Park', city: 'Pune', pincode: '411001' },
    { name: 'Navrangpura', city: 'Ahmedabad', pincode: '380009' },
    { name: 'Malviya Nagar', city: 'Jaipur', pincode: '302017' },
    { name: 'Vijay Nagar', city: 'Indore', pincode: '452010' },
    { name: 'Koramangala', city: 'Bengaluru', pincode: '560034' },
  ];
  for (const a of areas) {
    if (!cityMap[a.city]) continue;
    await prisma.area.upsert({
      where: { name_cityId: { name: a.name, cityId: cityMap[a.city] } },
      update: {}, create: { name: a.name, cityId: cityMap[a.city], pincode: a.pincode },
    });
    console.log(`  ✓ ${a.name}`);
  }

  console.log('\n🏢 Seeding Branches...');
  const branches = [
    { name: 'Mumbai Main Branch', code: 'MUM-01', address: 'Andheri West, Mumbai' },
    { name: 'Pune Branch',        code: 'PUN-01', address: 'Koregaon Park, Pune' },
    { name: 'Ahmedabad Branch',   code: 'AHM-01', address: 'Navrangpura, Ahmedabad' },
    { name: 'Jaipur Branch',      code: 'JAI-01', address: 'Malviya Nagar, Jaipur' },
    { name: 'Indore Branch',      code: 'IND-01', address: 'Vijay Nagar, Indore' },
    { name: 'Bengaluru Branch',   code: 'BLR-01', address: 'Koramangala, Bengaluru' },
    { name: 'Head Office',        code: 'HO-001', address: 'Mumbai, Maharashtra' },
  ];
  for (const b of branches) {
    await prisma.branch.upsert({ where: { code: b.code }, update: {}, create: b });
    console.log(`  ✓ ${b.name}`);
  }

  console.log('\n💰 Seeding Loan Types...');
  const loanTypes = [
    { name: 'Personal Loan',    minAmount: 10000,   maxAmount: 500000,   minInterestRate: 12, maxInterestRate: 24, minTenure: 6,  maxTenure: 60  },
    { name: 'Gold Loan',        minAmount: 5000,    maxAmount: 2000000,  minInterestRate: 9,  maxInterestRate: 18, minTenure: 3,  maxTenure: 36  },
    { name: 'Vehicle Loan',     minAmount: 50000,   maxAmount: 1500000,  minInterestRate: 10, maxInterestRate: 20, minTenure: 12, maxTenure: 84  },
    { name: 'Business Loan',    minAmount: 50000,   maxAmount: 5000000,  minInterestRate: 14, maxInterestRate: 28, minTenure: 12, maxTenure: 60  },
    { name: 'Education Loan',   minAmount: 50000,   maxAmount: 2000000,  minInterestRate: 8,  maxInterestRate: 15, minTenure: 12, maxTenure: 120 },
    { name: 'Home Loan',        minAmount: 500000,  maxAmount: 50000000, minInterestRate: 7,  maxInterestRate: 12, minTenure: 60, maxTenure: 360 },
    { name: 'Agriculture Loan', minAmount: 10000,   maxAmount: 300000,   minInterestRate: 7,  maxInterestRate: 14, minTenure: 6,  maxTenure: 36  },
  ];
  for (const lt of loanTypes) {
    await prisma.loanType.upsert({ where: { name: lt.name }, update: {}, create: lt });
    console.log(`  ✓ ${lt.name}`);
  }

  console.log('\n🏦 Seeding Banks...');
  const banks = [
    { name: 'State Bank of India', ifscPrefix: 'SBIN' }, { name: 'HDFC Bank', ifscPrefix: 'HDFC' },
    { name: 'ICICI Bank', ifscPrefix: 'ICIC' },          { name: 'Axis Bank', ifscPrefix: 'UTIB' },
    { name: 'Punjab National Bank', ifscPrefix: 'PUNB' },{ name: 'Bank of Baroda', ifscPrefix: 'BARB' },
    { name: 'Canara Bank', ifscPrefix: 'CNRB' },         { name: 'Kotak Mahindra Bank', ifscPrefix: 'KKBK' },
    { name: 'IndusInd Bank', ifscPrefix: 'INDB' },       { name: 'Yes Bank', ifscPrefix: 'YESB' },
    { name: 'Bank of Maharashtra', ifscPrefix: 'MAHB' },
  ];
  for (const b of banks) {
    await prisma.bank.upsert({ where: { name: b.name }, update: {}, create: b });
    console.log(`  ✓ ${b.name}`);
  }

  // ── Phase 2: Permissions ──────────────────────────────────────────────────

  console.log('\n🔐 Seeding Permissions...');
  const permissionMap = {};
  for (const name of ALL_PERMISSION_NAMES) {
    const perm = await prisma.permission.upsert({
      where:  { name },
      update: {},
      create: { name },
    });
    permissionMap[name] = perm.id;
    console.log(`  ✓ ${name}`);
  }

  // ── Phase 3: Users ────────────────────────────────────────────────────────

  console.log('\n👤 Seeding Users...');

  const superAdmin = await upsertUser({
    email: 'superadmin@dadafinance.com', password: await hash(superAdminPassword),
    name: 'Super Administrator', phone: '9000000000', role: 'SUPER_ADMIN',
    employeeCode: 'EMP-SA-001', isActive: true,
  });
  await assignRolePermissions(superAdmin.id, 'SUPER_ADMIN', permissionMap);

  const admin = await upsertUser({
    email: 'admin@dadafinance.com', password: await hash(adminPassword),
    name: 'System Administrator', phone: '9000000001', role: 'ADMIN',
    employeeCode: 'EMP-ADMIN', isActive: true,
  });
  await assignRolePermissions(admin.id, 'ADMIN', permissionMap);

  const manager = await upsertUser({
    email: 'manager@dadafinance.com', password: await hash(managerPassword),
    name: 'Branch Manager', phone: '9000000002', role: 'BRANCH_MANAGER',
    employeeCode: 'EMP-MGR-01', isActive: true,
  });
  await assignRolePermissions(manager.id, 'BRANCH_MANAGER', permissionMap);

  const loanOfficer = await upsertUser({
    email: 'loanofficer@dadafinance.com', password: await hash(employeePassword),
    name: 'Loan Officer', phone: '9000000003', role: 'LOAN_OFFICER',
    employeeCode: 'EMP-LO-01', isActive: true,
  });
  await assignRolePermissions(loanOfficer.id, 'LOAN_OFFICER', permissionMap);

  const accountant = await upsertUser({
    email: 'accountant@dadafinance.com', password: await hash(employeePassword),
    name: 'Accountant', phone: '9000000004', role: 'ACCOUNTANT',
    employeeCode: 'EMP-ACC-01', isActive: true,
  });
  await assignRolePermissions(accountant.id, 'ACCOUNTANT', permissionMap);

  const agent = await upsertUser({
    email: 'agent@dadafinance.com', password: await hash(employeePassword),
    name: 'Collection Agent', phone: '9000000005', role: 'COLLECTION_AGENT',
    employeeCode: 'EMP-CA-01', isActive: true,
  });
  await assignRolePermissions(agent.id, 'COLLECTION_AGENT', permissionMap);

  const viewer = await upsertUser({
    email: 'viewer@dadafinance.com', password: await hash(employeePassword),
    name: 'Viewer', phone: '9000000006', role: 'VIEWER',
    employeeCode: 'EMP-VW-01', isActive: true,
  });
  await assignRolePermissions(viewer.id, 'VIEWER', permissionMap);

  // ── Done ──────────────────────────────────────────────────────────────────

  console.log('\n✅ Database seeding completed!\n');
  console.log('─'.repeat(60));
  console.log('📝 Seed accounts:');
  console.log('   superadmin@dadafinance.com  [SUPER_ADMIN]  SuperAdmin@123456!');
  console.log('   admin@dadafinance.com        [ADMIN]        Admin@123456!');
  console.log('   manager@dadafinance.com      [BRANCH_MANAGER] Manager@123456!');
  console.log('   loanofficer@dadafinance.com  [LOAN_OFFICER] Employee@123456!');
  console.log('   accountant@dadafinance.com   [ACCOUNTANT]   Employee@123456!');
  console.log('   agent@dadafinance.com        [COLLECTION_AGENT] Employee@123456!');
  console.log('   viewer@dadafinance.com       [VIEWER]       Employee@123456!');
  console.log('─'.repeat(60));
}

main()
  .catch((e) => { console.error('\n❌ Seed failed:', e.message); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
