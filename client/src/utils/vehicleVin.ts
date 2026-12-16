const VIN_PATTERN = /^[A-HJ-NPR-Z0-9]{17}$/;

export function parseRequiredVin(input: string): { valid: true; value: string } | { valid: false } {
  const value = input.trim().toUpperCase();
  return VIN_PATTERN.test(value) ? { valid: true, value } : { valid: false };
}

export function parseOptionalVin(input: string): { valid: true; value: string | undefined } | { valid: false } {
  const value = input.trim().toUpperCase();
  if (!value) return { valid: true, value: undefined };
  return VIN_PATTERN.test(value) ? { valid: true, value } : { valid: false };
}
