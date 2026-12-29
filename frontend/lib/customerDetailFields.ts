// The customer details page, laid out exactly like the creation form (same section titles, order and labels).
// Only fields the form asks for belong here.
import { GENDER, MARITAL, type FieldDef } from './customerFields'

export const DETAIL_SECTIONS: { title: string; fields: FieldDef[] }[] = [
  {
    title: 'Employee Side Information', fields: [
      { key: 'appNo', label: 'Customer ID' },
      { key: 'branchId', label: 'Branch', kind: 'select', options: 'branches' },
      { key: 'employeeId', label: 'Assigned Employee', kind: 'select', options: 'employees' },
      { key: 'createdAt', label: 'Registration Date', show: 'date' },
    ]
  },
  {
    title: 'Personal Details', fields: [
      { key: 'name', label: 'Full Name' },
      { key: 'dob', label: 'Date of Birth', show: 'date' },
      { key: 'age', label: 'Age' },
      { key: 'gender', label: 'Gender', kind: 'select', options: GENDER },
      { key: 'maritalStatus', label: 'Marital Status', kind: 'select', options: MARITAL },
      { key: 'fatherName', label: "Father's Name" },
      { key: 'motherName', label: "Mother's Name" },
      { key: 'bloodGroup', label: 'Blood Group' },
    ]
  },
  {
    title: 'Contact Details', fields: [
      { key: 'phone', label: 'Mobile Number' },
      { key: 'altPhone', label: 'Alternate Mobile 1' },
      { key: 'altPhone2', label: 'Alternate Mobile 2' },
      { key: 'email', label: 'Email Address' },
    ]
  },
  {
    title: 'Residential Address', fields: [
      // The form has House / Flat No. and Street separately; only one combined value is stored
      { key: 'street', label: 'House / Street' },
      { key: 'areaId', label: 'Area / Village', kind: 'select', options: 'areas' },
      { key: 'cityId', label: 'City / Town', kind: 'select', options: 'cities' },
      { key: 'pincode', label: 'PIN Code' },
      { key: 'landmark', label: 'Landmark' },
      { key: 'address', label: 'Full Address', wide: true },
    ]
  },
  {
    title: 'Employment & Income', fields: [
      { key: 'occupation', label: 'Occupation' },
      { key: 'income', label: 'Monthly Income (₹)', show: 'inr' },
      { key: 'jobAddress', label: 'Workplace Address' },
    ]
  },
  {
    title: 'KYC Details', fields: [
      { key: 'pan', label: 'PAN Number', show: 'tail5' },
      { key: 'aadhaar', label: 'Aadhaar (from KYC)', show: 'aadhaar' },
    ]
  },
  {
    title: 'Bank Account Details', fields: [
      { key: 'bankHolderName', label: 'Account Holder Name' },
      { key: 'bankAccountNo', label: 'Account Number', show: 'tail4' },
      { key: 'bankName', label: 'Bank Name' },
      { key: 'bankBranch', label: 'Bank Branch Name' },
      { key: 'bankIfsc', label: 'IFSC Code' },
    ]
  },
]
