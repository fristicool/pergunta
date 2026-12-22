export const EU_MEMBER_STATES: Record<
  string,
  { name: string; standardVatRate: number }
> = {
  AT: { name: 'Austria', standardVatRate: 20 },
  BE: { name: 'Belgium', standardVatRate: 21 },
  BG: { name: 'Bulgaria', standardVatRate: 20 },
  CY: { name: 'Cyprus', standardVatRate: 19 },
  CZ: { name: 'Czechia', standardVatRate: 21 },
  DE: { name: 'Germany', standardVatRate: 19 },
  DK: { name: 'Denmark', standardVatRate: 25 },
  EE: { name: 'Estonia', standardVatRate: 22 },
  EL: { name: 'Greece', standardVatRate: 24 },
  ES: { name: 'Spain', standardVatRate: 21 },
  FI: { name: 'Finland', standardVatRate: 25.5 },
  FR: { name: 'France', standardVatRate: 20 },
  HR: { name: 'Croatia', standardVatRate: 25 },
  HU: { name: 'Hungary', standardVatRate: 27 },
  IE: { name: 'Ireland', standardVatRate: 23 },
  IT: { name: 'Italy', standardVatRate: 22 },
  LT: { name: 'Lithuania', standardVatRate: 21 },
  LU: { name: 'Luxembourg', standardVatRate: 17 },
  LV: { name: 'Latvia', standardVatRate: 21 },
  MT: { name: 'Malta', standardVatRate: 18 },
  NL: { name: 'Netherlands', standardVatRate: 21 },
  PL: { name: 'Poland', standardVatRate: 23 },
  PT: { name: 'Portugal', standardVatRate: 23 },
  RO: { name: 'Romania', standardVatRate: 19 },
  SE: { name: 'Sweden', standardVatRate: 25 },
  SI: { name: 'Slovenia', standardVatRate: 22 },
  SK: { name: 'Slovakia', standardVatRate: 20 },
  XI: { name: 'Northern Ireland', standardVatRate: 20 },
};

export interface ParsedEuVat {
  countryCode: string;
  vatNumber: string;
  normalized: string;
}

export interface EuViesResult {
  ok: boolean;
  valid: boolean;
  countryCode: string;
  vatNumber: string;
  normalized: string;
  name: string | null;
  address: string | null;
  requestDate: string | null;
  reverseChargeEligible: boolean;
  effectiveVatRate: number;
  error?: string;
}

export function getStandardVatRate(countryCode?: string): number {
  const code = (countryCode ?? '').trim().toUpperCase();
  return EU_MEMBER_STATES[code]?.standardVatRate ?? 21;
}

export function parseEuVatNumber(raw: string): ParsedEuVat | null {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[\s.\-_/]/g, '');
  if (cleaned.length < 4 || cleaned.length > 18) return null;

  let countryCode = cleaned.slice(0, 2);
  // Map ISO GR to VIES EL prefix automatically
  if (countryCode === 'GR') {
    countryCode = 'EL';
  }
  const vatNumber = cleaned.slice(2);
  if (!EU_MEMBER_STATES[countryCode]) return null;
  if (!/^[A-Z0-9]{2,15}$/.test(vatNumber)) return null;

  return {
    countryCode,
    vatNumber,
    normalized: `${countryCode}${vatNumber}`,
  };
}

export async function checkEuViesVat(
  rawVat: string,
  options?: {
    sellerCountry?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<EuViesResult> {
  const sellerCountryRaw = options?.sellerCountry?.trim().toUpperCase() || '';
  const sellerCountry = sellerCountryRaw === 'GR' ? 'EL' : sellerCountryRaw;
  const parsed = parseEuVatNumber(rawVat);

  if (!parsed) {
    return {
      ok: true,
      valid: false,
      countryCode: '',
      vatNumber: '',
      normalized: String(rawVat || '').trim().toUpperCase(),
      name: null,
      address: null,
      requestDate: null,
      reverseChargeEligible: false,
      effectiveVatRate: getStandardVatRate(sellerCountry || 'BE'),
      error: 'Invalid EU VAT number format',
    };
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? 5000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(
      'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          countryCode: parsed.countryCode,
          vatNumber: parsed.vatNumber,
        }),
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        valid: false,
        countryCode: parsed.countryCode,
        vatNumber: parsed.vatNumber,
        normalized: parsed.normalized,
        name: null,
        address: null,
        requestDate: null,
        reverseChargeEligible: false,
        effectiveVatRate: getStandardVatRate(sellerCountry || parsed.countryCode),
        error: `VIES service returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as {
      isValid?: boolean;
      valid?: boolean;
      name?: string;
      address?: string;
      requestDate?: string;
    };

    const valid = Boolean(data.isValid ?? data.valid);
    const reverseChargeEligible = Boolean(
      valid && sellerCountry && parsed.countryCode !== sellerCountry
    );
    const effectiveVatRate = reverseChargeEligible
      ? 0
      : getStandardVatRate(sellerCountry || parsed.countryCode);

    return {
      ok: true,
      valid,
      countryCode: parsed.countryCode,
      vatNumber: parsed.vatNumber,
      normalized: parsed.normalized,
      name: data.name && data.name !== '---' ? data.name : null,
      address: data.address && data.address !== '---' ? data.address : null,
      requestDate: data.requestDate ?? new Date().toISOString(),
      reverseChargeEligible,
      effectiveVatRate,
    };
  } catch (err) {
    return {
      ok: false,
      valid: false,
      countryCode: parsed.countryCode,
      vatNumber: parsed.vatNumber,
      normalized: parsed.normalized,
      name: null,
      address: null,
      requestDate: null,
      reverseChargeEligible: false,
      effectiveVatRate: getStandardVatRate(sellerCountry || parsed.countryCode),
      error: err instanceof Error ? err.message : 'VIES request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}
