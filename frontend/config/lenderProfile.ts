// Firm-wide values printed in the Loan Agreement. Anything left empty prints as a blank line
// (________) to be filled by hand at signing. Fill these in once and every agreement uses them.
type Bi = { en: string; gu: string }

export const LENDER: {
  constitution: Bi; address: Bi; signatory: Bi; designation: Bi; licence: Bi; grievance: Bi
  chequeBounceCharge: string
} = {
  constitution: { en: '', gu: '' },  // e.g. 'proprietorship' / 'partnership firm' / 'company'
  address: { en: '', gu: '' },        // registered office address
  signatory: { en: '', gu: '' },      // authorised signatory's name
  designation: { en: '', gu: '' },
  licence: { en: '', gu: '' },        // e.g. 'licence no. 123 under the Gujarat Money-Lenders Act, 2011'
  grievance: { en: '', gu: '' },      // grievance officer: name, telephone, email, address
  chequeBounceCharge: '',             // Rs. per dishonoured cheque / mandate
  // The late fee and the foreclosure (prepayment) charge are not set here: the agreement prints the ones
  // in Settings → Loan Rules, which are the ones the app actually charges.
}
