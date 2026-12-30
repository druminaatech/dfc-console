import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { uploadFile, getPresignedUrl } from '../../services/storage.service.js';
import { logger } from '../../utils/logger.js';
import { cibilReady, fetchCibilReportPdf, downloadReportPdf } from './surepass-cibil-pdf.js';

// The page shows this exact consent wording. Change both together and raise the version: an old screen is then refused.
export const CONSENT_VERSION = 'cibil-pdf-1.0';
const RUNNING_MS = 2 * 60 * 1000; // a PENDING row younger than this is still waiting for Surepass
const PDF_LINK_SECONDS = 120;

const FAILURES = {
  NOT_FOUND:    [422, 'No credit report was found for these details. Check the name, PAN and mobile with the customer.', 'NOT_FOUND'],
  REJECTED:     [422, 'Surepass did not accept these details. Check them with the customer.', 'FAILED'],
  NO_BALANCE:   [503, 'The Surepass account balance is used up, so no report was fetched. Ask your administrator to recharge it.', 'FAILED'],
  UNAUTHORIZED: [503, 'The credit report service is not set up correctly. Contact your administrator.', 'FAILED'],
  UNAVAILABLE:  [502, 'The credit report service is unavailable. Please try again later.', 'FAILED'],
  // The enquiry may have reached the bureau: kept as FAILED with this code so staff know not to repeat it blindly
  TIMEOUT:      [504, 'Surepass did not answer in time. The result is unknown: confirm with Surepass before trying again.', 'FAILED'],
};

const VIEW = {
  id: true, status: true, score: true, errorCode: true, createdAt: true, pdfKey: true,
  requester: { select: { name: true } },
};
const toView = ({ pdfKey, ...r }) => ({ ...r, hasPdf: !!pdfKey });

class CreditReportService {
  /** One report with the details staff confirmed. The PENDING row is written first, so the enquiry is on record even if saving the answer fails. */
  async fetchReport(customerId, userId, { name, pan, mobile, gender, userEmail }, ip) {
    if (!cibilReady()) throw new AppError('The credit report service is not set up. Contact your administrator.', 503);

    const row = await prisma.$transaction(async (tx) => {
      // Locks the customer row: a second click waits here, then sees the first request
      const found = await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} AND "deletedAt" IS NULL FOR UPDATE`;
      if (!found.length) throw new AppError('Customer not found', 404);
      const running = await tx.cibilReport.findFirst({
        where: { customerId, status: 'PENDING', createdAt: { gte: new Date(Date.now() - RUNNING_MS) } },
        select: { id: true },
      });
      if (running) throw new AppError('A credit report for this customer is already being fetched. Wait for it to finish.', 409);
      return tx.cibilReport.create({
        data: { customerId, requestedBy: userId, consentVersion: CONSENT_VERSION, consentAt: new Date() },
        select: { id: true },
      });
    });

    let result;
    try {
      result = await fetchCibilReportPdf({ name, pan, mobile, gender, userEmail });
    } catch (err) {
      await prisma.cibilReport.update({ where: { id: row.id }, data: { status: 'FAILED', errorCode: 'INTERNAL' } });
      throw err;
    }

    if (result.outcome !== 'SUCCESS') {
      const [httpCode, message, status] = FAILURES[result.outcome];
      await prisma.cibilReport.update({ where: { id: row.id }, data: { status, errorCode: result.outcome } });
      await this.#audit(userId, customerId, row.id, ip, 'CIBIL_REPORT_FAILED', { outcome: result.outcome });
      throw new AppError(message, httpCode, { code: result.outcome });
    }

    // The score is kept even when the PDF fails: fetching again would be another enquiry
    let pdfKey = null;
    const pdf = await downloadReportPdf(result);
    if (pdf) {
      try {
        ({ key: pdfKey } = await uploadFile(pdf, `cibil-report-${row.id}.pdf`, 'application/pdf', 'credit-reports'));
      } catch (err) {
        logger.error({ step: 'cibil-pdf-store', reportId: row.id, errName: err.name }, '[CIBIL] Storing the PDF failed');
      }
    }
    const errorCode = pdfKey ? null : 'PDF_MISSING';
    const saved = await prisma.cibilReport.update({
      where: { id: row.id },
      data: { status: 'SUCCESS', score: result.score, clientId: result.clientId, pdfKey, errorCode },
      select: VIEW,
    });
    await this.#audit(userId, customerId, row.id, ip, 'CIBIL_REPORT_FETCHED', { hasPdf: !!pdfKey });
    return toView(saved);
  }

  async listForCustomer(customerId) {
    const rows = await prisma.cibilReport.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' }, take: 50, select: VIEW });
    return rows.map(toView);
  }

  /** Latest reports in the caller's branch (null = all branches) */
  async listRecent(branchId) {
    const rows = await prisma.cibilReport.findMany({
      where: { customer: { deletedAt: null, ...(branchId && { branchId }) } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { ...VIEW, customer: { select: { id: true, name: true, appNo: true } } },
    });
    return rows.map(toView);
  }

  /** A 2-minute link to the stored PDF; every opening is audited */
  async pdfLink(id, user, branchId, ip) {
    const report = await prisma.cibilReport.findFirst({
      where: { id, customer: { deletedAt: null, ...(branchId && { branchId }) } },
      select: { id: true, customerId: true, pdfKey: true },
    });
    if (!report) throw new AppError('Report not found', 404);
    if (!report.pdfKey) throw new AppError('No PDF was stored for this report', 404);
    const url = await getPresignedUrl(report.pdfKey, PDF_LINK_SECONDS);
    await this.#audit(user.id, report.customerId, report.id, ip, 'CIBIL_REPORT_PDF', null);
    return { url, expiresIn: PDF_LINK_SECONDS };
  }

  #audit(userId, customerId, entityId, ipAddress, action, newValues) {
    return prisma.auditLog
      .create({ data: { userId, customerId, action, entity: 'CibilReport', entityId, ipAddress, ...(newValues && { newValues }) } })
      .catch(() => {});
  }
}

export default new CreditReportService();
