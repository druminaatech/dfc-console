import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { encrypt, decrypt } from '../../utils/encryption.js';
import { ageFromDob, assertAdult } from '../../utils/age.js';

// Bank account numbers are stored encrypted; callers always get them decrypted
const sanitize = (n) => {
  if (!n) return n;
  return {
    ...n,
    bankAccountNo: n.bankAccountNo ? decrypt(n.bankAccountNo) : n.bankAccountNo,
  };
};

class NomineeService {
  async listByCustomer(customerId) {
    const nominees = await prisma.nominee.findMany({ where: { customerId, deletedAt: null } });
    return nominees.map(sanitize);
  }

  async listByLoan(loanId) {
    const nominees = await prisma.nominee.findMany({ where: { loanId, deletedAt: null } });
    return nominees.map(sanitize);
  }

  async create(data, userId) {
    if (!data.loanId && !data.customerId) throw new AppError('loanId or customerId required', 400);
    assertAdult(data.dob, 'Nominee');
    const { dob, bankAccountNo, ...rest } = data;
    const nominee = await prisma.nominee.create({
      data: {
        ...rest,
        bankAccountNo: bankAccountNo ? encrypt(bankAccountNo.trim()) : undefined,
        dob: dob ? new Date(dob) : undefined,
        age: ageFromDob(dob),
        createdBy: userId,
      },
    });
    return sanitize(nominee);
  }

  async update(id, data) {
    const n = await prisma.nominee.findUnique({ where: { id } });
    if (!n || n.deletedAt) throw new AppError('Nominee not found', 404);
    if (data.dob) assertAdult(data.dob, 'Nominee');
    const { dob, bankAccountNo, ...rest } = data;
    const updated = await prisma.nominee.update({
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
    const n = await prisma.nominee.findUnique({ where: { id } });
    if (!n || n.deletedAt) throw new AppError('Nominee not found', 404);
    await prisma.nominee.update({ where: { id }, data: { deletedAt: new Date() } });
  }
}

export default new NomineeService();
