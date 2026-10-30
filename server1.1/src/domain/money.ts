const decimalPattern = /^(?:0|[1-9]\d{0,17})(?:\.(\d{1,3}))?$/;

/** Convert a nonnegative TND decimal into exact integer millimes without floating-point math. */
export function tndToMillimes(value: string | number): bigint {
  if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) throw new Error('Invalid amount.');
  const decimal = typeof value === 'number' ? value.toString() : value.trim();
  const match = decimalPattern.exec(decimal);
  if (!match) throw new Error('Amount must be a nonnegative TND decimal with at most three fractional digits.');
  const [wholeText, fractionText = ''] = decimal.split('.');
  const minor = BigInt(wholeText!) * 1000n + BigInt(fractionText.padEnd(3, '0') || '0');
  if (minor > 9_223_372_036_854_775_807n) throw new Error('Amount is outside the supported range.');
  return minor;
}

export function millimesToTnd(value: bigint): string {
  if (value < 0n) throw new Error('Amount cannot be negative.');
  const whole = value / 1000n;
  const fraction = (value % 1000n).toString().padStart(3, '0');
  return `${whole}.${fraction}`;
}
