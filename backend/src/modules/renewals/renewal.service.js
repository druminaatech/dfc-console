import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { generateLoanNo, retryOnLoanNoClash } from '../../utils/idGenerator.js';
import { calcFlatEMI, calcReducingEMI, calcTotalAmount } from '../../utils/emiCalculator.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { sendLoanRenewalEmail } from '../../services/email.service.js';
import { isAdult, MIN_AGE } from '../../utils/age.js';

const RENEWABLE_STATUSES = ['COMPLETED', 'CLOSED'];

class RenewalService {
  /** Check if a loan is eligible for renewal */
  async checkEligibility(loanId) {
    const loan = await prisma.loan.findUnique({
      where: { id: loanId },
      include: { customer: { select: { id: true, name: true, phone: true, kycVerified: true, dob: true } } },
    });
    if (!loan) throw new AppError('Loan not found', 404);

    const eligible = RENEWABLE_STATUSES.includes(loan.status);
    const adult = isAdult(loan.customer.dob);
    const reasons = [];
    if (!eligible) reasons.push(`Loan status is ${loan.status}; the loan must be fully paid and closed`);
    if (!loan.customer.kycVerified) reasons.push('Customer KYC not verified');
    if (!adult) reasons.push(`Customer must be at least ${MIN_AGE} years old`);

    return { eligible: eligible && loan.customer.kycVerified && adult, loan, reasons };
  }

  /**
   * Create a renewal loan.
   * Reuses customer, links to previous loan, runs fresh approval.
   */
  async createRenewal(loanId, data, userId) {
    const { eligible, loan, reasons } = await this.checkEligibility(loanId);
    if (!eligible) throw new AppError(`Loan not eligible for renewal: ${reasons.join('; ')}`, 400);

    // Check no active renewal already exists
    const existingRenewal = await prisma.loan.findFirst({
      where: { previousLoanId: loanId, status: { notIn: ['CANCELLED', 'REJECTED'] } },
    });
    if (existingRenewal) throw new AppError('A renewal already exists for this loan', 409);

    const interestType = data.interestType || loan.interestType;
    const emiAmount = interestType === 'FLAT'
      ? calcFlatEMI(data.amount, data.interestRate, data.tenure)
      : calcReducingEMI(data.amount, data.interestRate, data.tenure);
    const totalAmount = calcTotalAmount(data.amount, data.interestRate, data.tenure, interestType);

    // the number is picked inside the transaction; a clash with someone saving at the same moment just retries
    return retryOnLoanNoClash(() => prisma.$transaction(async (tx) => {
      const newLoan = await tx.loan.create({
        data: {
          loanNo: await generateLoanNo(tx),
          customerId: loan.customerId,
          loanTypeId: data.loanTypeId || loan.loanTypeId,
          loanCategory: data.loanCategory || loan.loanCategory,
          interestType,
          amount: data.amount,
          interestRate: data.interestRate,
          tenure: data.tenure,
          emiAmount: parseFloat(emiAmount),
          totalAmount: parseFloat(totalAmount),
          processingFee: data.processingFee || 0,
          insuranceAmount: data.insuranceAmount || 0,
          purpose: data.purpose || loan.purpose,
          notes: data.notes || `Renewal of ${loan.loanNo}`,
          status: 'DRAFT',
          previousLoanId: loanId,
          createdBy: userId,
        },
      });

      await tx.loanStatusHistory.create({
        data: { loanId: newLoan.id, toStatus: 'DRAFT', changedBy: userId, note: `Renewal of loan ${loan.loanNo}` },
      });

      await tx.auditLog.create({
        data: {
          userId,
          loanId: newLoan.id,
          action: 'LOAN_RENEWAL_CREATED',
          entity: 'Loan',
          entityId: newLoan.id,
          newValues: { previousLoanId: loanId, previousLoanNo: loan.loanNo },
        },
      });

      // Notify customer of loan renewal
      if (loan.customer) {
        const customer = await tx.customer.findUnique({ where: { id: loan.customerId }, select: { email: true, name: true } });
        if (customer?.email) {
          sendLoanRenewalEmail({
            to: customer.email,
            name: customer.name,
            loanNumber: newLoan.loanNo,
            newAmount: data.amount,
            newTenure: data.tenure,
            renewalDate: new Date().toLocaleDateString('en-IN'),
          }).catch(() => {});
        }
      }

      return newLoan;
    }));
  }

  /** List renewals for a loan */
  async listRenewals(loanId) {
    return prisma.loan.findMany({
      where: { previousLoanId: loanId },
      select: { id: true, loanNo: true, status: true, amount: true, createdAt: true, creator: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** List all renewals (admin) */
  async listAll(query) {
    const { skip, take, page, limit } = paginate(query);
    const where = { previousLoanId: { not: null } };
    if (query.status) where.status = query.status;
    const [loans, total] = await Promise.all([
      prisma.loan.findMany({
        where, skip, take,
        select: {
          id: true, loanNo: true, status: true, amount: true, createdAt: true,
          previousLoanId: true,
          customer: { select: { id: true, name: true, phone: true } },
          creator: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.loan.count({ where }),
    ]);
    return { loans, pagination: paginationMeta(total, page, limit) };
  }
}

export default new RenewalService();
