// Phase 1 excludes payments and transactions (BR-016, SRS 3.5).
// This guard rejects request bodies containing payment-related keys.
// It is a defensive deny-list. Contract tests and review remain the primary control.

const EXACT = new Set(['price', 'amount', 'fee', 'fees', 'cost', 'cvv', 'iban', 'swift']);
const SUBSTRINGS = [
  'payment', 'checkout', 'wallet', 'cardnumber', 'bankaccount',
  'accountnumber', 'billing', 'invoice', 'transaction',
];

const isForbiddenKey = (key) => {
  const normalized = key.toLowerCase().replace(/[^a-z]/g, '');
  return EXACT.has(normalized) || SUBSTRINGS.some((s) => normalized.includes(s));
};

// Returns the path of the first forbidden key, or null.
export function findForbiddenKey(value, path = '') {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findForbiddenKey(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const here = path ? `${path}.${key}` : key;
      if (isForbiddenKey(key)) return here;
      const hit = findForbiddenKey(child, here);
      if (hit) return hit;
    }
  }
  return null;
}
