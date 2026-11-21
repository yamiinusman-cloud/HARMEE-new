/* Super App web client. Plain JavaScript, no build step.
 * Every value from the server or the user is escaped with esc() before it is placed in HTML. */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const esc = (v) => String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const TOKEN_KEY = 'superapp.token';
  const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const PURPOSES = ['directory_personalization', 'mini_app_data_sharing', 'notifications', 'registration_service_address'];
  const PERMISSIONS = ['profile.name', 'location.current', 'city.default', 'directory.record', 'notifications.send'];
  const METHOD_FOR = { 'profile.name': 'profile.getName', 'city.default': 'city.getDefault',
    'directory.record': 'directory.getLinkedRecord', 'location.current': 'location.current' };
  const ORG_TYPES = ['government', 'health_facility', 'pharmacy', 'hotel', 'attraction', 'business', 'institution'];
  const PACKAGE_TYPES = ['directory_subset', 'favorites', 'emergency', 'map_region'];

  const state = { token: localStorage.getItem(TOKEN_KEY), me: null, orgs: null, orgApps: [], reference: null, pendingContact: null };

  // ---------- icons (inline SVG paths, stroke style) ----------
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    health: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>',
    pill: '<path d="M10.5 3.5a5 5 0 0 1 7 7l-7 7a5 5 0 0 1-7-7z"/><path d="M7 10l7 7"/>',
    gov: '<path d="M3 21h18"/><path d="M5 21V10M19 21V10M9.5 21V10M14.5 21V10"/><path d="M2 10l10-6 10 6z"/>',
    bed: '<path d="M3 19V6"/><path d="M3 15h18v4"/><path d="M21 15v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="11.5" r="2"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    bag: '<path d="M5 8h14l-1 13H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    pin: '<path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    heart: '<path d="M12 20s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
    back: '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  };
  const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  const CAT_STYLE = {
    HEALTH_FACILITY: ['health', 'c-red'], PHARMACY: ['pill', 'c-green'], GOVERNMENT_OFFICE: ['gov', 'c-blue'],
    HOTEL: ['bed', 'c-purple'], ATTRACTION: ['star', 'c-orange'], SHOP_SERVICE: ['bag', 'c-pink'],
  };
  const catIcon = (code) => {
    const [ico, color] = CAT_STYLE[code] || ['pin', 'c-slate'];
    return `<span class="tile-ico ${color}">${icon(ico)}</span>`;
  };


  // ---------- languages (DRAFT translations: review by native speakers before pilot) ----------
  const LANG_KEY = 'superapp.lang';
  const LOCALE_NAMES = { en: 'English', am: 'አማርኛ', om: 'Afaan Oromoo', ti: 'ትግርኛ', so: 'Soomaali' };
  const I18N = {
    en: {
      'nav.discover': 'Discover', 'nav.mini_apps': 'Mini-apps', 'nav.offline': 'Offline', 'nav.account': 'Account',
      'nav.operator': 'Operator', 'nav.my_orgs': 'My organizations', 'nav.verify': 'Verify', 'nav.review': 'Review',
      'nav.admin': 'Admin', 'nav.signin': 'Sign in', 'nav.signup': 'Create account', 'nav.signout': 'Sign out',
      'signin.title': 'Sign in', 'signin.contact': 'Email or phone number', 'signin.send_code': 'Send code',
      'signin.code': 'Code', 'signin.submit': 'Sign in', 'signin.new': 'New here?',
      'signup.title': 'Create an account', 'signup.name': 'Name', 'signup.region': 'Region', 'signup.city': 'City',
      'signup.subcity': 'Subcity (optional)', 'signup.kebele': 'Kebele (optional)', 'signup.landmark': 'Landmark (optional)',
      'signup.language': 'Language', 'signup.create': 'Create account',
      'discover.title': 'Discover', 'discover.search': 'Search', 'discover.use_location': 'Use my location',
      'account.title': 'Your account', 'account.default_city': 'Default city', 'offline.title': 'Offline',
      'mini.title': 'Mini-apps', 'locale.label': 'Language', 'locale.saved': 'Language saved.',
      'toast.code_sent': 'If that account exists, a code has been sent.',
      'err.INVALID_CODE': 'That code is not correct. Request a new one if needed.',
      'err.CODE_LOCKED': 'Too many wrong attempts. Request a new code.',
      'err.TOO_MANY_REQUESTS': 'Too many codes requested. Try again later.',
      'err.CITY_REQUIRED': 'Choose a city.',
      'nav.home': 'Home', 'nav.org': 'Organization', 'home.hello': 'Hello', 'home.title': 'What do you need today?',
      'home.search_ph': 'Search hospitals, offices, pharmacies…', 'home.services': 'Services', 'home.nearby': 'Verified places near you',
      'org.portal': 'Organization portal', 'org.signin_title': 'Organization sign in', 'org.signup_title': 'Register your organization',
      'staff.signin_title': 'Staff sign in',
    },
    am: {
      'nav.discover': 'ፈልግ', 'nav.mini_apps': 'ሚኒ መተግበሪያዎች', 'nav.offline': 'ከመስመር ውጭ', 'nav.account': 'መለያ',
      'nav.operator': 'ኦፕሬተር', 'nav.my_orgs': 'የእኔ ድርጅቶች', 'nav.verify': 'አረጋግጥ', 'nav.review': 'ግምግማ',
      'nav.admin': 'አስተዳዳሪ', 'nav.signin': 'ግባ', 'nav.signup': 'መለያ ፍጠር', 'nav.signout': 'ውጣ',
      'signin.title': 'ግባ', 'signin.contact': 'ኢሜይል ወይም ስልክ ቁጥር', 'signin.send_code': 'ኮድ ላክ',
      'signin.code': 'ኮድ', 'signin.submit': 'ግባ', 'signin.new': 'አዲስ ነህ?',
      'signup.title': 'መለያ ፍጠር', 'signup.name': 'ስም', 'signup.region': 'ክልል', 'signup.city': 'ከተማ',
      'signup.subcity': 'ክፍለ ከተማ (ከተፈለገ)', 'signup.kebele': 'ቀበሌ (ከተፈለገ)', 'signup.landmark': 'ምልክት (ከተፈለገ)',
      'signup.language': 'ቋንቋ', 'signup.create': 'መለያ ፍጠር',
      'discover.title': 'ፈልግ', 'discover.search': 'ፈልግ', 'discover.use_location': 'አካባቢዬን ተጠቀም',
      'account.title': 'መለያህ', 'account.default_city': 'ነባሪ ከተማ', 'offline.title': 'ከመስመር ውጭ',
      'mini.title': 'ሚኒ መተግበሪያዎች', 'locale.label': 'ቋንቋ', 'locale.saved': 'ቋንቋ ተቀምጧል።',
      'toast.code_sent': 'መለያው ካለ ኮዱ ተልኳል።',
      'err.INVALID_CODE': 'ኮዱ ትክክል አይደለም። ካስፈለገ አዲስ ኮድ ጠይቅ።',
      'err.CODE_LOCKED': 'ብዙ ጊዜ ተሳስተሃል። አዲስ ኮድ ጠይቅ።',
      'err.TOO_MANY_REQUESTS': 'ብዙ ኮድ ጠይቀሃል። ቆይተህ ሞክር።',
      'err.CITY_REQUIRED': 'ከተማ ምረጥ።',
      'nav.home': 'መነሻ', 'nav.org': 'ድርጅት', 'home.hello': 'ሰላም', 'home.title': 'ዛሬ ምን ያስፈልግዎታል?',
      'home.search_ph': 'ሆስፒታሎችን፣ ቢሮዎችን፣ ፋርማሲዎችን ይፈልጉ…', 'home.services': 'አገልግሎቶች', 'home.nearby': 'በአቅራቢያዎ ያሉ የተረጋገጡ ቦታዎች',
      'org.portal': 'የድርጅት ገጽ', 'org.signin_title': 'የድርጅት መግቢያ', 'org.signup_title': 'ድርጅትዎን ያስመዝግቡ',
      'staff.signin_title': 'የሰራተኞች መግቢያ',
    },
    om: {
      'nav.discover': 'Barbaadi', 'nav.mini_apps': 'Appii xixiqqaa', 'nav.offline': 'Offline', 'nav.account': 'Herrega',
      'nav.operator': 'Operator', 'nav.my_orgs': 'Dhaabbileen koo', 'nav.verify': 'Mirkaneessi', 'nav.review': 'Sakatta\'i',
      'nav.admin': 'Bulchiinsa', 'nav.signin': 'Seeni', 'nav.signup': 'Herrega haaraa uumi', 'nav.signout': 'Ba\'i',
      'signin.title': 'Seeni', 'signin.contact': 'Imeelii ykn lakkoofsa bilbilaa', 'signin.send_code': 'Koodii ergi',
      'signin.code': 'Koodii', 'signin.submit': 'Seeni', 'signin.new': 'Haaraa dha?',
      'signup.title': 'Herrega haaraa uumi', 'signup.name': 'Maqaa', 'signup.region': 'Naannoo', 'signup.city': 'Magaalaa',
      'signup.subcity': 'Waajjira magaalaa (filannoo)', 'signup.kebele': 'Kebeele (filannoo)', 'signup.landmark': 'Mallattoo (filannoo)',
      'signup.language': 'Afaan', 'signup.create': 'Herrega uumi',
      'discover.title': 'Barbaadi', 'discover.search': 'Barbaadi', 'discover.use_location': 'Iddoo koo fayyadami',
      'account.title': 'Herrega kee', 'account.default_city': 'Magaalaa ijoollee', 'offline.title': 'Offline',
      'mini.title': 'Appii xixiqqaa', 'locale.label': 'Afaan', 'locale.saved': 'Afaan kuufameera.',
      'toast.code_sent': 'Yoo herregni sun jiraate koodiin ergameera.',
      'err.INVALID_CODE': 'Koodiin sirrii miti. Yoo barbaachise koodii haaraa gaafadhu.',
      'err.CODE_LOCKED': 'Yeroo baay\'ee dogoggortee. Koodii haaraa gaafadhu.',
      'err.TOO_MANY_REQUESTS': 'Koodii baay\'ee gaafattee. Booda yaali.',
      'err.CITY_REQUIRED': 'Magaalaa filadhu.',
      'nav.home': 'Mana', 'nav.org': 'Dhaabbata', 'home.hello': 'Akkam', 'home.title': 'Har\'a maal si barbaachisa?',
      'home.search_ph': 'Hospitaala, waajjira, faarmaasii barbaadi…', 'home.services': 'Tajaajiloota', 'home.nearby': 'Iddoowwan mirkanaa\'an si bira jiran',
      'org.portal': 'Poortaalii dhaabbataa', 'org.signin_title': 'Dhaabbataan seeni', 'org.signup_title': 'Dhaabbata kee galmeessi',
      'staff.signin_title': 'Hojjettootaaf seenuu',
    },
    ti: {
      'nav.discover': 'ድለይ', 'nav.mini_apps': 'ንኢሽ መተግበርያታት', 'nav.offline': 'ብዘይ ኢንተርነት', 'nav.account': 'ሕሳብ',
      'nav.operator': 'ኦፕሬተር', 'nav.my_orgs': 'ናተይ ውድባት', 'nav.verify': 'ኣረጋግጽ', 'nav.review': 'ምርመራ',
      'nav.admin': 'ኣስተዳዳሪ', 'nav.signin': 'እቶ', 'nav.signup': 'ሕሳብ ፍጠር', 'nav.signout': 'ውጻእ',
      'signin.title': 'እቶ', 'signin.contact': 'ኢመይልን ቁጽሪ ስልኪን', 'signin.send_code': 'ኮድ ስደድ',
      'signin.code': 'ኮድ', 'signin.submit': 'እቶ', 'signin.new': 'ሓድሽ ዲኻ?',
      'signup.title': 'ሕሳብ ፍጠር', 'signup.name': 'ስም', 'signup.region': 'ክልል', 'signup.city': 'ከተማ',
      'signup.subcity': 'ክፍለ ከተማ (ምርጫ)', 'signup.kebele': 'ቀበሌ (ምርጫ)', 'signup.landmark': 'ምልክት (ምርጫ)',
      'signup.language': 'ቋንቋ', 'signup.create': 'ሕሳብ ፍጠር',
      'discover.title': 'ድለይ', 'discover.search': 'ድለይ', 'discover.use_location': 'ቦታይ ተጠቐም',
      'account.title': 'ሕሳብካ', 'account.default_city': 'ነባሪ ከተማ', 'offline.title': 'ብዘይ ኢንተርነት',
      'mini.title': 'ንኢሽ መተግበርያታት', 'locale.label': 'ቋንቋ', 'locale.saved': 'ቋንቋ ተቐሚጡ።',
      'toast.code_sent': 'ሕሳብ እንተሎ ኮድ ተላኢኹ።',
      'err.INVALID_CODE': 'ኮዱ ቅኑዕ ኣይኮነን። ድሕሪ ምዃኑ ሓድሽ ኮድ ሓቶ።',
      'err.CODE_LOCKED': 'ብዙሕ ግዜ ጌርካ። ሓድሽ ኮድ ሓቶ።',
      'err.TOO_MANY_REQUESTS': 'ብዙሕ ኮድ ሓቲትካ። ደሓር ፈትን።',
      'err.CITY_REQUIRED': 'ከተማ ምረጽ።',
      'nav.home': 'መበገሲ', 'nav.org': 'ትካል', 'home.hello': 'ሰላም', 'home.title': 'ሎሚ እንታይ የድልየካ?',
      'home.search_ph': 'ሆስፒታላት፣ ቤት ጽሕፈታት፣ ፋርማሲታት ድለይ…', 'home.services': 'ኣገልግሎታት', 'home.nearby': 'ኣብ ጥቓኻ ዘለዉ ዝተረጋገጹ ቦታታት',
      'org.portal': 'ናይ ትካል ገጽ', 'org.signin_title': 'ናይ ትካል መእተዊ', 'org.signup_title': 'ትካልካ ኣመዝግብ',
      'staff.signin_title': 'ናይ ሰራሕተኛታት መእተዊ',
    },
    so: {
      'nav.discover': 'Raadi', 'nav.mini_apps': 'Appiyo yaryar', 'nav.offline': 'Offline', 'nav.account': 'Akoonka',
      'nav.operator': 'Hawlwadeen', 'nav.my_orgs': 'Ururradayda aan maamulo', 'nav.verify': 'Xaqiiji', 'nav.review': 'Dib u eeg',
      'nav.admin': 'Maamule', 'nav.signin': 'Gal', 'nav.signup': 'Samee akoon', 'nav.signout': 'Ka bax',
      'signin.title': 'Gal', 'signin.contact': 'Iimayl ama lambarka taleefanka', 'signin.send_code': 'Dir koodhka',
      'signin.code': 'Koodhka', 'signin.submit': 'Gal', 'signin.new': 'Cusub?',
      'signup.title': 'Samee akoon', 'signup.name': 'Magaca', 'signup.region': 'Gobolka', 'signup.city': 'Magaalada',
      'signup.subcity': 'Degmada (ikhtiyaari)', 'signup.kebele': 'Kebele (ikhtiyaari)', 'signup.landmark': 'Calaamad (ikhtiyaari)',
      'signup.language': 'Luqadda', 'signup.create': 'Samee akoon',
      'discover.title': 'Raadi', 'discover.search': 'Raadi', 'discover.use_location': 'Isticmaal goobtayda',
      'account.title': 'Akoonkaaga', 'account.default_city': 'Magaalada caadiga ah', 'offline.title': 'Offline',
      'mini.title': 'Appiyo yaryar', 'locale.label': 'Luqadda', 'locale.saved': 'Luqadda waa la keydiyay.',
      'toast.code_sent': 'Haddii akoonku jiro, koodhka waa la diray.',
      'err.INVALID_CODE': 'Koodhka ma saxna. Haddii loo baahdo codso koodh cusub.',
      'err.CODE_LOCKED': 'Isku dayo badan oo khaldan. Codso koodh cusub.',
      'err.TOO_MANY_REQUESTS': 'Koodh badan ayaad codsatay. Dib isku day.',
      'err.CITY_REQUIRED': 'Dooro magaalo.',
      'nav.home': 'Hoyga', 'nav.org': 'Hay\'ad', 'home.hello': 'Salaan', 'home.title': 'Maxaad maanta u baahan tahay?',
      'home.search_ph': 'Raadi isbitaal, xafiis, farmashiye…', 'home.services': 'Adeegyada', 'home.nearby': 'Goobo la xaqiijiyay oo kuu dhow',
      'org.portal': 'Bogga hay\'adaha', 'org.signin_title': 'Hay\'ad ahaan gal', 'org.signup_title': 'Diiwaangeli hay\'addaada',
      'staff.signin_title': 'Gelitaanka shaqaalaha',
    },
  };
  state.lang = Object.prototype.hasOwnProperty.call(LOCALE_NAMES, localStorage.getItem(LANG_KEY))
    ? localStorage.getItem(LANG_KEY) : 'en';
  const t = (key) => (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
  const errText = (e) => (e && e.code && (I18N[state.lang]['err.' + e.code] || I18N.en['err.' + e.code])) || (e && e.message) || '';

  // ---------- API ----------
  async function api(method, path, body) {
    const headers = {};
    if (state.token) headers.authorization = `Bearer ${state.token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    let json = null;
    try { json = await res.json(); } catch (_) { json = null; }
    if (!res.ok) {
      const err = new Error((json && json.error && json.error.message) || `Request failed (${res.status})`);
      err.code = json && json.error ? json.error.code : 'HTTP_' + res.status;
      err.status = res.status;
      throw err;
    }
    return json ? json.data : null;
  }

  function toast(message, isError) {
    const t = $('#toast');
    t.textContent = message;
    t.className = isError ? 'toast error' : 'toast';
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 4500);
  }

  async function run(fn) {
    try { await fn(); } catch (e) { toast(errText(e), true); }
  }

  // ---------- helpers ----------
  const hasRole = (r) => !!(state.me && state.me.roles && state.me.roles.includes(r));
  const isEditorOf = (orgId) => !!(state.orgs && state.orgs.organizations.some((o) => o.id === orgId));
  const badge = (text, kind) => `<span class="badge ${esc(kind || '')}">${esc(text)}</span>`;
  const statusKind = (s) => (s === 'published' ? 'ok' : s === 'stale' ? 'warn' : s === 'draft' ? '' : 'bad');
  const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
  const options = (items, valueKey, labelFn, selected) => items.map((i) => {
    const v = i[valueKey];
    return `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(labelFn(i))}</option>`;
  }).join('');
  const cityOptions = (selected) => {
    const { regions, cities } = state.reference;
    if (regions.length < 2) return options(cities, 'code', (c) => c.name, selected);
    return regions.map((r) => {
      const inRegion = cities.filter((c) => c.regionCode === r.code);
      return inRegion.length ? `<optgroup label="${esc(r.name)}">${options(inRegion, 'code', (c) => c.name, selected)}</optgroup>` : '';
    }).join('');
  };
  const fallbackCity = () => state.reference.cities.find((c) => c.code === 'ADDIS_ABABA') || state.reference.cities[0];
  const defaultCityCode = () => (state.me && state.me.defaultCity ? state.me.defaultCity.code : fallbackCity().code);
  const categoryOptions = (selected) => options(state.reference.categories, 'code', (c) => c.name, selected);
  const formValues = (form) => Object.fromEntries(new FormData(form).entries());
  const clean = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  const parseJsonField = (text, label) => {
    if (!text || !text.trim()) return undefined;
    try { return JSON.parse(text); } catch (_) { throw new Error(`${label} must be valid JSON.`); }
  };
  const setView = (html) => { $('#view').innerHTML = html; $('#view').focus(); };
  const signInNeeded = (href = '#/signin') => setView(`<div class="empty">${icon('lock')}<p>Sign in to see this page.</p><p><a class="pill-btn" href="${href}">Sign in</a></p></div>`);
  const forbidden = () => setView(`<div class="notice bad"><p>Your account does not have access to this page.</p></div>`);
  const isStaff = () => hasRole('admin') || hasRole('verifier') || hasRole('reviewer');
  const staffHome = () => (hasRole('admin') ? '#/admin' : hasRole('verifier') ? '#/verify' : hasRole('reviewer') ? '#/review' : null);
  const pageHead = (title, sub, extra = '') => `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${extra}</div>`;

  // ---------- startup and navigation ----------
  async function loadSession() {
    state.me = null; state.orgs = null; state.orgApps = [];
    if (!state.token) return;
    try {
      state.me = await api('GET', '/v1/me');
      state.orgs = await api('GET', '/v1/me/organizations');
      state.orgApps = (await api('GET', '/v1/me/org-applications')).applications;
    } catch (_) {
      state.token = null; localStorage.removeItem(TOKEN_KEY); state.me = null; state.orgs = null; state.orgApps = [];
    }
  }

  function renderNav(path) {
    if (document.documentElement) document.documentElement.lang = state.lang;
    const isOrgMember = state.me && ((state.orgs && state.orgs.organizations.length) || state.orgApps.length);
    const links = [['#/home', t('nav.home'), 'home'], ['#/discover', t('nav.discover'), 'search'], ['#/apps', t('nav.mini_apps'), 'grid']];
    if (state.me) {
      links.push(['#/offline', t('nav.offline'), 'download']);
      if (isOrgMember) links.push(['#/org', t('nav.org'), 'briefcase']);
      if (hasRole('verifier')) links.push(['#/verify', t('nav.verify'), 'check']);
      if (hasRole('reviewer')) links.push(['#/review', t('nav.review'), 'shield']);
      if (hasRole('admin')) links.push(['#/admin', t('nav.admin'), 'shield']);
    } else {
      links.push(['#/org/signin', t('nav.org'), 'briefcase']);
    }
    const isActive = (h) => path === h || (h !== '#/home' && path.startsWith(h + '/'));
    const picker = `<select data-change="lang" aria-label="${esc(t('locale.label'))}">${Object.entries(LOCALE_NAMES)
      .map(([code, name]) => `<option value="${esc(code)}"${code === state.lang ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select>`;
    $('#nav').innerHTML = links.map(([h, label]) => `<a href="${h}"${isActive(h) ? ' class="active"' : ''}>${esc(label)}</a>`).join('');
    $('#tools').innerHTML = picker + (state.me
      ? ` <a class="avatar" href="#/account" title="${esc(state.me.displayName)}">${esc((state.me.displayName || '?').trim().charAt(0).toUpperCase())}</a>
          <button class="link" data-click="signout">${esc(t('nav.signout'))}</button>`
      : ` <a class="pill-btn header-signin" href="#/signin">${esc(t('nav.signin'))}</a>`);
    const tabs = [['#/home', t('nav.home'), 'home'], ['#/discover', t('nav.discover'), 'search'], ['#/apps', t('nav.mini_apps'), 'grid'],
      state.me ? ['#/offline', t('nav.offline'), 'download'] : ['#/org/signin', t('nav.org'), 'briefcase'],
      state.me ? ['#/account', t('nav.account'), 'user'] : ['#/signin', t('nav.signin'), 'user']];
    $('#tabbar').innerHTML = tabs.map(([h, label, ico]) => `<a href="${h}"${isActive(h) ? ' class="active"' : ''}>${icon(ico)}<span>${esc(label)}</span></a>`).join('');
  }

  const ROUTES = [
    [/^#\/home$/, viewHome],
    [/^#\/signin$/, () => viewSignIn('citizen')], [/^#\/signup$/, viewSignUp],
    [/^#\/org\/signin$/, () => viewSignIn('org')], [/^#\/org\/signup$/, viewOrgSignUp], [/^#\/org$/, viewOrgPortal],
    [/^#\/admin\/signin$/, () => viewSignIn('admin')],
    [/^#\/discover$/, viewDiscover],
    [/^#\/record\/([^/]+)$/, viewRecord], [/^#\/account$/, viewAccount], [/^#\/offline$/, viewOffline],
    [/^#\/apps$/, viewApps], [/^#\/app\/([^/]+)$/, viewAppDetail], [/^#\/editor$/, viewOrgPortal], [/^#\/operator$/, viewOperator],
    [/^#\/operator\/app\/([^/]+)$/, viewOperatorApp], [/^#\/verify$/, viewVerify], [/^#\/review$/, viewReview],
    [/^#\/review\/app\/([^/]+)\/version\/([^/]+)$/, viewReviewVersion], [/^#\/admin$/, viewAdmin],
  ];

  async function render() {
    await loadSession();
    const hash = location.hash || '#/home';
    renderNav(hash.split('?')[0]);
    const [path, qs] = hash.split('?');
    const query = Object.fromEntries(new URLSearchParams(qs || ''));
    const route = ROUTES.find(([re]) => re.test(path));
    if (!route) return setView('<div class="notice bad"><p>Page not found.</p></div>');
    const args = path.match(route[0]).slice(1).map(decodeURIComponent);
    try { await route[1](...args, query); } catch (e) { setView(`<div class="notice bad"><p>${esc(e.message)}</p></div>`); }
  }

  // ---------- sign in and sign up ----------
  const AUTH_ASIDE = {
    citizen: { badge: 'home', title: 'Your whole city in one app',
      text: 'Find verified hospitals, offices and services, save places for offline use, and open trusted mini-apps.',
      points: ['Verified listings checked by people on the ground', 'Works offline once you save a place', 'Sign in with a one-time code, no password'] },
    org: { badge: 'briefcase', title: 'HARMEE for organizations',
      text: 'Put your clinic, office, hotel or business on the map that citizens trust.',
      points: ['Register once; an administrator approves your organization', 'Keep your hours, phone and services up to date', 'Publish mini-apps to reach citizens'] },
    admin: { badge: 'shield', title: 'Staff console',
      text: 'For administrators, verifiers and reviewers only. Every action is recorded in the audit log.',
      points: ['Approve or reject organization registrations', 'Verify listings and reports', 'Review mini-apps before they go live'] },
  };

  function authLayout(variant, inner, wide) {
    const a = AUTH_ASIDE[variant];
    return `<div class="auth auth-${variant}${wide ? ' auth-wide' : ''}">
      <aside class="auth-aside">
        <div><div class="auth-badge">${icon(a.badge)}</div><h2>${esc(a.title)}</h2><p>${esc(a.text)}</p></div>
        <ul class="auth-points">${a.points.map((p) => `<li>${icon('check')}<span>${esc(p)}</span></li>`).join('')}</ul>
      </aside>
      <section class="auth-card">${inner}</section>
    </div>`;
  }

  const SIGNIN_COPY = {
    citizen: () => ({ title: t('signin.title'), sub: 'Welcome back. We will send a one-time code to your email or phone.',
      links: `<span>${esc(t('signin.new'))} <a href="#/signup">${esc(t('nav.signup'))}</a></span>
        <span>Representing an organization? <a href="#/org/signin">${esc(t('org.signin_title'))}</a></span>` }),
    org: () => ({ title: t('org.signin_title'), sub: 'Sign in to manage your organization, listings and mini-apps.',
      links: `<span>New organization? <a href="#/org/signup">${esc(t('org.signup_title'))}</a></span>
        <span>Not an organization? <a href="#/signin">Citizen sign in</a></span>` }),
    admin: () => ({ title: t('staff.signin_title'), sub: 'Administrators, verifiers and reviewers. Roles are granted by an operator on the server.',
      links: '<span><a href="#/home">Back to HARMEE</a></span>' }),
  };

  async function viewSignIn(mode = 'citizen') {
    if (state.me) {
      if (mode === 'org') { location.hash = '#/org'; return; }
      if (mode === 'admin' && isStaff()) { location.hash = staffHome(); return; }
      if (mode === 'citizen') { location.hash = '#/home'; return; }
    }
    const pending = state.pendingContact && state.pendingContact.mode === mode ? state.pendingContact : null;
    const copy = SIGNIN_COPY[mode]();
    setView(authLayout(mode, `
      <p class="eyebrow">${mode === 'admin' ? 'Restricted' : mode === 'org' ? 'Organizations' : 'HARMEE'}</p>
      <h1>${esc(copy.title)}</h1>
      <p class="muted">${esc(copy.sub)}</p>
      ${state.me && mode === 'admin' ? '<div class="notice warn">You are signed in with an account that has no staff role. Sign out first to use a staff account.</div>' : ''}
      <form data-action="requestCode" data-mode="${esc(mode)}">
        <label for="contact">${esc(t('signin.contact'))}</label>
        <input id="contact" name="contact" required autocomplete="username" placeholder="you@example.org or +2519…" value="${esc(pending ? pending.contact : '')}">
        <div class="mt"><button type="submit" class="${pending ? 'secondary ' : ''}block">${icon('mail')} ${esc(pending ? 'Send a new code' : t('signin.send_code'))}</button></div>
      </form>
      ${pending ? `
      <form data-action="verifyCode" data-mode="${esc(mode)}" class="mt">
        <p>Enter the 6-digit code sent to <strong>${esc(pending.contact)}</strong>.</p>
        ${pending.devCode ? `<div class="dev-code"><span>Development mode code<br><span class="muted small">Not shown in production</span></span><strong>${esc(pending.devCode)}</strong></div>` : ''}
        <label for="code">${esc(t('signin.code'))}</label>
        <input id="code" class="code-box" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="one-time-code" placeholder="••••••">
        <div class="mt"><button type="submit" class="block">${icon('lock')} ${esc(t('signin.submit'))}</button></div>
      </form>` : ''}
      <div class="auth-switch">${copy.links}</div>`));
  }

  async function viewSignUp() {
    if (state.me) { location.hash = '#/home'; return; }
    const regions = state.reference.regions;
    setView(authLayout('citizen', `
      <p class="eyebrow">Join HARMEE</p>
      <h1>${esc(t('signup.title'))}</h1>
      <p class="muted">It takes a minute. No password needed.</p>
      <form data-action="signup">
        <label for="displayName">Name</label><input id="displayName" name="displayName" required maxlength="160">
        <div class="grid">
          <div><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email"></div>
          <div><label for="phone">Phone (+ country code)</label><input id="phone" name="phone" placeholder="+251…" autocomplete="tel"></div>
        </div>
        <p class="muted">Enter an email or a phone number, or both.</p>
        <div class="grid">
          <div><label for="regionCode">Region</label><select id="regionCode" name="regionCode" data-change="signupRegion" required>${options(regions, 'code', (r) => r.name, fallbackCity().regionCode)}</select></div>
          <div><label for="cityCode">City</label><select id="cityCode" name="cityCode" required>${options(state.reference.cities.filter((c) => c.regionCode === fallbackCity().regionCode), 'code', (c) => c.name, fallbackCity().code)}</select></div>
        </div>
        <label for="preferredLocale">Language</label>
        <select id="preferredLocale" name="preferredLocale"><option value="">${esc(LOCALE_NAMES[state.lang])}</option>${Object.entries(LOCALE_NAMES).map(([c, n]) => `<option value="${esc(c)}"${c === state.lang ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <label class="check"><input type="checkbox" name="consentDirectory" checked> Use my city to show services near me (you can change this later)</label>
        <div class="mt"><button type="submit" class="block">Create account</button></div>
      </form>
      <div class="auth-switch">
        <span>Already have an account? <a href="#/signin">${esc(t('nav.signin'))}</a></span>
        <span>Signing up a clinic, office or business? <a href="#/org/signup">${esc(t('org.signup_title'))}</a></span>
      </div>`));
    onSignupRegionChange();
  }

  const orgTypeOptions = () => ORG_TYPES.map((v) => `<option value="${esc(v)}">${esc(v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' '))}</option>`).join('');

  function orgFields() {
    return `
      <div class="step"><span>${state.me ? 1 : 2}</span> Organization details</div>
      <label for="orgDisplayName">Organization name</label><input id="orgDisplayName" name="orgDisplayName" required minlength="2" maxlength="240" placeholder="e.g. Bole Community Clinic">
      <div class="grid">
        <div><label for="orgType">Type</label><select id="orgType" name="organizationType">${orgTypeOptions()}</select></div>
        <div><label for="orgCity">City</label><select id="orgCity" name="orgCityCode">${cityOptions(defaultCityCode())}</select></div>
        <div><label for="orgLegalName">Legal name (optional)</label><input id="orgLegalName" name="legalName" maxlength="240"></div>
        <div><label for="orgPhone">Public phone (optional)</label><input id="orgPhone" name="publicPhone" placeholder="+251 11 …"></div>
        <div><label for="orgEmail">Public email (optional)</label><input id="orgEmail" name="publicEmail" type="email"></div>
        <div><label for="orgWebsite">Website (optional)</label><input id="orgWebsite" name="websiteUrl" placeholder="https://"></div>
      </div>
      <label for="orgDescription">What does your organization do? (optional)</label><textarea id="orgDescription" name="description" maxlength="4000"></textarea>
      <div class="step"><span>${state.me ? 2 : 3}</span> Proof for the administrator</div>
      <label for="applicantRole">Your role in the organization</label><input id="applicantRole" name="applicantRole" required minlength="2" maxlength="160" placeholder="e.g. Clinic manager">
      <label for="evidenceNote">How can we confirm you represent it? (10 characters or more)</label>
      <textarea id="evidenceNote" name="evidenceNote" required minlength="10" maxlength="2000" placeholder="Business licence number, official letter, office phone we can call…"></textarea>
      <div class="notice info mt">An administrator reviews every organization before it becomes active. You will see the decision in your organization portal.</div>`;
  }

  async function viewOrgSignUp() {
    setView(authLayout('org', `
      <p class="eyebrow">Organizations</p>
      <h1>${esc(t('org.signup_title'))}</h1>
      <p class="muted">${state.me ? `Signed in as <strong>${esc(state.me.displayName)}</strong>. Tell us about the organization you represent.` : 'Create your representative account and tell us about your organization.'}</p>
      <form data-action="orgSignup">
        ${state.me ? '' : `
        <div class="step"><span>1</span> Your account</div>
        <label for="ownerName">Your full name</label><input id="ownerName" name="displayName" required maxlength="160">
        <div class="grid">
          <div><label for="ownerEmail">Email</label><input id="ownerEmail" name="email" type="email" autocomplete="email"></div>
          <div><label for="ownerPhone">Phone (+ country code)</label><input id="ownerPhone" name="phone" placeholder="+251…" autocomplete="tel"></div>
        </div>
        <p class="muted small">Enter an email or a phone number. You will sign in with a one-time code sent there.</p>`}
        ${orgFields()}
        <div class="mt"><button type="submit" class="block">${icon('briefcase')} Submit for approval</button></div>
      </form>
      <div class="auth-switch">
        <span>Already registered? <a href="#/org/signin">${esc(t('org.signin_title'))}</a></span>
      </div>`, true));
  }

  // ---------- organization portal ----------
  const APP_STATUS = {
    pending: ['Waiting for admin approval', 'warn', 'clock', 'c-amber'],
    approved: ['Approved', 'ok', 'check', 'c-green'],
    rejected: ['Not approved', 'bad', 'x', 'c-red'],
  };

  async function viewOrgPortal() {
    if (!state.me) return viewSignIn('org');
    const orgs = state.orgs.organizations;
    const apps = state.orgApps;
    const pendingCount = apps.filter((a) => a.status === 'pending').length;
    const appCards = apps.map((a) => {
      const [label, kind, ico, color] = APP_STATUS[a.status] || [a.status, '', 'clock', 'c-slate'];
      return `<div class="card status-card">
        <span class="status-dot ${color}">${icon(ico)}</span>
        <div class="place-body">
          <div class="place-title">${esc(a.displayName)} ${badge(label, kind)}</div>
          <div class="place-meta">${esc(a.organizationType.replace(/_/g, ' '))}${a.city ? ' · ' + esc(a.city.name) : ''} · submitted ${esc(when(a.createdAt))}</div>
          <div class="timeline"><span class="done">Submitted</span><span class="${a.status === 'pending' ? 'now' : a.status === 'approved' ? 'done' : 'fail'}">Admin review</span>
            <span class="${a.status === 'approved' ? 'done' : a.status === 'rejected' ? 'fail' : ''}">${a.status === 'rejected' ? 'Rejected' : 'Active'}</span></div>
          ${a.reviewNote ? `<div class="notice ${a.status === 'rejected' ? 'warn' : ''} mt-s"><strong>Administrator note:</strong> ${esc(a.reviewNote)}</div>` : ''}
        </div></div>`;
    }).join('');
    const orgCards = orgs.map((o) => `
      <div class="card"><div class="row"><span class="tile-ico c-indigo">${icon('briefcase')}</span>
        <div><h3>${esc(o.name)}</h3><span class="muted">${esc(o.type.replace(/_/g, ' '))} · ${esc(o.records.length)} place(s)</span></div></div>
        ${o.records.length ? `<div class="table-wrap mt"><table><tr><th>Place</th><th>Status</th><th>Version</th><th></th></tr>
        ${o.records.map((r) => `<tr><td>${esc(r.name)}</td><td>${badge(r.status, statusKind(r.status))}</td><td>${esc(r.version)}</td>
          <td><a href="#/record/${encodeURIComponent(r.recordId)}">Open</a></td></tr>`).join('')}
        </table></div>` : '<p class="muted">No places listed yet. An administrator adds your first place after approval; you can then keep it up to date.</p>'}
      </div>`).join('');
    setView(`
      <section class="portal-hero">
        <p class="eyebrow">${esc(t('org.portal'))}</p>
        <h1>Welcome, ${esc(state.me.displayName)}</h1>
        <p>${orgs.length ? `You manage ${esc(orgs.length)} organization(s).` : 'You do not manage an active organization yet.'}${pendingCount ? ` ${esc(pendingCount)} application(s) waiting for an administrator.` : ''}</p>
        <div class="row"><a class="pill-btn" href="#/org/signup">${icon('briefcase')} Register an organization</a>
          ${orgs.length ? `<a class="pill-btn ghost" href="#/operator">${icon('grid')} Mini-apps you run</a>` : ''}</div>
      </section>
      ${apps.length ? `<h2>Registration requests</h2>${appCards}` : ''}
      <h2>My organizations</h2>
      ${orgs.length ? orgCards : `<div class="empty">${icon('briefcase')}<p>You do not manage an organization yet.</p>
        <p class="small">Register a new organization above, or find an existing listing on <a href="#/discover">Discover</a> and request access.</p></div>`}`);
  }

  // ---------- home ----------
  async function viewHome() {
    const city = state.me && state.me.defaultCity ? state.me.defaultCity : fallbackCity();
    const cityCode = city.code;
    const cityName = city.name || (state.reference.cities.find((c) => c.code === cityCode) || {}).name;
    const tiles = state.reference.categories.map((c) => `<a class="tile" href="#/discover?city=${encodeURIComponent(cityCode)}&category=${encodeURIComponent(c.code)}">${catIcon(c.code)}<span>${esc(c.name)}</span></a>`).join('')
      + `<a class="tile" href="#/apps">${'<span class="tile-ico c-amber">' + icon('grid') + '</span>'}<span>${esc(t('nav.mini_apps'))}</span></a>`
      + `<a class="tile" href="#/offline">${'<span class="tile-ico c-teal">' + icon('download') + '</span>'}<span>${esc(t('nav.offline'))}</span></a>`
      + `<a class="tile" href="#/discover?city=${encodeURIComponent(cityCode)}">${'<span class="tile-ico c-slate">' + icon('pin') + '</span>'}<span>Near me</span></a>`;
    setView(`
      <section class="hero">
        <div class="hero-top">
          <div><p class="hello">${esc(t('home.hello'))}${state.me ? ', ' + esc(state.me.displayName.split(' ')[0]) : ''}</p><h1>${esc(t('home.title'))}</h1></div>
          <a class="chip-city" href="${state.me ? '#/account' : '#/discover'}">${icon('pin')} ${esc(cityName)}</a>
        </div>
        <form class="hero-search" data-action="homeSearch">
          ${icon('search')}<input name="q" maxlength="120" placeholder="${esc(t('home.search_ph'))}" aria-label="${esc(t('discover.search'))}">
          <input type="hidden" name="city" value="${esc(cityCode)}">
          <button type="submit">${esc(t('discover.search'))}</button>
        </form>
        <div class="hero-stats" id="home-stats"></div>
      </section>
      <div class="section-head"><h2>${esc(t('home.services'))}</h2><a href="#/discover">See all</a></div>
      <div class="tiles">${tiles}</div>
      <div class="promos">
        <a class="promo promo-org" href="${state.me && (state.orgs.organizations.length || state.orgApps.length) ? '#/org' : '#/org/signup'}">
          <div><h3>Run a clinic, office or business?</h3><p>Register your organization. An administrator approves it, then citizens can find you.</p></div>
          <span class="go">${esc(t('org.signup_title'))} ${icon('arrow')}</span><span class="big-ico">${icon('briefcase')}</span></a>
        <a class="promo promo-apps" href="#/apps">
          <div><h3>Mini-apps from trusted providers</h3><p>Book visits and get services. You choose what each app may see.</p></div>
          <span class="go">Explore mini-apps ${icon('arrow')}</span><span class="big-ico">${icon('grid')}</span></a>
        <a class="promo promo-offline" href="#/offline">
          <div><h3>No signal? No problem.</h3><p>Save places and emergency information to use offline.</p></div>
          <span class="go">Go offline ${icon('arrow')}</span><span class="big-ico">${icon('download')}</span></a>
      </div>
      <div class="section-head"><h2>${esc(t('home.nearby'))}</h2><a href="#/discover?city=${encodeURIComponent(cityCode)}">View map</a></div>
      <div id="home-places" class="places"><p class="muted">Loading…</p></div>`);
    const d = await api('GET', `/v1/discover?city=${encodeURIComponent(cityCode)}&limit=6`);
    $('#home-places').innerHTML = d.items.length ? d.items.map(placeCard).join('') : `<div class="empty">${icon('pin')}<p>No verified places in ${esc(cityName)} yet.</p></div>`;
    $('#home-stats').innerHTML = `<div><strong>${esc(d.total)}</strong>verified places</div><div><strong>${esc(state.reference.categories.length)}</strong>service types</div><div><strong>5</strong>languages</div>`;
  }

  function placeCard(i) {
    const stale = i.effectiveStatus === 'stale';
    return `<a class="place" href="#/record/${encodeURIComponent(i.recordId)}">${catIcon(i.category.code)}
      <div class="place-body">
        <div class="place-title">${esc(i.name)} ${badge(stale ? 'Needs re-check' : 'Verified', stale ? 'warn' : 'ok')}</div>
        <div class="place-meta">${esc(i.category.name)}${i.landmark ? ' · ' + esc(i.landmark) : ''}</div>
        ${i.distanceMetres !== null && i.distanceMetres !== undefined ? `<div class="place-dist">${icon('route')} ${esc(i.distanceMetres >= 1000 ? (i.distanceMetres / 1000).toFixed(1) + ' km' : Math.round(i.distanceMetres) + ' m')} away</div>` : ''}
        ${i.locationNotice ? `<div class="place-meta small">${esc(i.locationNotice)}</div>` : ''}
      </div></a>`;
  }

  function onSignupRegionChange() {
    const region = $('#regionCode') ? $('#regionCode').value : '';
    const cities = state.reference.cities.filter((c) => c.regionCode === region);
    if ($('#cityCode')) $('#cityCode').innerHTML = options(cities, 'code', (c) => c.name);
    onSignupCityChange();
  }

  function onSignupCityChange() {
    const city = $('#cityCode') ? $('#cityCode').value : '';
    const subs = state.reference.subcities.filter((s) => s.cityCode === city);
    if ($('#subcityCode')) $('#subcityCode').innerHTML = '<option value="">—</option>' + options(subs, 'code', (s) => s.name);
    onSignupSubcityChange();
  }

  function onSignupSubcityChange() {
    const sub = $('#subcityCode') ? $('#subcityCode').value : '';
    const kebs = state.reference.kebeles.filter((k) => k.subcityCode === sub);
    if ($('#kebeleCode')) $('#kebeleCode').innerHTML = '<option value="">—</option>' + options(kebs, 'code', (k) => k.name);
  }

  // ---------- discovery and map ----------
  async function viewDiscover(query) {
    const defaultCity = defaultCityCode();
    const city = query && query.city ? query.city : defaultCity;
    const category = query && query.category ? query.category : '';
    const q = query && query.q ? query.q : '';
    const chipHref = (cat) => `#/discover?city=${encodeURIComponent(city)}${cat ? '&category=' + encodeURIComponent(cat) : ''}${q ? '&q=' + encodeURIComponent(q) : ''}`;
    setView(`
      ${pageHead(t('discover.title'), 'Verified places, checked by people on the ground.')}
      <div class="chips"><a class="chip${category ? '' : ' on'}" href="${chipHref('')}">${icon('grid')} All</a>${state.reference.categories.map((c) => {
        const [ico] = CAT_STYLE[c.code] || ['pin'];
        return `<a class="chip${category === c.code ? ' on' : ''}" href="${chipHref(c.code)}">${icon(ico)} ${esc(c.name)}</a>`;
      }).join('')}</div>
      <form class="card" data-action="search">
        <div class="grid">
          <div><label for="city">City</label><select id="city" name="city">${cityOptions(city)}</select></div>
          <div><label for="q">Search</label><input id="q" name="q" maxlength="120" placeholder="Name or landmark" value="${esc(q)}"></div>
          <div><label for="category">Category</label><select id="category" name="category"><option value="">All</option>${categoryOptions(category)}</select></div>
          <div><label for="radiusM">Within (only with your location)</label>
            <select id="radiusM" name="radiusM"><option value="">Any distance</option><option value="500">500 m</option><option value="2000">2 km</option><option value="10000">10 km</option></select></div>
        </div>
        <input type="hidden" name="lat"><input type="hidden" name="lng">
        <div class="row mt">
          <button type="submit">${icon('search')} ${esc(t('discover.search'))}</button>
          <button type="button" class="secondary" data-click="useLocation">${icon('pin')} ${esc(t('discover.use_location'))}</button>
        </div>
        <p class="muted small">Your location is used for this search only and is not stored.</p>
      </form>
      <div id="results"><p class="muted">Searching…</p></div>`);
    await runSearch($('form[data-action="search"]'));
  }

  async function runSearch(form) {
    const v = clean(formValues(form));
    const p = new URLSearchParams();
    for (const k of ['city', 'q', 'category', 'lat', 'lng', 'radiusM']) if (v[k]) p.set(k, v[k]);
    if (v.lat && !v.radiusM) p.delete('radiusM');
    const discover = await api('GET', `/v1/discover?${p}&limit=50`);
    const features = await api('GET', `/v1/map/features?city=${encodeURIComponent(discover.filteredCity.code)}`);
    const source = discover.filterSource === 'default' ? 'your default city' : 'the city you chose';
    $('#results').innerHTML = `
      <div class="notice">${icon('pin')} Showing results in <strong>${esc(discover.filteredCity.name)}</strong> (${esc(source)}).
        ${discover.locationUsed ? 'Sorted by distance from you.' : ''}</div>
      <div class="two-col mt">
        <div>${renderMap(features)}</div>
        <div>
          <h2 class="mt-xs">${esc(discover.total)} result(s)</h2>
          ${discover.items.length ? `<div class="places">${discover.items.map(placeCard).join('')}</div>`
            : `<div class="empty">${icon('search')}<p>Nothing matches. Try another city or search.</p></div>`}
        </div>
      </div>`;
  }

  function renderMap(fc) {
    const pts = fc.features.map((f) => f.geometry.coordinates);
    if (!pts.length) return `<div class="notice">No mapped places yet${fc.meta.missingLocationCount ? ` (${esc(fc.meta.missingLocationCount)} listed without a map point)` : ''}.</div>`;
    const lngs = pts.map((p) => p[0]); const lats = pts.map((p) => p[1]);
    const minX = Math.min(...lngs), maxX = Math.max(...lngs), minY = Math.min(...lats), maxY = Math.max(...lats);
    const pad = 0.0005;
    const sx = (x) => 20 + ((x - minX + pad) / (maxX - minX + 2 * pad)) * 560;
    const sy = (y) => 20 + ((maxY - y + pad) / (maxY - minY + 2 * pad)) * 360;
    const dots = fc.features.map((f) => {
      const [x, y] = f.geometry.coordinates;
      const color = f.properties.locationQuality === 'verified' ? '#1e7b43' : '#9a5b00';
      return `<circle cx="${sx(x).toFixed(1)}" cy="${sy(y).toFixed(1)}" r="7" fill="${color}"><title>${esc(f.properties.name)}${f.properties.locationNotice ? ' — ' + esc(f.properties.locationNotice) : ''}</title></circle>`;
    }).join('');
    return `<svg class="map" viewBox="0 0 600 400" role="img" aria-label="Map of ${esc(fc.features.length)} places">${dots}</svg>
      <p class="muted">Green: exact location. Amber: approximate location, may not be the exact entrance.</p>`;
  }

  async function useLocation() {
    if (!navigator.geolocation) return toast('Location is not available on this device.', true);
    navigator.geolocation.getCurrentPosition((pos) => {
      const form = $('form[data-action="search"]');
      form.elements.lat.value = pos.coords.latitude.toFixed(6);
      form.elements.lng.value = pos.coords.longitude.toFixed(6);
      if (!form.elements.radiusM.value) form.elements.radiusM.value = '2000';
      run(() => runSearch(form));
    }, () => toast('Location permission was not granted. Searching your city instead.', true));
  }

  // ---------- record detail ----------
  async function viewRecord(id) {
    const r = await api('GET', `/v1/directory/records/${encodeURIComponent(id)}`);
    const canEdit = isEditorOf(r.organization.id);
    let favorite = false;
    let notes = [];
    if (state.me) {
      favorite = (await api('GET', '/v1/me/favorites')).favorites.some((f) => f.recordId === id);
      notes = (await api('GET', `/v1/me/notes?recordId=${encodeURIComponent(id)}`)).notes;
    }
    const hours = DAYS.slice(1).map((d, i) => {
      const h = r.openingHours.find((x) => x.day === i + 1);
      return `<tr><td>${esc(d)}</td><td>${!h ? 'Not provided' : h.isClosed ? 'Closed' : `${esc(h.opens)}–${esc(h.closes)}`}</td></tr>`;
    }).join('');
    const services = r.services.length ? `<ul class="list">${r.services.map((s) => `
      <li><strong>${esc(s.name)}</strong>${s.description ? `<div>${esc(s.description)}</div>` : ''}
        ${s.availabilityNote ? `<div class="muted">Availability: ${esc(s.availabilityNote)}</div>` : ''}
        ${s.requiredDocumentsNote ? `<div class="muted">Bring: ${esc(s.requiredDocumentsNote)}</div>` : ''}</li>`).join('')}</ul>`
      : '<p class="muted">No services listed yet.</p>';
    const provenance = r.provenance.isVerified
      ? `Verified ${esc(when(r.provenance.lastVerifiedAt))} by ${esc(r.provenance.verificationSource || 'a verifier')}. Re-check by ${esc(when(r.provenance.stalenessDeadline))}.`
      : 'Not yet verified.';

    setView(`
      <a class="back" href="#/discover">${icon('back')} Back to results</a>
      ${r.visibility === 'internal' ? '<div class="notice warn">This record is not public yet. You can see it because of your role.</div>' : ''}
      ${r.staleWarning ? '<div class="notice warn">The information here may be out of date. Contact the organization before you go.</div>' : ''}
      <div class="detail-hero">${catIcon(r.category.code)}
        <div class="place-body">
          <h1>${esc(r.name)} ${badge(r.effectiveStatus === 'stale' ? 'Needs re-check' : r.status === 'draft' ? 'Draft' : 'Verified', statusKind(r.effectiveStatus))}</h1>
          <div class="muted"><strong>${esc(r.organization.name)}</strong> · ${esc(r.category.name)}</div>
        </div>
      </div>
      <div class="card">
        <p>${icon('pin')} ${esc(r.city.name)}${r.subcity ? ', ' + esc(r.subcity.name) : ''}${r.kebele ? ', ' + esc(r.kebele.name) : ''}${r.streetAddress ? ' · ' + esc(r.streetAddress) : ''}</p>
        ${r.landmark ? `<p class="muted">Landmark: ${esc(r.landmark)}</p>` : ''}
        ${r.location && r.location.quality !== 'verified' ? `<div class="notice">Approximate location. It may not be the exact entrance.</div>` : ''}
        <p class="muted small">${icon('shield')} ${provenance}</p>
        <div class="action-row">
          ${r.location ? `<a class="action" href="/v1/directory/records/${esc(encodeURIComponent(id))}/directions" data-directions="${esc(id)}">${icon('route')} Directions</a>` : ''}
          ${r.contact.phone ? `<a class="action" href="tel:${esc(r.contact.phone)}">${icon('phone')} Call ${esc(r.contact.phone)}</a>` : ''}
          ${r.contact.website ? `<a class="action" href="${esc(r.contact.website)}" rel="noopener noreferrer" target="_blank">${icon('globe')} Website</a>` : ''}
          ${state.me ? `<button class="secondary" data-click="${favorite ? 'unfavorite' : 'favorite'}" data-id="${esc(id)}">${icon('heart')} ${favorite ? 'Remove from saved' : 'Save for offline'}</button>` : ''}
        </div>
      </div>
      <h2>Opening hours</h2>
      <div class="table-wrap"><table>${hours}</table></div>
      <h2>Services</h2>
      ${services}
      ${state.me ? `
      <h2>Your notes</h2>
      <ul class="list">${notes.map((n) => `<li>${esc(n.text)} <span class="muted">(${esc(when(n.updatedAt))})</span></li>`).join('') || '<li class="muted">No notes yet.</li>'}</ul>
      <form data-action="addNote" data-id="${esc(id)}" class="card">
        <label for="noteText">Add a private note (only you can see it)</label>
        <textarea id="noteText" name="noteText" maxlength="2000" required></textarea>
        <div class="row mt-s"><button type="submit">Save note</button></div>
      </form>
      <h2>Report a problem</h2>
      <form data-action="report" data-id="${esc(id)}" class="card">
        <label for="reportType">What is wrong?</label>
        <select id="reportType" name="reportType">
          <option value="incorrect">Incorrect information</option><option value="outdated">Out of date</option>
          <option value="closed">Closed</option><option value="other">Other</option>
        </select>
        <label for="description">Describe it (10 characters or more)</label>
        <textarea id="description" name="description" minlength="10" maxlength="2000" required></textarea>
        <div class="row mt-s"><button type="submit">Send report</button></div>
        <p class="muted">A verifier reviews reports. Your report does not change the listing directly.</p>
      </form>
      ${!canEdit ? `
      <h2>Manage this listing</h2>
      <form data-action="claim" data-id="${esc(id)}" class="card">
        <label for="evidenceNote">Are you from this organization? Tell us how you can prove it.</label>
        <textarea id="evidenceNote" name="evidenceNote" minlength="10" maxlength="2000" required></textarea>
        <div class="row mt-s"><button type="submit">Request access</button></div>
      </form>` : ''}` : '<div class="notice"><a href="#/signin">Sign in</a> to save places, add notes, report problems, or request access.</div>'}
      ${canEdit ? editorForm(r) : ''}
      ${hasRole('verifier') && r.status !== 'suspended' ? verifyForm(r) : ''}`);
  }

  function editorForm(r) {
    return `<h2>Update this listing</h2>
      <form data-action="update" data-id="${esc(r.recordId)}" class="card">
        <p class="muted">Phone, email and website apply at once. Name, address, location, hours and services wait for a verifier.</p>
        <input type="hidden" name="baseVersion" value="${esc(r.version)}">
        <div class="grid">
          <div><label for="publicPhone">Phone</label><input id="publicPhone" name="publicPhone" value="${esc(r.contact.phone)}"></div>
          <div><label for="websiteUrl">Website</label><input id="websiteUrl" name="websiteUrl" value="${esc(r.contact.website)}" placeholder="https://"></div>
        </div>
        <label for="landmark2">Landmark</label><input id="landmark2" name="landmark" value="${esc(r.landmark)}">
        <label for="openingHours">Opening hours (JSON, e.g. [{"day":1,"opens":"08:00","closes":"17:00"}])</label>
        <textarea id="openingHours" name="openingHours" placeholder='[{"day":1,"opens":"08:00","closes":"17:00"}]'></textarea>
        <label for="services">Services (JSON, e.g. [{"name":"Clinic visit"}])</label>
        <textarea id="services" name="services" placeholder='[{"name":"Clinic visit"}]'></textarea>
        <div class="row mt-s"><button type="submit">Submit update</button></div>
      </form>`;
  }

  function verifyForm(r) {
    return `<h2>Verify this listing</h2>
      <form data-action="verifyRecord" data-id="${esc(r.recordId)}" class="card">
        <label for="outcome">Outcome</label>
        <select id="outcome" name="outcome"><option value="verified">Verified (publish)</option><option value="needs_follow_up">Needs follow-up</option><option value="rejected">Rejected</option></select>
        <label for="sourceType">How was it checked?</label>
        <select id="sourceType" name="sourceType"><option value="verifier_visit">Visit</option><option value="official_publication">Official publication</option><option value="organization_submission">Organization submission</option><option value="provider">Provider</option></select>
        <label for="evidenceSummary">What did you check? (10 characters or more)</label>
        <textarea id="evidenceSummary" name="evidenceSummary" minlength="10" maxlength="2000" required></textarea>
        <label class="check"><input type="checkbox" name="locationVerified"> I confirmed the map point is the exact entrance</label>
        <div class="row mt-s"><button type="submit">Save verification</button></div>
      </form>`;
  }

  // ---------- account ----------
  async function viewAccount() {
    if (!state.me) return signInNeeded();
    const me = state.me;
    const consents = (await api('GET', '/v1/me/consents')).consents;
    const current = (p) => consents.find((c) => c.purpose === p);
    setView(`
      <h1>${esc(t('account.title'))}</h1>
      <div class="card">
        <p><strong>${esc(me.displayName)}</strong> ${me.email ? '· ' + esc(me.email) : ''} ${me.phone ? '· ' + esc(me.phone) : ''}</p>
        <p class="muted">Roles: ${esc(me.roles.join(', ') || 'citizen')}</p>
        <p>Default city: <strong>${esc(me.defaultCity ? me.defaultCity.name : 'not set')}</strong></p>
      </div>
      <h2>Default city</h2>
      <form class="card" data-action="defaultCity">
        <p class="muted">Search and mini-apps use this city unless you choose another one.</p>
        <label for="cityCode">City</label><select id="cityCode" name="cityCode">${cityOptions(me.defaultCity && me.defaultCity.code)}</select>
        <div class="row mt-s"><button type="submit">Save default city</button></div>
      </form>
      <h2>Current address</h2>
      <form class="card" data-action="address">
        <div class="grid">
          <div><label for="addrRegion">Region</label><select id="addrRegion" name="regionCode">${options(state.reference.regions, 'code', (r) => r.name)}</select></div>
          <div><label for="addrCity">City</label><select id="addrCity" name="cityCode">${cityOptions(me.addresses.current ? me.addresses.current.cityCode : (me.addresses.registration ? me.addresses.registration.cityCode : null))}</select></div>
        </div>
        <label for="addrLandmark">Landmark (optional)</label><input id="addrLandmark" name="landmark" maxlength="300">
        <input type="hidden" name="addressType" value="current">
        <div class="row mt-s"><button type="submit">Save address</button></div>
      </form>
      <h2>Privacy and consent</h2>
      <ul class="list">${PURPOSES.map((p) => {
        const c = current(p);
        const granted = c && c.decision === 'granted';
        return `<li><strong>${esc(p.replace(/_/g, ' '))}</strong> ${badge(granted ? 'On' : 'Off', granted ? 'ok' : '')}
          <div class="row mt-xs">
            <button class="secondary" data-click="${granted ? 'revokeConsent' : 'grantConsent'}" data-id="${esc(p)}">${granted ? 'Turn off' : 'Turn on'}</button>
          </div></li>`;
      }).join('')}</ul>
      <h2>Your data</h2>
      <div class="card">
        <div class="row">
          <button class="secondary" data-click="exportData">Request a copy of my data</button>
          <button class="secondary" data-click="signout">${esc(t('nav.signout'))}</button>
          <button class="danger" data-click="deleteAccount">Delete my account</button>
        </div>
        <p class="muted">Deletion signs you out and starts the removal process. Some records may be kept where the law requires it.</p>
      </div>`);
  }

  // ---------- offline ----------
  async function viewOffline() {
    if (!state.me) return signInNeeded();
    const list = await api('GET', '/v1/offline/packages');
    const favs = await api('GET', '/v1/me/favorites');
    const pct = list.storageCapBytes ? Math.min(100, (list.storageUsedBytes / list.storageCapBytes) * 100) : 0;
    setView(`
      <h1>${esc(t('offline.title'))}</h1>
      <div class="card">
        <p>Storage used: <strong>${esc(mb(list.storageUsedBytes))}</strong> of ${esc(mb(list.storageCapBytes))}</p>
        <progress max="100" value="${pct.toFixed(1)}" aria-label="Storage used"></progress>
      </div>
      <h2>Download a package</h2>
      <form class="card" data-action="estimate">
        <div class="grid">
          <div><label for="pkgType">What to keep</label><select id="pkgType" name="packageType">
            <option value="directory_subset">Places in a city</option><option value="favorites">My saved places</option>
            <option value="emergency">Emergency information</option><option value="map_region">Map area (needs licence)</option></select></div>
          <div><label for="pkgName">Name</label><input id="pkgName" name="packageName" maxlength="200" required></div>
          <div><label for="pkgCity">City (for places)</label><select id="pkgCity" name="city">${cityOptions(state.me.defaultCity && state.me.defaultCity.code)}</select></div>
          <div><label for="pkgCat">Category (optional)</label><select id="pkgCat" name="category"><option value="">All</option>${categoryOptions()}</select></div>
          <div><label for="pkgBbox">Map area bounds (for map)</label><input id="pkgBbox" name="bbox" placeholder="minLng,minLat,maxLng,maxLat"></div>
        </div>
        <div class="row mt">
          <button type="button" class="secondary" data-click="estimatePackage">See size</button>
          <button type="submit">Download</button>
        </div>
        <div id="estimate"></div>
      </form>
      <h2>Your packages</h2>
      ${list.packages.length ? `<ul class="list">${list.packages.map((p) => `
        <li><strong>${esc(p.name)}</strong> ${badge(p.type.replace(/_/g, ' '))} ${badge(p.status, p.status === 'ready' ? 'ok' : '')}
          <div class="muted">${esc(mb(p.sizeBytes))} · version ${esc(p.version)} · ready ${esc(when(p.readyAt))}</div>
          <div class="row mt-xs">
            <button class="secondary" data-click="packageDetail" data-id="${esc(p.packageId)}">Details and checksum</button>
            <button class="danger" data-click="deletePackage" data-id="${esc(p.packageId)}">Remove</button>
          </div>
          <div id="pkg-${esc(p.packageId)}"></div></li>`).join('')}</ul>` : '<p class="muted">Nothing downloaded yet.</p>'}
      <h2>Saved places</h2>
      ${favs.favorites.length ? `<ul class="list">${favs.favorites.map((f) => `<li><a href="#/record/${encodeURIComponent(f.recordId)}">${esc(f.name)}</a></li>`).join('')}</ul>` : '<p class="muted">You have not saved any places.</p>'}`);
  }

  function mb(bytes) { return `${(bytes / 1048576).toFixed(1)} MB`; }

  function packageSelection(v) {
    if (v.packageType === 'directory_subset') return clean({ city: v.city, category: v.category });
    if (v.packageType === 'map_region') return clean({ bbox: v.bbox });
    return {};
  }

  // ---------- mini-apps ----------
  async function viewApps(query) {
    const city = query && query.city ? query.city : defaultCityCode();
    const catalog = await api('GET', `/v1/mini-apps?city=${encodeURIComponent(city)}`);
    setView(`
      ${pageHead(t('mini.title'), 'Tap an app to open it. Each app asks before it uses anything from your account.')}
      <form class="card city-bar" data-action="appCity"><div class="row">
        <select id="city" name="city" aria-label="City">${cityOptions(city)}</select>
        <button type="submit">${icon('pin')} Show</button></div></form>
      ${catalog.items.length ? `<div class="app-grid">${catalog.items.map((a) => `
        <a class="app-tile" href="#/app/${encodeURIComponent(a.miniAppId)}?city=${encodeURIComponent(city)}" title="${esc(a.shortDescription || a.displayName)}">
          ${appIcon(a)}<span>${esc(a.displayName)}</span>
        </a>`).join('')}</div>`
        : `<div class="empty">${icon('grid')}<p>No mini-apps are available in this city yet.</p></div>`}`);
  }

  const APP_COLORS = ['c-blue', 'c-orange', 'c-purple', 'c-green', 'c-pink', 'c-teal', 'c-indigo', 'c-amber', 'c-red'];
  function appIcon(a, big) {
    let h = 0;
    for (const ch of a.miniAppId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const letters = a.displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('');
    return `<span class="app-ico ${APP_COLORS[h % APP_COLORS.length]}${big ? ' big' : ''}">${esc(letters)}</span>`;
  }

  async function viewAppDetail(id, query) {
    const city = query && query.city ? query.city : defaultCityCode();
    const catalog = await api('GET', `/v1/mini-apps?city=${encodeURIComponent(city)}`);
    const a = catalog.items.find((i) => i.miniAppId === id);
    if (!a) return setView(`<a class="back" href="#/apps">${icon('back')} ${esc(t('mini.title'))}</a><div class="empty">${icon('grid')}<p>This mini-app is not available in the selected city.</p></div>`);
    const grants = state.me ? (await api('GET', '/v1/me/mini-app-grants')).grants : [];
    const granted = (perm) => grants.some((g) => g.miniAppId === id && g.permissionCode === perm);
    setView(`
      <a class="back" href="#/apps?city=${encodeURIComponent(city)}">${icon('back')} ${esc(t('mini.title'))}</a>
      <section class="app-sheet">
        <div class="app-sheet-head">${appIcon(a, true)}
          <div><h1>${esc(a.displayName)}</h1><p class="muted">${esc(a.shortDescription || '')}</p></div>
        </div>
        <div class="action-row">
          <a class="action" href="#/record/${encodeURIComponent(a.linkedRecord.id)}">${icon('pin')} ${esc(a.linkedRecord.name)}</a>
          <span class="action">${icon('phone')} ${esc(a.operatorContact)}</span>
          <span class="action">${icon('mail')} ${esc(a.supportRoute)}</span>
        </div>
      </section>
      <h2>Permissions</h2>
      ${state.me ? `<div class="card">
        <p class="muted small">Turn on only what you are comfortable sharing. You can turn it off at any time.</p>
        ${a.permissions.map((perm) => `
          <div class="perm-row">
            <label class="check"><input type="checkbox" data-change="grant" data-app="${esc(id)}" data-perm="${esc(perm)}" ${granted(perm) ? 'checked' : ''}> ${esc(perm)}</label>
            ${granted(perm) && METHOD_FOR[perm] ? `<button class="secondary" data-click="tryBridge" data-app="${esc(id)}" data-method="${esc(METHOD_FOR[perm])}">Try ${esc(METHOD_FOR[perm])}</button>` : ''}
          </div>`).join('')}
        <pre id="bridge-${esc(id)}" hidden></pre>
      </div>` : `<div class="notice"><a href="#/signin">Sign in</a> to open this app and choose what it may use.</div>`}`);
  }

  // ---------- operator (mini-app submission) ----------
  async function viewOperator() {
    if (!state.me) return signInNeeded();
    const mine = (await api('GET', '/v1/operator/mini-apps')).miniApps;
    const records = state.orgs.organizations.flatMap((o) => o.records.filter((r) => r.isVerified).map((r) => ({ id: r.recordId, name: `${r.name} (${o.name})` })));
    setView(`
      <h1>Operator</h1>
      <h2>Your mini-apps</h2>
      ${mine.length ? `<ul class="list">${mine.map((a) => `<li><a href="#/operator/app/${encodeURIComponent(a.miniAppId)}">${esc(a.name)}</a> ${badge(a.status, a.status === 'approved' ? 'ok' : a.status === 'suspended' ? 'bad' : 'warn')}
        ${a.suspendedReason ? `<div class="muted">${esc(a.suspendedReason)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="muted">You have not submitted a mini-app.</p>'}
      <h2>Submit a new mini-app</h2>
      ${records.length ? manifestForm({ action: 'submitApp', withRecord: true, records }) : '<div class="notice">You need a verified listing you can edit before you can submit a mini-app.</div>'}`);
  }

  function manifestForm({ action, withRecord, records = [], miniAppId = '' }) {
    return `<form class="card" data-action="${action}" data-id="${esc(miniAppId)}">
      ${withRecord ? `<label for="linkedRecordId">Linked listing</label><select id="linkedRecordId" name="linkedRecordId">${options(records, 'id', (r) => r.name)}</select>
        <label for="displayName">App name</label><input id="displayName" name="displayName" maxlength="200" required>
        <label for="shortDescription">What it does</label><input id="shortDescription" name="shortDescription" maxlength="500">
        <label for="operatorContact">Contact (phone or email)</label><input id="operatorContact" name="operatorContact" required minlength="5">
        <label for="supportRoute">Where users get support</label><input id="supportRoute" name="supportRoute" required minlength="5" maxlength="500">` : ''}
      <label for="serviceAreas">Cities it serves (codes, comma separated)</label><input id="serviceAreas" name="serviceAreas" value="${esc(state.me.defaultCity ? state.me.defaultCity.code : '')}" required>
      <h3>Permissions it needs</h3>
      <p class="muted">Ask only for what the app needs. Describe why in one sentence.</p>
      ${PERMISSIONS.map((p) => `<label class="check"><input type="checkbox" name="perm_${esc(p.replace(/\./g, '_'))}" value="${esc(p)}"> ${esc(p)}</label>
        <input name="purpose_${esc(p.replace(/\./g, '_'))}" placeholder="Why it is needed (10+ characters)" maxlength="300">`).join('')}
      <label for="dataRetentionStatement">How long is data kept? (20 characters or more)</label>
      <textarea id="dataRetentionStatement" name="dataRetentionStatement" minlength="20" maxlength="1000" required></textarea>
      <div class="row mt-s"><button type="submit">${withRecord ? 'Submit for review' : 'Submit new version'}</button></div>
    </form>`;
  }

  function buildManifest(form) {
    const v = formValues(form);
    const cities = (v.serviceAreas || '').split(',').map((c) => c.trim()).filter(Boolean).map((cityCode) => ({ cityCode }));
    const permissions = PERMISSIONS.filter((p) => form.querySelector(`input[value="${p}"]`) && form.querySelector(`input[value="${p}"]`).checked)
      .map((code) => ({ code, purpose: v[`purpose_${code.replace(/\./g, '_')}`] || '' }));
    return { serviceAreas: cities, permissions };
  }

  async function viewOperatorApp(id) {
    if (!state.me) return signInNeeded();
    const d = await api('GET', `/v1/operator/mini-apps/${encodeURIComponent(id)}`);
    setView(`<p><a href="#/operator">← Operator</a></p><h1>${esc(d.displayName)} ${badge(d.status, d.status === 'approved' ? 'ok' : '')}</h1>
      ${d.suspendedReason ? `<div class="notice bad">Suspended: ${esc(d.suspendedReason)}</div>` : ''}
      <h2>Versions</h2>
      <table><tr><th>No.</th><th>Status</th><th>Submitted</th></tr>${d.versions.map((v) => `<tr><td>${esc(v.number)}</td><td>${esc(v.status)}</td><td>${esc(when(v.submittedAt))}</td></tr>`).join('')}</table>
      <h2>Review notes</h2>
      ${d.reviews.length ? `<ul class="list">${d.reviews.map((r) => `<li>${badge(r.decision)} ${esc(r.notes || '')} <span class="muted">${esc(when(r.at))}</span></li>`).join('')}</ul>` : '<p class="muted">No review notes yet.</p>'}
      <h2>Submit a new version</h2>
      ${manifestForm({ action: 'submitVersion', withRecord: false, miniAppId: id })}`);
  }

  // ---------- verifier ----------
  async function viewVerify() {
    if (!state.me) return signInNeeded();
    if (!hasRole('verifier')) return forbidden();
    const q = await api('GET', '/v1/verify/queue');
    setView(`
      <h1>Verification queue</h1>
      <h2>Listings to verify (${q.records.length})</h2>
      ${q.records.length ? `<ul class="list">${q.records.map((r) => `<li><a href="#/record/${encodeURIComponent(r.record_id)}">${esc(r.record_name)}</a> ${badge(r.status, statusKind(r.status))}</li>`).join('')}</ul>` : '<p class="muted">Nothing waiting.</p>'}
      <h2>Changes to approve (${q.updates.length})</h2>
      ${q.updates.length ? q.updates.map((u) => `<div class="card"><p><strong>${esc(u.record_name)}</strong> ${badge(u.risk_class === 'high' ? 'Needs review' : 'Low risk', u.risk_class === 'high' ? 'warn' : 'ok')}</p>
        <div class="row"><button class="secondary" data-click="showUpdate" data-id="${esc(u.update_submission_id)}">View changes</button></div>
        <div id="upd-${esc(u.update_submission_id)}"></div></div>`).join('') : '<p class="muted">Nothing waiting.</p>'}
      <h2>Reports (${q.reports.length})</h2>
      ${q.reports.map((r) => `<div class="card"><p><strong>${esc(r.record_name)}</strong> · ${esc(r.report_type)}</p><p>${esc(r.description)}</p>
        <form data-action="decideReport" data-id="${esc(r.report_id)}">
          <select name="decision"><option value="confirm">Confirmed: needs a fix</option><option value="not_confirmed">Not confirmed</option><option value="close">Close</option></select>
          <input class="mt-xs" name="reviewNote" placeholder="Note (required unless confirmed)" maxlength="1000">
          <div class="row mt-xs"><button type="submit">Record decision</button></div></form></div>`).join('') || '<p class="muted">Nothing waiting.</p>'}
      <h2>Access requests (${q.claims.length})</h2>
      ${q.claims.map((c) => `<div class="card"><p><strong>${esc(c.organization_name)}</strong></p><p>${esc(c.evidence_note)}</p>
        <form data-action="decideClaim" data-id="${esc(c.claim_id)}">
          <select name="decision"><option value="approve">Approve</option><option value="more_information_required">Ask for more evidence</option><option value="reject">Reject</option></select>
          <input class="mt-xs" name="reviewNote" placeholder="Note (required unless approved)" maxlength="1000">
          <div class="row mt-xs"><button type="submit">Record decision</button></div></form></div>`).join('') || '<p class="muted">Nothing waiting.</p>'}`);
  }

  async function showUpdate(id) {
    const u = await api('GET', `/v1/verify/updates/${encodeURIComponent(id)}`);
    $(`#upd-${cssId(id)}`).innerHTML = `
      <p class="muted">Based on version ${esc(u.baseVersion)}. Current version ${esc(u.currentVersion)}.${u.baseVersion !== u.currentVersion ? ' The listing has changed since this was submitted.' : ''}</p>
      <pre>${esc(JSON.stringify(u.proposedChanges, null, 2))}</pre>
      <form data-action="decideUpdate" data-id="${esc(id)}">
        <select name="decision"><option value="approve">Approve and publish</option><option value="reject">Reject</option></select>
        <input class="mt-xs" name="reviewNote" placeholder="Note (required to reject)" maxlength="1000">
        <div class="row mt-xs"><button type="submit">Record decision</button></div></form>`;
  }

  // ---------- reviewer (mini-apps) ----------
  async function viewReview() {
    if (!state.me) return signInNeeded();
    if (!hasRole('reviewer')) return forbidden();
    const q = await api('GET', '/v1/review/queue');
    setView(`
      <h1>Mini-app review</h1>
      <h2>Waiting for review (${q.versions.length})</h2>
      ${q.versions.length ? `<ul class="list">${q.versions.map((v) => `<li><a href="#/review/app/${encodeURIComponent(v.miniAppId)}/version/${encodeURIComponent(v.versionId)}">${esc(v.name)} · version ${esc(v.number)}</a> <span class="muted">${esc(when(v.submittedAt))}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing waiting.</p>'}
      <h2>Live mini-apps</h2>
      ${q.liveApps.length ? q.liveApps.map((a) => `<div class="card"><strong>${esc(a.name)}</strong> ${badge(a.status, a.status === 'approved' ? 'ok' : 'bad')}
        <form data-action="suspendApp" data-id="${esc(a.miniAppId)}" class="row mt-s">
          <input name="reason" placeholder="Reason (required)" minlength="5" maxlength="1000" required>
          <button type="submit" class="danger">Suspend</button></form>
        <form data-action="removeApp" data-id="${esc(a.miniAppId)}" class="row mt-s">
          <input name="reason" placeholder="Reason for removal (required)" minlength="5" maxlength="1000" required>
          <button type="submit" class="danger">Remove</button></form></div>`).join('') : '<p class="muted">No live mini-apps.</p>'}`);
  }

  async function viewReviewVersion(appId, versionId) {
    if (!state.me) return signInNeeded();
    if (!hasRole('reviewer')) return forbidden();
    const v = await api('GET', `/v1/review/mini-apps/${encodeURIComponent(appId)}/versions/${encodeURIComponent(versionId)}`);
    setView(`
      <p><a href="#/review">← Review</a></p>
      <h1>${esc(v.name)} · version ${esc(v.versionNumber)}</h1>
      <div class="card">
        <p>${esc(v.shortDescription || '')}</p>
        <p class="muted">Linked listing: ${esc(v.linkedRecordName)} · Contact ${esc(v.operatorContact)} · Support ${esc(v.supportRoute)}</p>
        <p class="muted">Serves: ${esc(v.serviceAreas.map((a) => a.cityCode).join(', '))}</p>
        <h3>Retention statement</h3><p>${esc(v.dataRetentionStatement)}</p>
        <h3>Requested permissions</h3>
        <form data-action="decideVersion" data-id="${esc(appId)}" data-version="${esc(versionId)}">
          ${v.permissions.map((p) => `<label class="check"><input type="checkbox" name="approve" value="${esc(p.code)}" checked> ${esc(p.code)}: <span class="muted">${esc(p.purpose)}</span></label>`).join('')}
          <label for="reviewNote">Note to the operator (required to reject or request changes)</label>
          <textarea id="reviewNote" name="reviewNote" maxlength="1000"></textarea>
          <div class="row mt-s">
            <button type="submit" name="decision" value="approve">Approve</button>
            <button type="submit" class="secondary" name="decision" value="changes_requested">Request changes</button>
            <button type="submit" class="danger" name="decision" value="reject">Reject</button>
          </div>
        </form>
      </div>`);
  }

  // ---------- admin ----------
  async function viewAdmin() {
    if (!state.me) return viewSignIn('admin');
    if (!hasRole('admin')) return forbidden();
    const orgs = (await api('GET', '/v1/admin/organizations')).organizations;
    const all = (await api('GET', '/v1/admin/organization-applications?status=all')).applications;
    const pending = all.filter((a) => a.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const decided = all.filter((a) => a.status !== 'pending').slice(0, 10);
    const places = orgs.reduce((n, o) => n + o.recordCount, 0);
    const field = (label, value) => (value ? `<div><span>${esc(label)}</span>${esc(value)}</div>` : '');
    const appCard = (a) => `
      <div class="card app-card">
        <div class="row"><span class="tile-ico c-indigo">${icon('briefcase')}</span>
          <div class="place-body"><div class="place-title">${esc(a.displayName)} ${badge('Pending', 'warn')}</div>
          <div class="place-meta">${esc(a.organizationType.replace(/_/g, ' '))}${a.city ? ' · ' + esc(a.city.name) : ''} · submitted ${esc(when(a.createdAt))}</div></div></div>
        <div class="meta">
          ${field('Applicant', `${a.applicant.displayName} (${a.applicantRole})`)}
          ${field('Applicant contact', a.applicant.email || a.applicant.phone)}
          ${field('Legal name', a.legalName)}
          ${field('Public phone', a.publicPhone)}
          ${field('Public email', a.publicEmail)}
          ${field('Website', a.websiteUrl)}
        </div>
        ${a.description ? `<p class="small">${esc(a.description)}</p>` : ''}
        <blockquote><strong>Proof:</strong> ${esc(a.evidenceNote)}</blockquote>
        <form class="decide" data-action="decideApplication" data-id="${esc(a.applicationId)}">
          <input name="reviewNote" maxlength="1000" placeholder="Note to the applicant (required to reject)">
          <button type="submit" name="decision" value="approve">${icon('check')} Approve</button>
          <button type="submit" class="danger" name="decision" value="reject">${icon('x')} Reject</button>
        </form>
      </div>`;
    setView(`
      <section class="admin-hero">
        <p class="eyebrow">Staff console</p>
        <h1>Administration</h1>
        <p>Every organization must be approved here before it becomes active.</p>
        <div class="stats">
          <div class="stat${pending.length ? ' hot' : ''}"><strong>${esc(pending.length)}</strong><span>Waiting for approval</span></div>
          <div class="stat"><strong>${esc(orgs.length)}</strong><span>Organizations</span></div>
          <div class="stat"><strong>${esc(places)}</strong><span>Places</span></div>
        </div>
      </section>
      <h2>Organization approvals (${esc(pending.length)})</h2>
      ${pending.length ? pending.map(appCard).join('') : `<div class="empty">${icon('check')}<p>All caught up. No organizations are waiting for approval.</p></div>`}
      ${decided.length ? `<h2>Recent decisions</h2><div class="table-wrap"><table><tr><th>Organization</th><th>Applicant</th><th>Decision</th><th>When</th></tr>
        ${decided.map((a) => `<tr><td>${esc(a.displayName)}</td><td>${esc(a.applicant.displayName)}</td><td>${badge(a.status, a.status === 'approved' ? 'ok' : 'bad')}${a.reviewNote ? `<div class="muted small">${esc(a.reviewNote)}</div>` : ''}</td><td>${esc(when(a.reviewedAt))}</td></tr>`).join('')}
      </table></div>` : ''}
      <h2>Organizations</h2>
      <div class="table-wrap"><table><tr><th>Name</th><th>Type</th><th>Status</th><th>Places</th></tr>${orgs.map((o) => `<tr><td>${esc(o.name)}</td><td>${esc(o.type.replace(/_/g, ' '))}</td><td>${badge(o.status, o.status === 'active' ? 'ok' : 'bad')}</td><td>${esc(o.recordCount)}</td></tr>`).join('')}</table></div>
      <div class="two-col mt">
      <div><h2>Add an organization directly</h2>
      <form class="card" data-action="createOrg">
        <p class="muted small">For organizations you have already checked yourself. Created as active.</p>
        <label for="orgName">Name</label><input id="orgName" name="displayName" required maxlength="240">
        <label for="orgLegal">Legal name (optional)</label><input id="orgLegal" name="legalName" maxlength="240">
        <label for="orgType">Type</label><select id="orgType" name="organizationType">${orgTypeOptions()}</select>
        <div class="row mt-s"><button type="submit">Create organization</button></div>
      </form></div>
      <div><h2>Add a place to an organization</h2>
      <form class="card" data-action="createRecord">
        <label for="recOrg">Organization</label><select id="recOrg" name="organizationId">${options(orgs, 'id', (o) => o.name)}</select>
        <label for="recName">Place name</label><input id="recName" name="recordName" required maxlength="240">
        <label for="recCat">Category</label><select id="recCat" name="categoryCode">${categoryOptions()}</select>
        <label for="recCity">City</label><select id="recCity" name="cityCode">${cityOptions(defaultCityCode())}</select>
        <label for="recSub">Subcity (optional)</label><select id="recSub" name="subcityCode"><option value="">—</option>${options(state.reference.subcities, 'code', (s) => s.name)}</select>
        <label for="recDetails">Details (optional JSON: phone, location, hours, services)</label>
        <textarea id="recDetails" name="details" placeholder='{"publicPhone":"+251 11 000 0000"}'></textarea>
        <div class="row mt-s"><button type="submit">Create place</button></div>
        <p class="muted">The place stays hidden until a verifier publishes it.</p>
      </form></div>
      </div>
      <div class="notice"><strong>Roles</strong> (verifier, reviewer, admin) are granted by an operator on the server with <code>node src/cli/grant-role.js &lt;email&gt; &lt;role&gt;</code>. They cannot be granted from the web.</div>`);
  }

  // ---------- actions (form submissions) ----------
  const ACTIONS = {
    async requestCode(form) {
      const contact = formValues(form).contact.trim();
      const body = contact.includes('@') ? { email: contact } : { phone: contact };
      const mode = form.dataset.mode || 'citizen';
      const res = await api('POST', '/v1/auth/code', body);
      state.pendingContact = { contact, devCode: res.devCode, mode };
      toast(t('toast.code_sent'));
      await viewSignIn(mode);
    },
    async verifyCode(form) {
      const pending = state.pendingContact;
      const mode = form.dataset.mode || 'citizen';
      const body = pending.contact.includes('@') ? { email: pending.contact } : { phone: pending.contact };
      const data = await api('POST', '/v1/auth/session', { ...body, code: formValues(form).code });
      state.pendingContact = null;
      if (mode === 'admin') {
        const roles = (data.user && data.user.roles) || [];
        if (!roles.some((r) => ['admin', 'verifier', 'reviewer'].includes(r))) {
          await fetch('/v1/me/sign-out', { method: 'POST', headers: { authorization: `Bearer ${data.token}` } }).catch(() => {});
          await viewSignIn('admin');
          throw new Error('This account has no staff role. Use the citizen or organization sign in instead.');
        }
      }
      state.token = data.token; localStorage.setItem(TOKEN_KEY, data.token);
      if (data.user && data.user.locale && data.user.locale !== state.lang) {
        state.lang = data.user.locale; localStorage.setItem(LANG_KEY, data.user.locale);
      }
      const roles = (data.user && data.user.roles) || [];
      location.hash = mode === 'org' ? '#/org'
        : mode === 'admin' ? (roles.includes('admin') ? '#/admin' : roles.includes('verifier') ? '#/verify' : '#/review')
          : '#/home';
    },
    async orgSignup(form) {
      const v = formValues(form);
      if (!state.me) {
        if (!v.email && !v.phone) throw new Error('Enter an email or a phone number for your account.');
        const city = state.reference.cities.find((c) => c.code === v.orgCityCode) || state.reference.cities[0];
        const data = await api('POST', '/v1/auth/signup', clean({
          displayName: v.displayName, email: v.email, phone: v.phone, preferredLocale: state.lang,
          registration: { regionCode: city.regionCode, cityCode: city.code }, consents: [],
        }));
        state.token = data.token; localStorage.setItem(TOKEN_KEY, data.token);
      }
      await api('POST', '/v1/org/applications', clean({
        displayName: v.orgDisplayName, organizationType: v.organizationType, cityCode: v.orgCityCode, legalName: v.legalName,
        publicPhone: v.publicPhone, publicEmail: v.publicEmail, websiteUrl: v.websiteUrl, description: v.description,
        applicantRole: v.applicantRole, evidenceNote: v.evidenceNote,
      }));
      toast('Submitted. An administrator will review your organization.');
      if (location.hash === '#/org') await render(); else location.hash = '#/org';
    },
    async homeSearch(form) {
      const v = clean(formValues(form));
      location.hash = `#/discover?city=${encodeURIComponent(v.city || '')}${v.q ? '&q=' + encodeURIComponent(v.q) : ''}`;
    },
    async decideApplication(form, submitter) {
      const decision = submitter ? submitter.value : 'approve';
      const note = form.elements.reviewNote.value.trim() || undefined;
      if (decision === 'reject' && !note) throw new Error('Write a short note to the applicant before rejecting.');
      await api('POST', `/v1/admin/organization-applications/${encodeURIComponent(form.dataset.id)}`, { decision, reviewNote: note });
      toast(decision === 'approve' ? 'Organization approved. The applicant can now manage it.' : 'Application rejected.');
      await render();
    },
    async signup(form) {
      const v = formValues(form);
      const body = clean({
        displayName: v.displayName, email: v.email, phone: v.phone, preferredLocale: v.preferredLocale,
        registration: { regionCode: v.regionCode, cityCode: v.cityCode },
        consents: v.consentDirectory ? [{ purpose: 'directory_personalization', policyVersion: '2026-11-01', decision: 'granted' }] : [],
      });
      const data = await api('POST', '/v1/auth/signup', body);
      state.token = data.token; localStorage.setItem(TOKEN_KEY, data.token);
      location.hash = '#/home';
    },
    async search(form) { await runSearch(form); },
    async appCity(form) { location.hash = `#/apps?city=${encodeURIComponent(formValues(form).city)}`; },
    async addNote(form) {
      await api('POST', '/v1/me/notes', { recordId: form.dataset.id, noteText: formValues(form).noteText });
      toast('Note saved.'); await viewRecord(form.dataset.id);
    },
    async report(form) {
      await api('POST', `/v1/directory/records/${encodeURIComponent(form.dataset.id)}/reports`, formValues(form));
      toast('Thank you. A verifier will review your report.'); form.reset();
    },
    async claim(form) {
      await api('POST', '/v1/directory/claims', { recordId: form.dataset.id, evidenceNote: formValues(form).evidenceNote });
      toast('Request sent. A verifier will contact you.'); form.reset();
    },
    async update(form) {
      const v = formValues(form);
      const body = clean({ publicPhone: v.publicPhone, websiteUrl: v.websiteUrl, landmark: v.landmark,
        openingHours: parseJsonField(v.openingHours, 'Opening hours'), services: parseJsonField(v.services, 'Services') });
      const res = await api('POST', `/v1/directory/records/${encodeURIComponent(form.dataset.id)}/updates`,
        { baseVersion: Number(v.baseVersion), changes: body });
      toast(res.status === 'auto_accepted' ? 'Saved.' : 'Sent for verification.');
      await viewRecord(form.dataset.id);
    },
    async verifyRecord(form) {
      const v = formValues(form);
      await api('POST', `/v1/verify/records/${encodeURIComponent(form.dataset.id)}`,
        { outcome: v.outcome, sourceType: v.sourceType, evidenceSummary: v.evidenceSummary, locationVerified: !!form.elements.locationVerified.checked });
      toast('Verification saved.'); await viewRecord(form.dataset.id);
    },
    async estimate(form) {
      const v = formValues(form);
      const res = await api('POST', '/v1/offline/packages', { packageType: v.packageType, packageName: v.packageName,
        selection: packageSelection(v) });
      toast(`Downloaded (${mb(res.actualSizeBytes)}).`);
      await viewOffline();
    },
    async submitApp(form) {
      const v = formValues(form);
      const manifest = buildManifest(form);
      const res = await api('POST', '/v1/operator/mini-apps', { displayName: v.displayName, shortDescription: v.shortDescription,
        linkedRecordId: v.linkedRecordId, operatorContact: v.operatorContact, supportRoute: v.supportRoute, manifest,
        dataRetentionStatement: v.dataRetentionStatement });
      toast('Submitted for review.'); location.hash = `#/operator/app/${encodeURIComponent(res.miniAppId)}`;
    },
    async submitVersion(form) {
      const v = formValues(form);
      await api('POST', `/v1/operator/mini-apps/${encodeURIComponent(form.dataset.id)}/versions`,
        { manifest: buildManifest(form), dataRetentionStatement: v.dataRetentionStatement });
      toast('New version submitted.'); await viewOperatorApp(form.dataset.id);
    },
    async decideUpdate(form) {
      const v = formValues(form);
      await api('POST', `/v1/verify/updates/${encodeURIComponent(form.dataset.id)}`, { decision: v.decision, reviewNote: v.reviewNote || undefined });
      toast('Decision recorded.'); await viewVerify();
    },
    async decideReport(form) {
      const v = formValues(form);
      await api('POST', `/v1/verify/reports/${encodeURIComponent(form.dataset.id)}`, { decision: v.decision, reviewNote: v.reviewNote || undefined });
      toast('Decision recorded.'); await viewVerify();
    },
    async decideClaim(form) {
      const v = formValues(form);
      await api('POST', `/v1/verify/claims/${encodeURIComponent(form.dataset.id)}`, { decision: v.decision, reviewNote: v.reviewNote || undefined });
      toast('Decision recorded.'); await viewVerify();
    },
    async decideVersion(form, submitter) {
      const decision = submitter ? submitter.value : 'approve';
      const approved = Array.from(form.querySelectorAll('input[name="approve"]:checked')).map((i) => i.value);
      const note = form.elements.reviewNote.value.trim() || undefined;
      const body = decision === 'approve' ? { decision, approvedPermissions: approved, reviewNote: note } : { decision, reviewNote: note };
      await api('POST', `/v1/review/mini-apps/${encodeURIComponent(form.dataset.id)}/versions/${encodeURIComponent(form.dataset.version)}`, body);
      toast('Decision recorded.'); location.hash = '#/review';
    },
    async suspendApp(form) {
      await api('POST', `/v1/review/mini-apps/${encodeURIComponent(form.dataset.id)}/suspend`, { reason: formValues(form).reason });
      toast('Suspended. Access is turned off now.'); await viewReview();
    },
    async removeApp(form) {
      await api('POST', `/v1/review/mini-apps/${encodeURIComponent(form.dataset.id)}/remove`, { reason: formValues(form).reason });
      toast('Removed. Grants are revoked.'); await viewReview();
    },
    async createOrg(form) {
      const v = formValues(form);
      await api('POST', '/v1/admin/organizations', clean({ displayName: v.displayName, legalName: v.legalName, organizationType: v.organizationType }));
      toast('Organization created.'); await viewAdmin();
    },
    async createRecord(form) {
      const v = formValues(form);
      const body = clean({ recordName: v.recordName, categoryCode: v.categoryCode, cityCode: v.cityCode, subcityCode: v.subcityCode,
        details: parseJsonField(v.details, 'Details') });
      await api('POST', `/v1/admin/organizations/${encodeURIComponent(v.organizationId)}/records`, body);
      toast('Place created as a draft.'); await viewAdmin();
    },
  };

  // ---------- clicks ----------
  const CLICKS = {
    async signout() {
      try { await api('POST', '/v1/me/sign-out'); } catch (_) { /* local sign-out still applies */ }
      state.token = null; localStorage.removeItem(TOKEN_KEY); location.hash = '#/home';
    },
    async useLocation() { useLocation(); },
    async favorite(el) { await api('PUT', `/v1/me/favorites/${encodeURIComponent(el.dataset.id)}`); toast('Saved for offline.'); await viewRecord(el.dataset.id); },
    async unfavorite(el) { await api('DELETE', `/v1/me/favorites/${encodeURIComponent(el.dataset.id)}`); toast('Removed.'); await viewRecord(el.dataset.id); },
    async showUpdate(el) { await showUpdate(el.dataset.id); },
    async estimatePackage() {
      const form = document.querySelector('form[data-action="estimate"]');
      const v = formValues(form);
      const e = await api('POST', '/v1/offline/estimate', { packageType: v.packageType, selection: packageSelection(v) });
      $('#estimate').innerHTML = `<div class="notice">About ${esc(mb(e.estimatedSizeBytes))} for ${esc(e.itemCount)} item(s).
        ${e.wouldExceedCap ? '<strong>This would go over your storage limit.</strong>' : ''}
        ${e.caveats.map((c) => `<div>${esc(c)}</div>`).join('')}</div>`;
    },
    async packageDetail(el) {
      const d = await api('GET', `/v1/offline/packages/${encodeURIComponent(el.dataset.id)}`);
      $(`#pkg-${cssId(el.dataset.id)}`).innerHTML = `<pre>checksum (sha256): ${esc(d.checksumSha256)}\n${esc(JSON.stringify(d.manifest, null, 2))}</pre>`;
    },
    async deletePackage(el) {
      if (!confirm('Remove this download from your device?')) return;
      await api('DELETE', `/v1/offline/packages/${encodeURIComponent(el.dataset.id)}`); toast('Removed.'); await viewOffline();
    },
    async grantConsent(el) {
      await api('PUT', '/v1/me/consents', { purpose: el.dataset.id, policyVersion: '2026-11-01', decision: 'granted' }); await viewAccount();
    },
    async revokeConsent(el) {
      await api('PUT', '/v1/me/consents', { purpose: el.dataset.id, policyVersion: '2026-11-01', decision: 'revoked' }); await viewAccount();
    },
    async exportData() {
      const r = await api('POST', '/v1/me/export'); toast(`Request received (${r.requestId}).`);
    },
    async deleteAccount() {
      if (!confirm('Delete your account? You will be signed out.')) return;
      await api('DELETE', '/v1/me'); state.token = null; localStorage.removeItem(TOKEN_KEY); location.hash = '#/home';
      toast('Your account is being deleted.');
    },
    async tryBridge(el) {
      const out = $(`#bridge-${cssId(el.dataset.app)}`);
      const res = await api('POST', `/v1/mini-apps/${encodeURIComponent(el.dataset.app)}/bridge/${encodeURIComponent(el.dataset.method)}`, {});
      out.hidden = false; out.textContent = JSON.stringify(res, null, 2);
    },
  };

  // ---------- change events ----------
  const CHANGES = {
    signupRegion() { onSignupRegionChange(); },
    async lang(el) {
      state.lang = el.value;
      localStorage.setItem(LANG_KEY, el.value);
      if (state.me) await api('PUT', '/v1/me/preferences', { locale: el.value });
      if (document.documentElement) document.documentElement.lang = el.value;
      await render();
    },
    async grant(el) {
      const action = el.checked ? 'grant' : 'revoke';
      try {
        await api('PUT', `/v1/me/mini-app-grants/${encodeURIComponent(el.dataset.app)}`, { permissionCode: el.dataset.perm, action });
        toast(el.checked ? 'Permission granted.' : 'Permission revoked.');
      } catch (e) { el.checked = !el.checked; throw e; }
      await render(); // refresh the "try" buttons
    },
  };

  // ---------- wiring ----------
  function cssId(v) { return String(v).replace(/[^a-zA-Z0-9_-]/g, '_'); }

  document.addEventListener('submit', (e) => {
    const form = e.target;
    const act = form.dataset && form.dataset.action;
    if (!act) return;
    e.preventDefault();
    run(() => ACTIONS[act](form, e.submitter));
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-click]');
    if (!el) return;
    if (el.tagName === 'A') return;
    e.preventDefault();
    run(() => CLICKS[el.dataset.click](el));
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.change && CHANGES[el.dataset.change]) {
      run(() => CHANGES[el.dataset.change](el));
    }
    if (el.id === 'regionCode' || el.id === 'cityCode' || el.id === 'subcityCode') {
      if (el.id === 'regionCode') onSignupRegionChange();
      if (el.id === 'cityCode') onSignupCityChange();
      if (el.id === 'subcityCode') onSignupSubcityChange();
    }
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-directions]');
    if (!a) return;
    e.preventDefault();
    run(async () => {
      const d = await api('GET', `/v1/directory/records/${encodeURIComponent(a.dataset.directions)}/directions`);
      location.href = d.links.geo;
    });
  });
  window.addEventListener('hashchange', () => { run(render); });

  async function start() {
    state.reference = await api('GET', '/v1/reference');
    if (!location.hash) location.hash = '#/home';
    await render();
  }
  start().catch((e) => { setView(`<div class="notice bad"><p>Could not load the app: ${esc(e.message)}</p></div>`); });
})();
