import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { encrypt, decrypt } from '../../utils/encryption.js';
import { ageFromDob, assertAdult } from '../../utils/age.js';

// Bank account numbers are stored encrypted; callers always get them decrypted
const sanitize = (g) => {
  if (!g) return g;
  return {
    ...g,
    bankAccountNo: g.bankAccountNo ? decrypt(g.bankAccountNo) : g.bankAccountNo,
  };
};

class GuarantorService {
  async listByCustomer(customerId) {
    const guarantors = await prisma.guarantor.findMany({ where: { customerId, deletedAt: null } });
    return guarantors.map(sanitize);
  }

  async listByLoan(loanId) {
    const guarantors = await prisma.guarantor.findMany({ where: { loanId, deletedAt: null } });
    return guarantors.map(sanitize);
  }

  async create(data, userId) {
    if (!data.loanId && !data.customerId) throw new AppError('loanId or customerId required', 400);
    assertAdult(data.dob, 'Guarantor');
    const { dob, bankAccountNo, ...rest } = data;
    const guarantor = await prisma.guarantor.create({
      data: {
        ...rest,
        bankAccountNo: bankAccountNo ? encrypt(bankAccountNo.trim()) : undefined,
        dob: dob ? new Date(dob) : undefined,
        age: ageFromDob(dob),
        createdBy: userId,
      },
    });
    return sanitize(guarantor);
  }

  async update(id, data) {
    const g = await prisma.guarantor.findUnique({ where: { id } });
    if (!g || g.deletedAt) throw new AppError('Guarantor not found', 404);
    if (data.dob) assertAdult(data.dob, 'Guarantor');
    const { dob, bankAccountNo, ...rest } = data;
    const updated = await prisma.guarantor.update({
      where: { id },
      data: {
        ...rest,
        ...(bankAccountNo !== undefined ? { bankAccountNo: bankAccountNo ? encrypt(bankAccountNo.trim()) : null } : {}),
        ...(dob ? { dob: new Date(dob), age: ageFromDob(dob) } : {}),
      },
    });
    return sanitize(updated);
  }

  async remove(id) {
    const g = await prisma.guarantor.findUnique({ where: { id } });
    if (!g || g.deletedAt) throw new AppError('Guarantor not found', 404);
    await prisma.guarantor.update({ where: { id }, data: { deletedAt: new Date() } });
  }
}

export default new GuarantorService();
