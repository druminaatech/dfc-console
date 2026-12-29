/**
 * One-time migration: free unique fields (phone, email, pan, aadhaar)
 * on all soft-deleted User and Customer records so those values can be
 * re-registered by new employees/customers.
 *
 * Run once:  node scripts/fix-deleted-unique-fields.js
 */

import prisma from '../src/config/database.js';

async function main() {
  // ── Employees (User table) ────────────────────────────────────────────────
  const deletedUsers = await prisma.user.findMany({
    where: { deletedAt: { not: null } },
    select: { id: true, phone: true, email: true, pan: true, aadhaar: true },
  });

  console.log(`Found ${deletedUsers.length} soft-deleted employee(s) to fix.`);

  for (const u of deletedUsers) {
    const suffix = `_deleted_${u.id.slice(0, 8)}`;
    // Skip if already suffixed from a previous run
    if (u.email?.includes('_deleted_')) continue;

    await prisma.user.update({
      where: { id: u.id },
      data: {
        phone:   u.phone   && !u.phone.includes('_deleted_')   ? `${u.phone}${suffix}`   : u.phone,
        email:   u.email   && !u.email.includes('_deleted_')   ? `${u.email}${suffix}`   : u.email,
        pan:     u.pan     && !u.pan.includes('_deleted_')     ? `${u.pan}${suffix}`     : u.pan,
        aadhaar: u.aadhaar && !u.aadhaar.includes('_deleted_') ? `${u.aadhaar}${suffix}` : u.aadhaar,
      },
    });
    console.log(`  Fixed employee ${u.id} (phone: ${u.phone})`);
  }

  // ── Customers ─────────────────────────────────────────────────────────────
  const deletedCustomers = await prisma.customer.findMany({
    where: { deletedAt: { not: null } },
    select: { id: true, phone: true, email: true, pan: true, aadhaar: true },
  });

  console.log(`Found ${deletedCustomers.length} soft-deleted customer(s) to fix.`);

  for (const c of deletedCustomers) {
    const suffix = `_deleted_${c.id.slice(0, 8)}`;
    if (c.phone?.includes('_deleted_')) continue;

    await prisma.customer.update({
      where: { id: c.id },
      data: {
        phone:   c.phone   && !c.phone.includes('_deleted_')   ? `${c.phone}${suffix}`   : c.phone,
        email:   c.email   && !c.email.includes('_deleted_')   ? `${c.email}${suffix}`   : c.email,
        pan:     c.pan     && !c.pan.includes('_deleted_')     ? `${c.pan}${suffix}`     : c.pan,
        aadhaar: c.aadhaar && !c.aadhaar.includes('_deleted_') ? `${c.aadhaar}${suffix}` : c.aadhaar,
      },
    });
    console.log(`  Fixed customer ${c.id} (phone: ${c.phone})`);
  }

  console.log('Done. All soft-deleted unique fields have been freed.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
