export function mapOfferSellerTrust(sellerProfile?: { verificationStatus?: string | null } | null) {
  return { sellerVerified: sellerProfile?.verificationStatus === 'VERIFIED' };
}
