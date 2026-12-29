import prisma from '../src/config/database.js';

async function hardDeleteCustomer(id) {
  return prisma.$transaction(async (tx) => {
    await tx.customerDraft.updateMany({ where: { customerId: id }, data: { customerId: null } });
    await tx.loanDraft.deleteMany({ where: { customerId: id } });
    await tx.creditScoreRequest.deleteMany({ where: { customerId: id } });
    await tx.kycAuditLog.deleteMany({ where: { customerId: id } });
    await tx.kycConsent.deleteMany({ where: { customerId: id } });
    await tx.aadhaarKycSession.deleteMany({ where: { customerId: id } });
    await tx.nominee.deleteMany({ where: { customerId: id } });
    await tx.guarantor.deleteMany({ where: { customerId: id } });
    await tx.document.deleteMany({ where: { customerId: id } });
    const loans = await tx.loan.findMany({ where: { customerId: id } });
    for (const loan of loans) {
      await tx.payment.deleteMany({ where: { emi: { loanId: loan.id } } });
      await tx.smsReminder.deleteMany({ where: { emi: { loanId: loan.id } } });
      await tx.eMISchedule.deleteMany({ where: { loanId: loan.id } });
      await tx.loanStatusHistory.deleteMany({ where: { loanId: loan.id } });
      await tx.nominee.deleteMany({ where: { loanId: loan.id } });
      await tx.guarantor.deleteMany({ where: { loanId: loan.id } });
      await tx.document.deleteMany({ where: { loanId: loan.id } });
      await tx.loanDraft.deleteMany({ where: { loanId: loan.id } });
      await tx.loan.delete({ where: { id: loan.id } });
    }
    return tx.customer.delete({ where: { id } });
  });
}

async function hardDeleteUser(id) {
  return prisma.$transaction(async (tx) => {
    await tx.customer.updateMany({ where: { employeeId: id }, data: { employeeId: null } });
    await tx.customer.updateMany({ where: { createdBy: id }, data: { createdBy: null } }).catch(() => {});
    await tx.customer.updateMany({ where: { updatedBy: id }, data: { updatedBy: null } });
    await tx.userSession.deleteMany({ where: { userId: id } });
    await tx.userPermission.deleteMany({ where: { userId: id } });
    await tx.notification.deleteMany({ where: { userId: id } });
    await tx.customerDraft.deleteMany({ where: { createdBy: id } });
    await tx.loanDraft.deleteMany({ where: { createdBy: id } });
    return tx.user.delete({ where: { id } });
  });
}

async function main() {
  const deletedCustomers = await prisma.customer.findMany({
    where: { deletedAt: { not: null } },
    select: { id: true, name: true }
  });

  console.log(`Found ${deletedCustomers.length} soft-deleted customer(s) to purge.`);
  for (const c of deletedCustomers) {
    await hardDeleteCustomer(c.id);
    console.log(`Purged customer: ${c.name} (${c.id})`);
  }

  const deletedUsers = await prisma.user.findMany({
    where: { deletedAt: { not: null } },
    select: { id: true, name: true }
  });

  console.log(`Found ${deletedUsers.length} soft-deleted user(s) to purge.`);
  for (const u of deletedUsers) {
    await hardDeleteUser(u.id);
    console.log(`Purged user: ${u.name} (${u.id})`);
  }

  console.log('Cleanup completed successfully.');
}

main()
  .catch((e) => {
    console.error('Cleanup error:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
