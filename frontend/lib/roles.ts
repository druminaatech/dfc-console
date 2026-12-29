// Roles staff can be given in the employee forms. The server accepts the same list
// (backend/src/modules/employees/employee.routes.js); change both together.
// Super Admin is never given from a form. The last three are older roles, kept for existing staff.
export const STAFF_ROLES = [
  { value: 'ADMIN',            label: 'Admin' },
  { value: 'BRANCH_MANAGER',   label: 'Branch Manager' },
  { value: 'LOAN_OFFICER',     label: 'Loan Officer' },
  { value: 'ACCOUNTANT',       label: 'Accountant' },
  { value: 'COLLECTION_AGENT', label: 'Collection Agent' },
  { value: 'VIEWER',           label: 'Viewer' },
  { value: 'MANAGER',          label: 'Manager (old role)' },
  { value: 'EMPLOYEE',         label: 'Employee (old role)' },
  { value: 'USER',             label: 'User (old role)' },
]

/** Short name for badges and lists. */
export const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  ...Object.fromEntries(STAFF_ROLES.map(r => [r.value, r.label.replace(' (old role)', '')])),
}

/** The roles this user may hand out: only an admin can make someone an admin (the server refuses it too). */
export const rolesFor = (actorRole?: string) =>
  STAFF_ROLES.filter(r => r.value !== 'ADMIN' || actorRole === 'SUPER_ADMIN' || actorRole === 'ADMIN')
