import AppError from '../../utils/appError.js';

/**
 * DLT template registry. `vars` is the exact, ordered list of {#VAR#} slots in the approved DLT text —
 * Fast2SMS substitutes `variables_values` positionally, so reordering breaks delivery.
 * Message IDs come from env: FAST2SMS_MSG_<KEY> (the numeric "Message ID" shown in Fast2SMS DLT Manager).
 * `text` is the DLT-approved wording, kept for the admin UI only; keep it identical to what Fast2SMS lists for that ID.
 * `sensitive` templates never have their variables persisted or retried.
 */
const def = (key, vars, text, extra = {}) => ({ key, vars, text, sensitive: false, ...extra });

export const TEMPLATES = Object.fromEntries([
  def('LOAN_SUBMITTED', ['loanNo'],
    'Dada Finance and Corporation has received your loan application {#VAR#}. We will notify you after the review is complete. - Team DFC'),
  def('LOAN_APPROVED', ['loanNo', 'amount'],
    'Dada Finance and Corporation has approved loan application {#VAR#} for Rs. {#VAR#}. Contact our office for next steps. - Team DFC'),
  def('LOAN_REJECTED', ['loanNo'],
    'Your loan application {#VAR#} with Dada Finance and Corporation was not approved. Please contact our office for details. - Team DFC'),
  def('LOAN_DISBURSED', ['amount', 'mode', 'loanNo'],
    'Dada Finance and Corporation has disbursed Rs. {#VAR#} via {#VAR#} for loan {#VAR#}. Contact our office for details. - Team DFC'),
  def('EMI_REMINDER', ['emiAmount', 'dueDate'],
    'Dada Finance and Corporation: Your EMI of Rs. {#VAR#} is due on {#VAR#}. Kindly ensure payment by the due date. - Team DFC'),
  def('EMI_DUE_TODAY', ['emiAmount'],
    'Dada Finance and Corporation: Your EMI of Rs. {#VAR#} is due today. Please make the payment today. Ignore if already paid. - Team DFC'),
  def('EMI_OVERDUE', ['emiAmount', 'penalty'],
    'Dada Finance and Corporation: Your EMI of Rs. {#VAR#} is overdue. Applicable penalty: Rs. {#VAR#}. Please clear the dues. - Team DFC'),
  def('PAYMENT_RECEIVED', ['amount', 'receiptNo'],
    'Dada Finance and Corporation has received your EMI payment of Rs. {#VAR#}. Receipt: {#VAR#}. Please retain it for reference. - Team DFC'),
  // shortcut: KYC_* and EMPLOYEE_CREDENTIALS wording is not registered on DLT yet, so they have no Message ID and are not sent. Register, then set FAST2SMS_MSG_<KEY> and match text/vars.
  def('KYC_VERIFIED', ['name'],
    'Dear {#VAR#}, your KYC has been verified successfully. - Dada Finance'),
  def('KYC_REJECTED', ['name'],
    'Dear {#VAR#}, your KYC could not be verified. Please visit your branch with valid documents. - Dada Finance'),
  def('LOAN_CLOSED', ['loanNo'],
    'Your loan account {#VAR#} with Dada Finance and Corporation has been closed. Contact our office for your closure letter. - Team DFC'),
  def('ACCOUNT_DEACTIVATED', [],
    'Your application account with Dada Finance and Corporation has been deactivated. Please contact our office for assistance. - Team DFC'),
  def('EMPLOYEE_CREDENTIALS', ['loginId', 'password'],
    'Welcome to Dada Finance! Login: {#VAR#} | Temp Password: {#VAR#} | Change after first login.', { sensitive: true }),
].map((t) => [t.key, t]));

export const getTemplate = (key) => {
  const tpl = TEMPLATES[key];
  if (!tpl) throw new AppError(`Unknown SMS template "${key}"`, 400);
  return tpl;
};

export const messageIdFor = (key) => process.env[`FAST2SMS_MSG_${key}`] || null;

/** Positional, pipe-separated values for Fast2SMS `variables_values`. Pipes/newlines in values would shift slots, so they are stripped. */
export function buildVariablesValues(key, variables = {}) {
  const tpl = getTemplate(key);
  const missing = tpl.vars.filter((v) => variables[v] === undefined || variables[v] === null || String(variables[v]).trim() === '');
  if (missing.length) throw new AppError(`Missing SMS variables for ${key}: ${missing.join(', ')}`, 400);
  return tpl.vars.map((v) => String(variables[v]).replace(/[|\r\n]+/g, ' ').trim()).join('|');
}
