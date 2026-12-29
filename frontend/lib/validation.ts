export const maskAadhaar = (aadhaar: string) => {
  if (!aadhaar || aadhaar.length !== 12) return aadhaar;
  return 'XXXX-XXXX-' + aadhaar.slice(-4);
}
