// Supported interface and message languages (SRS NFR-8, A8).
export const LOCALES = ['en', 'am', 'om', 'ti', 'so'];

export const LOCALE_NAMES = {
  en: 'English',
  am: 'አማርኛ',
  om: 'Afaan Oromoo',
  ti: 'ትግርኛ',
  so: 'Soomaali',
};

// Sign-in SMS text. DRAFT translations: each must be reviewed by a native speaker before pilot.
export const SIGN_IN_SMS = {
  en: 'Your HARMEE code is {code}. It expires in 10 minutes. Do not share it.',
  am: 'የHARMEE ኮድዎ {code} ነው። በ10 ደቂቃ ያልፋል። ለማንም አታጋሩት።',
  om: 'Koodiin HARMEE keessan {code} dha. Daqiiqaa 10 booda dhuma. Namaaf hin kennin.',
  ti: 'ናይ HARMEE ኮድካ {code} እዩ። ኣብ 10 ደቒቕ ይውድእ። ንኻልእ ሰብ ኣይትሃብ።',
  so: 'Koodhkaaga HARMEE waa {code}. Wuxuu dhammaanayaa 10 daqiiqo gudahood. Ha la wadaagin.',
};

export function signInText(locale, code) {
  const template = SIGN_IN_SMS[locale] ?? SIGN_IN_SMS.en;
  return template.replace('{code}', code);
}

// Removes the code from text that is stored, so logs and outboxes never keep live codes.
export function redactCode(text, code) {
  return text.split(code).join('••••••');
}
