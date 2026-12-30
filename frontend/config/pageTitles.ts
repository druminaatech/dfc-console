export const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/loans/add': 'Add New Loan',
  '/loans/list': 'Loan List',
  '/loans/approved': 'Approved Loans',
  '/loans/disbursed': 'Disbursed Loans',
  '/loans/approval': 'Pending Approval',
  '/customers/add': 'Add New Customer',
  '/customers/list': 'Customer List',
  '/employees/add': 'Add New Employee',
  '/employees/list': 'Employee List',
  '/emi/collection': 'EMI Collection',
  '/emi/calendar': 'EMI Calendar',
  '/emi/upcoming': 'Upcoming EMI',
  '/emi/payment-methods': 'Payment Methods',
  '/reports': 'Reports',
  '/reports/transaction-history': 'Transaction History',
  '/reports/cash-reconciliation': 'Cash Reconciliation',
  '/reports/outstanding': 'Outstanding Dues',
  '/reports/portfolio-at-risk': 'Portfolio at Risk',
  '/reports/income': 'Income Report',
  '/reports/disbursements': 'Disbursement Report',
  '/tools/emi-calculator': 'EMI Calculator',
  '/credit-reports': 'CIBIL Report',
  '/master/states': 'States Setup',
  '/master/cities': 'Cities Setup',
  '/master/areas': 'Areas Setup',
  '/master/branches': 'Branches Setup',
  '/master/loan-types': 'Loan Types Setup',
  '/master/banks': 'Banks Setup',
  '/notifications': 'Notifications',
  '/settings': 'Settings',
  '/profile': 'My Profile',
}

export function getPageTitle(pathname: string): string {
  // Exact match
  if (PAGE_TITLES[pathname]) {
    return PAGE_TITLES[pathname]
  }

  // Dynamic routes handling (e.g. /loans/123 -> Loan Details)
  if (pathname.startsWith('/loans/') && pathname.split('/').length === 3) {
    return 'Loan Details'
  }
  if (pathname.startsWith('/customers/') && pathname.split('/').length === 3) {
    return 'Customer Details'
  }
  if (pathname.startsWith('/employees/') && pathname.split('/').length === 3) {
    return 'Employee Details'
  }
  if (pathname.startsWith('/emi/') && pathname.split('/').length === 3) {
    return 'EMI Details'
  }

  // Fallback title formatting: /reports/some-report -> Some Report
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length > 0) {
    const lastSegment = segments[segments.length - 1]
    return lastSegment
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  }

  return 'Dada Finance & Corporation'
}
