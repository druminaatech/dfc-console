import { LoanListView } from '@/components/LoanListView'
export default function Page() { return <LoanListView title="Approved Loans" subtitle="Approved loans ready for disbursement" statusFilter="APPROVED,DISBURSEMENT_PENDING" /> }
