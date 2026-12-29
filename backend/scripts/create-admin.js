/**
 * create-admin.js
 * Creates the initial admin user directly in the database.
 * Usage: node scripts/create-admin.js
 */
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import 'dotenv/config';

const prisma = new PrismaClient();

async function main() {
  const email    = process.env.ADMIN_EMAIL    || 'admin@dadafinance.com';
  const password = process.env.ADMIN_PASSWORD || 'Admin@123456!';
  const name     = process.env.ADMIN_NAME     || 'System Administrator';

  // Unlock + upsert in one go
  const existing = await prisma.user.findUnique({ where: { email } });

  const hashed = await argon2.hash(password);

  if (existing) {
    await prisma.user.update({
      where: { email },
      data: {
        password:      hashed,
        isActive:      true,
        loginAttempts: 0,
        lockedUntil:   null,
      },
    });
    console.log(`✓ Reset password & unlocked: ${email}`);
  } else {
    await prisma.user.create({
      data: {
        email,
        password:     hashed,
        name,
        phone:        '9000000001',
        role:         'ADMIN',
        employeeCode: 'EMP-ADMIN',
        isActive:     true,
      },
    });
    console.log(`✓ Created admin user: ${email}`);
  }

  console.log(`\n  Email   : ${email}`);
  console.log(`  Password: ${password}`);
}

main()
  .catch(e => { console.error('❌', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
