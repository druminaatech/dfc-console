// translations.ts — English / Gujarati / Both
export type Lang = 'en' | 'gu' | 'both'
type T = Record<string, { en: string | string[]; gu: string | string[] }>

export const t: T = {
  confidential: { en: 'CONFIDENTIAL DOCUMENT', gu: 'ગોપનીય દસ્તાવેજ' },

  // Document titles
  sanctionLetter: { en: 'LOAN SANCTION LETTER', gu: 'લોન મંજૂરી પત્ર' },
  promissoryNote: { en: 'PROMISSORY NOTE', gu: 'વચન-ચિઠ્ઠી' },
  declarationForm: { en: 'DECLARATION FORM', gu: 'ઘોષણા ફોર્મ' },
  cashVoucher: { en: 'CASH DISBURSEMENT VOUCHER', gu: 'રોકડ વિતરણ વાઉચર' },
  paymentVoucher: { en: 'PAYMENT VOUCHER', gu: 'ચુકવણી વાઉચર' },
  goldReceipt: { en: 'GOLD RECEIPT', gu: 'સોનાની રસીદ' },
  nomineeDetails: { en: 'NOMINEE DETAILS', gu: 'નોમિની વિગત' },
  guarantorDetails: { en: 'GUARANTOR DETAILS', gu: 'જામીન વિગત' },
  verificationReport: { en: 'CUSTOMER VERIFICATION REPORT', gu: 'કસ્ટમર વેરિફિકેશન રિપોર્ટ' },

  // Home visit (verification report)
  secVisit: { en: 'Home visit', gu: 'સ્થાન ચકાસણી' },
  secHousePhoto: { en: 'Photo of the house', gu: 'ઘરનો ફોટો' },
  visitDate: { en: 'Visit Date', gu: 'ચકાસણી તારીખ' },
  verifiedByStaff: { en: 'Verified By', gu: 'વેરિફાયરનું નામ' },
  residence: { en: 'Home', gu: 'ઘર' },
  residenceOwned: { en: 'Own house', gu: 'પોતાનું' },
  residenceRented: { en: 'Rented', gu: 'ભાડે' },
  landlordName: { en: 'Landlord Name', gu: 'મકાન માલિકનું નામ' },
  landlordAddress: { en: 'Landlord Address', gu: 'મકાન માલિકનું સરનામું' },
  neighbourFeedback: { en: 'Neighbours’ Feedback', gu: 'આસપાસના લોકોનો ફીડબેક' },
  remarks: { en: 'Remarks', gu: 'નોંધ' },
  gpsLocation: { en: 'GPS Location', gu: 'GPS લોકેશન' },
  photoTakenOn: { en: 'Visit of', gu: 'ચકાસણી તારીખ' },
  staffSignature: { en: 'Staff / Verifier Signature', gu: 'સ્ટાફ / વેરિફાયર સહી' },
  verificationMissing: {
    en: 'The home visit has not been recorded for this loan yet. Fill it in before printing this report.',
    gu: 'આ લોન માટે સ્થાન ચકાસણી હજુ નોંધાઈ નથી. આ રિપોર્ટ છાપતા પહેલાં તે ભરો.',
  },
  verificationBody: {
    en: 'I visited the borrower’s home on the date above and confirm that the details recorded in this report are what I saw and was told.',
    gu: 'મેં ઉપર દર્શાવેલ તારીખે દેણદારના ઘરની મુલાકાત લીધી છે અને ખાતરી આપું છું કે આ રિપોર્ટમાં નોંધેલ વિગતો મેં જોઈ અને જાણી તે મુજબ છે.',
  },

  // Security cheques (promissory note)
  grpCheques: { en: 'Security cheques', gu: 'સિક્યોરિટી ચેક' },
  chequeNo: { en: 'Cheque No', gu: 'ચેક નં.' },
  chequeBank: { en: 'Cheque Bank / Account', gu: 'ચેકની બેંક / ખાતું' },
  chequeBody: {
    en: 'I have given the cheques listed below as security for this loan. If I fail to pay an installment, Dada Finance & Corporation may present them, but only for the amount then due and unpaid under this loan.',
    gu: 'મેં આ લોન માટે નીચે દર્શાવેલ ચેક સિક્યોરિટી તરીકે આપ્યા છે. જો હું હપ્તો ચૂકવવામાં નિષ્ફળ જાઉં, તો દાદા ફાઇનાન્સ & કોર્પોરેશન તે ચેક રજૂ કરી શકે છે, પરંતુ ફક્ત આ લોન હેઠળ તે સમયે બાકી અને ન ચૂકવાયેલી રકમ માટે જ.',
  },

  // Guarantor and address-change
  guarantorAddress: { en: 'Guarantor Address', gu: 'જામીનનું સરનામું' },
  guaranteeBody: {
    en: 'I, the guarantor named above, know the borrower well. If the borrower fails to repay this loan as agreed, I will be responsible for paying the amount due under it.',
    gu: 'હું, ઉપર દર્શાવેલ જામીન, દેણદારને સારી રીતે ઓળખું છું. જો દેણદાર કરાર મુજબ આ લોન ચૂકવવામાં નિષ્ફળ જાય, તો તેની બાકી રકમ ચૂકવવાની જવાબદારી મારી રહેશે.',
  },
  secGuarantorConfirmation: { en: 'Guarantor’s confirmation', gu: 'જામીનની ખાતરી' },
  addressChangeGuarantor: {
    en: 'I, the guarantor, know the borrower well and understand that the borrower’s address must stay correct while the loan is running. If I learn that the borrower has moved, I will inform Dada Finance & Corporation.',
    gu: 'હું, જામીન, દેણદારને સારી રીતે ઓળખું છું અને સમજું છું કે લોન ચાલુ હોય ત્યાં સુધી દેણદારનું સરનામું સાચું હોવું જરૂરી છે. જો મને ખબર પડે કે દેણદારે સરનામું બદલ્યું છે, તો હું દાદા ફાઇનાન્સ & કોર્પોરેશનને જાણ કરીશ.',
  },

  // Fields
  loanNo: { en: 'Loan No', gu: 'લોન નં.' },
  loanDate: { en: 'Loan Date', gu: 'લોન તારીખ' },
  customerName: { en: 'Customer Name', gu: 'ગ્રાહકનું નામ' },
  fatherName: { en: "Father's Name", gu: 'પિતાનું નામ' },
  motherName: { en: "Mother's Name", gu: 'માતાનું નામ' },
  spouseName: { en: "Spouse's Name", gu: 'જીવનસાથીનું નામ' },
  dob: { en: 'Date of Birth', gu: 'જન્મ તારીખ' },
  age: { en: 'Age', gu: 'ઉંમર' },
  gender: { en: 'Gender', gu: 'લિંગ' },
  maritalStatus: { en: 'Marital Status', gu: 'વૈવાહિક સ્થિતિ' },
  bloodGroup: { en: 'Blood Group', gu: 'રક્ત જૂથ' },
  mobile: { en: 'Mobile', gu: 'મોબાઇલ' },
  altMobile: { en: 'Alt. Mobile', gu: 'વૈકલ્પિક મોબાઇલ' },
  email: { en: 'Email', gu: 'ઇ-મેઇલ' },
  whatsapp: { en: 'WhatsApp', gu: 'WhatsApp' },
  aadhaarNo: { en: 'Aadhaar No', gu: 'આધાર નં.' },
  panNo: { en: 'PAN No', gu: 'PAN નં.' },
  address: { en: 'Current Address', gu: 'વર્તમાન સરનામું' },
  pincode: { en: 'Pincode', gu: 'પિનકોડ' },
  occupation: { en: 'Occupation', gu: 'વ્યવસાય' },
  income: { en: 'Monthly Income', gu: 'માસિક આવક' },
  bankAccount: { en: 'Bank Account No', gu: 'બેંક ખાતા નં.' },
  bankHolderName: { en: 'Account Holder', gu: 'ખાતાધારક' },
  bankName: { en: 'Bank Name', gu: 'બેંક નામ' },
  bankBranch: { en: 'Bank Branch', gu: 'બેંક શાખા' },
  loanCategory: { en: 'Loan Category', gu: 'લોન શ્રેણી' },
  loanAmount: { en: 'Loan Amount', gu: 'લોન રકમ' },
  interestRate: { en: 'Interest Rate', gu: 'વ્યાજ દર' },
  interestType: { en: 'Interest Type', gu: 'વ્યાજ પ્રકાર' },
  processingFee: { en: 'Processing Fee', gu: 'પ્રોસેસિંગ ફી' },
  netDisbursement: { en: 'Net Disbursement', gu: 'ચોખ્ખી ચૂકવણી' },
  totalPayable: { en: 'Total Payable', gu: 'કુલ ચૂકવવાપાત્ર' },
  installments: { en: 'Installments', gu: 'હપ્તા' },
  extraCharges: { en: 'Extra Charges', gu: 'વધારાના ચાર્જ' },
  lessFileCharges: { en: 'Less: File Charges', gu: 'બાદ: ફાઇલ ચાર્જ' },
  lessExtraCharges: { en: 'Less: Extra Charges', gu: 'બાદ: વધારાના ચાર્જ' },
  netPaid: { en: 'Net Amount Paid', gu: 'ચૂકવેલ ચોખ્ખી રકમ' },
  paymentRef: { en: 'Transaction / Cheque No', gu: 'ટ્રાન્ઝેક્શન / ચેક નં.' },
  nomineeName: { en: 'Nominee Name', gu: 'નોમિનીનું નામ' },
  guarantorName: { en: 'Guarantor Name', gu: 'જામીનનું નામ' },
  identityProof: { en: 'Identity Proof', gu: 'ઓળખનો પુરાવો' },
  identityNo: { en: 'Identity No', gu: 'ઓળખ નંબર' },
  bankNameIfsc: { en: 'Bank Name & IFSC', gu: 'બેંકનું નામ અને IFSC' },
  closedOn: { en: 'Closed On', gu: 'બંધ તારીખ' },
  foreclosureAmount: { en: 'Foreclosure Amount', gu: 'વહેલી બંધ કરવાની રકમ' },
  collateral: { en: 'Collateral', gu: 'ગીરો' },
  collateralNone: { en: 'None', gu: 'નથી' },
  collateralHeld: { en: 'Still held', gu: 'હજુ કંપની પાસે છે' },
  collateralReleased: { en: 'Released to', gu: 'પરત આપેલ' },
  vehicleMake: { en: 'Make / Brand', gu: 'બનાવટ / બ્રાન્ડ' },
  vehicleYear: { en: 'Year of Manufacture', gu: 'ઉત્પાદન વર્ષ' },
  regNumber: { en: 'Registration Number', gu: 'નોંધણી નંબર' },
  insuranceCompany: { en: 'Insurance Company', gu: 'વીમા કંપની' },
  insurancePolicyNo: { en: 'Insurance Policy No', gu: 'વીમા પૉલિસી નં.' },
  netWeight: { en: 'Net Weight (grams)', gu: 'ચોખ્ખું વજન (ગ્રામ)' },
  grossWeight: { en: 'Gross Weight (grams)', gu: 'કુલ વજન (ગ્રામ)' },
  appraiserName: { en: 'Appraiser Name', gu: 'મૂલ્યાંકનકારનું નામ' },
  docNotGold: { en: 'A Gold Receipt applies only to a gold loan.', gu: 'સોનાની રસીદ ફક્ત ગોલ્ડ લોન માટે છે.' },
  docUnknown: { en: 'This document is not available.', gu: 'આ દસ્તાવેજ ઉપલબ્ધ નથી.' },
  emiAmount: { en: 'EMI Amount', gu: 'EMI રકમ' },
  emiStartDate: { en: 'EMI Start Date', gu: 'EMI શરૂ તારીખ' },
  purpose: { en: 'Loan Purpose', gu: 'લોન હેતુ' },
  notes: { en: 'Notes / Remarks', gu: 'નોંધ / ટિપ્પણી' },
  securityType: { en: 'Security Type', gu: 'સુરક્ષા પ્રકાર' },
  securityValue: { en: 'Security Value', gu: 'સુરક્ષા મૂલ્ય' },
  securityDesc: { en: 'Security Description', gu: 'સુરક્ષા વર્ણન' },
  relation: { en: 'Relationship', gu: 'સંબંધ' },
  sharePercent: { en: 'Share %', gu: 'હિસ્સો %' },
  sanctionedAmt: { en: 'Sanctioned Amount', gu: 'મંજૂર રકમ' },
  repaymentPeriod: { en: 'Repayment Period', gu: 'ચૂકવણી સમયગાળો' },
  principalAmt: { en: 'Principal Amount', gu: 'મૂળ રકમ' },
  totalInterest: { en: 'Total Interest', gu: 'કુલ વ્યાજ' },
  voucherNo: { en: 'Voucher No', gu: 'વાઉચર નં.' },
  date: { en: 'Date', gu: 'તારીખ' },
  amount: { en: 'Amount', gu: 'રકમ' },
  mode: { en: 'Payment Mode', gu: 'ચૂકવણી પ્રકાર' },
  account: { en: 'Account', gu: 'ખાતું' },
  vehicleModel: { en: 'Vehicle Model', gu: 'વાહન મોડેલ' },
  vehicleType: { en: 'Vehicle Type', gu: 'વાહન પ્રકાર' },
  chassisNo: { en: 'Chassis No', gu: 'ચેસિસ નં.' },
  engineNo: { en: 'Engine No', gu: 'એન્જિન નં.' },
  noOfKeys: { en: 'No. of Keys', gu: 'ચાવીઓ' },
  rcReceived: { en: 'RC Book Received', gu: 'RC બુક મળ્યું' },
  itemName: { en: 'Item Name', gu: 'વસ્તુ નામ' },
  weight: { en: 'Weight (grams)', gu: 'વજન (ગ્રામ)' },
  purity: { en: 'Purity (Karat)', gu: 'શુદ્ધતા (કેરેટ)' },
  pieces: { en: 'No. of Pieces', gu: 'ટુકડા' },
  receiptDate: { en: 'Receipt Date', gu: 'રસીદ તારીખ' },
  receiverMobile: { en: 'Receiver Mobile', gu: 'પ્રાપ્તકર્તા મોબાઇલ' },
  receiverName: { en: 'Receiver Name', gu: 'પ્રાપ્તકર્તા નામ' },
  receiverBank: { en: 'Receiver Bank', gu: 'પ્રાપ્તકર્તા બેંક' },
  receiverAccount: { en: 'Receiver Account', gu: 'પ્રાપ્તકર્તા ખાતું' },
  receiverIfsc: { en: 'Receiver IFSC', gu: 'પ્રાપ્તકર્તા IFSC' },
  yes: { en: 'Yes', gu: 'હા' },
  no: { en: 'No', gu: 'ના' },
  branch: { en: 'Branch', gu: 'શાખા' },
  status: { en: 'Status', gu: 'સ્થિતિ' },

  // Signatures
  borrowerSignature: { en: 'Borrower Signature', gu: 'દેણદારની સહી' },
  customerSignature: { en: 'Customer Signature', gu: 'ગ્રાહક સહી' },
  authorisedSignatory: { en: 'Authorised Signatory', gu: 'અધિકૃત સહી' },
  witnessSignature: { en: 'Witness Signature', gu: 'સાક્ષી સહી' },
  guarantorSignature: { en: 'Guarantor Signature', gu: 'જામીનની સહી' },
  nomineeSignature: { en: 'Nominee Signature', gu: 'નોમિનીની સહી' },
  companyStamp: { en: 'Company Stamp', gu: 'કંપની સ્ટેમ્પ' },
  place: { en: 'Place', gu: 'સ્થળ' },
  thumbImpressionText: { en: 'Left / Right Thumb Impression', gu: 'ડાબા/જમણા હાથના અંગુઠાનું નિશાન' },
  signature: { en: 'Signature', gu: 'સહી' },
  // Document sections and table groups
  secParties: { en: 'Parties', gu: 'પક્ષકારો' },
  secLoanDetails: { en: 'Loan details', gu: 'લોનની વિગત' },
  secPaymentDetails: { en: 'Payment details', gu: 'ચુકવણીની વિગત' },
  secSecurityDetails: { en: 'Security details', gu: 'જામીનગીરીની વિગત' },
  secClosureDetails: { en: 'Closure details', gu: 'ખાતું બંધની વિગત' },
  secStatement: { en: 'Statement', gu: 'નિવેદન' },
  secDeclaration: { en: 'Declaration', gu: 'જાહેરનામું' },
  secTerms: { en: 'Terms', gu: 'શરતો' },
  secSignatures: { en: 'Signatures', gu: 'સહીઓ' },
  grpLoanTerms: { en: 'Loan terms', gu: 'લોનની શરતો' },
  grpCharges: { en: 'Charges and total', gu: 'ચાર્જ અને કુલ' },
  grpRepayment: { en: 'Repayment and fees', gu: 'ચુકવણી અને ફી' },
  grpSecurity: { en: 'Security', gu: 'જામીનગીરી' },
  grpReceiver: { en: 'Receiver', gu: 'મેળવનાર' },
  grpPayment: { en: 'Payment', gu: 'ચુકવણી' },
  grpItem: { en: 'Item', gu: 'વસ્તુ' },
  grpLinkedLoan: { en: 'Linked loan', gu: 'સંબંધિત લોન' },
  grpBank: { en: 'Bank details', gu: 'બેંક વિગત' },
  forCompany: { en: 'For Dada Finance & Corporation', gu: 'દાદા ફાઇનાન્સ & કોર્પોરેશન વતી' },
  borrower: { en: 'Borrower', gu: 'દેણદાર' },
  nominee: { en: 'Nominee', gu: 'નોમિની' },
  guarantor: { en: 'Guarantor', gu: 'જામીન' },
  affixPhoto: { en: 'Affix passport size photo', gu: 'પાસપોર્ટ સાઇઝ ફોટો લગાવો' },
  signAcrossPhoto: { en: 'Sign across the photo', gu: 'ફોટા પર સહી કરો' },
  partiesPhotos: { en: 'PARTIES TO THIS AGREEMENT', gu: 'આ કરારના પક્ષકારો' },
  disclaimerText: {
    en: 'Disclaimer: My signature and thumb impression on this document have been made voluntarily, with full understanding, in sound mind, without any pressure or threat, and are accepted and binding upon me.',
    gu: 'અસ્વીકરણ : મારી સહી અને અંગૂઠાની છાપ આ વાંચી, સમજી વિચારી શુદ્ધા બુદ્ધિથી સ્વેચ્છાએ બીનકેફીહાલતમાં મુક્ત સમતીથી કોઈપણ જાતના દાબ દબાણ કે ધમકી સિવાય રાજી ખુશીથી સ્વેચ્છાએ કરેલ હોઈ અમોને કબુલ મંજૂર અને બંધનકર્તા છે અને રહેશે.',
  },

  // Legal text
  sanctionBody: {
    en: 'We are pleased to inform you that your loan application has been sanctioned by Dada Finance & Corporation subject to the terms and conditions mentioned herein. Please sign and return a copy of this letter as acknowledgement.',
    gu: 'અમને જણાવતા આનંદ થાય છે કે આપની લોન અરજી દાદા ફાઇનાન્સ & કોર્પોરેશન દ્વારા અહીં ઉલ્લેખિત નિયમો અને શરતો અધીન મંજૂર કરવામાં આવી છે. કૃપા કરી સ્વીકૃતિ તરીકે આ પત્રની એક નકલ સહી કરીને પરત કરો.',
  },
  // Not "equal" installments: the last one is adjusted for rounding
  promissoryBody: {
    en: 'I hereby promise to pay Dada Finance & Corporation or order, the sum mentioned below with interest at the stated rate per annum, in installments as per the repayment schedule commencing from the EMI start date.',
    gu: 'હું દાદા ફાઇનાન્સ & કોર્પોરેશનને નીચે દર્શાવેલ રકમ, દર્શાવેલ વાર્ષિક વ્યાજ દર સાથે, EMI શરૂ તારીખથી ચુકવણી સમયપત્રક મુજબના હપ્તામાં ચૂકવવાનું વચન આપું છું.',
  },
  monthsUnit: { en: 'Months', gu: 'મહિના' },
  noDuesLetter: { en: 'NO DUES LETTER', gu: 'બાકી નથી પત્ર' },
  noDuesBody: {
    en: 'This is to certify that the loan account mentioned below has been fully repaid and closed. No amount is due from the borrower to Dada Finance & Corporation under this loan account.',
    gu: 'આથી પ્રમાણિત કરવામાં આવે છે કે નીચે દર્શાવેલ લોન ખાતાની સંપૂર્ણ ચુકવણી થઈ ગઈ છે અને ખાતું બંધ કરવામાં આવ્યું છે. આ લોન ખાતા હેઠળ ઋણધારક પાસેથી દાદા ફાઇનાન્સ & કોર્પોરેશનને કોઈ રકમ લેણી નથી.',
  },
  noDuesNotClosed: {
    en: 'This loan is not closed, so a No Dues Letter cannot be issued.',
    gu: 'આ લોન બંધ થઈ નથી, તેથી બાકી નથી પત્ર આપી શકાતો નથી.',
  },
  declarationPoints: {
    en: [
      'All information provided in the loan application is true, accurate and complete.',
      'I have not suppressed any material information relevant to this loan.',
      'I agree to repay the loan as per the agreed repayment schedule without default.',
      'I understand that default may result in legal action and adverse credit reporting.',
      'The security/collateral provided is free from any encumbrance or dispute.',
      'I authorise Dada Finance & Corporation to verify my KYC documents with relevant authorities.',
      'I consent to sharing of my credit information with credit bureaus as per RBI guidelines.',
      // Same 7 days as clause 8.2 of the Loan Agreement
      'If I change my home address while this loan is running, I will inform Dada Finance & Corporation of the new address in writing within 7 days and allow it to verify the new address.',
      'If I move without informing Dada Finance & Corporation, it may treat this as a breach of the loan terms and act as the loan agreement allows.',
    ],
    gu: [
      'લોન અરજીમાં આપેલ તમામ માહિતી સત્ય, સચોટ અને સંપૂર્ણ છે.',
      'મેં આ લોન સંબંધિત કોઈ મહત્ત્વની માહિતી છુપાવી નથી.',
      'હું સ્વીકૃત ચૂકવણી સમયપત્રક મુજબ, ડિફૉલ્ટ વિના, લોન ચૂકવવા સંમત છું.',
      'ડિફૉલ્ટ થવા પર કાનૂની કાર્યવાહી અને ક્રેડિટ રિપોર્ટ પ્રભાવ થઈ શકે છે.',
      'આપેલ સુરક્ષા/ગીરો કોઈ ભાર-ભારણ અથવા વિવાદ વિનાની છે.',
      'હું KYC દસ્તાવેજો સંબંધિત સત્તાવાળાઓ સાથે ચકાસવા દાદા ફાઇનાન્સ & કોર્પોરેશનને અધિકૃત કરું છું.',
      'RBI માર્ગદર્શિકા મુજબ ક્રેડિટ બ્યૂરો સાથે ક્રેડિટ માહિતી શેર કરવા સંમત છું.',
      'લોન ચાલુ હોય ત્યારે જો હું મારું રહેઠાણનું સરનામું બદલું, તો હું ૭ દિવસમાં લેખિતમાં દાદા ફાઇનાન્સ & કોર્પોરેશનને નવું સરનામું જણાવીશ અને નવા સરનામાની ચકાસણી કરવા દઈશ.',
      'જો હું જાણ કર્યા વિના સરનામું બદલું, તો દાદા ફાઇનાન્સ & કોર્પોરેશન તેને લોનની શરતોનો ભંગ ગણી લોન કરાર મુજબ કાર્યવાહી કરી શકે છે.',
    ],
  },
  goldReceiptBody: {
    en: 'The above gold items have been received in good condition as security against the loan. Items will be returned upon full repayment of the loan amount and all dues. The company is not responsible for any natural wear or damage.',
    gu: 'ઉપરોક્ત સોનાની વસ્તુઓ સારી સ્થિતિમાં, લોન સામે સુરક્ષા તરીકે, પ્રાપ્ત થઈ છે. લોન રકમ અને તમામ બાકી ચૂકવ્યા પછી વસ્તુઓ પરત કરવામાં આવશે. કુદરતી ઘસારા અથવા નુકસાન માટે કંપની જવાબદાર નથી.',
  },
  draft: { en: 'DRAFT', gu: 'ડ્રાફ્ટ' },
  cancelled: { en: 'CANCELLED', gu: 'રદ' },
  docNo: { en: 'Doc No', gu: 'દસ્તાવેજ નં.' },
  footer: { en: 'This is a computer-generated document. Dada Finance & Corporation. All rights reserved.', gu: 'આ કમ્પ્યૂટર-જનિત દસ્તાવેજ છે. દાદા ફાઇનાન્સ & કોર્પોરેશન. સર્વ અધિકાર સુરક્ષિત.' },
  pageOf: { en: 'Page', gu: 'પૃષ્ઠ' },

}

export function tr(key: keyof typeof t, lang: Lang): string {
  const entry = t[key]
  if (!entry) return key as string
  const en = Array.isArray(entry.en) ? entry.en.join(', ') : entry.en
  const gu = Array.isArray(entry.gu) ? entry.gu.join(', ') : entry.gu
  if (lang === 'en') return en
  if (lang === 'gu') return gu
  return `${en} / ${gu}`
}

export function trArr(key: keyof typeof t, lang: Lang): string[] {
  const entry = t[key] as any
  if (!entry) return []
  if (lang === 'en') return entry.en as string[]
  if (lang === 'gu') return entry.gu as string[]
  return (entry.en as string[]).map((e: string, i: number) => `${e} / ${entry.gu[i]}`)
}
