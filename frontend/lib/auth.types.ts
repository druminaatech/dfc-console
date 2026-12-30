export type AppRole =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'BRANCH_MANAGER'
  | 'LOAN_OFFICER'
  | 'COLLECTION_AGENT'
  | 'ACCOUNTANT'
  | 'VIEWER'
  | 'MANAGER'
  | 'EMPLOYEE'
  | 'USER'

export interface AuthUser {
  id: string
  name: string
  email: string
  role: AppRole
  branchId?: string | null
  permissions: string[]
  /** Admin roles must turn on 2FA before the API lets them do anything else */
  twoFactorSetupRequired?: boolean
}

export const PERMISSIONS = {
  DASHBOARD_VIEW:    'dashboard.view',
  EMPLOYEE_VIEW:     'employee.view',
  EMPLOYEE_CREATE:   'employee.create',
  EMPLOYEE_UPDATE:   'employee.update',
  EMPLOYEE_DELETE:   'employee.delete',
  CUSTOMER_VIEW:     'customer.view',
  CUSTOMER_CREATE:   'customer.create',
  CUSTOMER_UPDATE:   'customer.update',
  CUSTOMER_DELETE:   'customer.delete',
  CREDIT_REPORT_VIEW:  'credit_report.view',
  CREDIT_REPORT_CHECK: 'credit_report.check',
  LOAN_VIEW:         'loan.view',
  LOAN_CREATE:       'loan.create',
  LOAN_UPDATE:       'loan.update',
  LOAN_APPROVE:      'loan.approve',
  LOAN_REJECT:       'loan.reject',
  LOAN_DISBURSE:     'loan.disburse',
  EMI_VIEW:          'emi.view',
  EMI_COLLECT:       'emi.collect',
  EMI_UPDATE:        'emi.update',
  PAYMENT_VIEW:      'payment.view',
  PAYMENT_CREATE:    'payment.create',
  PAYMENT_REFUND:    'payment.refund',
  REPORT_VIEW:       'report.view',
  REPORT_EXPORT:     'report.export',
  DOCUMENT_VIEW:     'document.view',
  DOCUMENT_UPLOAD:   'document.upload',
  DOCUMENT_DOWNLOAD: 'document.download',
  SETTINGS_VIEW:     'settings.view',
  SETTINGS_UPDATE:   'settings.update',
  ROLE_VIEW:         'role.view',
  ROLE_CREATE:       'role.create',
  ROLE_ASSIGN:       'role.assign',
  ROLE_UPDATE:       'role.update',
  AUDIT_VIEW:        'audit.view',
  BRANCH_VIEW:       'branch.view',
  BRANCH_CREATE:     'branch.create',
  BRANCH_UPDATE:     'branch.update',
  BRANCH_DELETE:     'branch.delete',
  SECURITY_VIEW:     'security.view',
  SECURITY_MANAGE:   'security.manage',
} as const

export type Permission = typeof PERMISSIONS[keyof typeof PERMISSIONS]
