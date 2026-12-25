export type TndAmount = string | null;

export const MAX_REQUEST_BUDGET_MILLIMES = 1_000_000_000n;

const DECIMAL_PATTERN = /^(?:0|[1-9]\d{0,17})(?:\.(\d{1,3}))?$/;

export function normalizeTndAmount(value: unknown): TndAmount {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  throw new Error('Le service a renvoyé un montant en TND au format invalide.');
}

/** Parse a decimal TND string exactly into millimes. */
export function parseTndToMillimes(value: string): bigint {
  const decimal = value.trim();
  const match = DECIMAL_PATTERN.exec(decimal);
  if (!match) throw new Error('Saisissez un montant positif ou nul en TND, avec trois décimales au maximum.');
  const [whole, fraction = ''] = decimal.split('.');
  return BigInt(whole!) * 1000n + BigInt(fraction.padEnd(3, '0') || '0');
}

export type RequestBudgetValidation =
  | { valid: true; minBudget: TndAmount; maxBudget: TndAmount }
  | { valid: false; message: string };

/** Validate request input strings and normalize blanks to null without numeric coercion. */
export function validateRequestBudgetRange(minimum: string, maximum: string): RequestBudgetValidation {
  const minBudget = minimum.trim() || null;
  const maxBudget = maximum.trim() || null;
  let minMinor: bigint | null = null;
  let maxMinor: bigint | null = null;
  try {
    if (minBudget !== null) minMinor = parseTndToMillimes(minBudget);
    if (maxBudget !== null) maxMinor = parseTndToMillimes(maxBudget);
  } catch {
    return { valid: false, message: 'Saisissez des montants positifs ou nuls en TND, avec trois décimales au maximum.' };
  }
  if (minMinor !== null && minMinor > MAX_REQUEST_BUDGET_MILLIMES || maxMinor !== null && maxMinor > MAX_REQUEST_BUDGET_MILLIMES) {
    return { valid: false, message: 'Le budget de la demande ne peut pas dépasser 1 000 000 TND.' };
  }
  if (minMinor !== null && maxMinor !== null && minMinor > maxMinor) {
    return { valid: false, message: 'Le budget maximal doit être supérieur ou égal au budget minimal.' };
  }
  return { valid: true, minBudget, maxBudget };
}

/** Format a decimal TND string without converting it through floating-point arithmetic. */
export function formatTndAmount(value: TndAmount): string {
  if (value === null) return 'Non précisé';
  const minor = parseTndToMillimes(value);
  const whole = (minor / 1000n).toString();
  const fraction = (minor % 1000n).toString().padStart(3, '0');
  const groupedWhole = new Intl.NumberFormat('fr-TN', { useGrouping: true, maximumFractionDigits: 0 }).format(BigInt(whole));
  const template = new Intl.NumberFormat('fr-TN', {
    style: 'currency', currency: 'TND', minimumFractionDigits: 3, maximumFractionDigits: 3,
  }).formatToParts(0);
  return template.map((part) => part.type === 'integer' ? groupedWhole : part.type === 'fraction' ? fraction : part.value).join('');
}

export function formatTndBudgetRange(minimum: TndAmount, maximum: TndAmount): string {
  if (minimum === null && maximum === null) return 'Non précisé';
  const formatPart = (value: TndAmount) => {
    if (value === null) return 'Non précisé';
    try { return formatTndAmount(value); } catch { return `${value} TND`; }
  };
  return `${formatPart(minimum)} – ${formatPart(maximum)}`;
}

/** Sort descending by amount while placing unspecified values last. */
export function compareTndAmountsDescending(a: TndAmount, b: TndAmount): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  const left = parseTndToMillimes(a);
  const right = parseTndToMillimes(b);
  return left === right ? 0 : left > right ? -1 : 1;
}
