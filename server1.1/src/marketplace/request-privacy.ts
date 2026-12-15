export function publicRequestStatus(status: string): string {
  return status === 'IN_PROGRESS' || status === 'COMPLETED' ? 'OFFER_ACCEPTED' : status;
}

export function withoutNestedRequestVin<T extends object>(value: T): T {
  if (!('request' in value) || !value.request || typeof value.request !== 'object' || Array.isArray(value.request)) return value;
  const { request, ...rest } = value as T & { request: Record<string, unknown> };
  const { vin, status, ...publicRequest } = request;
  void vin;
  return {
    ...rest,
    request: {
      ...publicRequest,
      ...(typeof status === 'string' ? { status: publicRequestStatus(status) } : {}),
    },
  } as T;
}
