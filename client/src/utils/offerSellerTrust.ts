export function mapOfferSellerTrust(sellerProfile?: { verificationStatus?: string | null } | null) {
  const status = sellerProfile?.verificationStatus?.toUpperCase();
  return { sellerVerified: status === 'APPROVED' || status === 'VERIFIED' };
}
