export interface CountryCode {
  code: string;
  iso: string;
  name: string;
  flag: string;
}

export const COUNTRY_CODES: CountryCode[] = [
  { code: '+91', iso: 'IN', name: 'India', flag: '🇮🇳' },
  { code: '+971', iso: 'AE', name: 'UAE', flag: '🇦🇪' },
  { code: '+1', iso: 'US', name: 'USA / Canada', flag: '🇺🇸' },
  { code: '+44', iso: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: '+966', iso: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: '+65', iso: 'SG', name: 'Singapore', flag: '🇸🇬' },
  { code: '+61', iso: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: '+974', iso: 'QA', name: 'Qatar', flag: '🇶🇦' },
  { code: '+968', iso: 'OM', name: 'Oman', flag: '🇴🇲' },
  { code: '+965', iso: 'KW', name: 'Kuwait', flag: '🇰🇼' },
  { code: '+973', iso: 'BH', name: 'Bahrain', flag: '🇧🇭' },
  { code: '+60', iso: 'MY', name: 'Malaysia', flag: '🇲🇾' },
  { code: '+49', iso: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: '+33', iso: 'FR', name: 'France', flag: '🇫🇷' },
  { code: '+31', iso: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: '+39', iso: 'IT', name: 'Italy', flag: '🇮🇹' },
  { code: '+34', iso: 'ES', name: 'Spain', flag: '🇪🇸' },
  { code: '+64', iso: 'NZ', name: 'New Zealand', flag: '🇳🇿' },
  { code: '+27', iso: 'ZA', name: 'South Africa', flag: '🇿🇦' },
  { code: '+254', iso: 'KE', name: 'Kenya', flag: '🇰🇪' },
  { code: '+234', iso: 'NG', name: 'Nigeria', flag: '🇳🇬' },
  { code: '+977', iso: 'NP', name: 'Nepal', flag: '🇳🇵' },
  { code: '+94', iso: 'LK', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: '+880', iso: 'BD', name: 'Bangladesh', flag: '🇧🇩' },
  { code: '+62', iso: 'ID', name: 'Indonesia', flag: '🇮🇩' },
  { code: '+66', iso: 'TH', name: 'Thailand', flag: '🇹🇭' },
  { code: '+81', iso: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: '+86', iso: 'CN', name: 'China', flag: '🇨🇳' }
];

/** Splits a stored phone number into its matching country code (default +91) and national digits. */
export function splitPhoneNumber(raw: string | null | undefined, fallbackCode = '+91'): { dialCode: string; national: string } {
  const cleaned = String(raw || '').trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return { dialCode: fallbackCode, national: '' };
  if (cleaned.startsWith('+')) {
    const sorted = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length);
    for (const c of sorted) {
      if (cleaned.startsWith(c.code)) {
        return { dialCode: c.code, national: cleaned.slice(c.code.length).replace(/\D/g, '') };
      }
    }
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return { dialCode: '+91', national: digits.slice(2) };
  }
  return { dialCode: fallbackCode, national: digits };
}

/** Joins selected country code and national number digits into a clean international phone string. */
export function joinPhoneNumber(dialCode: string, national: string): string {
  const code = dialCode.startsWith('+') ? dialCode : `+${dialCode}`;
  const digits = String(national || '').replace(/\D/g, '');
  return digits ? `${code}${digits}` : '';
}
