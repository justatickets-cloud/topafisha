/* ==========================================================================
   ТОП Афиша | TopAfisha  -  build.js
   Русскоязычный сайт мероприятий в Израиле (Cloudflare Pages)
   Читает shows.json (русский фид Bravo) и генерирует статический сайт в dist/
   Запуск:  node build.js
   ========================================================================== */

'use strict';

const fs = require('fs');
const path = require('path');

/* ----------------------------- Настройки бренда ------------------------------ */
const BRAND = {
  nameHe: 'ТОП Афиша',                 // основное отображаемое имя (кириллица)
  nameEn: 'TopAfisha',
  domain: 'https://topafisha.co.il',   // основной домен
  affiliateBase: 'https://top.kassa.co.il', // база покупки (партнёр Bravo)
  tagline: 'Куда пойти в Израиле',
  role: 'ТОП Афиша помогает выбрать, куда пойти, а билеты покупают в официальной кассе.',
  identity: 'Гид по культурной жизни Израиля на русском языке: концерты, спектакли, стендап и другие события по датам и городам, а также журнал.', // משפט הזהות: אותו נוסח בדף הבית, באודות, בפוטר, בסכמה וב-llms.txt
  altSite: 'https://idir.co.il',       // сайт на иврите (переключатель языка)
  email: 'contact@topafisha.co.il',
  outDir: path.join(__dirname, 'dist'),
  dataFile: path.join(__dirname, 'shows.json'),
  limit: 0, // 0 = все мероприятия ; положительное число = лимит
  adsenseClient: 'ca-pub-0718695615942520',
  adsTxt: 'google.com, pub-0718695615942520, DIRECT, f08c47fec0942fa0',
  gtm: 'GTM-WVNV9LVK',
};

/* ------------------------------ Текстовые помощники ------------------------------- */
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const DAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

// escaping полный — для значений атрибутов (включая кавычки)
function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// escaping для видимого текста: оставляет кавычки как есть (чистый вывод)
function escText(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// оставляет базовые теги описания, убирает скрипты и опасные атрибуты
function safeHtml(html) {
  return String(html || '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '');
}

function stripTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// meta description למופע: קודם התוכן הייחודי, אחרת התיאור מהפיד בלי משפטי נהלים (פתיחת דלתות, איחורים, גילאים)
// שחוזרים בהרבה מופעים ונראים לגוגל כתוכן כפול
const BOILER_RE = /(не допускают|опоздав|открытие клуба|прибыть|коляск|^внимание!?$|вход с \d+ лет|פתיחת הדלתות|הדלתות (?:והמסעדה )?(?:ייפתחו|יפתחו|נפתחות)|מומלץ להגיע|על מנת (?:לא|שלא) ל|המאחרים|לא תתאפשר|^חשוב לדעת|^שימו לב|יש להגיע)/i;
let BOILER = new Set();
const unent = t => String(t || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const descSentences = t => unent(stripTags(t)).split(/(?<=[^\s.]{2}[.!?])\s+/).map(x => x.trim()).filter(Boolean);
function computeBoilerplate(shows) {
  const cnt = {};
  for (const s of shows) for (const x of new Set(descSentences(s.description))) cnt[x] = (cnt[x] || 0) + 1;
  BOILER = new Set(Object.keys(cnt).filter(x => cnt[x] >= 3));
}
// בלי מקפים בכותרות (חוק ברזל 2): מקף בין מילים הופך לפסיק. ה-slug לא משתנה
const dashToComma = t => String(t || '').replace(/\s+[—–-]+\s+/g, ', ').replace(/[—–]/g, ' ').replace(/\s{2,}/g, ' ').trim();
function clipDesc(t, n = 155) {
  t = String(t || '').replace(/\s+[—–-]+\s+/g, ', ').replace(/[—–]/g, ' ').trim(); // בלי מקפים (חוק ברזל 2)
  if (t.length <= n) return t;
  const c = t.slice(0, n - 1);
  return c.slice(0, Math.max(c.lastIndexOf(' '), 60)).replace(/[,;:\s]+$/, '') + '…';
}
function showMetaDesc(show, fallback) {
  const e = ENRICHMENTS[String(show.id)];
  if (e && e.paragraph) return clipDesc(unent(stripTags(e.paragraph)));
  const body = descSentences(show.description).filter(x => !BOILER.has(x) && !BOILER_RE.test(x)).join(' ');
  return clipDesc(body.length >= 60 ? body : [unent(stripTags(fallback)), body].filter(Boolean).join(' '));
}

function formatDate(iso) {
  // "2026-12-26" -> "суббота, 26 декабря 2026"
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return esc(iso);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${DAYS[d.getDay()]}, ${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

function formatTime(t) {
  const m = /^(\d{2}):(\d{2})/.exec(String(t || ''));
  return m ? `${m[1]}:${m[2]}` : esc(t);
}

// Цена: одна цена => "X ₪" ; диапазон => "от X ₪"
function priceLabel(min, max) {
  const a = Number(min), b = Number(max);
  if (!a && !b) return 'Цена уточняется';
  if (!b || a === b) return `${a} ₪`;
  return `от ${a} ₪`;
}

function affiliateUrl(link) {
  const l = String(link || '');
  return BRAND.affiliateBase + (l.startsWith('/') ? l : '/' + l);
}

// Доступность: сеанс распродан, если нет билетов (tickets===0) или нет ссылки покупки
function seanceSoldOut(s) { return Number(s.tickets) === 0 || !s.link; }
// Мероприятие полностью распродано, если все сеансы распроданы
function showSoldOut(show) {
  const ses = show.Seances || [];
  return ses.length > 0 && ses.every(seanceSoldOut);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

/* ---- Помощники дат на сервере (часовой пояс Израиля, устойчиво к DST) ---- */
function pad2(n) { return String(n).padStart(2, '0'); }
function ymdStr(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function addDays(base, n) { const x = new Date(base); x.setDate(x.getDate() + n); return x; }

function israelToday() {
  const s = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
// Текущий год по израильскому времени: заголовки меняются сами 1.1 (сайт пересобирается каждый день)
const CUR_YEAR = israelToday().getFullYear();

/* ---- Иерархические URL: категория + слаг мероприятия ---- */
const CATEGORY_SLUGS = {
  'Концерты в Израиле': 'concerts',
  'Джаз концерты': 'jazz',
  'Концерты классической музыки': 'classical',
  'Спектакли': 'plays',
  'Балет и танец': 'ballet-dance',
  'Спектакли для детей': 'kids-plays',
  'Стенд ап': 'standup',
  'Опера': 'opera',
  'Цирк': 'circus',
  'Лекции и Мастер-классы': 'lectures',
  'Кино': 'cinema',
  'Выставки': 'exhibitions',
  'Мюзиклы': 'musicals',
  'Музыка для детей': 'kids-music',
  'Парки и аттракции': 'attractions',
  'Час рассказа': 'story-time',
};
function categorySlug(section) { return CATEGORY_SLUGS[section] || 'events'; }

// Слаг из названия: оставляет буквы/цифры, пробелы и дефисы -> один дефис
function slugify(str) {
  return String(str || '')
    .replace(/&nbsp;|&#160;|&#x0*a0;| /gi, ' ') // неразрывные пробелы / скрытые entities → обычный пробел
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Ограничение длины сегмента пути по БАЙТАМ (Linux/ext4 лимит имени папки — 255 байт;
// кириллица в UTF-8 = 2 байта на символ). Обрезаем по границе символа, без разрыва.
function capSlugBytes(str, maxBytes) {
  if (Buffer.byteLength(str, 'utf8') <= maxBytes) return str;
  let out = '', bytes = 0;
  for (const ch of str) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (bytes + b > maxBytes) break;
    out += ch; bytes += b;
  }
  return out.replace(/-+$/, '');
}

// Назначает каждому мероприятию путь (_dir) и URL (_url)
function assignShowUrls(shows) {
  const used = new Set();
  const SUFFIX = 'билеты-и-расписание';
  for (const s of shows) {
    const cat = categorySlug(s.section);
    // ограничиваем имя до 150 байт, чтобы весь сегмент (имя + суффикс + id) не превысил лимит ФС
    const nameSlug = capSlugBytes(slugify(s.name) || String(s.id), 150);
    let rel = `${cat}/${nameSlug}-${SUFFIX}`;
    if (used.has(rel)) rel = `${cat}/${nameSlug}-${s.id}-${SUFFIX}`;
    used.add(rel);
    s._dir = rel;
    s._url = `/${rel}/`;
  }
}

/* --------------------------- Загрузка данных ----------------------------- */
// Декодирование HTML-сущностей из фида (&nbsp; &mdash; и т.д.) для названий
function decodeEntities(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&hellip;/g, '…')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeShows(shows) {
  const clean = v => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);
  shows.forEach(show => {
    show.name = decodeEntities(show.name);
    show.announce = decodeEntities(show.announce);
    (show.Seances || []).forEach(se => {
      se.city = clean(se.city);
      se.hall = decodeEntities(se.hall);
    });
  });
  return shows;
}

function loadShows() {
  const raw = JSON.parse(fs.readFileSync(BRAND.dataFile, 'utf8'));
  const all = Array.isArray(raw) ? raw : (raw.Shows || raw.shows || raw.data || []);
  const selected = BRAND.limit > 0 ? all.slice(0, BRAND.limit) : all;
  return normalizeShows(selected);
}

/* ------------------------------ Шаблон страницы ------------------------------ */
// גרסת נכס לפי תוכן: הדפדפן שומר את /assets ל-4 שעות, והפרמטר משתנה בכל שינוי תוכן
const ASSET_VERSIONS = {};
function assetUrl(name) {
  if (!ASSET_VERSIONS[name]) {
    const src = { 'styles.css': STYLES, 'app.js': APP_JS, 'accessibility.js': A11Y_JS, 'live.js': LIVE_JS }[name];
    ASSET_VERSIONS[name] = require('crypto').createHash('md5').update(src).digest('hex').slice(0, 8);
  }
  return `/assets/${name}?v=${ASSET_VERSIONS[name]}`;
}

/* ------------------- Ссылки между языками (hreflang) ------------------- */
// Карта id мероприятия → путь на сайте на иврите. Загружается при сборке из <altSite>/ids.json,
// резервная копия хранится в content/alt-urls.json на случай отсутствия сети.
const ALT_CACHE = path.join(__dirname, 'content', 'alt-urls.json');
let ALT_BY_ID = {};
let ALT_PAGES = []; // [נתיב, [מזהי מופעים]] של עמודי רשימה באתר השני
const MY_PAGES = [];
let ALT_HALLS = {}; // id сеанса → путь страницы зала на другом сайте
const MY_HALLS = {}; // אותו דבר לעמודים שלנו, נכתב ל-ids.json
function loadAltUrls() {
  try {
    const out = require('child_process').execFileSync(process.execPath, ['-e',
      `fetch(${JSON.stringify(BRAND.altSite + '/ids.json')},{signal:AbortSignal.timeout(15000)}).then(r=>{if(!r.ok)throw new Error(r.status);return r.text()}).then(t=>process.stdout.write(t)).catch(()=>process.exit(1))`],
      { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] });
    const j = JSON.parse(out);
    if (j && typeof j === 'object' && Object.keys(j).length > 50) {
      // Другой сайт ещё не опубликовал список страниц: берём его из резервной копии
      if (!Array.isArray(j._pages)) { try { const c = JSON.parse(fs.readFileSync(ALT_CACHE, 'utf8')); j._pages = c._pages; j._halls = c._halls; } catch (e) {} }
      ALT_BY_ID = j;
      ALT_PAGES = Array.isArray(j._pages) ? j._pages : [];
      ALT_HALLS = j._halls || {};
      fs.writeFileSync(ALT_CACHE, JSON.stringify(j, null, 0) + '\n', 'utf8');
      return 'live';
    }
  } catch (e) {}
  try { ALT_BY_ID = JSON.parse(fs.readFileSync(ALT_CACHE, 'utf8')); ALT_PAGES = Array.isArray(ALT_BY_ID._pages) ? ALT_BY_ID._pages : []; ALT_HALLS = ALT_BY_ID._halls || {}; return 'cache'; } catch (e) { return 'none'; }
}
function altUrlOf(show) { const p = ALT_BY_ID[String(show.id)]; return p ? BRAND.altSite + p : ''; }
function writeIdsMap(shows) {
  const m = {}; for (const s of shows) if (s._url) m[s.id] = s._url;
  m._pages = MY_PAGES;
  m._halls = MY_HALLS;
  fs.writeFileSync(path.join(BRAND.outDir, 'ids.json'), JSON.stringify(m), 'utf8');
}
// Страницы без списка мероприятий с постоянной парой на другом сайте
const STATIC_ALT = { '/about': '/about', '/privacy': '/privacy', '/terms': '/terms', '/contact': '/contact', '/magazine/': '/magazine/', '/magazine/news/': '/magazine/news/' };
let ID_BY_PATH = null;
function pageShowIds(body) {
  if (!ID_BY_PATH) { ID_BY_PATH = new Map(); for (const s of ALL_LIVE_SHOWS) if (s._url) ID_BY_PATH.set(s._url, String(s.id)); }
  const ids = new Set();
  for (const m of body.matchAll(/href="([/][^"#?]+)"/g)) {
    let p = m[1]; try { p = decodeURI(p); } catch (e) {}
    const id = ID_BY_PATH.get(p); if (id) ids.add(id);
  }
  return [...ids];
}
// Страница-список сопоставляется со страницей другого сайта с наибольшим пересечением мероприятий (больше половины)
const pageKind = p => (p.match(/^[/](venues|artist|magazine)[/]/) || [0, 'list'])[1];
function matchAltPage(ids, own) {
  const mine = new Set(ids); let best = '', score = 0, bestOther = '', scoreOther = 0;
  for (const [p, other] of ALT_PAGES) {
    let common = 0; for (const id of other) if (mine.has(String(id))) common++;
    const j = common / (mine.size + other.length - common);
    if (pageKind(p) !== pageKind(own)) { if (j > scoreOther) { scoreOther = j; bestOther = p; } }
    else if (j > score) { score = j; best = p; }
  }
  if (score > 0.5) return BRAND.altSite + best;
  return scoreOther > 0.5 && pageKind(own) === 'list' ? BRAND.altSite + bestOther : '';
}
// Страница зала сопоставляется по id сеансов в этом зале, они одинаковые в обоих фидах.
function venueAlt(v) {
  const votes = {};
  for (const s of v.shows) for (const se of s.Seances || []) {
    if (se.hall !== v.hall) continue;
    MY_HALLS[se.id] = v.url;
    const p = ALT_HALLS[se.id]; if (p) votes[p] = (votes[p] || 0) + 1;
  }
  const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
  return best ? BRAND.altSite + best : '';
}
function hreflangLinks(canonical, alt) {
  if (!alt) return '';
  return `<link rel="alternate" hreflang="ru" href="${esc(canonical)}">
<link rel="alternate" hreflang="he" href="${esc(alt)}">
`;
}

function page({ title, description, canonical, head = '', body, alt = '', match = true }) {
  title = dashToComma(title);
  body = body.replace(/(<h1[^>]*>)([^<]*)(<\/h1>)/g, (m, a, b, c) => a + dashToComma(b) + c);
  const own = canonical.slice(BRAND.domain.length);
  if (!alt && match && own !== '/' && own !== '/ok') {
    if (STATIC_ALT[own]) alt = BRAND.altSite + STATIC_ALT[own];
    else {
      const ids = pageShowIds(body);
      if (ids.length) { MY_PAGES.push([own, ids]); alt = matchAltPage(ids, own); }
    }
  }
  return `<!doctype html>
<html lang="ru" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${BRAND.gtm}');</script>
<!-- Клики «Купить билеты» (buy_click) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-M38QT7FEQL"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','G-M38QT7FEQL',{send_page_view:false});
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var u;try{u=new URL(a.href)}catch(x){return}if(u.hostname!=='top.kassa.co.il'||u.pathname.indexOf('/help')===0)return;
var card=a.closest('.card,tr,li,article');var h1=document.querySelector('h1');
var name=(card&&card.getAttribute('data-name'))||(h1&&h1.textContent.trim())||document.title;
gtag('event','buy_click',{show_name:name.slice(0,100),page_type:location.pathname==='/'?'home':location.pathname.split('/')[1]||'other',link_url:a.href.slice(0,300),transport_type:'beacon'})},true);</script>
<!-- End Google Tag Manager -->
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
${hreflangLinks(canonical, alt)}<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:site_name" content="${esc(BRAND.nameHe)}">
<meta name="theme-color" content="#6d1f4b">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/assets/favicon-48.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
${/og:image/.test(head) ? '' : `<meta property="og:image" content="${BRAND.domain}/assets/og-default.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
`}<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${BRAND.adsenseClient}" crossorigin="anonymous"></script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Rubik:wght@300;400;500;600;700;800&display=swap">
<link rel="stylesheet" href="${assetUrl('styles.css')}">
<script>try{var _s=JSON.parse(localStorage.getItem('topafisha-a11y')||'{}'),_r=document.documentElement;if(_s.font)_r.style.zoom=(1+Math.max(-2,Math.min(6,_s.font))*0.1).toFixed(2);if(_s.contrast==='high')_r.classList.add('a11y-contrast-high');if(_s.contrast==='inverted')_r.classList.add('a11y-invert');if(_s.underline)_r.classList.add('a11y-underline');if(_s.readable)_r.classList.add('a11y-readable');}catch(e){}</script>
${head}
</head>
<body>
<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${BRAND.gtm}"
height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->
<a class="skip-link" href="#content">Перейти к содержимому</a>
${siteHeader(alt)}
<div id="content" tabindex="-1"></div>
${body}
<script src="${assetUrl('live.js')}"></script>
${siteFooter()}
${a11yWidget()}
<script src="${assetUrl('accessibility.js')}" defer></script>
</body>
</html>`;
}

function siteHeader(alt = '') {
  return `<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="${esc(BRAND.nameHe)}">
      <img src="/assets/logo.svg" alt="${esc(BRAND.nameHe)}" class="site-logo" width="188" height="40">
    </a>
    <nav class="top-nav">
      <a href="/" class="nav-home">Все мероприятия</a>
      <a href="/magazine/">Журнал</a>
      <a href="/артисты/">Артисты</a>
      <a href="${esc(alt || BRAND.altSite + '/')}" class="lang-switch" hreflang="he" lang="he" title="עברית">עברית</a>
    </nav>
  </div>
</header>`;
}

function siteFooter() {
  const year = new Date().getFullYear();
  return `<footer class="site-footer">
  <div class="wrap footer-grid">

    <div class="footer-col footer-about">
      <div class="foot-brand">${escText(BRAND.nameHe)} · ${escText(BRAND.nameEn)}</div>
      <p class="foot-desc">
        ${escText(BRAND.identity)} ${escText(BRAND.role)} Расписание и цены обновляются оттуда же.
      </p>
    </div>

    <div class="footer-col">
      <h3 class="footer-title">Мероприятия и культура</h3>
      <ul class="footer-links">
        <li><a href="/артисты/">Артисты и мероприятия</a></li>
        <li><a href="/#section=Концерты в Израиле">Живые концерты</a></li>
        <li><a href="/#section=Спектакли">Театральные спектакли</a></li>
        <li><a href="/#section=Стенд ап">Стендап и юмор</a></li>
        <li><a href="/#section=Спектакли для детей">Детские представления</a></li>
        <li><a href="/#section=Концерты классической музыки">Классическая музыка</a></li>
      </ul>
    </div>

    <div class="footer-col">
      <h3 class="footer-title">Билеты по городам</h3>
      <ul class="footer-links">
        <li><a href="/афиша-тель-авив/">Мероприятия в Тель-Авиве и центре</a></li>
        <li><a href="/афиша-иерусалим/">Концерты и спектакли в Иерусалиме</a></li>
        <li><a href="/афиша-хайфа/">События в Хайфе и на севере</a></li>
        <li><a href="/афиша-беэр-шева/">Мероприятия в Беэр-Шеве и на юге</a></li>
        <li><a href="/афиша-ашдод/">Афиша Ашдода</a></li>
        <li><a href="/афиша-нетания/">Афиша Нетании</a></li>
        <li><a href="/афиша-ришон-ле-цион/">Афиша Ришон ле-Циона</a></li>
        <li><a href="/афиша-кирьят-моцкин/">Кирьят-Моцкин и Крайот</a></li>
      </ul>
    </div>

    <div class="footer-col">
      <h3 class="footer-title">Ведущие залы</h3>
      <ul class="footer-links">
        <li><span>Дворец культуры Тель-Авив</span></li>
        <li><span>Театры Габима и Камери</span></li>
        <li><span>Заппа и Менора Мивтахим</span></li>
        <li><span>Центр сценических искусств</span></li>
        <li><span>Амфитеатр Кейсария</span></li>
      </ul>
    </div>

  </div>

  <div class="wrap footer-timing">
    <span class="footer-timing-label">По дате:</span>
    <a href="/афиша-сегодня">Афиша на сегодня</a>
    <a href="/афиша-на-выходные">На выходные</a>
    <a href="/афиша-на-неделю">На неделю</a>
    <a href="/афиша-на-месяц">На месяц</a>
    ${ymdStr(israelToday()) < '2027-01-01' ? '<a href="/афиша-2026">Афиша 2026</a>' : ''}
    <a href="/афиша-2027">Афиша 2027</a>
    ${hanukkahSeason() ? `<a href="${HANUKKAH_HUB}">Ханука 2026</a>` : ''}
    ${ymdStr(israelToday()) <= '2027-01-02' ? `<a href="${NEW_YEAR_HUB}">Новый год 2027</a>` : ''}
  </div>

  <div class="footer-bottom wrap">
    <div class="foot-copy">© ${year} ${escText(BRAND.nameHe)} (topafisha.co.il). Все права защищены.</div>
    <div class="footer-legal-links">
      <a href="/about">О нас</a> ·
      <a href="/privacy">Политика конфиденциальности</a> ·
      <a href="/terms">Условия использования</a> ·
      <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">Вопросы и помощь</a> ·
      <a href="/contact">Контакты</a> ·
      <a href="https://t.me/topafisha_israel" target="_blank" rel="noopener">Telegram</a>
    </div>
    <div class="foot-disclaimer">Покупка билетов | Информация, расписание и билеты регулярно обновляются.</div>
  </div>
</footer>`;
}

/* --------------------------- Виджет доступности ------------------------------- */
function a11yWidget() {
  return `<!-- Виджет доступности -->
<div id="a11y-widget" class="a11y-widget">
  <button id="a11y-trigger" class="a11y-btn" aria-label="Открыть меню доступности" aria-expanded="false">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2c1.1 0 2 .9 2 2s-.9 2-2 2-2-.9-2-2 .9-2 2-2zm9 7h-6v13h-2v-6h-2v6H9V9H3V7h18v2z"/>
    </svg>
  </button>

  <div id="a11y-modal" class="a11y-menu" role="dialog" aria-modal="false" aria-label="Меню доступности" hidden>
    <div class="a11y-header">
      <h3>Доступность</h3>
      <button id="a11y-close" class="a11y-close-btn" aria-label="Закрыть меню доступности">&times;</button>
    </div>
    <div class="a11y-tools">
      <button class="a11y-tool" data-action="font-plus">Увеличить текст (+)</button>
      <button class="a11y-tool" data-action="font-minus">Уменьшить текст (−)</button>
      <button class="a11y-tool" data-action="contrast-high" aria-pressed="false">Высокий контраст</button>
      <button class="a11y-tool" data-action="contrast-inverted" aria-pressed="false">Оттенки серого / инверсия</button>
      <button class="a11y-tool" data-action="underline-links" aria-pressed="false">Подчеркнуть ссылки</button>
      <button class="a11y-tool" data-action="readable-font" aria-pressed="false">Читаемый шрифт</button>
      <button class="a11y-tool a11y-reset" data-action="reset">Сбросить настройки</button>
    </div>
    <div class="a11y-footer">
      <small>Сайт адаптирован по стандарту IS 5568, уровень AA</small>
    </div>
  </div>
</div>`;
}

/* --------------------------- Карточка мероприятия -------------------------- */
// время начала сеанса, "YYYY-MM-DDTHH:MM" по израильскому времени. Без времени: конец дня.
function seanceStart(s) {
  const m = /^(\d{2}):(\d{2})/.exec(String(s.time || ''));
  return s.date ? `${s.date}T${m ? m[1] + ':' + m[2] : '23:59'}` : '';
}
function showCard(show) {
  const cities = [...new Set((show.Seances || []).map(s => s.city).filter(Boolean))];
  const cityText = cities.slice(0, 2).join(' · ') + (cities.length > 2 ? ' и др.' : '');
  const dates = [...new Set((show.Seances || []).map(s => s.date).filter(Boolean))];
  const halls = [...new Set((show.Seances || []).map(s => s.hall).filter(Boolean))];
  const nextDate = dates[0] || show.dateFrom;
  const sold = showSoldOut(show);
  return `<article class="card${sold ? ' is-soldout' : ''}"
    data-name="${esc(show.name)}"
    data-section="${esc(show.section)}"
    data-city="${esc(cities.join('|'))}"
    data-venue="${esc(halls.join('|'))}"
    data-date-from="${esc(show.dateFrom || dates[0] || '')}"
    data-dates="${esc(dates.join(','))}"
    data-starts="${esc((show.Seances || []).map(seanceStart).filter(Boolean).join(','))}">
    <a class="card-media" href="${esc(show._url)}" aria-label="${esc(show.name)}">
      <img loading="lazy" src="${esc(show.image)}" alt="${esc(show.name)}">
      <span class="card-badge">${escText(show.section)}</span>
    </a>
    <div class="card-body">
      <h3 class="card-title"><a href="${esc(show._url)}">${escText(show.name)}</a></h3>
      <p class="card-meta">
        <span class="ico-cal">${formatDate(nextDate)}</span>
        ${cityText ? `<span class="ico-pin">${escText(cityText)}</span>` : ''}
      </p>
      <p class="card-announce">${escText(stripTags(show.announce || show.description))}</p>
      <div class="card-foot">
        <span class="card-price">${sold ? '<span class="soldout">Билеты распроданы</span>' : priceLabel(show.priceMin, show.priceMax)}</span>
        ${sold ? `<a class="btn btn-soldout" href="${esc(show._url)}">Распродано</a>` : `<a class="btn btn-primary" href="${esc(show._url)}">Подробнее и билеты</a>`}
      </div>
    </div>
  </article>`;
}

/* --------------------- Страницы (правовые / о нас) --------------------- */
const STATIC_SLUGS = ['about', 'privacy', 'terms', 'contact'];

function staticPage(slug, title, metaDesc, h1, contentHtml) {
  const canonical = `${BRAND.domain}/${slug}`;
  const body = `
<article class="static">
  <div class="wrap static-inner">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span class="current">${escText(h1)}</span></nav>
    <h1 class="static-title">${escText(h1)}</h1>
    <div class="rte static-body">${contentHtml}</div>
  </div>
</article>`;
  const html = page({ title, description: metaDesc, canonical, body });
  fs.writeFileSync(path.join(BRAND.outDir, `${slug}.html`), html, 'utf8');
}

function buildStaticPages() {
  // ----- О нас (תרגום של עמוד האודות של idir; עובדות רק משם, בלי מקפים) -----
  staticPage('about',
    'О нас | ТОП Афиша',
    'ТОП Афиша, русскоязычный гид по концертам, спектаклям и культурным событиям Израиля: кто мы, что есть на сайте и как проходит покупка билетов через кассу Bravo.',
    'О ТОП Афише',
    `<p class="static-lead">Добро пожаловать в <strong>ТОП Афишу</strong>. ${escText(BRAND.identity)}</p>
<p>Наша команда работает в сфере культурных мероприятий и билетов больше десяти лет (с 2012 года) и внимательно следит за сценой в Израиле и за рубежом. Этот опыт мы собрали в одной простой и понятной платформе, чтобы навести порядок в афише и помочь вам выбрать, куда пойти.</p>

<h2>Что мы делаем и зачем создан сайт</h2>
<p>Тот, кто ищет билет на концерт или спектакль, часто сталкивается с неполной информацией, разрозненными расписаниями и описаниями только на иврите. ТОП Афиша создана, чтобы это исправить:</p>
<ul>
<li><strong>Афиша всей страны на русском языке:</strong> сотни концертов, спектаклей, стендапа, балета и детских мероприятий в залах по всему Израилю.</li>
<li><strong>Удобный поиск:</strong> по городу, залу, дате и жанру.</li>
<li><strong>Подробные описания и путеводители:</strong> фактические материалы о мероприятиях, ответы на частые вопросы и <a href="/magazine/">статьи журнала</a> о том, куда пойти.</li>
<li><strong>Точные данные:</strong> даты, время и цены обновляются напрямую из официальной системы продажи билетов.</li>
</ul>

<h2>Как проходит покупка</h2>
<p>ТОП Афиша работает как независимый информационный портал. Чтобы покупка была безопасной, а билеты действительными, заказ оформляется напрямую в официальной кассе:</p>
<ul>
<li>По кнопке покупки на сайте вы переходите на защищённую страницу заказа <strong>Bravo</strong>, израильской билетной системы, с которой мы работаем с 2013 года.</li>
<li>Выбор мест в зале, оплата и выпуск билетов происходят прямо в защищённой системе кассы.</li>
<li><strong>Прозрачность:</strong> мы получаем партнёрское вознаграждение за заказы, сделанные через сайт. Никакой дополнительной наценки к цене билета с нашей стороны нет.</li>
</ul>

<h2>Поддержка и обращения</h2>
<ul>
<li><strong>Вопросы по уже сделанному заказу</strong> (смена даты, отмена, билет не пришёл на почту, вопросы о местах): обращайтесь напрямую в <a href="https://top.kassa.co.il/help" target="_blank" rel="noopener">службу поддержки кассы</a>, которая ведёт продажу билетов.</li>
<li><strong>Предложения, исправления, общие вопросы и сотрудничество:</strong> пишите нам на <a href="mailto:${BRAND.email}"><strong>${BRAND.email}</strong></a>.</li>
</ul>`);

  // ----- Политика конфиденциальности -----
  staticPage('privacy',
    'Политика конфиденциальности | ТОП Афиша',
    'Политика конфиденциальности ТОП Афиша: сбор данных, использование файлов cookie и реклама Google AdSense.',
    'Политика конфиденциальности',
    `<p class="static-updated">Последнее обновление: август 2026</p>

<h2>Общие положения</h2>
<p>Мы в ТОП Афиша уважаем вашу конфиденциальность. Эта политика объясняет, какая информация собирается при использовании сайта topafisha.co.il, как она используется и как на сайте показывается реклама.</p>

<h2>Какие данные собираются</h2>
<p>Сайт является информационным порталом и не требует регистрации. Мы не собираем персональные данные по своей инициативе. Во время посещения собирается анонимная техническая информация — тип браузера, устройство, IP-адрес и просмотренные страницы — для работы сайта, безопасности и улучшения удобства пользования.</p>

<h2>Файлы cookie</h2>
<p>Сайт и сторонние сервисы используют файлы cookie. Cookie — это небольшие текстовые файлы, сохраняемые в браузере; они помогают работе сайта, сохранению настроек (например, настроек доступности) и показу релевантной рекламы. Вы можете блокировать или удалять cookie в настройках браузера, но это может ограничить часть функций.</p>

<h2>Реклама Google AdSense и сторонние поставщики</h2>
<p>На сайте показывается реклама через сервис Google AdSense. Google и сторонние поставщики используют cookie для показа рекламы с учётом ваших предыдущих посещений этого и других сайтов. Использование Google рекламного cookie позволяет Google и партнёрам показывать персонализированную рекламу.</p>
<p>Отключить персонализированную рекламу можно в <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener">настройках рекламы Google</a>. Подробнее об использовании данных — в <a href="https://policies.google.com/technologies/ads" target="_blank" rel="noopener">рекламной политике Google</a>.</p>

<h2>Ссылки на внешние сайты</h2>
<p>Покупка билетов осуществляется на внешнем защищённом сайте продаж. Мы не несём ответственности за политику конфиденциальности внешних сайтов и рекомендуем ознакомиться с ней при покупке.</p>

<h2>Права пользователя</h2>
<p>Вы можете управлять настройками cookie через браузер и обращаться к нам по любым вопросам конфиденциальности по адресу ${BRAND.email}.</p>

<h2>Изменения политики</h2>
<p>Мы можем время от времени обновлять эту политику. Рекомендуем периодически просматривать эту страницу. Продолжение использования сайта означает согласие с обновлённой политикой.</p>`);

  // ----- Условия использования -----
  staticPage('terms',
    'Условия использования | ТОП Афиша',
    'Условия использования портала ТОП Афиша, ответственность за даты и цены, а также раскрытие информации о ссылках на покупку.',
    'Условия использования',
    `<p class="static-updated">Последнее обновление: август 2026</p>

<h2>Общие положения</h2>
<p>Добро пожаловать на ТОП Афиша. Использование сайта topafisha.co.il регулируется приведёнными ниже условиями. Просмотр и использование сайта означают согласие с этими условиями.</p>

<h2>Суть сервиса</h2>
<p>ТОП Афиша — это информационный портал и афиша событий, объединяющий концерты, спектакли и мероприятия, проходящие в Израиле. Сайт показывает информацию о событиях, датах и ценах и перенаправляет пользователя к покупке билетов на внешнем защищённом сайте продаж.</p>

<h2>Ответственность за информацию и даты</h2>
<p>Данные о мероприятиях, датах и ценах поступают от внешнего поставщика и регулярно обновляются. Возможны изменения, отмены или неточности. Мы не несём ответственности за изменения дат, состава артистов или цен. Пользователь обязан проверить полные данные на сайте продаж при покупке.</p>

<h2>Раскрытие информации и ссылки на покупку</h2>
<p>Сайт содержит ссылки на покупку билетов у внешнего поставщика. Покупка, оплата, доставка билетов и обслуживание предоставляются сайтом продаж, и его условия и политика применяются к сделке. ТОП Афиша может получать вознаграждение за переходы к покупке.</p>

<h2>Интеллектуальная собственность</h2>
<p>Содержание, дизайн и бренд сайта защищены авторским правом. Запрещается копировать, воспроизводить или использовать материалы сайта в коммерческих целях без предварительного письменного разрешения.</p>

<h2>Изменения условий</h2>
<p>Мы можем время от времени обновлять эти условия. Обновлённая версия публикуется на этой странице, и продолжение использования означает согласие.</p>

<h2>Контакты</h2>
<p>По вопросам условий использования обращайтесь по адресу ${BRAND.email}.</p>`);

  // ----- О нас и контакты -----
  staticPage('contact',
    'Контакты и о нас | ТОП Афиша',
    'О портале ТОП Афиша и способы связи по вопросам, предложениям и обращениям.',
    'Контакты и о нас',
    `<h2>О ТОП Афиша</h2>
<p>${escText(BRAND.identity)} Мы хотим помочь пользователям найти подходящее событие, увидеть актуальные даты и цены и легко перейти к покупке билетов на защищённом сайте продаж.</p>
<p>Портал регулярно обновляется новыми мероприятиями и дополнительными датами, чтобы вы всегда находили актуальную информацию.</p>

<h2>Связаться с нами</h2>
<p>Будем рады вопросам, предложениям и обращениям. Напишите нам по электронной почте:</p>
<p><a href="mailto:${BRAND.email}">${BRAND.email}</a></p>
<p>Мы постараемся ответить на каждое обращение как можно скорее.</p>`);
}

/* ------------------- Тематические лендинги по времени (Hub SEO) ---------------- */
const TLV = 'Тель-Авив-Яффо';
const HUB_PAGES = [
  {
    slug: 'афиша-сегодня', when: 'today',
    title: 'Афиша на сегодня в Израиле | Билеты на концерты и спектакли сегодня - ТОП Афиша',
    desc: 'Все концерты, спектакли и мероприятия, которые проходят сегодня в Израиле, в одном месте. Актуальные даты и безопасная покупка билетов.',
    h1: `Билеты на концерты и спектакли сегодня ${CUR_YEAR}`,
    intro: 'Мы собрали для вас все мероприятия, спектакли и концерты, которые проходят сегодня по всей стране. Выберите событие и легко купите билеты.',
  },
  {
    slug: 'афиша-на-выходные', when: 'weekend',
    title: 'Афиша на ближайшие выходные | Билеты на выходные - ТОП Афиша',
    desc: 'Чем заняться на выходных? Все концерты и спектакли на ближайшие четверг, пятницу и субботу, с актуальными датами и ценами.',
    h1: `Билеты на концерты и спектакли в выходные ${CUR_YEAR}`,
    intro: 'Все мероприятия и события ближайших выходных — четверг, пятница и суббота. Найдите идеальный вариант для досуга.',
  },
  {
    slug: 'афиша-на-неделю', when: 'next-7',
    title: 'Афиша на неделю в Израиле | События ближайшей недели - ТОП Афиша',
    desc: 'Полная афиша на ближайшую неделю: концерты, спектакли и мероприятия в течение следующих 7 дней по всему Израилю.',
    h1: `Билеты на концерты и спектакли на неделю ${CUR_YEAR}`,
    intro: 'Все мероприятия ближайших семи дней. Планируйте заранее и покупайте билеты на самые близкие события.',
  },
  {
    slug: 'афиша-на-месяц', when: 'this-month',
    title: 'Афиша на месяц | Билеты на мероприятия ближайшего месяца - ТОП Афиша',
    desc: 'Все концерты и спектакли ближайшего месяца в Израиле, с актуальными датами и безопасной покупкой билетов.',
    h1: `Билеты на концерты и спектакли в этом месяце ${CUR_YEAR}`,
    intro: 'Полная афиша на ближайшие 30 дней. Большой выбор концертов, спектаклей и мероприятий по всей стране.',
  },
  {
    slug: 'афиша-2026', when: 'year-2026',
    title: 'Афиша 2026 в Израиле | Концерты, спектакли и мероприятия 2026 - ТОП Афиша',
    desc: 'Полная афиша на 2026 год: концерты, спектакли, мероприятия и культурные события по всему Израилю, обновляется в реальном времени.',
    h1: 'Билеты на концерты, спектакли и мероприятия 2026',
    intro: 'Все концерты, спектакли и мероприятия 2026 года по всему Израилю. Обширная афиша, которая регулярно обновляется.',
  },
  {
    slug: 'афиша-2027', when: 'year-2027',
    title: 'Афиша 2027 в Израиле | Концерты, спектакли и мероприятия 2027 - ТОП Афиша',
    desc: 'Полная афиша на 2027 год: концерты, спектакли, мероприятия и культурные события по всему Израилю. Бронируйте билеты заранее.',
    h1: 'Билеты на концерты, спектакли и мероприятия 2027',
    intro: 'Все концерты, спектакли и мероприятия, запланированные на 2027 год по всему Израилю. Успейте забронировать билеты на главные события следующего года.',
  },
  {
    slug: 'афиша-тель-авив-сегодня', when: 'today', city: TLV,
    title: 'Афиша Тель-Авив на сегодня | Билеты на мероприятия сегодня в Тель-Авиве - ТОП Афиша',
    desc: 'Все концерты и спектакли, которые проходят сегодня в Тель-Авиве-Яффо. Актуальные даты и безопасная покупка билетов.',
    h1: 'Мероприятия сегодня в Тель-Авиве',
    intro: 'Мероприятия и события, которые проходят сегодня в Тель-Авиве-Яффо. Найдите идеальный досуг в городе, который не спит.',
  },
  {
    slug: 'афиша-тель-авив-выходные', when: 'weekend', city: TLV,
    title: 'Афиша Тель-Авив на выходные | Билеты на выходные в Тель-Авиве - ТОП Афиша',
    desc: 'Все концерты и спектакли в Тель-Авиве на ближайшие выходные — четверг, пятница, суббота. Актуальные даты и билеты.',
    h1: 'Мероприятия в Тель-Авиве в выходные',
    intro: 'Все мероприятия в Тель-Авиве-Яффо на ближайшие выходные. Идеальный досуг на выходные в городе.',
  },
];

function breadcrumbSchema(items) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem', position: i + 1, name: it.name, item: it.url,
    })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function hubEmpty() {
  return `<div class="hub-empty">
    <p>Сейчас в этой категории нет доступных мероприятий. Загляните позже или посмотрите другие варианты:</p>
    <ul class="hub-empty-links">
      <li><a href="/">Все мероприятия</a></li>
      <li><a href="/афиша-на-неделю">Афиша на неделю</a></li>
      <li><a href="/афиша-на-месяц">Афиша на месяц</a></li>
      <li><a href="/афиша-2027">Все мероприятия 2027</a></li>
    </ul>
  </div>`;
}

function buildHubPages(shows) {
  const now = israelToday();
  const todayStr = ymdStr(now);
  const plus6 = ymdStr(addDays(now, 6));
  const plus29 = ymdStr(addDays(now, 29));
  const day = now.getDay();
  const toThu = (day >= 4) ? -(day - 4) : (4 - day);
  const thu = addDays(now, toThu);
  const weekend = new Set([ymdStr(thu), ymdStr(addDays(thu, 1)), ymdStr(addDays(thu, 2))]);

  function matchWhen(dateStr, when) {
    switch (when) {
      case 'today': return dateStr === todayStr;
      case 'weekend': return weekend.has(dateStr);
      case 'next-7': return dateStr >= todayStr && dateStr <= plus6;
      case 'this-month': return dateStr >= todayStr && dateStr <= plus29;
      case 'year-2026': return dateStr.slice(0, 4) === '2026';
      case 'year-2027': return dateStr.slice(0, 4) === '2027';
      default: return false;
    }
  }

  const results = {};
  HUB_PAGES.forEach(cfg => {
    const matched = shows.filter(show =>
      (show.Seances || []).some(s =>
        (!cfg.city || s.city === cfg.city) && matchWhen(s.date, cfg.when)));

    const canonical = `${BRAND.domain}/${cfg.slug}`;
    const crumb = breadcrumbSchema([
      { name: 'Главная', url: BRAND.domain + '/' },
      { name: cfg.h1, url: canonical },
    ]);
    const cards = matched.map(showCard).join('\n');
    // Страница прошедшего года без событий: без 404, с noindex и ссылкой на текущий год
    const pastYear = /^year-\d{4}$/.test(cfg.when) && Number(cfg.when.slice(5)) < CUR_YEAR;

    const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span class="current">${escText(cfg.h1)}</span></nav>
    <h1 class="hub-title">${escText(cfg.h1)}</h1>
    <p class="hub-intro">${escText(cfg.intro)}</p>
    <div class="results-head">
      <span class="results-count">Найдено: ${matched.length}</span>
    </div>
    ${matched.length ? `<div class="grid">\n${cards}\n</div>` : pastYear ? `<p class="hub-intro">${cfg.when.slice(5)} год закончился. <a href="/афиша-${CUR_YEAR}">Афиша на ${CUR_YEAR} год ›</a></p>` : hubEmpty()}
  </div>
</article>`;

    const html = page({ title: cfg.title, description: cfg.desc, canonical, head: crumb + (pastYear && !matched.length ? '\n<meta name="robots" content="noindex, follow">' : ''), body });
    fs.writeFileSync(path.join(BRAND.outDir, `${cfg.slug}.html`), html, 'utf8');
    results[cfg.slug] = matched.length;
  });
  return results;
}

/* ------------------- Статические лендинги по городам (City SEO) ------------- */
// Город из фида -> страница. Всё содержимое страницы считается из фида при каждой сборке
// (число событий, залы, жанры, ближайшая дата), без утверждений без источника.
// inForm: предложный падеж («в Ашдоде»); near: соседние города для перелинковки.
const CITY_DEFS = [
  { city: 'Тель-Авив-Яффо', slug: 'афиша-тель-авив', name: 'Тель-Авив', inForm: 'в Тель-Авиве-Яффо', near: ['Рамат-Ган', 'Гиватаим', 'Холон', 'Бат-Ям', 'Герцлия'] },
  { city: 'Иерусалим', slug: 'афиша-иерусалим', name: 'Иерусалим', inForm: 'в Иерусалиме', near: ['Модиин'] },
  { city: 'Хайфа', slug: 'афиша-хайфа', name: 'Хайфа', inForm: 'в Хайфе', near: ['Кирьят-Моцкин', 'Кармиэль', 'Афула', 'Ор-Акива'] },
  { city: 'Беэр-Шева', slug: 'афиша-беэр-шева', name: 'Беэр-Шева', inForm: 'в Беэр-Шеве', near: ['Ашкелон', 'Кирьят-Гат', 'Ашдод'] },
  { city: 'Ашдод', slug: 'афиша-ашдод', name: 'Ашдод', inForm: 'в Ашдоде', near: ['Ашкелон', 'Явне', 'Реховот', 'Кирьят-Гат'] },
  { city: 'Ришон ле-Цион', slug: 'афиша-ришон-ле-цион', name: 'Ришон ле-Цион', inForm: 'в Ришон ле-Ционе', near: ['Холон', 'Нес-Циона', 'Реховот', 'Бат-Ям'] },
  { city: 'Нетания', slug: 'афиша-нетания', name: 'Нетания', inForm: 'в Нетании', near: ['Раанана', 'Кфар-Саба', 'Герцлия', 'Ор-Акива'] },
  { city: 'Кирьят-Моцкин', slug: 'афиша-кирьят-моцкин', name: 'Кирьят-Моцкин', inForm: 'в Кирьят-Моцкине', near: ['Хайфа', 'Кармиэль'] },
  { city: 'Кармиэль', slug: 'афиша-кармиэль', name: 'Кармиэль', inForm: 'в Кармиэле', near: ['Хайфа', 'Кирьят-Моцкин', 'Афула'] },
  { city: 'Петах-Тиква', slug: 'афиша-петах-тиква', name: 'Петах-Тиква', inForm: 'в Петах-Тикве', near: ['Ганей Тиква', 'Рамат-Ган', 'Кфар-Саба', 'Тель-Авив-Яффо'] },
  { city: 'Герцлия', slug: 'афиша-герцлия', name: 'Герцлия', inForm: 'в Герцлии', near: ['Раанана', 'Тель-Авив-Яффо', 'Нетания', 'Кфар-Саба'] },
  { city: 'Кфар-Саба', slug: 'афиша-кфар-саба', name: 'Кфар-Саба', inForm: 'в Кфар-Сабе', near: ['Раанана', 'Герцлия', 'Петах-Тиква'] },
  { city: 'Реховот', slug: 'афиша-реховот', name: 'Реховот', inForm: 'в Реховоте', near: ['Нес-Циона', 'Ришон ле-Цион', 'Явне', 'Ашдод'] },
  { city: 'Холон', slug: 'афиша-холон', name: 'Холон', inForm: 'в Холоне', near: ['Бат-Ям', 'Ришон ле-Цион', 'Тель-Авив-Яффо'] },
  { city: 'Ашкелон', slug: 'афиша-ашкелон', name: 'Ашкелон', inForm: 'в Ашкелоне', near: ['Ашдод', 'Кирьят-Гат', 'Беэр-Шева'] },
  { city: 'Модиин', slug: 'афиша-модиин', name: 'Модиин', inForm: 'в Модиине', near: ['Иерусалим', 'Реховот'] },
  { city: 'Раанана', slug: 'афиша-раанана', name: 'Раанана', inForm: 'в Раанане', near: ['Кфар-Саба', 'Герцлия', 'Нетания'] },
  { city: 'Нес-Циона', slug: 'афиша-нес-циона', name: 'Нес-Циона', inForm: 'в Нес-Ционе', near: ['Реховот', 'Ришон ле-Цион'] },
  { city: 'Явне', slug: 'афиша-явне', name: 'Явне', inForm: 'в Явне', near: ['Ашдод', 'Реховот'] },
  { city: 'Гиватаим', slug: 'афиша-гиватаим', name: 'Гиватаим', inForm: 'в Гиватаиме', near: ['Рамат-Ган', 'Тель-Авив-Яффо'] },
  { city: 'Рамат-Ган', slug: 'афиша-рамат-ган', name: 'Рамат-Ган', inForm: 'в Рамат-Гане', near: ['Гиватаим', 'Тель-Авив-Яффо', 'Петах-Тиква'] },
  { city: 'Кирьят-Гат', slug: 'афиша-кирьят-гат', name: 'Кирьят-Гат', inForm: 'в Кирьят-Гате', near: ['Ашкелон', 'Беэр-Шева', 'Ашдод'] },
  { city: 'Афула', slug: 'афиша-афула', name: 'Афула', inForm: 'в Афуле', near: ['Хайфа', 'Кармиэль'] },
  { city: 'Ор-Акива', slug: 'афиша-ор-акива', name: 'Ор-Акива', inForm: 'в Ор-Акиве', near: ['Нетания', 'Хайфа'] },
  { city: 'Ганей Тиква', slug: 'афиша-ганей-тиква', name: 'Ганей Тиква', inForm: 'в Ганей Тикве', near: ['Петах-Тиква'] },
  { city: 'Бат-Ям', slug: 'афиша-бат-ям', name: 'Бат-Ям', inForm: 'в Бат-Яме', near: ['Холон', 'Тель-Авив-Яффо', 'Ришон ле-Цион'] },
];
const CITY_MIN_SHOWS = 5;   // ниже порога: страница есть (без 404), но noindex и без sitemap
const CITY_FIRST = 5;       // сколько карточек видно сразу; остальные открывает «Показать ещё»
const CITY_PAGES = CITY_DEFS.map(c => ({
  ...c,
  title: `Концерты и спектакли ${c.inForm} ${CUR_YEAR} | Афиша и билеты | ТОП Афиша`,
  h1: `Концерты, спектакли и мероприятия ${c.inForm}`,
}));
const cityUrlByCity = {};
CITY_PAGES.forEach(c => { cityUrlByCity[c.city] = `/${c.slug}/`; });
const cityByName = Object.fromEntries(CITY_PAGES.map(c => [c.city, c]));
let CITY_INDEXED = new Set(); // slug-и страниц выше порога (для sitemap)

// Плавающая кнопка покупки для страниц-хабов (только мобильные) — прокрутка к сетке результатов
const HUB_STICKY = `<div class="mobile-cta"><a class="mobile-cta-btn" href="#results">Все мероприятия и билеты ›</a></div>`;

const noDash = t => String(t || '').split(/\s+[-—–]\s+/)[0].trim();
const SEC_PROSE = { 'Джаз концерты': 'джаз-концерты', 'Рок концерты': 'рок-концерты', 'Стенд ап': 'стендап', 'Лекции и Мастер-классы': 'лекции и мастер-классы' };
const lcFirst = t => SEC_PROSE[t] || String(t).charAt(0).toLowerCase() + String(t).slice(1);
// название события в тексте: в «ёлочках», если их ещё нет
const ruTitle = t => { const n = noDash(t).replace(/&nbsp;/g, ' '); return /^[«"]/.test(n) ? n : `«${n}»`; };
const ruPlural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const todayIso = () => new Date().toISOString().slice(0, 10);

// Копия события для страницы одного места (зал или город): только будущие сеансы там, с их датой, городом и ценой.
// Без этого карточка показывает ближайший сеанс по стране, даже если он в другом зале. null, если сеансов здесь нет.
function showAt(show, seanceOk) {
  const t = ilIso();
  const win = (show.Seances || []).filter(x => x.date >= t && seanceOk(x))
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  if (!win.length) return null;
  const mins = win.map(x => Number(x.priceMin)).filter(n => n > 0);
  const maxs = win.map(x => Number(x.priceMax)).filter(n => n > 0);
  return { ...show, Seances: win, dateFrom: win[0].date,
    priceMin: mins.length ? Math.min(...mins) : show.priceMin,
    priceMax: maxs.length ? Math.max(...maxs) : show.priceMax };
}

// Ближайшие живые события города: по дате ближайшего сеанса в этом городе
function cityShows(shows, city) {
  const t = todayIso();
  return shows
    .map(s => ({ s, next: (s.Seances || []).filter(x => x.city === city && x.date >= t).map(x => x.date).sort()[0] }))
    .filter(x => x.next && !showSoldOut(x.s))
    .sort((a, b) => a.next.localeCompare(b.next))
    .map(x => ({ show: x.s, next: x.next, at: showAt(x.s, z => z.city === city) }));
}

// Вводный абзац из данных фида: число событий, залы, жанры, ближайшее событие
function cityIntro(cfg, list) {
  const t = todayIso();
  const halls = {};
  const secs = {};
  for (const { show } of list) {
    for (const x of show.Seances || []) if (x.city === cfg.city && x.date >= t) halls[x.hall] = (halls[x.hall] || 0) + 1;
    secs[show.section] = (secs[show.section] || 0) + 1;
  }
  // залы одного здания («Центр… — Зал 1», «— Зал 2») показываем одним названием; ссылка на самый частый
  const byPlace = {};
  for (const [h, k] of Object.entries(halls)) {
    const p = (byPlace[noDash(h)] = byPlace[noDash(h)] || { k: 0, top: h, topK: 0 });
    p.k += k;
    if (k > p.topK) { p.top = h; p.topK = k; }
  }
  const hallNames = Object.keys(byPlace).sort((a, b) => byPlace[b].k - byPlace[a].k);
  const hallLinks = hallNames.slice(0, 4).map(n => venueUrlByHall[byPlace[n].top] ? `<a href="${esc(venueUrlByHall[byPlace[n].top])}">${escText(n)}</a>` : escText(n));
  const n = list.length;
  const parts = [];
  parts.push(`Сейчас ${cfg.inForm} в афише ${n} ${ruPlural(n, 'мероприятие', 'мероприятия', 'мероприятий')}` +
    (hallNames.length ? ` в ${hallNames.length} ${ruPlural(hallNames.length, 'зале', 'залах', 'залах')}: ${hallLinks.join(', ')}${hallNames.length > 4 ? ' и других' : ''}.` : '.'));
  const top = Object.entries(secs).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (top.length) parts.push(`Жанры в афише: ${top.map(([sec, k]) => `<a href="/${encodeURI(categorySlug(sec))}/">${escText(lcFirst(sec))}</a> (${k})`).join(', ')}.`);
  if (list[0]) parts.push(`Ближайшее событие: <a href="${esc(list[0].show._url)}">${escText(ruTitle(list[0].show.name))}</a>, ${formatDate(list[0].next)}.`);
  return parts.map(p => `<p class="hub-intro">${p}</p>`).join('\n');
}

function nearLinks(cfg) {
  const items = (cfg.near || []).map(c => cityByName[c]).filter(Boolean);
  if (!items.length) return '';
  return `<p class="landing-related">Афиша рядом: ${items.map(c => `<a href="/${c.slug}/">${escText(c.name)}</a>`).join(' · ')}</p>`;
}

// «Показать ещё»: первые CITY_FIRST карточек видны, остальные открываются порциями по 10
const MORE_BTN_SCRIPT = `<script>(function(){var b=document.getElementById('more-btn');if(!b)return;b.addEventListener('click',function(){var h=[].slice.call(document.querySelectorAll('#results .card.is-more'));h.slice(0,10).forEach(function(c){c.classList.remove('is-more')});var r=h.length-10;if(r<=0)b.parentNode.removeChild(b);else b.textContent='Показать ещё ('+r+')'})})();</script>`;

function buildCityPages(shows) {
  const results = {};
  CITY_INDEXED = new Set();
  CITY_PAGES.forEach(cfg => {
    const list = cityShows(shows, cfg.city);
    const indexed = list.length >= CITY_MIN_SHOWS;
    if (indexed) CITY_INDEXED.add(cfg.slug);
    const canonical = `${BRAND.domain}/${cfg.slug}/`;
    const crumb = breadcrumbSchema([
      { name: 'Главная', url: BRAND.domain + '/' },
      { name: cfg.h1, url: canonical },
    ]);
    const cards = list.map((x, i) => {
      const c = showCard(x.at || x.show);
      return i < CITY_FIRST ? c : c.replace('<article class="card', '<article class="card is-more');
    }).join('\n');
    const more = list.length > CITY_FIRST
      ? `<p class="more-wrap"><button type="button" class="btn btn-primary more-btn" id="more-btn">Показать ещё (${list.length - CITY_FIRST})</button></p>` : '';
    const desc = `Концерты и спектакли ${cfg.inForm}: ${list.length} ${ruPlural(list.length, 'мероприятие', 'мероприятия', 'мероприятий')} с датами, залами и ценами. Билеты онлайн.`;

    const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span class="current">${escText(cfg.h1)}</span></nav>
    <h1 class="hub-title">${escText(cfg.h1)}</h1>
    ${list.length ? cityIntro(cfg, list) : ''}
    <div class="results-head">
      <span class="results-count">Найдено: ${list.length}</span>
    </div>
    ${list.length ? `<div class="grid" id="results">\n${cards}\n</div>\n${more}` : hubEmpty()}
    ${nearLinks(cfg)}
    ${(KIDS_CITY_COUNTS[kidsSlug(cfg)] || 0) >= KIDS_MIN_SHOWS ? `<p class="landing-related">Детям ${escText(cfg.inForm)}: <a href="/${kidsSlug(cfg)}/">детские спектакли (${KIDS_CITY_COUNTS[kidsSlug(cfg)]}) ›</a></p>` : ''}
  </div>
</article>
${list.length ? HUB_STICKY : ''}
${more ? MORE_BTN_SCRIPT : ''}`;

    const head = crumb + (indexed ? '' : '\n<meta name="robots" content="noindex, follow">');
    const html = page({ title: cfg.title, description: desc, canonical, head, body });
    const dir = path.join(BRAND.outDir, cfg.slug);
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
    results[cfg.slug] = list.length;
  });
  return results;
}

// Блок в конце страницы события: ещё 5 событий в том же городе + ссылка на всю афишу города
function cityMoreSection(show) {
  const t = todayIso();
  const first = (show.Seances || []).filter(x => x.date >= t && cityByName[x.city]).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (!first) return '';
  const cfg = cityByName[first.city];
  const list = cityShows(ALL_LIVE_SHOWS, cfg.city).filter(x => x.show !== show);
  if (!list.length) return '';
  return `<section class="wrap related city-more">
    <h2 class="section-title">Ещё ${escText(cfg.inForm)}</h2>
    <div class="grid">
${list.slice(0, 5).map(x => showCard(x.at || x.show)).join('\n')}
    </div>
    ${list.length > 5 ? `<p class="hanukkah-hub-link"><a href="/${cfg.slug}/">Все мероприятия ${escText(cfg.inForm)} (${list.length}) ›</a></p>` : ''}
  </section>`;
}

/* ------------------- Детские страницы (Kids SEO) ------------------- */
// Детские спектакли по городам, на сегодня/завтра/субботу и для малышей.
// Всё считается из фида при каждой сборке; возраст не угадываем (в фиде он почти не указан).
const KIDS_MIN_SHOWS = 5;
const isKidsShow = s => KIDS_SECTIONS.has(s.section);
// «для малышей»: только явные слова в названии/описании фида
const TODDLER_RE = /для самых маленьких|для малышей|малышам|Час рассказа|Час театрального рассказа|ясельн|дошкольн/i;
const kidsSlug = c => c.slug.replace(/^афиша-/, 'детские-спектакли-');
let KIDS_INDEXED = new Set();
let KIDS_CITY_COUNTS = {};

const ilIso = (offsetDays = 0) => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nextSaturdayIso = () => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));
  return ilIso((6 - d.getDay() + 7) % 7);
};

// Список «событие + ближайший подходящий сеанс», по дате
function kidsList(shows, seanceOk) {
  return shows.filter(s => isKidsShow(s) && !showSoldOut(s))
    .map(s => ({ show: s, next: (s.Seances || []).filter(seanceOk).map(x => x.date).sort()[0], at: showAt(s, seanceOk) }))
    .filter(x => x.next)
    .sort((a, b) => a.next.localeCompare(b.next));
}

function kidsCards(list) {
  const cards = list.map((x, i) => {
    const c = showCard(x.at || x.show);
    return i < CITY_FIRST ? c : c.replace('<article class="card', '<article class="card is-more');
  }).join('\n');
  const more = list.length > CITY_FIRST
    ? `<p class="more-wrap"><button type="button" class="btn btn-primary more-btn" id="more-btn">Показать ещё (${list.length - CITY_FIRST})</button></p>` : '';
  return { html: `<div class="grid" id="results">\n${cards}\n</div>\n${more}`, more };
}

// Вводный абзац: число спектаклей, залы, утренние и субботние сеансы, Ханука, ближайший
function kidsIntro(list, lead, seanceOk, forms = ['детский спектакль', 'детских спектакля', 'детских спектаклей'], oneDay = false) {
  const halls = {};
  let morning = 0, sat = 0, hk = 0;
  for (const { show } of list) {
    if (isHanukkahShow(show)) hk++;
    for (const x of show.Seances || []) {
      if (!seanceOk(x)) continue;
      halls[noDash(x.hall)] = (halls[noDash(x.hall)] || 0) + 1;
      if (String(x.time) < '13:00') morning++;
      if (new Date(x.date).getDay() === 6) sat++;
    }
  }
  const n = list.length;
  const hallNames = Object.keys(halls).sort((a, b) => halls[b] - halls[a]);
  const parts = [`${lead} в афише ${n} ${ruPlural(n, ...forms)}` +
    (hallNames.length ? ` в ${hallNames.length} ${ruPlural(hallNames.length, 'зале', 'залах', 'залах')}: ${hallNames.slice(0, 4).map(escText).join(', ')}${hallNames.length > 4 ? ' и других' : ''}.` : '.')];
  const extra = [];
  if (morning) extra.push(`${morning} ${ruPlural(morning, 'утренний сеанс', 'утренних сеанса', 'утренних сеансов')} (до 13:00)`);
  if (sat && !oneDay) extra.push(`${sat} ${ruPlural(sat, 'сеанс', 'сеанса', 'сеансов')} в субботу`);
  if (extra.length) parts.push(`В расписании ${extra.join(' и ')}.`);
  if (hk && hanukkahSeason()) parts.push(`${hk} ${ruPlural(hk, 'спектакль идёт', 'спектакля идут', 'спектаклей идут')} на Хануку, подробнее в <a href="${HANUKKAH_HUB}">гиде по спектаклям на Хануку 2026</a>.`);
  if (list[0]) parts.push(`Ближайший: <a href="${esc(list[0].show._url)}">${escText(ruTitle(list[0].show.name))}</a>, ${formatDate(list[0].next)}.`);
  return parts.map(p => `<p class="hub-intro">${p}</p>`).join('\n');
}

function kidsNavLinks(currentSlug) {
  const links = [
    ['детские-спектакли-сегодня', 'сегодня'],
    ['детские-спектакли-завтра', 'завтра'],
    ['детские-спектакли-в-субботу', 'в субботу'],
    ['спектакли-для-малышей', 'для малышей'],
  ].filter(([s]) => s !== currentSlug).map(([s, t]) => `<a href="/${s}/">${t}</a>`);
  const cities = CITY_PAGES.filter(c => KIDS_INDEXED.has(kidsSlug(c)) && kidsSlug(c) !== currentSlug)
    .map(c => `<a href="/${kidsSlug(c)}/">${escText(c.name)}</a>`);
  return `<p class="landing-related">Детские спектакли: ${links.join(' · ')}</p>` +
    (cities.length ? `\n<p class="landing-related">По городам: ${cities.join(' · ')}</p>` : '');
}

function writeKidsPage({ slug, title, h1, desc, intro, list, empty, indexed, extraLinks = '' }) {
  const canonical = `${BRAND.domain}/${slug}/`;
  const crumb = breadcrumbSchema([
    { name: 'Главная', url: BRAND.domain + '/' },
    { name: 'Спектакли для детей', url: `${BRAND.domain}/${encodeURI(categorySlug('Спектакли для детей'))}/` },
    { name: h1, url: canonical },
  ]);
  const { html: grid, more } = list.length ? kidsCards(list) : { html: '', more: '' };
  const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <a href="/${encodeURI(categorySlug('Спектакли для детей'))}/">Спектакли для детей</a> <span>›</span> <span class="current">${escText(h1)}</span></nav>
    <h1 class="hub-title">${escText(h1)}</h1>
    ${intro}
    ${empty || ''}
    <div class="results-head"><span class="results-count">Найдено: ${list.length}</span></div>
    ${list.length ? grid : hubEmpty()}
    ${extraLinks}
    ${kidsNavLinks(slug)}
  </div>
</article>
${list.length ? HUB_STICKY : ''}
${more ? MORE_BTN_SCRIPT : ''}`;
  const head = crumb + (indexed ? '' : '\n<meta name="robots" content="noindex, follow">');
  const dir = path.join(BRAND.outDir, slug);
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), page({ title, description: desc, canonical, head, body }), 'utf8');
  if (indexed) KIDS_INDEXED.add(slug);
}

function buildKidsPages(shows) {
  KIDS_INDEXED = new Set();
  KIDS_CITY_COUNTS = {};
  const t = ilIso();
  // сначала считаем, какие города проходят порог (для перелинковки между ними)
  const perCity = CITY_PAGES.map(cfg => ({ cfg, ok: x => x.city === cfg.city && x.date >= t }))
    .map(o => ({ ...o, list: kidsList(shows, o.ok) }));
  perCity.forEach(o => { KIDS_CITY_COUNTS[kidsSlug(o.cfg)] = o.list.length; if (o.list.length >= KIDS_MIN_SHOWS) KIDS_INDEXED.add(kidsSlug(o.cfg)); });

  perCity.filter(o => o.list.length).forEach(({ cfg, ok, list }) => {
    const slug = kidsSlug(cfg);
    writeKidsPage({
      slug,
      title: `Детские спектакли ${cfg.inForm} ${CUR_YEAR} | Билеты | ТОП Афиша`,
      h1: `Детские спектакли и представления ${cfg.inForm}`,
      desc: `Детские спектакли ${cfg.inForm}: ${list.length} ${ruPlural(list.length, 'спектакль', 'спектакля', 'спектаклей')} с датами, залами и ценами. Билеты онлайн.`,
      intro: kidsIntro(list, `Сейчас ${cfg.inForm}`, ok),
      list,
      indexed: list.length >= KIDS_MIN_SHOWS,
      extraLinks: `<p class="landing-related"><a href="/${cfg.slug}/">Все концерты, спектакли и мероприятия ${escText(cfg.inForm)} ›</a></p>`,
    });
  });

  const upcoming = kidsList(shows, x => x.date >= t);
  const day = (slug, date, title, h1, label) => {
    const ok = x => x.date === date;
    const list = kidsList(shows, ok);
    const empty = list.length ? '' : `<p class="landing-empty">${label} детских спектаклей в афише нет. Ниже ближайшие.</p>`;
    writeKidsPage({
      slug, title, h1,
      desc: `${h1}: расписание, залы и цены. Билеты онлайн.`,
      intro: list.length ? kidsIntro(list, label, ok, undefined, true) : '',
      empty,
      list: list.length ? list : upcoming.slice(0, 10),
      indexed: true,
    });
    return list.length;
  };
  const counts = {
    today: day('детские-спектакли-сегодня', t, 'Детские спектакли сегодня | ТОП Афиша', 'Детские спектакли сегодня', 'Сегодня'),
    tomorrow: day('детские-спектакли-завтра', ilIso(1), 'Детские спектакли завтра | ТОП Афиша', 'Детские спектакли завтра', 'Завтра'),
    saturday: day('детские-спектакли-в-субботу', nextSaturdayIso(), 'Детские спектакли в субботу | ТОП Афиша', 'Детские спектакли в субботу', 'В субботу'),
  };

  const tOk = x => x.date >= t;
  const toddlers = kidsList(shows.filter(s => TODDLER_RE.test(`${s.name} ${stripTags(s.description)}`)), tOk);
  writeKidsPage({
    slug: 'спектакли-для-малышей',
    title: `Спектакли для малышей ${CUR_YEAR} | Билеты | ТОП Афиша`,
    h1: 'Спектакли для малышей и часы рассказа',
    desc: `Спектакли для самых маленьких: ${toddlers.length} ${ruPlural(toddlers.length, 'событие', 'события', 'событий')} с датами, залами и ценами.`,
    intro: toddlers.length ? kidsIntro(toddlers, 'Сейчас', tOk, ['спектакль для малышей', 'спектакля для малышей', 'спектаклей для малышей']) : '',
    list: toddlers,
    indexed: toddlers.length >= KIDS_MIN_SHOWS,
  });
  counts.toddlers = toddlers.length;
  counts.cities = perCity.filter(o => o.list.length >= KIDS_MIN_SHOWS).length;
  return counts;
}

// Блок со ссылками для страницы жанра «Спектакли для детей» и для страниц городов
function kidsHubLinks() {
  return kidsNavLinks('');
}

// ===================== Жанровые хабы (Genre Hubs) =====================
// Страница-хаб для каждого жанра под /[category]/index.html — динамическая группировка из фида
/* ---- Уникальный SEO-контент для страниц жанров (формула Value Equation + Grand Slam) ---- */
// Ключ: slug из CATEGORY_SLUGS. Если для жанра нет текста, блок не выводится (тихий fallback).
const GENRE_SEO = {
  'standup': {
    h2: `Вечер, после которого будет болеть живот от смеха: все стендап-шоу Израиля`,
    lead: `Нужна передышка от рутины? Мы собрали самых смешных комиков страны для вечера чистого веселья, от политического стендапа до абсурдного юмора и импров-вечеров. Вы приходите смеяться, об остальном заботимся мы.`,
    points: [
      [`Найдите шоу за секунды:`, `Шоу на сегодня, завтра, выходные или на весь ${CUR_YEAR < 2027 ? '2026 и 2027 год' : CUR_YEAR + ' год'}, по жанру, городу или залу. Всё в одном месте, без беготни по сайтам.`],
      [`Покупка со спокойной душой:`, `Полностью защищённая оплата, официальные билеты и точный выбор мест. Электронный билет приходит на почту сразу после оплаты.`],
    ],
    cta: `Листайте вниз, выберите своё шоу и закажите билеты.`,
  },
  'ballet-dance': {
    h2: `Мир танца и балета: волшебные спектакли, официальные билеты`,
    lead: `Следующий блистательный спектакль уже выходит на сцену, и вы должны быть там. Мы собрали лучшие спектакли танца, классического балета, фламенко и современной хореографии в Израиле.`,
    points: [
      [`Большие постановки со всего мира:`, `От «Золушки» и «Лебединого озера» до мировых премьер и международных фестивалей.`],
      [`Полное спокойствие:`, `Безопасная покупка, точный выбор мест и электронные билеты, которые приходят прямо вам на почту.`],
    ],
    cta: `Листайте вниз, выберите спектакль и закажите билеты.`,
  },
  'concerts': {
    h2: `Живые концерты и горячие события: сцена Израиля открыта для вас`,
    lead: `Ничто не заменит энергию живого зала и тот момент, когда гаснет свет. Мы собрали для вас лучшие концерты в Израиле, от больших шоу в залах до самых камерных живых площадок.`,
    points: [
      [`Найдите концерт по дате:`, `Концерты на сегодня, завтра, выходные, ближайший месяц или на весь ${CUR_YEAR < 2027 ? '2026 и 2027 год' : CUR_YEAR + ' год'}, по жанру, городу или залу.`],
      [`Без лишних усилий:`, `Выберите артиста, отфильтруйте по городу или залу, и электронный билет придёт на почту сразу после оплаты.`],
    ],
  },
  'opera': {
    h2: `Вечер классики и вокальной мощи: лучшие оперные спектакли Израиля в одном месте`,
    lead: `Ничто не заменит силу живого человеческого голоса на сцене, продуманные декорации и волнение, которое наполняет зал. Мы собрали для вас большие оперные постановки, вокальные концерты и сольные программы лучших солистов и оркестров Израиля и мира.`,
    points: [
      [`Шедевры и большие постановки:`, `От «Травиаты» и «Сельской чести» до знаменитых арий и праздничных оперных вечеров при свечах.`],
      [`Полное спокойствие:`, `Полностью защищённая оплата, оптимальный выбор мест и электронные билеты, которые приходят прямо вам на почту без лишних усилий.`],
    ],
    cta: `Листайте вниз, выберите спектакль и закажите билеты.`,
  },
  'classical': {
    h2: `Опыт звука, эмоций и гармонии: лучшие концерты и классическая музыка Израиля`,
    lead: `Для любителей музыки, которые ищут идеальное сочетание виртуозности и прекрасной акустики. Мы собираем для вас лучшие концерты, сольные программы и оркестры, чтобы вы могли насладиться величайшими произведениями, не тратя усилий на поиск билетов.`,
    points: [
      [`От Баха через Моцарта до Бетховена:`, `Живое исполнение шедевров всех времён: филармонические оркестры, камерные ансамбли, солисты из Израиля и из-за рубежа и волшебные концерты в особой атмосфере.`],
      [`Ноль усилий, полное спокойствие:`, `Быстрая и защищённая покупка, удобный выбор мест и электронные билеты, которые приходят прямо вам на почту.`],
    ],
    cta: `Листайте вниз, выберите свой следующий концерт и закажите билеты.`,
  },
  'kids-plays': {
    h2: `Создаём воспоминания с детьми: лучшие детские спектакли и шоу Израиля в одном месте`,
    lead: `Ищете идеальный семейный выход на ближайшие каникулы или на субботнее утро? Вместо того чтобы ломать голову в поисках, мы собрали для вас всё, что дети (да и вы тоже) действительно любят смотреть, рядом с домом и без лишних усилий.`,
    points: [
      [`От детских героев до вечной классики:`, `Большие постановки к праздникам вроде Хануки и Суккота и книги детства, оживающие на сцене: Золушка, Пиноккио, Алиса в Стране чудес, Тарзан, Робинзон Крузо, Принц и нищий, Сердце и Новое платье короля. А рядом с ними любимые спектакли, такие как «Дом Яэль», и шоу звёзд, например Мики и «Карнавал Юваля».`],
      [`Ноль усилий, спокойствие для родителей:`, `Лёгкая и защищённая покупка, быстрый выбор мест и электронные билеты, которые приходят прямо вам на почту.`],
    ],
    cta: `Листайте вниз, выберите следующий спектакль и закажите билеты для всей семьи.`,
  },
  'plays': {
    h2: `Магия израильского театра: лучшие спектакли и актёры на одной сцене`,
    lead: `Выйти из рутины, погрузиться в захватывающий сюжет и увидеть больших израильских актёров вблизи. Вместо того чтобы прыгать между разными кассовыми сайтами, мы собрали для вас все самые горячие спектакли театрального мира в одном месте и без лишних усилий.`,
    points: [
      [`От классики до дерзких комедий и драм:`, `Богатый репертуар с лучшими талантами на сценах ведущих театров Израиля: Национальный театр «Габима», Камерный театр, «Бейт Лесин», Театр Орны Порат, «Тмуна» и «Цавта».`],
      [`Ноль усилий, полное спокойствие:`, `Лёгкая и защищённая покупка, выбор лучших мест в зале и электронные билеты, которые приходят прямо вам на почту.`],
    ],
    cta: `Листайте вниз, выберите следующий спектакль и закажите билеты.`,
  },
  'jazz': {
    h2: `Ритм, душа и блюзовые ноты: лучшие джаз и блюз концерты Израиля`,
    lead: `Для любителей свободной импровизации, горячего свинга и пронзительного блюзового крика. Вместо того чтобы ломать голову в поисках идеального лайн-апа, мы собрали для вас всё волшебство, от интимных полумрачных клубов до больших фестивальных сцен, чтобы вы могли дать своей душе точный грув.`,
    points: [
      [`От клубов Нового Орлеана и Чикаго до бульваров Парижа:`, `Богатый репертуар, возвращающий к жизни легенд музыки. От больших трибьютов дивам вроде Эллы Фицджеральд и Нины Симон, через биг-бэнды и свинг 30-х годов, виртуозный цыганский джаз и до корневого чикагского блюза и кубинских ритмов Буэна Висты.`],
      [`Ноль усилий, полное спокойствие:`, `Быстрая и защищённая покупка, точный выбор мест в зале (чтобы не пропустить ни одной ноты контрабаса или соло саксофона) и электронные билеты, которые приходят прямо вам на почту.`],
    ],
    cta: `Листайте вниз, выберите концерт и закажите билеты.`,
  },
  'musicals': {
    h2: `Магия сцены и большого шоу: главные мюзиклы Израиля`,
    lead: `Бьётся ли ваше сердце в ритме Бродвея или замирает от больших постановок лондонского Вест-Энда, лететь далеко больше не нужно. Мы собрали для вас лучшие мюзиклы и самые яркие музыкальные постановки страны, ведь когда поднимается занавес и оркестр начинает играть, магия происходит здесь и сейчас.`,
    points: [
      [`От мировых шедевров до израильской классики:`, `Захватывающие большие постановки, такие как «Кабаре», «Вестсайдская история», «Дневник» и «Скрипач на крыше», рядом с хитами местного театра, от «Казаблана» и «Хабадников» до трогательных историй жизни Шошаны Дамари и Офры Хазы.`],
      [`Ноль усилий, полное спокойствие:`, `Лёгкая и защищённая покупка, выбор лучших мест в зале, чтобы не пропустить ни одного костюма или танцевального номера, и электронные билеты, которые приходят прямо вам на почту.`],
    ],
    cta: `Листайте вниз, выберите свой следующий мюзикл и закажите билеты.`,
  },
};
// Пока включаем только те жанры, что уже утверждены.
const GENRE_SEO_ENABLED = new Set(['standup', 'ballet-dance', 'concerts', 'opera', 'classical', 'kids-plays', 'plays', 'jazz', 'musicals']);
function genreSeoBlock(slug) {
  if (!GENRE_SEO_ENABLED.has(slug)) return '';
  const c = GENRE_SEO[slug];
  if (!c) return '';
  const points = (c.points || []).map(p =>
    `<p><strong>${escText(p[0])}</strong> ${escText(p[1])}</p>`).join('\n      ');
  const cta = c.cta ? `\n      <p class="genre-seo-cta">${escText(c.cta)}</p>` : '';
  return `<div class="genre-seo">
      <h2>${escText(c.h2)}</h2>
      <p>${escText(c.lead)}</p>
      ${points}${cta}
    </div>`;
}

let GENRE_PAGES = []; // { slug, url, section, count }
function buildGenrePages(shows) {
  const bySlug = {};
  shows.forEach(s => {
    if (!s.section) return;
    const slug = categorySlug(s.section);
    (bySlug[slug] = bySlug[slug] || { list: [], sections: {} });
    bySlug[slug].list.push(s);
    bySlug[slug].sections[s.section] = (bySlug[slug].sections[s.section] || 0) + 1;
  });
  GENRE_PAGES = [];
  const results = {};
  Object.keys(bySlug).forEach(slug => {
    const { list, sections } = bySlug[slug];
    if (!list.length) return;
    const section = Object.keys(sections).sort((a, b) => sections[b] - sections[a])[0];
    const url = `/${slug}/`;
    const canonical = BRAND.domain + url;
    const h1 = `${section}: билеты и афиша в Израиле`;
    const title = `${section}: билеты и афиша ${CUR_YEAR} | ТОП Афиша`;
    const desc = `Все мероприятия в категории «${section}» в Израиле в одном месте. Актуальные даты, залы, цены и безопасная покупка билетов.`;
    const aiLede = `В этом разделе собраны ${list.length} мероприятий в категории «${section}», которые проходят в Израиле, с актуальными датами, залами и ценами. Билеты на все события можно заказать прямо на странице.`;
    const cards = list.map(showCard).join('\n');
    const crumb = breadcrumbSchema([
      { name: 'Главная', url: BRAND.domain + '/' },
      { name: section, url: canonical },
    ]);
    const collection = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: h1, url: canonical, description: desc };
    const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span class="current">${escText(section)}</span></nav>
    <h1 class="hub-title">${escText(h1)}</h1>
    ${genreSeoBlock(slug)}
    ${genreGuidesBlock(slug, list, sections)}
    <p class="show-lead">${escText(aiLede)}</p>
    <div class="results-head"><span class="results-count">Найдено: ${list.length}</span></div>
    <div class="grid" id="results">\n${cards}\n</div>
    ${slug === 'kids-plays' ? kidsHubLinks() : ''}
  </div>
</article>
${HUB_STICKY}`;
    const html = page({
      title, description: desc, canonical,
      head: crumb + `\n<script type="application/ld+json">${JSON.stringify(collection)}</script>`,
      body,
    });
    const dir = path.join(BRAND.outDir, slug);
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
    results[slug] = list.length;
    GENRE_PAGES.push({ slug, url, section, count: list.length });
  });
  return GENRE_PAGES.length;
}

/* ---------------------- Индекс артистов (Artists Hub) -------------------- */
// Оставляем только "чистые" названия, похожие на имя артиста/группы
const ARTIST_DESC_MARKERS = ['концерт', 'фестиваль', 'шоу', 'спектакль', 'мюзикл', 'вечер',
  'программа', 'посвящается', 'посвящённый', 'трибьют', 'оркестр', 'для детей',
  'мастер-класс', 'лекция', 'выставка', 'в Израиле'];

function isCleanArtist(name) {
  const n = (name || '').trim();
  if (!n) return false;
  if (/[|\-–—:,]/.test(n)) return false;   // разделители / пунктуация
  if (/[A-Za-z]/.test(n)) return false;    // латиница
  if (/[0-9]/.test(n)) return false;       // цифры
  if (n.split(/\s+/).length > 4) return false;
  const low = n.toLowerCase();
  return !ARTIST_DESC_MARKERS.some(d => low.includes(d));
}

function buildArtistsIndex(shows) {
  const artistShows = shows
    .filter(s => isCleanArtist(s.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const slug = 'артисты';
  const canonical = `${BRAND.domain}/${slug}/`;
  const crumb = breadcrumbSchema([
    { name: 'Главная', url: BRAND.domain + '/' },
    { name: 'Артисты и мероприятия', url: canonical },
  ]);

  const cards = artistShows.map(showCard).join('\n');
  const quickList = artistShows.map(s =>
    `<li><a href="${esc(artistUrlByName[s.name] || s._url)}">${escText(s.name)} — билеты</a></li>`).join('');

  const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span class="current">Артисты и мероприятия</span></nav>
    <h1 class="hub-title">Артисты и мероприятия ${CUR_YEAR}</h1>
    <p class="hub-intro">Мы собрали для вас ведущих артистов и мероприятия, проходящие в Израиле. Выберите артиста, посмотрите даты, города и цены и легко купите билеты в одном месте.</p>
    <div class="results-head"><span class="results-count">Найдено: ${artistShows.length}</span></div>
    <div class="grid">
${cards}
</div>
    <section class="artist-list-section">
      <h2>Список артистов по алфавиту</h2>
      <ul class="artist-list">${quickList}</ul>
    </section>
  </div>
</article>`;

  const html = page({
    title: 'Артисты и ведущие мероприятия в Израиле | ТОП Афиша',
    description: 'Список артистов и ведущих мероприятий в Израиле. Найдите любимого артиста, посмотрите даты и цены и легко купите билеты.',
    canonical,
    head: crumb,
    body,
  });

  const dir = path.join(BRAND.outDir, slug);
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  return artistShows.length;
}

/* ============ Evergreen: постоянные страницы артистов и залов + перелинковка ============ */
let ARTIST_REGISTRY = [];
let VENUE_REGISTRY = [];
let MAGAZINE_REDIRECTS = [];
const artistUrlByName = {};
const venueUrlByHall = {};

function assignHubs(shows) {
  const byArtist = {};
  shows.forEach(s => { if (isCleanArtist(s.name)) (byArtist[s.name] = byArtist[s.name] || []).push(s); });
  const aUsed = new Set();
  ARTIST_REGISTRY = Object.keys(byArtist).sort((a, b) => a.localeCompare(b, 'ru')).map(name => {
    let slug = capSlugBytes(slugify(name) || 'artist', 150);
    if (aUsed.has(slug)) slug += '-' + byArtist[name][0].id;
    aUsed.add(slug);
    const url = `/artist/${slug}/`;
    artistUrlByName[name] = url;
    return { name, slug, url, shows: byArtist[name] };
  });

  const byHall = {};
  shows.forEach(s => [...new Set((s.Seances || []).map(z => z.hall).filter(Boolean))]
    .forEach(h => (byHall[h] = byHall[h] || []).push(s)));
  const vUsed = new Set();
  VENUE_REGISTRY = Object.keys(byHall).filter(h => byHall[h].length >= 2)
    .sort((a, b) => a.localeCompare(b, 'ru')).map(hall => {
      let slug = capSlugBytes(slugify(hall) || 'venue', 150);
      if (vUsed.has(slug)) slug += '-' + byHall[hall][0].id;
      vUsed.add(slug);
      const url = `/venues/${slug}/`;
      venueUrlByHall[hall] = url;
      let city = '', address = '';
      for (const s of byHall[hall]) {
        const se = (s.Seances || []).find(z => z.hall === hall);
        if (se) { city = se.city || city; address = se.address || address; if (city) break; }
      }
      return { hall, slug, url, shows: byHall[hall], city, address };
    });
}

function buildArtistPages() {
  ARTIST_REGISTRY.forEach(a => {
    const canonical = `${BRAND.domain}${a.url}`;
    const image = (a.shows.find(s => s.image) || {}).image || '';
    const cards = a.shows.map(showCard).join('\n');
    const crumb = breadcrumbSchema([
      { name: 'Главная', url: BRAND.domain + '/' },
      { name: 'Артисты', url: BRAND.domain + '/артисты/' },
      { name: a.name, url: canonical },
    ]);
    const profile = {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      mainEntity: { '@type': 'MusicGroup', name: a.name, url: canonical, image: image || undefined },
    };
    const empty = `<div class="hub-empty">
      <p>Сейчас нет ближайших мероприятий ${escText(a.name)}. Артист скоро вернётся — загляните позже.</p>
      <ul class="hub-empty-links"><li><a href="/">Все мероприятия</a></li><li><a href="/артисты/">Все артисты</a></li></ul>
    </div>`;
    const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <a href="/артисты/">Артисты</a> <span>›</span> <span class="current">${escText(a.name)}</span></nav>
    <h1 class="hub-title">${escText(a.name)} — билеты и концерты</h1>
    <p class="hub-intro">Все ближайшие концерты и мероприятия ${escText(a.name)} в Израиле. Актуальные даты, города и цены, безопасная покупка билетов в одном месте.</p>
    <div class="results-head"><span class="results-count">Найдено: ${a.shows.length}</span></div>
    ${a.shows.length ? `<div class="grid">\n${cards}\n</div>` : empty}
  </div>
</article>`;
    const html = page({
      title: `${a.name} — билеты на концерты и мероприятия | ТОП Афиша`,
      description: `Все ближайшие концерты и мероприятия ${a.name} в Израиле. Актуальные даты, цены и безопасная покупка билетов.`,
      canonical,
      head: crumb + `\n<script type="application/ld+json">${JSON.stringify(profile)}</script>` + (image ? `\n<meta property="og:image" content="${esc(image)}">` : ''),
      body,
    });
    const dir = path.join(BRAND.outDir, 'artist', a.slug);
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  });
  return ARTIST_REGISTRY.length;
}

function buildVenuePages() {
  VENUE_REGISTRY.forEach(v => {
    const canonical = `${BRAND.domain}${v.url}`;
    // только сеансы в этом зале, по порядку дат здесь
    const list = v.shows.map(s => showAt(s, z => z.hall === v.hall)).filter(Boolean)
      .sort((a, b) => a.dateFrom.localeCompare(b.dateFrom));
    const cards = list.map(showCard).join('\n');
    const nextUp = list.find(s => !showSoldOut(s));
    const nWord = k => `${k} ${ruPlural(k, 'ближайшее мероприятие', 'ближайших мероприятия', 'ближайших мероприятий')}`;
    const crumb = breadcrumbSchema([
      { name: 'Главная', url: BRAND.domain + '/' },
      { name: v.hall, url: canonical },
    ]);
    const placeSchema = {
      '@context': 'https://schema.org',
      '@type': 'Place',
      name: v.hall,
      url: canonical,
      address: {
        '@type': 'PostalAddress',
        streetAddress: v.address || v.hall,
        addressLocality: v.city || undefined,
        addressCountry: 'IL',
      },
    };
    const loc = [v.address, v.city].filter(Boolean).join(', ');
    const aiLede = `${list.length ? `На этой странице: ${nWord(list.length)}` : 'На этой странице появятся ближайшие мероприятия'} в зале ${v.hall}${v.city ? `, ${v.city}` : ''}, с датами, ценами и билетами. Билеты на все события можно заказать прямо на странице.`;
    const body = `
<article class="hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span>Залы</span> <span>›</span> <span class="current">${escText(v.hall)}</span></nav>
    <h1 class="hub-title">${escText(v.hall)}</h1>
    <p class="show-lead">${escText(aiLede)}</p>
    <p class="genre-guides">Перед выбором мест: <a href="/magazine/гид-по-залам-где-лучше-сидеть/">гид по залам, где лучше сидеть ›</a></p>
    <p class="hub-intro">Афиша ближайших мероприятий в зале ${escText(v.hall)}${loc ? ' · ' + escText(loc) : ''}. Актуальные даты, цены и билеты в реальном времени.</p>
    ${nextUp ? `<p class="hub-intro">Ближайшее событие: <a href="${esc(nextUp._url)}">${escText(ruTitle(nextUp.name))}</a>, ${formatDate(nextUp.dateFrom)}.</p>` : ''}
    <div class="results-head"><span class="results-count">Найдено: ${list.length}</span></div>
    ${list.length ? `<div class="grid" id="results">\n${cards}\n</div>` : hubEmpty()}
  </div>
</article>
${list.length ? HUB_STICKY : ''}`;
    const html = page({
      title: `${v.hall}: афиша и билеты | ТОП Афиша`,
      description: clipDesc(list.length
        ? `${v.hall}${v.city ? ', ' + v.city : ''}: ${nWord(list.length)}, в том числе ${list.slice(0, 3).map(s => s.name).join(', ')}. Даты, цены и билеты.`
        : `Афиша зала ${v.hall}${v.city ? ', ' + v.city : ''}: даты, цены и билеты на ближайшие мероприятия.`),
      canonical,
      head: crumb + `\n<script type="application/ld+json">${JSON.stringify(placeSchema)}</script>`,
      body,
      alt: venueAlt(v),
      match: false,
    });
    const dir = path.join(BRAND.outDir, 'venues', v.slug);
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  });
  return VENUE_REGISTRY.length;
}

/* ==================================================================== */
/* ========= Журнал культуры и досуга — независимая система ========= */
/* ==== новый слой рядом с сайтом билетов; не трогает существующее ==== */
/* ==================================================================== */
let MAGAZINE_ARTICLES = [];
let NEWS_ARTICLES = [];
let LANDING_PAGES = [];
let LANDING_REDIRECTS = [];

function parseFrontmatter(raw) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) return { meta: {}, body: raw };
  const meta = {};
  m[1].split(/\r?\n/).forEach(line => {
    const i = line.indexOf(':');
    if (i > -1) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  });
  return { meta, body: m[2] };
}

function mdToHtml(md) {
  const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = s => e(s)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return md.trim().split(/\r?\n\r?\n+/).map(b => {
    b = b.trim();
    if (/^### /.test(b)) return `<h3>${inline(b.slice(4))}</h3>`;
    if (/^## /.test(b)) return `<h2>${inline(b.slice(3))}</h2>`;
    if (/^# /.test(b)) return `<h2>${inline(b.slice(2))}</h2>`;
    if (/^> /.test(b)) return `<blockquote>${inline(b.replace(/^> ?/gm, ''))}</blockquote>`;
    if (/^([-*]) /.test(b)) return `<ul>${b.split(/\r?\n/).map(li => `<li>${inline(li.replace(/^[-*] /, ''))}</li>`).join('')}</ul>`;
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(b)) return `<figure>${inline(b)}</figure>`;
    return `<p>${inline(b)}</p>`;
  }).join('\n');
}

// Блок «Скоро в афише» для вечнозелёных статей: обновляется из фида при каждой сборке.
// frontmatter: related: section=Спектакли,Мюзиклы; name=свеч; desc=на русском; city=Хайфа
//              more: /plays/   (ссылка на все мероприятия по теме)
function parseRelated(str) {
  if (!str) return null;
  const r = {};
  str.split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) r[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  r.secs = r.section ? r.section.split(',').map(x => x.trim()) : null;
  r.nameRe = r.name ? new RegExp(r.name, 'i') : null;
  r.descRe = r.desc ? new RegExp(r.desc, 'i') : null;
  return r;
}
// האם מופע שייך לנושא של כתבה (בלי בדיקת תאריכים)
function relatedMatch(r, s) {
  const inSec = r.secs && r.secs.includes(s.section), inName = r.nameRe && r.nameRe.test(s.name);
  if ((r.secs || r.nameRe) && !inSec && !inName) return false;
  if (r.descRe && !r.descRe.test(s.name + ' ' + stripTags(s.description || ''))) return false;
  return true;
}

/* מדריכי המגזין (content/magazine/*.md) לקישורים פנימיים: עמוד מופע, עמוד קטגוריה, "Ещё в журнале".
   נטען לפני בניית עמודי המופעים. ids = המופעים בנושא, genres = ספירה לפי קטגוריה. */
let GUIDES = [];
function guideSlug(meta, f) { return meta.slug || slugify(meta.title || f.replace(/\.md$/, '')); }
function loadGuides(shows) {
  const dir = path.join(__dirname, 'content', 'magazine');
  if (!fs.existsSync(dir)) return 0;
  GUIDES = fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => {
    const { meta } = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    const slug = guideSlug(meta, f);
    const r = parseRelated(meta.related);
    const ids = new Set(), genres = {};
    if (r && (r.secs || r.nameRe || r.descRe || r.folder)) shows.forEach(s => { if (relatedMatch(r, s)) { ids.add(String(s.id)); const g = categorySlug(s.section); genres[g] = (genres[g] || 0) + 1; } });
    return { slug, url: '/magazine/' + slug + '/', title: meta.title || slug, date: meta.date || '', r, ids, genres };
  });
  return GUIDES.length;
}
// בעמוד מופע: עד 2 מדריכים שהמופע בנושא שלהם, הממוקד ביותר קודם
function showGuidesBlock(show) {
  const g = GUIDES.filter(x => x.ids.has(String(show.id))).sort((a, b) => a.ids.size - b.ids.size).slice(0, 2);
  return g.map(x => '<p class="show-guide">📖 Гид журнала: <a href="' + esc(x.url) + '">' + escText(x.title) + ' ›</a></p>').join('');
}
// בעמוד קטגוריה: מדריכים שהקטגוריה מוגדרת בהם, או עם 2 מופעים לפחות ו-25% מהמופעים שלהם בקטגוריה, עד 4
function genreGuidesBlock(slug, list, sections) {
  const ids = new Set(list.map(s => String(s.id)));
  const g = GUIDES.map(x => ({ x, n: [...x.ids].filter(i => ids.has(i)).length, own: !!(x.r && x.r.secs && x.r.secs.some(sec => sections[sec])) }))
    .filter(o => o.own || (o.n >= 2 && o.n / o.x.ids.size >= 0.25)).sort((a, b) => (b.own - a.own) || (b.n - a.n)).slice(0, 4).map(o => o.x);
  if (!g.length) return '';
  return '<p class="genre-guides">Стоит прочитать перед выбором: ' + g.map(x => '<a href="' + esc(x.url) + '">' + escText(x.title) + '</a>').join(' · ') + '</p>';
}
// בסוף כתבה: 3 כתבות מאותו תחום (חפיפה בקטגוריות), ואם חסר, החדשות ביותר
function moreGuidesBlock(slug) {
  const me = GUIDES.find(x => x.slug === slug);
  if (!me) return '';
  const score = o => Object.keys(me.genres).reduce((n, k) => n + Math.min(me.genres[k], o.genres[k] || 0), 0);
  const picks = GUIDES.filter(x => x.slug !== slug && x.r).map(x => ({ x, sc: score(x) }))
    .sort((a, b) => (b.sc - a.sc) || String(b.x.date).localeCompare(String(a.x.date))).slice(0, 3).map(o => o.x);
  if (!picks.length) return '';
  return '<h2>Ещё в журнале</h2><ul class="mag-more">' + picks.map(x => '<li><a href="' + esc(x.url) + '">' + escText(x.title) + '</a></li>').join('') + '</ul>';
}

function relatedBlock(meta, shows) {
  const r = parseRelated(meta.related);
  if (!r) return '';
  // min=N: только даты через N дней и позже (ранняя покупка)
  const today = r.min ? ymdStr(addDays(israelToday(), +r.min)) : ymdStr(israelToday());
  const h2 = r.min ? 'Стоит купить заранее' : 'Скоро в афише';
  const live = z => z.date >= today && !seanceSoldOut(z) && (!r.city || z.city === r.city);
  const hits = (shows || []).filter(s => {
    if (!s._url) return false;
    if (!relatedMatch(r, s)) return false;
    return (s.Seances || []).some(live);
  }).map(s => ({ s, next: (s.Seances || []).filter(live).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) }))
    .sort((a, b) => a.next[0].date.localeCompare(b.next[0].date))
    // для ранней покупки: одно мероприятие на дату и не больше 2 на категорию
    .filter(function (x) { if (!r.min) return true; const d = x.next[0].date, c = x.s.section; if (this.d.has(d) || (this.c[c] || 0) >= 2) return false; this.c[c] = (this.c[c] || 0) + 1; this.d.add(d); return true; }, { d: new Set(), c: {} })
    .slice(0, 6);
  const more = meta.more ? `<p><a href="${esc(meta.more)}">Все мероприятия по теме в афише ›</a></p>` : '';
  if (!hits.length) return `<h2>${h2}</h2><p>Сейчас в афише нет ближайших мероприятий по этой теме. Афиша обновляется каждый день.</p>${more}`;
  const dd = x => String(x || '').replace(/(\d)\s*[—–]\s*(\d)/g, '$1/$2').replace(/\s+[—–-]\s+|\s*[—–]\s*/g, ', ');  // בלי מקפים בתוכן (שמות מהפיד)
  // כרטיסים עם תמונה
  const items = hits.map(({ s, next }) => {
    const z = next[0];
    const n = next.length - 1;
    const extra = n > 0 ? `<span>и ещё ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'дата' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'даты' : 'дат')}</span>` : '';
    const name = dd(s.name);
    return `<article class="card">
<a class="card-media" href="${esc(s._url)}" aria-label="${esc(name)}"><img loading="lazy" src="${esc(s.image)}" alt="${esc(name)}"><span class="card-badge">${escText(s.section)}</span></a>
<div class="card-body"><h3 class="card-title"><a href="${esc(s._url)}">${escText(name)}</a></h3>
<p class="card-meta"><span class="ico-cal">${formatDate(z.date)}</span>${z.city ? `<span class="ico-pin">${escText(z.city)}</span>` : ''}${extra}</p>
<div class="card-foot"><span class="card-price">${priceLabel(s.priceMin, s.priceMax)}</span><a class="btn btn-primary" href="${esc(s._url)}">Подробнее и билеты</a></div></div>
</article>`;
  }).join('\n');
  return `<h2>${h2}</h2><p>${r.min ? `Мероприятия через ${r.min} дней и позже, по дате. Список обновляется каждый день.` : 'Ближайшие мероприятия по теме, по дате. Список обновляется каждый день.'}</p><div class="grid mag-cards">${items}</div>${more}`;
}

// תאריך עדכון אמיתי למדריכי המגזין: נשמר hash של רשימת "בקרוב בלוח" לכל כתבה.
// כשהרשימה משתנה, dateModified הוא היום. הקובץ נכתב רק עם MAG_STATE_WRITE=1 (ב-Action של סנכרון הפיד).
const MAG_STATE_FILE = path.join(__dirname, 'content', 'magazine-modified.json');
let MAG_STATE = null, MAG_STATE_DIRTY = false;
function magModified(slug, published, block, baseline) {
  if (!MAG_STATE) { try { MAG_STATE = JSON.parse(fs.readFileSync(MAG_STATE_FILE, 'utf8')); } catch (e) { MAG_STATE = {}; } }
  const h = require('crypto').createHash('md5').update(block).digest('hex').slice(0, 12);
  const prev = MAG_STATE[slug];
  let d;
  if (prev && prev.h === h) d = prev.d;
  else { d = prev ? ymdStr(israelToday()) : (baseline || published); MAG_STATE[slug] = { h, d }; MAG_STATE_DIRTY = true; }
  return d > published ? d : published;
}
function saveMagState() {
  if (!process.env.MAG_STATE_WRITE || !MAG_STATE_DIRTY) return;
  const sorted = {}; Object.keys(MAG_STATE).sort().forEach(k => { sorted[k] = MAG_STATE[k]; });
  fs.writeFileSync(MAG_STATE_FILE, JSON.stringify(sorted, null, 1) + '\n', 'utf8');
}

function loadMdArticles(shows) {
  const dir = path.join(__dirname, 'content', 'magazine');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => {
    const { meta, body } = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    const slug0 = guideSlug(meta, f);
    const rel = relatedBlock(meta, shows);
    const bodyHtml = mdToHtml(body) + rel + moreGuidesBlock(slug0);
    const date = meta.date || new Date().toISOString().slice(0, 10);
    const modified = rel ? magModified(slug0, date, rel) : date;
    return {
      slug: slug0,
      title: meta.title || 'Без названия',
      description: meta.description || stripTags(bodyHtml).slice(0, 155),
      date,
      updated: modified > date ? modified : undefined,
      schemaType: 'Article',
      author: meta.author || BRAND.nameHe,
      image: meta.image || '',
      bodyHtml,
    };
  });
}

// "с 26 по 28 ноября 2026" (без тире, правило проекта)
function weekendRange(a, b) {
  const [a1, a2] = formatDate(a).split(', ').pop().split(' ');
  const [b1, b2, b3] = formatDate(b).split(', ').pop().split(' ');
  return a2 === b2 ? `с ${a1} по ${b1} ${b2} ${b3}` : `с ${a1} ${a2} по ${b1} ${b2} ${b3}`;
}
function weekendArticle(shows) {
  const now = israelToday();
  const day = now.getDay();
  const toThu = (day >= 4) ? -(day - 4) : (4 - day);
  const thu = addDays(now, toThu);
  const wk = [ymdStr(thu), ymdStr(addDays(thu, 1)), ymdStr(addDays(thu, 2))];
  const wkSet = new Set(wk);
  const picks = shows.filter(s => (s.Seances || []).some(z => wkSet.has(z.date))).slice(0, 12);
  if (!picks.length) return null;
  const range = weekendRange(wk[0], wk[2]);
  const items = picks.map(s => {
    const se = (s.Seances || []).find(z => wkSet.has(z.date)) || {};
    const buy = seanceSoldOut(se) ? ' <span class="soldout">Билеты распроданы</span>'
      : ` <a class="mag-buy" href="${esc(affiliateUrl(se.link))}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored">Заказать билеты ›</a>`;
    return `<li><a href="${esc(s._url)}"><strong>${escText(s.name)}</strong></a> · ${formatDate(se.date)}${se.city ? ', ' + escText(se.city) : ''}${se.hall ? ' · ' + escText(se.hall) : ''}.${buy}</li>`;
  }).join('\n');
  return {
    slug: 'куда-пойти-на-выходных',
    title: `Куда пойти на выходных: мероприятия ${range}`,
    description: `Концерты, спектакли и мероприятия на ближайшие выходные в Израиле, ${range}. Даты, залы и билеты.`,
    date: ymdStr(now),
    author: BRAND.nameHe,
    image: (picks.find(s => s.image) || {}).image || '',
    bodyHtml: `<p>Мы собрали концерты, спектакли и мероприятия, которые проходят ${range}. У каждого указаны дата, город и зал, а билеты можно заказать прямо отсюда.</p>
<h2>Рекомендуем на выходные</h2>
<ul class="mag-picks">${items}</ul>
<p>Полный список всех мероприятий выходных смотрите на <a href="/афиша-на-выходные">странице афиши на выходные</a>.</p>`,
  };
}

// Гид для детей и семьи на выходные (авто, с разбивкой по городам)
const KIDS_SECTIONS = new Set(['Спектакли для детей', 'Музыка для детей', 'Час рассказа', 'Цирк', 'Парки и аттракции']);
function familyWeekendArticle(shows) {
  const now = israelToday();
  const day = now.getDay();
  const toThu = (day >= 4) ? -(day - 4) : (4 - day);
  const thu = addDays(now, toThu);
  const wk = [ymdStr(thu), ymdStr(addDays(thu, 1)), ymdStr(addDays(thu, 2))];
  const wkSet = new Set(wk);
  const picks = shows.filter(s => KIDS_SECTIONS.has(s.section) && (s.Seances || []).some(z => wkSet.has(z.date)));
  if (!picks.length) return null;
  const byCity = {};
  picks.forEach(s => {
    const se = (s.Seances || []).find(z => wkSet.has(z.date)) || {};
    const city = se.city || 'Другое';
    (byCity[city] = byCity[city] || []).push({ s, se });
  });
  const range = weekendRange(wk[0], wk[2]);
  const sections = Object.keys(byCity).sort((a, b) => a.localeCompare(b, 'ru')).map(city => {
    const items = byCity[city].map(({ s, se }) => {
      const buy = seanceSoldOut(se) ? ' <span class="soldout">Билеты распроданы</span>'
        : ` <a class="mag-buy" href="${esc(affiliateUrl(se.link))}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored">Заказать билеты ›</a>`;
      const when = `${formatDate(se.date)}${se.time ? ` в ${formatTime(se.time)}` : ''}`;
      return `<li><a href="${esc(s._url)}"><strong>${escText(s.name)}</strong></a> · <span class="mag-sect">${escText(s.section)}</span> · ${when}${se.hall ? ' · ' + escText(se.hall) : ''}.${buy}</li>`;
    }).join('\n');
    return `<h2>${escText(city)}</h2>\n<ul class="mag-picks">${items}</ul>`;
  }).join('\n');
  return {
    slug: 'детские-спектакли-на-выходные',
    redirectFrom: 'family-events-weekend',
    title: `Гид для детей и семьи на выходные ${range}`,
    description: `Все детские и семейные мероприятия на ближайшие выходные в Израиле (${range}), с разбивкой по городам. Актуальные даты и билеты.`,
    date: ymdStr(now),
    author: BRAND.nameHe,
    image: (picks.find(s => s.image) || {}).image || '',
    bodyHtml: `<p>Мы собрали детские и семейные мероприятия, которые проходят ${range}: спектакли, музыку для детей, цирк, час рассказа и аттракционы. Всё разбито по городам, чтобы вы быстро нашли вариант рядом с домом и заказали билеты.</p>\n${sections}\n<p>Полный список мероприятий выходных для всех возрастов смотрите на <a href="/афиша-на-выходные">странице афиши на выходные</a>. Ищете досуг в конкретном городе? Перейдите на <a href="/">главную страницу</a> и отфильтруйте по категории и городу.</p>`,
  };
}

// Вечнозелёный гид по залам — со ссылками на страницы залов
function venuesSeatingGuide() {
  const top = [...VENUE_REGISTRY].sort((a, b) => b.shows.length - a.shows.length).slice(0, 10);
  const venueLinks = top.map(v =>
    `<li><a href="${esc(v.url)}"><strong>${escText(v.hall)}</strong></a>${v.city ? ', ' + escText(v.city) : ''} · ${v.shows.length} ближайших мероприятий</li>`).join('\n');
  const image = (top[0] && (top[0].shows.find(s => s.image) || {}).image) || '';
  // Динамическая проверка доступности: если в зале есть активные мероприятия — ссылка; иначе — чистая вечнозелёная заметка
  const venueCTA = (kw, name) => { // не используется после удаления раздела о площадках
    const v = VENUE_REGISTRY.find(x => x.hall.includes(kw) && x.shows.length > 0);
    return v
      ? ` <a class="mag-buy" href="${esc(v.url)}">Смотреть все ближайшие мероприятия в ${escText(name)} (${v.shows.length}) ›</a>`
      : ` <span class="mag-note">В данный момент активных мероприятий в этом зале нет, но рекомендуем следить за анонсами предстоящих событий или посмотреть мероприятия в других центральных залах.</span>`;
  };
  const bodyHtml = `<p>От выбора места зависит, как вы увидите и услышите концерт или спектакль. Ниже общие принципы выбора мест и список залов, в которых сейчас больше всего мероприятий, со ссылками на их афиши.</p>

<h2>Принципы выбора места</h2>

<h3>Близко к сцене (первые ряды)</h3>
<p>Передние ряды дают камерное впечатление и максимальную близость к артисту, особенно подходят для сольных концертов, стендапа и танцевальных шоу. Минус: иногда крутой угол обзора, а в больших залах сложно охватить всю картину.</p>

<h3>Центр зала (средние ряды)</h3>
<p>Как правило, лучший баланс: удобный угол обзора, оптимальное расстояние до сцены, а на концертах обычно и лучший звук. Рекомендуемый выбор для большинства мероприятий.</p>

<h3>Балкон и задние ряды</h3>
<p>Дают общий широкий обзор сцены по более доступной цене и отлично подходят для мюзиклов, оперы и масштабных визуальных шоу, где важно видеть всю картину. В залах с амфитеатром видно прекрасно и сверху.</p>

<h2>Ведущие залы у нас</h2>
<p>Нажмите на любой зал, чтобы увидеть его полную ближайшую афишу:</p>
<ul class="mag-picks">${venueLinks}</ul>
<p>Ищете конкретное мероприятие? Зайдите на <a href="/">главную страницу</a> и отфильтруйте по залу, городу или дате. Есть вопросы об отмене, ценах или получении билетов? Ответы есть в <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">гиде по частым вопросам</a>.</p>`;
  return {
    slug: 'гид-по-залам-где-лучше-сидеть',
    redirectFrom: 'venues-seating-guide',
    schemaType: 'Article',
    title: 'Гид по залам: как выбрать места в залах Израиля',
    description: 'Как выбрать места на концерте или спектакле: первые ряды, центр зала или балкон, и залы Израиля с самой большой афишей.',
    date: '2026-08-15',
    author: BRAND.nameHe,
    image,
    bodyHtml,
  };
}

function magArticlePage(a) {
  const canonical = `${BRAND.domain}${a.url}`;
  const crumb = breadcrumbSchema([
    { name: 'Главная', url: BRAND.domain + '/' },
    { name: 'Журнал', url: BRAND.domain + '/magazine/' },
    { name: a.title, url: canonical },
  ]);
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': a.schemaType || 'NewsArticle',
    headline: a.title,
    description: a.description,
    datePublished: a.date,
    dateModified: a.updated || a.date,
    image: a.image || undefined,
    author: { '@type': 'Organization', name: BRAND.nameHe, url: BRAND.domain },
    publisher: { '@type': 'Organization', name: BRAND.nameHe, url: BRAND.domain, logo: { '@type': 'ImageObject', url: BRAND.domain + '/assets/logo.svg' } },
    mainEntityOfPage: canonical,
  };
  // Схема FAQPage для страниц вопросов и ответов (Rich Snippets)
  const faqSchema = (a.faq && a.faq.length) ? {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: a.faq.map(f => ({
      '@type': 'Question', name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.aText || String(f.a || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() },
    })),
  } : null;
  const body = `
<article class="mag-article">
  <div class="wrap mag-wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <a href="/magazine/">Журнал</a> <span>›</span> <span class="current">${escText(a.title)}</span></nav>
    <h1 class="mag-title">${escText(a.title)}</h1>
    <p class="mag-byline">${escText(a.author)} · ${a.updated ? 'Обновлено ' + formatDate(a.updated) : formatDate(a.date)}</p>
    ${a.image ? `<figure class="mag-hero"><img src="${esc(a.image)}" alt="${esc(a.title)}"></figure>` : ''}
    <div class="mag-body rte">${a.bodyHtml}</div>
    <p class="mag-back"><a href="/magazine/">‹ Назад в журнал</a></p>
  </div>
</article>`;
  const html = page({
    title: `${a.title} | Журнал ТОП Афиша`,
    description: a.description,
    canonical,
    head: crumb + `\n<script type="application/ld+json">${JSON.stringify(articleSchema)}</script>` + (faqSchema ? `\n<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>` : '') + (a.image ? `\n<meta property="og:image" content="${esc(a.image)}">` : ''),
    body,
  });
  const dir = path.join(BRAND.outDir, 'magazine', a.slug);
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
}

// Вечнозелёный лонгрид: фестивали и главные события 2027 (First-mover SEO)
function festivals2027Article(shows) {
  const linkV = (kw, label) => {
    const v = VENUE_REGISTRY.find(x => x.hall.includes(kw) && x.shows.length > 0);
    return v ? `<a href="${esc(v.url)}">${escText(label)}</a>` : `<strong>${escText(label)}</strong>`;
  };
  // CRO: мероприятия 2027 с прямой кнопкой покупки в кассу (без захода на страницу мероприятия)
  const is2027 = s => String(s.date).slice(0, 4) === '2027';
  const first2027 = sh => (sh.Seances || []).filter(is2027).map(s => s.date).sort()[0] || '';
  const s2027 = (shows || []).filter(sh => (sh.Seances || []).some(is2027))
    .sort((a, b) => first2027(a).localeCompare(first2027(b)));
  const buyCard = (show) => {
    const ses = (show.Seances || []).filter(is2027);
    const se = ses.filter(s => s.link).sort((a, b) => String(a.date).localeCompare(b.date))[0] || ses[0] || {};
    const buyUrl = se.link ? affiliateUrl(se.link) : show._url;
    const cities = [...new Set(ses.map(s => s.city).filter(Boolean))];
    const cityText = cities.slice(0, 2).join(' · ') + (cities.length > 2 ? ' и др.' : '');
    return `<article class="card">
    <a class="card-media" href="${esc(buyUrl)}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored" aria-label="${esc(show.name)}">
      <img loading="lazy" src="${esc(show.image)}" alt="${esc(show.name)}">
      <span class="card-badge">${escText(show.section)}</span>
    </a>
    <div class="card-body">
      <h3 class="card-title"><a href="${esc(buyUrl)}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored">${escText(show.name)}</a></h3>
      <p class="card-meta"><span class="ico-cal">${formatDate(se.date)}</span>${cityText ? `<span class="ico-pin">${escText(cityText)}</span>` : ''}</p>
      <div class="card-foot">
        <span class="card-price">${priceLabel(show.priceMin, show.priceMax)}</span>
        <a class="btn btn-primary" href="${esc(buyUrl)}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored">Заказать сейчас</a>
      </div>
    </div>
  </article>`;
  };
  const grid2027 = s2027.length
    ? `<h2>Все мероприятия 2027 года, заказ прямо сейчас</h2>\n<p>${s2027.length} мероприятий уже открыты для заказа. Выберите событие и нажмите «Заказать сейчас», чтобы сразу перейти к безопасной покупке.</p>\n<div class="grid">\n${s2027.map(buyCard).join('\n')}\n</div>`
    : '';
  const image = (s2027.find(s => s.image) || VENUE_REGISTRY.flatMap(v => v.shows).find(s => s.image) || {}).image || '';
  // Сезоны 2027 по данным фида (по дате первого показа в 2027), без утверждений, которых нет в фиде
  const SEASONS = [
    { h: 'Зима 2027: январь и февраль', m: ['01', '02'] },
    { h: 'Весна 2027: март, апрель и май', m: ['03', '04', '05'] },
    { h: 'Лето 2027: июнь, июль и август', m: ['06', '07', '08'] },
    { h: 'Осень 2027: сентябрь, октябрь и ноябрь', m: ['09', '10', '11'] },
  ];
  const seasonHtml = SEASONS.map(z => {
    const list = s2027.filter(sh => z.m.includes(first2027(sh).slice(5, 7)));
    if (!list.length) return '';
    const secs = {};
    list.forEach(sh => { if (sh.section) secs[sh.section] = (secs[sh.section] || 0) + 1; });
    const top = Object.entries(secs).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${escText(k.charAt(0).toLowerCase() + k.slice(1))} (${v})`).join(', ');
    const ex = list.slice(0, 3).map(sh => `<a href="${esc(sh._url)}">${escText(String(sh.name).split(/ [—–-] /)[0].trim())}</a>`).join(', ');
    return `<h3>${z.h}</h3>\n<p>В этот сезон в афише уже ${list.length} ${ruPlural(list.length, 'мероприятие', 'мероприятия', 'мероприятий')}. Больше всего: ${top}. Первые в календаре: ${ex}.</p>`;
  }).join('\n');
  const fests = s2027.filter(sh => /фестивал/i.test(sh.name || ''));
  const festHtml = fests.length
    ? `<h2>Фестивали 2027 в афише</h2>\n<p>Мероприятия 2027 года, в названии которых есть слово «фестиваль»:</p>\n<ul class="mag-picks">${fests.slice(0, 15).map(sh => `<li><a href="${esc(sh._url)}"><strong>${escText(sh.name)}</strong></a> · ${formatDate(first2027(sh))}</li>`).join('\n')}</ul>`
    : '';
  const bodyHtml = `<p>В афише 2027 года уже ${s2027.length} ${ruPlural(s2027.length, 'мероприятие', 'мероприятия', 'мероприятий')}, и список пополняется по мере того, как касса открывает новые даты. Ниже обзор года по сезонам и фестивалям, все мероприятия с кнопкой заказа и советы по покупке билетов. Все даты и залы взяты из данных кассы.</p>

<h2>2027 год по сезонам</h2>
${seasonHtml}

${festHtml}

${grid2027}

<h2>Советы по покупке билетов на 2027</h2>
<ul class="mag-picks">
  <li><strong>Бронируйте заранее:</strong> при раннем заказе больше выбор мест.</li>
  <li><strong>Сравните даты и города:</strong> многие мероприятия проходят в нескольких городах и в разные дни.</li>
  <li><strong>Изучите схему зала:</strong> перед покупкой посмотрите, где расположены ряды. Поможет наш <a href="/magazine/${encodeURI('гид-по-залам-где-лучше-сидеть')}/">гид по залам</a>.</li>
  <li><strong>Проверьте правила отмены:</strong> они описаны в <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">частых вопросах о покупке билетов</a>.</li>
</ul>

<p>Подборку главных событий года по категориям смотрите в статье <a href="/magazine/${encodeURI('лучшие-концерты-и-события-2027')}/">лучшие концерты и события 2027</a>, а полный список в <a href="/афиша-2027">афише 2027</a>. Поклонники конкретного артиста могут следить за датами через <a href="/артисты/">список артистов</a>.</p>`;
  return {
    slug: 'фестивали-и-главные-события-2027',
    schemaType: 'Article',
    title: 'Фестивали и главные события 2027 года: календарь и билеты',
    description: 'Фестивали и главные события 2027 года в Израиле: обзор по сезонам, все мероприятия года с датами и билетами, советы по покупке.',
    date: '2026-08-31',
    author: BRAND.nameHe,
    image,
    bodyHtml,
  };
}

// Редакторский лонгрид на основе данных: обязательные концерты 2027 из текущей афиши
function mustSee2027Article(shows) {
  // Обновляется при каждой сборке из фида: только мероприятия с сеансами в 2027 году.
  // Весь текст без конкретных утверждений, которых нет в фиде (имена берутся из самих списков).
  const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const first2027 = (s) => [...(s.Seances || [])].filter(x => String(x.date || '').startsWith('2027'))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  const all = shows.map(s => ({ s, se: first2027(s) })).filter(x => x.se)
    .sort((a, b) => String(a.se.date).localeCompare(String(b.se.date)));
  const itemLi = ({ s, se }) => {
    const buy = seanceSoldOut(se) ? ' <span class="soldout">Билеты распроданы</span>'
      : (se.link ? ` <a class="mag-buy" href="${esc(affiliateUrl(se.link))}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored">Заказать билеты ›</a>` : '');
    return `<li><a href="${esc(s._url)}"><strong>${escText(s.name)}</strong></a>${se.hall ? ' · ' + escText(se.hall) : ''} · ${formatDate(se.date)}.${buy}</li>`;
  };
  const used = new Set();
  const pick = (test, limit) => {
    const out = [];
    for (const x of all) {
      if (out.length >= limit) break;
      if (used.has(x.s._url) || !test(x.s)) continue;
      used.add(x.s._url); out.push(x);
    }
    return out;
  };
  const sec = (names) => (s) => names.includes(s.section);
  const nameHas = (kws) => (s) => kws.some(k => (s.name || '').includes(k));
  const list = (arr) => arr.length
    ? `<ul class="mag-picks">${arr.map(itemLi).join('\n')}</ul>`
    : `<p>Список постоянно обновляется. Все мероприятия этой категории смотрите в <a href="/афиша-2027">афише 2027</a>.</p>`;
  const names = (arr, n) => arr.slice(0, n).map(x => `«${escText(String(x.s.name).split(/ [—–-] /)[0].trim())}»`).join(', ');

  const ballet = pick(s => sec(['Балет и танец', 'Опера'])(s) || nameHas(['Эйфман', 'Malevo', 'Beatles'])(s), 12);
  const concerts = pick(sec(['Концерты в Израиле', 'Рок концерты']), 10);
  const theater = pick(sec(['Спектакли', 'Мюзиклы']), 10);
  const classical = pick(sec(['Концерты классической музыки']), 10);
  const jazz = pick(sec(['Джаз концерты']), 8);
  const kids = pick(sec(['Спектакли для детей', 'Музыка для детей', 'Цирк']), 8);
  const standup = pick(sec(['Стенд ап']), 6);

  const byMonth = new Array(12).fill(0);
  all.forEach(x => { byMonth[Number(String(x.se.date).slice(5, 7)) - 1]++; });
  const monthsHtml = byMonth.map((n, i) => n ? `<li>${MONTHS[i][0].toUpperCase() + MONTHS[i].slice(1)} 2027: ${n}</li>` : '').join('');
  const cities = new Set(all.map(x => x.se.city).filter(Boolean)).size;
  const say = (arr, text) => arr.length ? `<p>${text}</p>` : '';

  const bodyHtml = `<p>В афише 2027 года уже ${all.length} ${ruPlural(all.length, 'мероприятие', 'мероприятия', 'мероприятий')} в ${cities} ${cities % 10 === 1 && cities % 100 !== 11 ? 'городе' : 'городах'} Израиля, и список пополняется каждый день. Ниже собраны ближайшие события 2027 по категориям: балет и гастроли, концерты, театр и мюзиклы, классика, джаз, детские спектакли и стендап. У каждого указаны зал и дата первого показа в 2027 году, а билеты можно заказать прямо отсюда.</p>

<h2>Балет, танец и международные гастроли</h2>
${say(ballet, `Танцевальные постановки и гастроли, которые открывают 2027 год. Среди первых в списке ${names(ballet, 2)}.`)}
${list(ballet)}

<h2>Концерты 2027 в Израиле</h2>
${say(concerts, `Ближайшие концерты 2027 года, в том числе ${names(concerts, 2)}. Даты и залы указаны по данным кассы.`)}
${list(concerts)}

<h2>Театр и мюзиклы</h2>
${say(theater, `Спектакли и мюзиклы с показами в 2027 году. Первые в календаре: ${names(theater, 2)}.`)}
${list(theater)}

<h2>Классическая музыка</h2>
${say(classical, `Симфонические и камерные концерты сезона 2027, начиная с ${names(classical, 1)}.`)}
${list(classical)}

<h2>Джаз</h2>
${list(jazz)}

<h2>Детские спектакли</h2>
${say(kids, `Семейные постановки и детские спектакли с показами в 2027 году.`)}
${list(kids)}

<h2>Стендап</h2>
${list(standup)}

<h2>Сколько мероприятий в каждом месяце 2027</h2>
<p>Число мероприятий, у которых первый показ в 2027 году приходится на этот месяц:</p>
<ul>${monthsHtml}</ul>

<h2>Почему стоит бронировать билеты уже сейчас</h2>
<p>При раннем заказе больше выбор мест: центр зала для лучшего звука или передние ряды. Перед покупкой загляните в наш <a href="/magazine/${encodeURI('гид-по-залам-где-лучше-сидеть')}/">гид по залам</a> и в <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">частые вопросы о покупке билетов</a>.</p>
<p>Полный список всех событий смотрите в <a href="/афиша-2027">афише 2027</a>, а фестивали года в статье <a href="/magazine/${encodeURI('фестивали-и-главные-события-2027')}/">гид по фестивалям 2027</a>. На <a href="/">главной странице</a> можно отфильтровать афишу по артисту, залу, городу и дате.</p>`;

  const featured = [...ballet, ...concerts, ...theater, ...classical].find(x => x.s.image);
  return {
    slug: 'лучшие-концерты-и-события-2027',
    schemaType: 'Article',
    title: 'Лучшие концерты и события 2027 года: полный гид по культурному сезону',
    description: `Концерты и события 2027 в Израиле: ${all.length} ${ruPlural(all.length, 'мероприятие', 'мероприятия', 'мероприятий')} по категориям, балет, концерты, театр, классика, джаз и детские спектакли, с датами, залами и билетами.`,
    date: '2026-08-31',
    author: BRAND.nameHe,
    image: featured ? featured.s.image : '',
    bodyHtml,
  };
}

// Вечнозелёная страница вопросов и ответов (FAQ) — на основе официальных правил кассы
function faqArticle(shows) {
  const faq = [
    { q: 'Когда и как я получу билеты после заказа?', a: `На большинство мероприятий билеты электронные, со штрихкодом. Сразу после оплаты на указанный email приходит подтверждение заказа с кнопкой «Ваши билеты», при этом сами штрихкоды открываются в день мероприятия. Кроме того, за день до мероприятия ссылка на электронные билеты приходит SMS-сообщением на телефон, указанный в заказе. В любой момент билеты можно открыть и в разделе «Мои заказы» на сайте кассы. Физический самовывоз не требуется.` },
    { q: 'Как заказать и оплатить, можно ли разбить на платежи?', a: `На странице мероприятия нажмите «Купить билеты». Есть два вида билетов: с местами, где вы выбираете кресло на схеме зала, или свободные, где вы выбираете количество билетов. Оплата возможна кредитной картой на сайте или по телефону, а также наличными в банке или банковским переводом. Страница оплаты надёжно защищена и зашифрована, а данные карты не сохраняются в системе. Оплату кредитной картой можно разбить на беспроцентные платежи.` },
    { q: 'Какова политика отмены и возврата средств?', a: `Отменить заказ по собственной инициативе можно не позднее чем за <strong>8 календарных дней</strong> до даты мероприятия. Например, если мероприятие состоится 9-го числа, последний день отмены 1-е число. При возврате денег удерживается комиссия за отмену в размере <strong>5% стоимости заказа, но не более 100 шекелей</strong>. Изменение даты, количества билетов или мест выполняется через полную отмену прежнего заказа и оформление нового.` },
    { q: 'Что будет с билетами, если мероприятие отменили или перенесли?', a: `Касса уведомит вас по контактным данным, указанным в заказе. В разделе «Мои заказы» можно согласиться с изменениями или отменить заказ. При отмене или изменении мероприятия организатором <strong>полная сумма заказа возвращается</strong>.` },
    { q: 'Я не смог попасть на мероприятие. Вернут ли мне деньги?', a: `Если мероприятие состоялось по плану, а вы не посетили его по собственной инициативе, стоимость неиспользованных билетов не возвращается.` },
    { q: 'Есть ли скидки для военных, студентов или пенсионеров?', a: `Все виды билетов и цены, включая льготные категории, когда они предлагаются на конкретное мероприятие, показаны прямо на странице покупки билетов этого мероприятия. Информация на сайте едина для всех покупателей, поэтому рекомендуем проверить нужную страницу мероприятия в <a href="/">афише</a>: там отображаются все актуальные варианты билетов и цен.` },
    { q: 'Я сделал заказ, но не получил подтверждение на email, что делать?', a: `Подтверждение отправляется автоматически сразу после оплаты. Если вы его не видите во «Входящих», проверьте папку «Спам» или «Нежелательная почта». Возможно также, что при оформлении был указан неверный адрес. В этом случае зайдите в раздел «Мои заказы» и вышлите купон себе повторно.` },
    { q: 'Можно ли внести изменения в заказ?', a: `Данные получателя билетов можно изменить не позднее чем за <strong>24 часа</strong> до начала мероприятия через раздел «Мои заказы», либо просто переслать подтверждение заказа другому человеку. Смена мест в уже оплаченном заказе выполняется через отмену прежнего заказа и оформление нового.` },
    { q: 'По каким вопросам стоит звонить в службу поддержки?', a: `Вся информация о мероприятиях и билетах доступна на сайте в режиме реального времени: даты, места проведения, цены и наличие. Операторы не являются справочной службой: телефон предназначен в первую очередь для оплаты уже оформленного заказа или для его отмены. Перед звонком рекомендуем изучить страницу мероприятия, <a href="/артисты/">список артистов</a> или <a href="/">полную афишу</a>.` },
  ];
  const bodyHtml = `<p>Мы собрали для вас ответы на самые частые вопросы о покупке билетов, их получении, отменах и возвратах, на основе официальных правил системы бронирования. Так вы сможете заказывать с уверенностью и точно знать, чего ожидать на каждом этапе.</p>
${faq.map(f => `<details class="faq-item"><summary>${escText(f.q)}</summary><div class="faq-answer">${f.a}</div></details>`).join('\n')}
<p class="faq-foot">Не нашли ответ на свой вопрос? Вся актуальная информация по каждому мероприятию, включая цены, даты и наличие, находится на странице самого мероприятия в <a href="/">афише</a>.</p>`;
  return {
    slug: 'частые-вопросы-о-покупке-билетов',
    schemaType: 'Article',
    faq,
    title: 'Частые вопросы о покупке билетов на мероприятия',
    description: 'Всё, что нужно знать о покупке билетов, их получении, политике отмен и возвратов, скидках и связи со службой поддержки — по официальным правилам кассы.',
    date: '2026-08-20',
    author: BRAND.nameHe,
    image: '',
    bodyHtml: bodyHtml + relatedBlock({ related: 'min=30' }, shows),
  };
}

// Целевая страница для конверсий: спектакли на Хануку 2026 (по официальному тегу folder="hanukkah")
function hanukkah2026Article(shows) {
  const picks = shows.filter(s => (s.filters || []).some(f => f && f.folder === 'hanukkah'))
    .sort((a, b) => String(a.dateFrom || '').localeCompare(String(b.dateFrom || '')));
  if (!picks.length) return null;
  const grid = `<div class="grid">\n${picks.map(showCard).join('\n').replace(/Подробнее и билеты/g, 'Заказать билеты')}\n</div>`;
  const bodyHtml = `<p class="mag-lead">Ханука приближается, а с ней и ежегодный вызов, знакомый каждому родителю: как выбрать детям спектакль и не потратить часы на поиски? Мы собрали в одном месте постановки, мюзиклы и детские спектакли Хануки 2026.</p>
<p>Здесь все шоу разложены по датам, городам и залам по всей стране. На большинство мероприятий билеты электронные и приходят на телефон.</p>
<p><strong>Совет:</strong> если у вас есть любимая дата и удобное время, закажите заранее: при раннем заказе больше выбор мест.</p>
<p>Листайте вниз, выберите спектакль для ваших детей и закажите билеты.</p>
${grid}`;
  return {
    slug: 'спектакли-ханука-2026',
    title: 'Спектакли на Хануку 2026: полный гид по лучшим детским шоу Израиля',
    description: 'Спектакли и представления на Хануку 2026 для детей в Израиле: постановки, мюзиклы и детские спектакли по датам, городам и залам, с билетами онлайн.',
    date: ymdStr(israelToday()),
    author: BRAND.nameHe,
    image: (picks.find(s => s.image) || {}).image || '',
    bodyHtml,
  };
}

// Целевая страница для конверсий: спектакли на Суккот 2026 (по тегу folder="sukkot")
function sukkot2026Article(shows) {
  const picks = shows.filter(s => (s.filters || []).some(f => f && f.folder === 'sukkot'))
    .sort((a, b) => String(a.dateFrom || '').localeCompare(String(b.dateFrom || '')));
  if (!picks.length) return null;
  const grid = `<div class="grid">\n${picks.map(showCard).join('\n').replace(/Подробнее и билеты/g, 'Заказать билеты')}\n</div>`;
  const bodyHtml = `<p class="mag-lead">Праздник Суккот приближается, а с ним длинные каникулы холь ха-моэд и вызов, знакомый каждому родителю: как наполнить дни качественными и незабываемыми впечатлениями для детей и не потратить часы на поиски? Мы сделали за вас всю тяжёлую работу. Отобрали, выбрали и собрали в одном месте самые масштабные постановки, мюзиклы и лучшие детские спектакли Суккота 2026.</p>
<p>Вместо того чтобы прыгать между десятками запутанных сайтов, здесь вы найдёте все шоу, разложенные ясно, по датам, городам и залам по всей стране. С безопасной покупкой, без сбоев и электронными билетами, которые приходят прямо вам на телефон, организовать семейный выход в праздник ещё никогда не было так просто.</p>
<p><strong>Совет:</strong> если у вас есть любимая дата и удобное время, закажите заранее: при раннем заказе больше выбор мест.</p>
<p>Листайте вниз, выберите идеальный спектакль для ваших детей, закажите билеты и обеспечьте себе Суккот, полный волшебства, спокойствия и настоящего семейного времени.</p>
${grid}`;
  return {
    slug: 'спектакли-суккот-2026',
    title: 'Спектакли на Суккот 2026: полный гид по лучшим детским шоу Израиля',
    description: 'Полный гид по спектаклям и представлениям на Суккот 2026 для детей в Израиле: большие постановки, мюзиклы и детские спектакли на холь ха-моэд по датам, городам и залам, с безопасной покупкой билетов.',
    date: ymdStr(israelToday()),
    author: BRAND.nameHe,
    image: (picks.find(s => s.image) || {}).image || '',
    bodyHtml,
  };
}

function buildMagazine(shows) {
  const mdArticles = loadMdArticles(shows);
  const generated = [hanukkah2026Article(shows), sukkot2026Article(shows), weekendArticle(shows), familyWeekendArticle(shows), venuesSeatingGuide(), festivals2027Article(shows),mustSee2027Article(shows), faqArticle(shows)].filter(Boolean);
  // гиды из фида: дата обновления по изменению набора ссылок (как в md-статьях)
  generated.forEach(a => {
    if (a.schemaType !== 'Article' || a.updated) return;
    const links = [...new Set((a.bodyHtml.match(/href="[^"]+"/g) || []))].sort().join('|');
    const m = magModified(a.slug, a.date, links, ymdStr(israelToday()));
    if (m > a.date) a.updated = m;
  });
  saveMagState();
  const genSlugs = new Set(generated.map(a => a.slug));
  let articles = [...generated, ...mdArticles.filter(a => !genSlugs.has(a.slug))];
  const lastDate = a => a.updated || a.date || '';
  articles.sort((a, b) => String(lastDate(b)).localeCompare(String(lastDate(a))));

  const used = new Set();
  articles.forEach(a => {
    let s = a.slug || 'article';
    if (used.has(s)) s += '-2';
    used.add(s);
    a.slug = s;
    a.url = `/magazine/${s}/`;
  });

  MAGAZINE_REDIRECTS = articles.filter(a => a.redirectFrom).map(a => ({ from: a.redirectFrom, to: a.slug }));

  articles.forEach(magArticlePage);

  const magCard = a => `
    <article class="mag-card">
      <a class="mag-card-media" href="${esc(a.url)}">${a.image ? `<img loading="lazy" src="${esc(a.image)}" alt="${esc(a.title)}">` : ''}</a>
      <div class="mag-card-body">
        <span class="mag-card-date">${a.updated ? 'Обновлено ' + formatDate(a.updated) : formatDate(a.date)}</span>
        <h3 class="mag-card-title"><a href="${esc(a.url)}">${escText(a.title)}</a></h3>
        <p class="mag-card-desc">${escText(a.description)}</p>
        <a class="mag-card-link" href="${esc(a.url)}">Читать далее ›</a>
      </div>
    </article>`;
  // חלוקת עמוד המגזין: מדריכים, ילדים ומשפחה, ומה קורה בקרוב (כתבות עם תאריך או לוח)
  const magGroupOf = a => /детск|ханука|суккот/.test(a.slug) ? 'kids' : /202\d|выходн/.test(a.slug) ? 'soon' : 'guides';
  const magGroups = [['guides', 'Статьи и гиды'], ['kids', 'Дети и семья'], ['soon', 'Скоро в Израиле']]
    .map(([id, name]) => ({ id, name, list: articles.filter(a => magGroupOf(a) === id) })).filter(g => g.list.length);
  articles.forEach(a => { a.evergreen = magGroupOf(a) !== 'soon' && a.schemaType === 'Article' && !/частые-вопросы/.test(a.slug); });
  const idxBody = `
<article class="hub mag-index">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <span class="current">Журнал</span></nav>
    <h1 class="hub-title">Журнал культуры и досуга</h1>
    <p class="hub-intro">Гиды по досугу, рекомендации на выходные и статьи о культуре от ТОП Афиша. Всё самое интересное о концертах, спектаклях и культурной жизни Израиля.</p>
    <nav class="mag-jump">${magGroups.map(g => `<a href="#${g.id}">${g.name}</a>`).join('')}<a href="/magazine/news/">Новости</a></nav>
    ${magGroups.map(g => `<h2 class="mag-section-title" id="${g.id}">${g.name}</h2>
    <div class="mag-grid">${g.list.map(magCard).join('\n')}</div>`).join('\n')}
    ${LANDING_PAGES.length ? `<h2 class="mag-section-title">Популярные подборки</h2>
    <div class="mag-grid">${LANDING_PAGES.map(p => `
      <article class="mag-card">
        <a class="mag-card-media" href="${esc(p.url)}">${p.image ? `<img loading="lazy" src="${esc(p.image)}" alt="${esc(p.title)}">` : ''}</a>
        <div class="mag-card-body">
          <span class="mag-card-date">${formatDate(ymdStr(israelToday()))}</span>
          <h3 class="mag-card-title"><a href="${esc(p.url)}">${escText(p.title)}</a></h3>
          <p class="mag-card-desc">${escText(p.description)}</p>
          <a class="mag-card-link" href="${esc(p.url)}">Читать далее ›</a>
        </div>
      </article>`).join('\n')}</div>` : ''}
  </div>
</article>`;
  const idxHtml = page({
    title: 'Журнал культуры и досуга | ТОП Афиша',
    description: 'Гиды по досугу, рекомендации на выходные и статьи о культуре. Журнал ТОП Афиша.',
    canonical: BRAND.domain + '/magazine/',
    head: breadcrumbSchema([{ name: 'Главная', url: BRAND.domain + '/' }, { name: 'Журнал', url: BRAND.domain + '/magazine/' }]),
    body: idxBody,
  });
  const md = path.join(BRAND.outDir, 'magazine');
  ensureDir(md);
  fs.writeFileSync(path.join(md, 'index.html'), idxHtml, 'utf8');

  MAGAZINE_ARTICLES = articles;
  return articles.length;
}

/* ===================== Движок новостей и обновлений (News Engine) =====================
   Независимый слой: короткие редакторские новостные заметки о культурной сцене,
   привязанные к данным фида, чтобы ссылки были живыми, а информация — настоящей. */

function newsPubDay(s) { return String(s.pubDate || '').slice(0, 10); }
function firstSentenceRu(txt) {
  const t = String(txt || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const m = t.match(/^(.{30,190}?[.!?…])(\s|$)/);
  return m ? m[1].trim() : (t.length > 170 ? t.slice(0, 167).trim() + '…' : t);
}
function newsKicker(section) {
  const s = section || '';
  if (/дет|цирк|сказ|семь/i.test(s)) return 'Новости для детей и семьи';
  if (/стендап|развлеч|комеди/i.test(s)) return 'Новости эстрады';
  if (/танц|балет/i.test(s)) return 'Новости танца';
  if (/классич|оркестр|опер|барокко/i.test(s)) return 'Новости классической музыки';
  if (/мюзикл|театр|спектакл|пьес/i.test(s)) return 'Новости театра';
  return 'Новости музыки';
}
function firstUpcomingSeance(s) {
  const today = ymdStr(israelToday());
  const list = [...(s.Seances || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return list.find(z => String(z.date) >= today && z.link) || list.find(z => z.link) || list[0] || {};
}

function newsItems(shows) {
  const items = [];
  const withPub = shows.filter(s => s.pubDate && s.image && (s.Seances || []).length);
  if (!withPub.length) return items;
  const maxPub = withPub.reduce((m, s) => newsPubDay(s) > m ? newsPubDay(s) : m, '0000-00-00');
  const thr = new Date(maxPub + 'T00:00:00'); thr.setDate(thr.getDate() - 21);
  const thrStr = ymdStr(thr);
  const fresh = withPub
    .filter(s => newsPubDay(s) >= thrStr)
    .sort((a, b) => String(b.pubDate).localeCompare(String(a.pubDate)))
    .slice(0, 12);

  for (const s of fresh) {
    const se = firstUpcomingSeance(s);
    const kicker = newsKicker(s.section);
    const city = se.city ? ` в ${se.city}` : '';
    const tpls = [
      `${s.name} выходит на сцену${city}: билеты уже в продаже`,
      `Анонс: ${s.name} приезжает${city}`,
      `${s.name} — старт продаж билетов${city}`,
    ];
    const title = tpls[Number(s.id || 0) % tpls.length];
    const lede = firstSentenceRu(s.announce || s.description) || `${s.name} присоединяется к нашей обновляемой афише.`;
    const when = se.date ? `${formatDate(se.date)}${se.time ? ` в ${formatTime(se.time)}` : ''}` : '';
    const venue = se.hall ? escText(se.hall + (se.city ? `, ${se.city}` : '')) : (se.city ? escText(se.city) : '');
    const v = VENUE_REGISTRY.find(x => se.hall && x.hall === se.hall && x.shows.length > 0);
    const venueHtml = v ? `<a href="${esc(v.url)}">${venue}</a>` : venue;
    const buy = seanceSoldOut(se) ? '<span class="soldout">Билеты распроданы</span>'
      : (se.link ? `<a class="news-cta" href="${esc(affiliateUrl(se.link))}" data-start="${esc(seanceStart(se))}" target="_blank" rel="noopener sponsored">Заказать билеты ›</a>` : '');
    const bodyHtml = `<p class="news-lede">${escText(lede)}</p>
<p>${venueHtml ? `Мероприятие пройдёт в ${venueHtml}` : 'Мероприятие'}${when ? ` — ${escText(when)}` : ''}, и билеты уже открыты для бронирования. Все даты, цены и выбор мест — на полной странице мероприятия: <a href="${esc(s._url)}"><strong>${escText(s.name)}</strong></a>.</p>
<p>${buy}</p>
<p class="news-related">Ещё по теме: <a href="/">полная афиша</a> · <a href="/magazine/">все статьи журнала</a></p>`;
    items.push({
      slug: capSlugBytes(slugify(s.name), 150),
      kicker,
      title,
      date: newsPubDay(s),
      description: `${kicker}: ${lede}`.slice(0, 155),
      image: s.image,
      bodyHtml,
    });
  }

  const c2027 = shows.filter(s => (s.Seances || []).some(z => String(z.date).startsWith('2027'))).length;
  if (c2027 >= 3) {
    items.unshift({
      slug: 'афиша-2027-открыта',
      kicker: 'Горячая тема',
      title: `Афиша 2027 набирает обороты: ${c2027} мероприятий уже открыты для брони`,
      date: maxPub,
      description: `Культурный сезон 2027 уже здесь: ${c2027} мероприятий и событий открыты для раннего бронирования.`,
      image: (shows.find(s => (s.Seances || []).some(z => String(z.date).startsWith('2027')) && s.image) || {}).image || '',
      bodyHtml: `<p class="news-lede">Культурный сезон 2027 уже начинает наполняться, и те, кто любит планировать заранее, уже могут занять места. ${c2027} мероприятий и событий открыты для раннего бронирования в нашей системе.</p>
<p>От международных балетных премьер до гигантских концертов, фестивалей и оригинальных постановок — предложение на следующий год растёт каждую неделю. При раннем заказе больше выбор мест.</p>
<p>Полный обзор читайте в статьях <a href="/magazine/${encodeURI('лучшие-концерты-и-события-2027')}/">Лучшие концерты 2027</a> и <a href="/magazine/${encodeURI('фестивали-и-главные-события-2027')}/">Гид по фестивалям</a>, или переходите прямо к <a href="/афиша-2027"><strong>афише 2027</strong></a>.</p>
<p class="news-related"><a href="/magazine/">все статьи журнала</a></p>`,
    });
  }
  return items;
}

function newsArticlePage(a) {
  const canonical = `${BRAND.domain}${a.url}`;
  const crumb = breadcrumbSchema([
    { name: 'Главная', url: BRAND.domain + '/' },
    { name: 'Журнал', url: BRAND.domain + '/magazine/' },
    { name: 'Новости', url: BRAND.domain + '/magazine/news/' },
    { name: a.title, url: canonical },
  ]);
  const schema = {
    '@context': 'https://schema.org', '@type': 'NewsArticle',
    headline: a.title, description: a.description,
    datePublished: a.date, dateModified: a.date,
    image: a.image || undefined,
    author: { '@type': 'Organization', name: BRAND.nameHe, url: BRAND.domain },
    publisher: { '@type': 'Organization', name: BRAND.nameHe, url: BRAND.domain, logo: { '@type': 'ImageObject', url: BRAND.domain + '/assets/logo.svg' } },
    mainEntityOfPage: canonical,
  };
  const body = `
<article class="news-article">
  <div class="wrap news-wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <a href="/magazine/">Журнал</a> <span>›</span> <a href="/magazine/news/">Новости</a> <span>›</span> <span class="current">${escText(a.title)}</span></nav>
    <span class="news-kicker">${escText(a.kicker || 'Новости')}</span>
    <h1 class="news-headline">${escText(a.title)}</h1>
    <p class="news-dateline">Обновлено ${formatDate(a.date)} · ${escText(BRAND.nameHe)}</p>
    ${a.image ? `<figure class="news-hero"><img src="${esc(a.image)}" alt="${esc(a.title)}"></figure>` : ''}
    <div class="news-body rte">${a.bodyHtml}</div>
    <p class="news-back"><a href="/magazine/news/">‹ ко всем новостям</a></p>
  </div>
</article>`;
  const html = page({
    title: `${a.title} | Новости ${BRAND.nameHe}`,
    description: a.description,
    canonical,
    head: crumb + `\n<script type="application/ld+json">${JSON.stringify(schema)}</script>` + (a.image ? `\n<meta property="og:image" content="${esc(a.image)}">` : ''),
    body,
  });
  const dir = path.join(BRAND.outDir, 'magazine', 'news', a.slug);
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
}

function buildNews(shows) {
  const items = newsItems(shows);
  const used = new Set();
  items.forEach(a => {
    let s = a.slug || 'news';
    if (used.has(s)) s += '-' + (used.size);
    used.add(s);
    a.slug = s;
    a.url = `/magazine/news/${s}/`;
  });
  items.forEach(newsArticlePage);

  const cardsHtml = items.map(a => `
    <article class="news-card">
      <a class="news-card-media" href="${esc(a.url)}">${a.image ? `<img loading="lazy" src="${esc(a.image)}" alt="${esc(a.title)}">` : ''}</a>
      <div class="news-card-body">
        <span class="news-card-kicker">${escText(a.kicker || 'Новости')}</span>
        <h3 class="news-card-title"><a href="${esc(a.url)}">${escText(a.title)}</a></h3>
        <span class="news-card-date">${formatDate(a.date)}</span>
      </div>
    </article>`).join('\n');
  const idxBody = `
<article class="hub news-hub">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <a href="/magazine/">Журнал</a> <span>›</span> <span class="current">Новости</span></nav>
    <h1 class="hub-title">Новости и обновления</h1>
    <p class="hub-intro">Все горячие новости мира концертов, спектаклей и культуры в Израиле: анонсы новых мероприятий, старты продаж билетов и обновления афиши. Обновляется регулярно.</p>
    <div class="news-grid">${cardsHtml || '<p>Сейчас нет свежих обновлений. Загляните позже.</p>'}</div>
  </div>
</article>`;
  const idxHtml = page({
    title: `Новости и обновления | ${BRAND.nameHe}`,
    description: 'Новости и регулярные обновления из мира концертов и культуры в Израиле: анонсы мероприятий, старты продаж билетов и обновления афиши.',
    canonical: BRAND.domain + '/magazine/news/',
    head: breadcrumbSchema([{ name: 'Главная', url: BRAND.domain + '/' }, { name: 'Журнал', url: BRAND.domain + '/magazine/' }, { name: 'Новости', url: BRAND.domain + '/magazine/news/' }]),
    body: idxBody,
  });
  const nd = path.join(BRAND.outDir, 'magazine', 'news');
  ensureDir(nd);
  fs.writeFileSync(path.join(nd, 'index.html'), idxHtml, 'utf8');

  NEWS_ARTICLES = items;
  return items.length;
}

/* ===================== SEO-лендинги внутри журнала =====================
   8 целевых страниц под точные поисковые запросы, с автофильтрацией из фида. */
const TLV_RE = /Тель-Авив/;
function landingContext() {
  const t = israelToday();
  const day = t.getDay(); // 0=вс … 6=сб
  const untilSat = (6 - day + 7) % 7;
  return { today: ymdStr(t), tomorrow: ymdStr(addDays(t, 1)), saturday: ymdStr(addDays(t, untilSat)) };
}
function landingMatch(shows, { sectionRe, cityRe, dateTest }, ctx) {
  const out = [];
  for (const s of shows) {
    if (sectionRe && !sectionRe.test(s.section || '')) continue;
    let nd = null;
    for (const z of (s.Seances || [])) {
      if (cityRe && !cityRe.test(z.city || '')) continue;
      if (!dateTest(String(z.date || ''), ctx)) continue;
      if (nd === null || String(z.date) < nd) nd = String(z.date);
    }
    if (nd !== null) out.push({ s, nd });
  }
  out.sort((a, b) => a.nd.localeCompare(b.nd));
  return out.map(x => x.s);
}
function buildLandingPages(shows) {
  const ctx = landingContext();
  const CONCERT = /Концерт|Джаз|Мюзикл/i;
  const defs = [
    { slug: 'Концерты-Тель-Авив-2026', from: 'koncerty-tel-aviv-2026', h1: 'Концерты в Тель-Авиве 2026',
      title: 'Концерты Тель-Авив 2026: афиша и билеты',
      desc: 'Полная афиша концертов в Тель-Авиве на 2026 год: актуальные даты, залы и цены. Покупка билетов онлайн в одном месте.',
      intro: 'Музыкальные концерты, которые ещё пройдут в Тель-Авиве до конца 2026 года. Выбирайте дату, зал и цену и заказывайте билеты онлайн. Концерты следующего года смотрите на странице «Концерты в Тель-Авиве 2027».',
      f: { sectionRe: CONCERT, cityRe: TLV_RE, dateTest: (d, c) => d >= c.today && d.startsWith('2026') } },
    { slug: 'Концерты-Тель-Авив-2027', h1: 'Концерты в Тель-Авиве 2027',
      title: 'Концерты Тель-Авив 2027: афиша и билеты',
      desc: 'Афиша концертов в Тель-Авиве на 2027 год: даты, залы и цены. Покупка билетов онлайн в одном месте.',
      intro: 'Музыкальные концерты в Тель-Авиве, которые уже открыты для заказа на 2027 год. Список обновляется каждый день по данным кассы.',
      f: { sectionRe: CONCERT, cityRe: TLV_RE, dateTest: d => d.startsWith('2027') } },
    { slug: 'Музыкальные-концерты-в-Израиле-2026', from: 'muzykalnye-koncerty-v-izraile-2026', h1: 'Музыкальные концерты в Израиле 2026',
      title: 'Музыкальные концерты в Израиле 2026: афиша',
      desc: 'Афиша музыкальных концертов по всему Израилю на 2026 год: поп, рок, классика, джаз и мюзиклы. Актуальные даты и билеты.',
      intro: 'Музыкальные концерты по всему Израилю, которые ещё пройдут до конца 2026 года: классика, джаз, эстрада и мюзиклы. Концерты следующего года смотрите на странице «Музыкальные концерты в Израиле 2027».',
      f: { sectionRe: CONCERT, dateTest: (d, c) => d >= c.today && d.startsWith('2026') } },
    { slug: 'Музыкальные-концерты-в-Израиле-2027', h1: 'Музыкальные концерты в Израиле 2027',
      title: 'Музыкальные концерты в Израиле 2027: афиша',
      desc: 'Афиша музыкальных концертов по всему Израилю на 2027 год: поп, рок, классика, джаз и мюзиклы. Даты, залы и билеты.',
      intro: 'Музыкальные концерты по всему Израилю, которые уже открыты для заказа на 2027 год: классика, джаз, эстрада и мюзиклы. Список обновляется каждый день по данным кассы.',
      f: { sectionRe: CONCERT, dateTest: d => d.startsWith('2027') } },
    { slug: 'Афиша-Тель-Авив', from: 'afisha-tel-aviv', h1: 'Афиша Тель-Авив: концерты и мероприятия',
      title: 'Афиша Тель-Авив: концерты, спектакли, мероприятия',
      desc: 'Полная афиша Тель-Авива: концерты, спектакли, детские шоу и мероприятия. Ближайшие даты, залы и билеты онлайн.',
      intro: 'Афиша Тель-Авива на ближайшее время: концерты, спектакли, детские шоу и другие мероприятия города.',
      f: { cityRe: TLV_RE, dateTest: (d, c) => d >= c.today } },
    { slug: 'Концерт-в-Тель-Авиве-сегодня', from: 'koncert-v-tel-avive-segodnya', h1: 'Концерт в Тель-Авиве сегодня',
      title: 'Концерт в Тель-Авиве сегодня: афиша на сегодня',
      desc: 'Какие концерты проходят в Тель-Авиве сегодня: актуальный список на сегодняшний день с залами, ценами и билетами.',
      intro: 'Концерты, которые проходят в Тель-Авиве сегодня. Список обновляется автоматически каждый день.',
      f: { sectionRe: CONCERT, cityRe: TLV_RE, dateTest: (d, c) => d === c.today } },
    { slug: 'Мероприятия-в-Тель-Авиве-сегодня', from: 'meropriyatiya-v-tel-avive-segodnya', h1: 'Мероприятия в Тель-Авиве сегодня',
      title: 'Мероприятия в Тель-Авиве сегодня: что происходит',
      desc: 'Все мероприятия в Тель-Авиве сегодня: концерты, спектакли и шоу на сегодняшний день, с актуальными билетами.',
      intro: 'Все мероприятия Тель-Авива на сегодня: концерты, спектакли и шоу. Список обновляется автоматически.',
      f: { cityRe: TLV_RE, dateTest: (d, c) => d === c.today } },
    { slug: 'Мероприятия-в-Тель-Авиве-завтра', from: 'meropriyatiya-v-tel-avive-zavtra', h1: 'Мероприятия в Тель-Авиве завтра',
      title: 'Мероприятия в Тель-Авиве завтра: афиша на завтра',
      desc: 'Афиша Тель-Авива на завтра: концерты, спектакли и мероприятия следующего дня, с залами, ценами и билетами.',
      intro: 'Все мероприятия Тель-Авива на завтра. Планируйте вечер заранее и заказывайте билеты онлайн.',
      f: { cityRe: TLV_RE, dateTest: (d, c) => d === c.tomorrow } },
    { slug: 'Куда-пойти-в-Тель-Авиве-в-субботу', from: 'kuda-poyti-v-tel-avive-v-subbotu', h1: 'Куда пойти в Тель-Авиве в субботу',
      title: 'Куда пойти в Тель-Авиве в субботу: афиша выходных',
      desc: 'Идеи, куда пойти в Тель-Авиве в субботу: концерты, спектакли и мероприятия ближайшей субботы с билетами онлайн.',
      intro: 'Куда пойти в Тель-Авиве в ближайшую субботу: концерты, спектакли и семейные шоу.',
      f: { cityRe: TLV_RE, dateTest: (d, c) => d === c.saturday } },
    { slug: 'Билеты-на-концерты-в-Израиле', from: 'bilety-na-koncerty-v-izraile', h1: 'Билеты на концерты в Израиле',
      title: 'Билеты на концерты в Израиле: афиша и покупка',
      desc: 'Билеты на концерты в Израиле: полная афиша ближайших музыкальных событий по всей стране, безопасная покупка онлайн.',
      intro: 'Билеты на ближайшие концерты по всему Израилю: классика, джаз, эстрада и мюзиклы. Актуальные даты и покупка онлайн.',
      f: { sectionRe: CONCERT, dateTest: (d, c) => d >= c.today } },
    // Новый год: מופעים בחלון 20.12 עד 2.1, ומופעים עם נושא נובי גוד ראשונים. בלי מקפים בטקסטים (חוק ברזל 2)
    { slug: 'Новый-год-2027-в-Израиле-куда-пойти', h1: 'Новый год 2027 в Израиле: куда пойти',
      title: 'Новый год 2027 в Израиле: куда пойти, концерты и спектакли',
      desc: 'Куда пойти на Новый год в Израиле: новогодние концерты, спектакли и детские шоу с 20 декабря 2026 по 2 января 2027. Даты, залы и билеты.',
      intro: 'Концерты, спектакли и детские шоу в Израиле в новогодние дни, с 20 декабря 2026 по 2 января 2027. Сначала новогодние программы, затем все остальные мероприятия этих дней. Список обновляется автоматически, выбирайте дату и город и заказывайте билеты.',
      prefer: /новогод|новый год|нового \d{4} года|мороз|ёлк|елк/i,
      f: { dateTest: (d, c) => d >= c.today && d >= '2026-12-20' && d <= '2027-01-02' } },
  ];

  const results = [];
  for (const def of defs) {
    let matched = landingMatch(shows, def.f, ctx);
    if (def.prefer) matched = [...matched.filter(s => def.prefer.test(s.name)), ...matched.filter(s => !def.prefer.test(s.name))];
    matched = matched.slice(0, 60);
    let fallbackNote = '';
    if (!matched.length) {
      // вечнозелёный запас: ближайшие события в Тель-Авиве (или в Израиле)
      const fb = landingMatch(shows, { cityRe: def.f.cityRe || null, dateTest: (d, c) => d >= c.today }, ctx);
      matched = fb.slice(0, 12);
      fallbackNote = `<p class="landing-empty">На выбранную дату мероприятий пока не найдено. Ниже ближайшие события.</p>`;
    }
    const url = `/magazine/${def.slug}/`;
    const canonical = BRAND.domain + url;
    const heroImage = (matched.find(s => s.image) || {}).image || '';
    const cards = matched.map(showCard).join('\n');
    const itemList = {
      '@context': 'https://schema.org', '@type': 'ItemList',
      itemListElement: matched.slice(0, 15).map((s, i) => ({
        '@type': 'ListItem', position: i + 1, url: BRAND.domain + s._url, name: s.name,
      })),
    };
    const crumb = breadcrumbSchema([
      { name: 'Главная', url: BRAND.domain + '/' },
      { name: 'Журнал', url: BRAND.domain + '/magazine/' },
      { name: def.h1, url: canonical },
    ]);
    const body = `
<article class="hub landing-page">
  <div class="wrap">
    <nav class="breadcrumb"><a href="/">Главная</a> <span>›</span> <a href="/magazine/">Журнал</a> <span>›</span> <span class="current">${escText(def.h1)}</span></nav>
    <h1 class="hub-title">${escText(def.h1)}</h1>
    <p class="hub-intro">${escText(def.intro)}</p>
    <p class="landing-count">Найдено мероприятий: <strong>${matched.length}</strong> · обновлено ${formatDate(ctx.today)}</p>
    ${fallbackNote}
    <div class="grid card-grid">${cards || '<p>Скоро здесь появятся мероприятия. Загляните позже.</p>'}</div>
    <p class="landing-related">Смотрите также: <a href="/">полную афишу</a> · <a href="/афиша-2027">афишу 2027</a> · <a href="/magazine/">журнал</a> · <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">частые вопросы о билетах</a></p>
  </div>
</article>`;
    const html = page({
      title: def.title + ' | ТОП Афиша',
      description: def.desc,
      canonical,
      head: crumb + `\n<script type="application/ld+json">${JSON.stringify(itemList)}</script>` + (matched.length ? '' : '\n<meta name="robots" content="noindex, follow">'),
      body,
    });
    const dir = path.join(BRAND.outDir, 'magazine', def.slug);
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
    results.push({ slug: def.slug, url, title: def.h1, description: def.desc, image: heroImage, count: matched.length });
  }
  LANDING_PAGES = results;
  LANDING_REDIRECTS = defs.filter(d => d.from).map(d => ({ from: d.from, to: d.slug }));
  return results.length;
}

/* ------------------------------ Главная страница -------------------------------- */
// העשרות תוכן מאושרות (content-agent/page-content.js): id -> {paragraph, faq}. רק עובדות מהפיד ומנהלי הקופה.
let ENRICHMENTS = {};
function loadEnrichments() {
  try { ENRICHMENTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'content', 'enrichments', 'topafisha.json'), 'utf8')); }
  catch (e) { ENRICHMENTS = {}; }
}
function enrichmentSection(show) {
  const e = ENRICHMENTS[String(show.id)];
  if (!e || !e.paragraph) return '';
  const faq = (e.faq || []).filter(f => f && f.q && f.a);
  const faqHtml = faq.map(f => `<details class="faq-item"><summary>${escText(f.q)}</summary><div class="faq-answer">${escText(f.a)}</div></details>`).join('\n');
  const faqSchema = faq.length ? {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  } : null;
  return `
  <section class="wrap show-enrichment">
    <h2>Подробнее о мероприятии</h2>
    <p class="show-enrichment-lead">${escText(e.paragraph)}</p>
    ${faqHtml}
    ${faqSchema ? `<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>` : ''}
  </section>`;
}

// נובי גוד: קישור בפוטר עד 2.1, באנר בדף הבית בין 1.12 ל-1.1 (האתר נבנה כל לילה, אז זה נדלק ונכבה לבד)
const NEW_YEAR_HUB = `/magazine/${encodeURI('Новый-год-2027-в-Израиле-куда-пойти')}/`;
function newYearBannerOn() { const d = ymdStr(israelToday()); return d >= '2026-12-01' && d <= '2027-01-01'; }

// אזור "מהמגזין" בדף הבית: שלושה מדריכים שמתחלפים מדי יום. המגזין נבנה אחרי דף הבית, לכן ממלאים את המקום השמור אחריו
const HOME_MAG_SLOT = '<!--home-mag-->';
function fillHomeMagazine() {
  const f = path.join(BRAND.outDir, 'index.html');
  const pool = MAGAZINE_ARTICLES.filter(a => a.evergreen && a.image).sort((a, b) => a.slug.localeCompare(b.slug));
  const day = Math.floor(Date.parse(ymdStr(israelToday())) / 864e5);
  const picks = pool.length <= 3 ? pool : [0, 1, 2].map(i => pool[(day * 3 + i) % pool.length]);
  const block = picks.length ? `<section class="home-mag" id="home-mag">
      <div class="home-mag-head"><h2 class="section-title">Из журнала</h2><a href="/magazine/">Все статьи ›</a></div>
      <div class="home-mag-row">${picks.map(a => `
        <a class="home-mag-card" href="${esc(a.url)}"><img loading="lazy" src="${esc(a.image)}" alt=""><strong>${escText(a.title)}</strong><span>${escText(a.description)}</span></a>`).join('')}
      </div>
    </section>` : '';
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(HOME_MAG_SLOT, () => block), 'utf8');
}

function buildIndex(shows) {
  const sections = [...new Set(shows.map(s => s.section).filter(Boolean))];
  const cities = [...new Set(shows.flatMap(s => (s.Seances || []).map(z => z.city)).filter(Boolean))];

  const cardList = shows.map(showCard);
  const cards = [...cardList.slice(0, 3), HOME_MAG_SLOT, ...cardList.slice(3)].join('\n');

  const sectionChips = sections.map(s =>
    `<button class="chip" data-filter="section" data-value="${esc(s)}">${escText(s)}</button>`).join('');

  const TOP_CITIES = ['Тель-Авив-Яффо', 'Иерусалим', 'Хайфа', 'Беэр-Шева', 'Ришон ле-Цион', 'Ашдод', 'Нетания'];
  const citySet = new Set(cities);
  const topCities = TOP_CITIES.filter(c => citySet.has(c));
  const citiesSorted = [...cities].sort((a, b) => a.localeCompare(b, 'ru'));
  const topCityChips = topCities.map(c =>
    `<button class="chip" data-filter="city" data-value="${esc(c)}">${escText(c)}</button>`).join('');
  const cityOptions = citiesSorted.map(c =>
    `<option value="${esc(c)}">${escText(c)}</option>`).join('');

  // Залы: 8 самых частых (чипы, короткие названия) + выпадающий список всех залов
  const hallCount = {};
  shows.forEach(s => [...new Set((s.Seances || []).map(z => z.hall).filter(Boolean))]
    .forEach(h => { hallCount[h] = (hallCount[h] || 0) + 1; }));
  const topVenues = Object.entries(hallCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(e => e[0]);
  const venueLabel = h => h.split(/\s[-–—]\s|,/)[0].trim();
  const venueChips = topVenues.map(h =>
    `<button class="chip" data-filter="venue" data-value="${esc(h)}" title="${esc(h)}">${escText(venueLabel(h))}</button>`).join('');
  const allVenues = Object.keys(hallCount).sort((a, b) => a.localeCompare(b, 'ru'));
  const venueOptions = allVenues.map(h =>
    `<option value="${esc(h)}">${escText(h)}</option>`).join('');

  const body = `
<section class="hero">
  <div class="wrap hero-inner">
    <p class="hero-eyebrow">ТОП Афиша · гид по культуре и досугу</p>
    <h1 class="hero-title">${escText(BRAND.tagline)} <small>Билеты на концерты и спектакли: сегодня, на неделе и по датам</small></h1>
    <p class="hero-sub">${escText(BRAND.identity)} ${escText(BRAND.role)}</p>
    <p class="hero-sub"><a href="/magazine/"><strong>Журнал о культуре: статьи и гиды ›</strong></a></p>
    ${newYearBannerOn() ? `<p class="hero-sub"><a href="${NEW_YEAR_HUB}"><strong>Новый год 2027 в Израиле: куда пойти ›</strong></a></p>` : ''}
    <div class="search-box">
      <input id="q" type="search" placeholder="Поиск мероприятия, артиста или категории…" autocomplete="off" aria-label="Поиск мероприятия">
    </div>
    <div class="date-quick" role="group" aria-label="Быстрый выбор даты">
      <button type="button" class="chip" data-filter="date" data-value="today" aria-pressed="false">Сегодня</button>
      <button type="button" class="chip" data-filter="date" data-value="tomorrow" aria-pressed="false">Завтра</button>
      <button type="button" class="chip" data-filter="date" data-value="weekend" aria-pressed="false" title="С четверга по субботу">Выходные</button>
      <button type="button" class="chip" data-filter="date" data-value="this-month" aria-pressed="false" title="Ближайший месяц">30 дней</button>
    </div>
    <script>(function(){var d=document.querySelector('.date-quick');d.addEventListener('click',function(e){var b=e.target.closest('.chip');if(!b||window.__appReady)return;var p=window.__dq;if(p)p.classList.remove('is-active');window.__dq=p===b?null:b;if(window.__dq)b.classList.add('is-active');});})();</script>
  </div>
</section>

<main class="wrap main">
  <button type="button" id="filters-toggle" class="filters-toggle" aria-expanded="false" aria-controls="filters-panel"><span>Фильтры: жанр, город, дата</span><span id="filters-count" class="filters-count" aria-label="Активных фильтров" hidden></span></button>
  <div class="filters" id="filters-panel">
    <div class="filter-row">
      <span class="filter-label">Категории</span>
      <div class="chips">
        <button class="chip is-active" data-filter="section" data-value="">Все</button>
        ${sectionChips}
      </div>
    </div>
    <div class="filter-row">
      <span class="filter-label">Города</span>
      <div class="chips city-chips">
        <button class="chip is-active" data-filter="city" data-value="">Все</button>
        ${topCityChips}
        <select id="city-select" class="city-select" aria-label="Выбор города из всех городов">
          <option value="">Все остальные города…</option>
          ${cityOptions}
        </select>
      </div>
    </div>
    <div class="filter-row">
      <span class="filter-label">Когда?</span>
      <div class="chips" id="date-chips">
        <button class="chip is-active" data-filter="date" data-value="all">Все</button>
        <button class="chip" data-filter="date" data-value="today">Сегодня</button>
        <button class="chip" data-filter="date" data-value="tomorrow">Завтра</button>
        <button class="chip" data-filter="date" data-value="weekend">Ближайшие выходные (чт–сб)</button>
        <button class="chip" data-filter="date" data-value="next-7">Ближайшие 7 дней</button>
        <button class="chip" data-filter="date" data-value="this-month">Ближайший месяц</button>
      </div>
    </div>
    <div class="filter-row">
      <span class="filter-label">Залы и театры</span>
      <div class="chips venue-chips">
        <button class="chip is-active" data-filter="venue" data-value="">Все</button>
        ${venueChips}
        <select id="venue-select" class="city-select venue-select" aria-label="Выбор зала из всех залов">
          <option value="">Все остальные залы…</option>
          ${venueOptions}
        </select>
      </div>
    </div>
    <button type="button" id="filters-done" class="btn btn-primary filters-done">Показать результаты</button>
  </div>

  <div class="results-head">
    <h2 class="section-title">Ближайшие мероприятия</h2>
    <span id="count" class="results-count">Найдено: ${shows.length}</span>
  </div>

  <div id="grid" class="grid">
    ${cards}
  </div>
  <p id="empty" class="empty" hidden>По вашему запросу мероприятий не найдено.</p>
  <div id="load-more-wrap" class="load-more-wrap">
    <button id="load-more" class="btn btn-primary load-more-btn" type="button">Показать ещё</button>
  </div>
  ${telegramCta()}
</main>

<script src="${assetUrl('app.js')}" defer></script>`;

  const siteSchema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': BRAND.domain + '/#website',
        url: BRAND.domain + '/',
        name: BRAND.nameHe,
        description: BRAND.identity,
        inLanguage: 'ru',
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: BRAND.domain + '/?q={search_term_string}',
          },
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'Organization',
        '@id': BRAND.domain + '/#organization',
        name: BRAND.nameHe,
        url: BRAND.domain + '/',
        description: BRAND.identity,
        logo: BRAND.domain + '/assets/logo.svg',
        sameAs: ['https://t.me/topafisha_israel'],
      },
    ],
  };

  const html = page({
    title: `${BRAND.nameHe} | Билеты на концерты, спектакли и события в Израиле`,
    description: 'Гид по культурной жизни Израиля на русском языке: концерты, спектакли и события по датам и городам. Актуальные даты и цены, билеты и журнал о культуре.',
    canonical: BRAND.domain + '/',
    head: `<script type="application/ld+json">${JSON.stringify(siteSchema)}</script>`,
    body,
    alt: BRAND.altSite + '/',
  });

  fs.writeFileSync(path.join(BRAND.outDir, 'index.html'), html, 'utf8');
  build404(body.replace(HOME_MAG_SLOT, ''));
}

// עמוד 404: אותו חיפוש וסינון של דף הבית + "מופעים דומים" לפי הכתובת הישנה (קטגוריה + מילים מהסלאג).
// Cloudflare Pages מגיש dist/404.html עם סטטוס 404 לכל כתובת שלא קיימת (בלעדיו: דף הבית עם 200, soft 404).
function build404(indexBody) {
  const T = {
    "eyebrow": "ТОП Афиша · страница не найдена",
    "h1": "Мероприятие, которое вы искали, уже прошло или страница удалена",
    "sub": "Но впереди ещё много интересного. Найдите артиста, событие или город, или выберите из похожих мероприятий ниже.",
    "related": "Похожие мероприятия",
    "title": "Страница не найдена",
    "desc": "Страница не найдена. Ищите концерты, спектакли и мероприятия по всему Израилю."
  };
  const slugToSection = Object.fromEntries(Object.entries(CATEGORY_SLUGS).map(([sec, slug]) => [slug, sec]));
  const stop = ["билеты","расписание"];
  let body = indexBody.replace(/<p class="hero-eyebrow">[\s\S]*?(?=<div class="search-box">)/,
    `<p class="hero-eyebrow">${escText(T.eyebrow)}</p>
    <h1 class="hero-title">${escText(T.h1)}</h1>
    <p class="hero-sub">${escText(T.sub)}</p>
    `);
  body = body.replace('<main class="wrap main">', `<main class="wrap main">
  <section id="related" class="related" hidden>
    <h2 class="section-title">${escText(T.related)}</h2>
    <div id="related-grid" class="grid"></div>
  </section>`);
  // רץ לפני app.js (defer): ממלא "מופעים דומים" וקובע #section כך ש-applyHash יסנן לאותה קטגוריה
  const script = `<script>(function(){
  var MAP=${JSON.stringify(slugToSection)}, STOP=${JSON.stringify(stop)};
  var parts=location.pathname.split('/').filter(Boolean).map(function(p){try{return decodeURIComponent(p)}catch(e){return p}});
  var section=MAP[parts[0]]||'';
  var words=(parts[1]||parts[0]||'').toLowerCase().split('-').filter(function(w){return w.length>2&&STOP.indexOf(w)<0});
  var cards=[].slice.call(document.querySelectorAll('#grid .card')).filter(function(c){return !c.classList.contains('is-soldout')});
  var scored=cards.map(function(c,i){
    var n=(c.getAttribute('data-name')||'').toLowerCase(), sc=0;
    words.forEach(function(w){if(n.indexOf(w)>-1)sc+=2;});
    if(section&&c.getAttribute('data-section')===section)sc+=1;
    return {c:c,s:sc,i:i};
  }).filter(function(x){return x.s>0;});
  scored.sort(function(a,b){return b.s-a.s||a.i-b.i;});
  var pick=scored.slice(0,6).map(function(x){return x.c;});
  if(!pick.length) pick=cards.slice(0,6);
  var rg=document.getElementById('related-grid');
  pick.forEach(function(c){rg.appendChild(c.cloneNode(true));});
  if(pick.length) document.getElementById('related').hidden=false;
  if(section&&!location.hash) history.replaceState(null,'',location.pathname+'#section='+encodeURIComponent(section));
})();</script>`;
  const appTag = `<script src="${assetUrl('app.js')}" defer></script>`;
  body = body.replace(appTag, script + '\n' + appTag);
  const html = page({
    title: `${T.title} | ${BRAND.nameHe}`,
    description: T.desc,
    canonical: BRAND.domain + '/',
    head: '<meta name="robots" content="noindex, follow">',
    body,
  });
  fs.writeFileSync(path.join(BRAND.outDir, '404.html'), html, 'utf8');
}

/* ----------------------------- Страница мероприятия ---------------------------- */
function seanceRow(show, s) {
  return `<tr data-start="${esc(seanceStart(s))}">
    <td data-th="Дата">${formatDate(s.date)}</td>
    <td data-th="Время">${formatTime(s.time)}</td>
    <td data-th="Город">${escText(s.city)}</td>
    <td data-th="Зал">${venueUrlByHall[s.hall] ? `<a href="${esc(venueUrlByHall[s.hall])}">${escText(s.hall)}</a>` : escText(s.hall)}</td>
    <td data-th="Цена">${priceLabel(s.priceMin, s.priceMax)}</td>
    <td data-th="Заказ">${seanceSoldOut(s) ? `<span class="soldout">Билеты распроданы</span>` : `<a class="btn btn-primary btn-sm" href="${esc(affiliateUrl(s.link))}" target="_blank" rel="noopener sponsored">Заказать билеты</a>`}</td>
  </tr>`;
}

// Точный подтип Schema.org по категории
const EVENT_TYPES = {
  'Концерты в Израиле': 'MusicEvent',
  'Джаз концерты': 'MusicEvent',
  'Концерты классической музыки': 'MusicEvent',
  'Музыка для детей': 'MusicEvent',
  'Опера': 'MusicEvent',
  'Спектакли': 'TheaterEvent',
  'Спектакли для детей': 'TheaterEvent',
  'Мюзиклы': 'TheaterEvent',
  'Стенд ап': 'ComedyEvent',
  'Балет и танец': 'DanceEvent',
};
function eventType(section) { return EVENT_TYPES[section] || 'Event'; }

// Смещение часового пояса Израиля для конкретной даты (устойчиво к переходу на летнее время)
function israelOffset(dateStr) {
  try {
    const utc = new Date(`${dateStr}T12:00:00Z`);
    const s = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', timeZoneName: 'longOffset' }).format(utc);
    const m = s.match(/GMT([+-]\d{1,2})(?::?(\d{2}))?/);
    if (!m) return '+02:00';
    const sign = m[1][0];
    const hh = String(Math.abs(parseInt(m[1], 10))).padStart(2, '0');
    const mm = m[2] || '00';
    return `${sign}${hh}:${mm}`;
  } catch (e) { return '+02:00'; }
}

// Ориентировочное время окончания: +3 часа после начала, ISO 8601 с часовым поясом
function endDateTime(dateStr, timeStr) {
  const [y, mo, d] = String(dateStr).split('-').map(Number);
  const [hh, mm, ss] = String(timeStr || '20:00:00').split(':').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, hh, mm, ss || 0));
  dt.setUTCHours(dt.getUTCHours() + 3);
  const p = n => String(n).padStart(2, '0');
  const eyd = `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`;
  return `${eyd}T${p(dt.getUTCHours())}:${p(dt.getUTCMinutes())}:${p(dt.getUTCSeconds())}${israelOffset(eyd)}`;
}

function eventSchema(show) {
  const type = eventType(show.section);
  const events = (show.Seances || []).map(s => ({
    '@context': 'https://schema.org',
    '@type': type,
    name: show.name,
    url: `${BRAND.domain}${show._url}`,
    description: stripTags(show.description).slice(0, 300),
    image: show.image,
    startDate: `${s.date}T${(s.time || '20:00:00')}${israelOffset(s.date)}`,
    endDate: endDateTime(s.date, s.time),
    performer: { '@type': 'PerformingGroup', name: show.name },
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: s.hall,
      address: {
        '@type': 'PostalAddress',
        streetAddress: s.address || s.hall,
        addressLocality: s.city,
        addressCountry: 'IL',
      },
    },
    offers: {
      '@type': 'Offer',
      url: affiliateUrl(s.link),
      price: s.priceMin,
      priceCurrency: 'ILS',
      availability: seanceSoldOut(s) ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
      validFrom: show.pubDate ? show.pubDate.replace(' ', 'T') : undefined,
    },
    organizer: { '@type': 'Organization', name: BRAND.nameHe, url: BRAND.domain },
  }));
  if (!events.length) return '';
  const payload = events.length === 1 ? events[0] : events;
  return `<script type="application/ld+json">${JSON.stringify(payload)}</script>`;
}

// Внутренние ссылки в сезон Хануки: каждая страница ханукального спектакля ссылается на гид и на другие спектакли
let HANUKKAH_SHOWS = [];
const HANUKKAH_HUB = '/magazine/' + encodeURI('спектакли-ханука-2026') + '/';
const hanukkahSeason = () => ymdStr(israelToday()) <= '2026-12-13';
const isHanukkahShow = s => (s.filters || []).some(f => f && f.folder === 'hanukkah');
function hanukkahLinksSection(show) {
  if (!hanukkahSeason() || !isHanukkahShow(show)) return '';
  const myCities = new Set((show.Seances || []).map(x => x.city));
  const others = HANUKKAH_SHOWS.filter(s => s !== show && !showSoldOut(s))
    .map(s => ({ s, sc: (s.Seances || []).some(x => myCities.has(x.city)) ? 1 : 0 }))
    .sort((a, b) => b.sc - a.sc || String(a.s.dateFrom || '').localeCompare(String(b.s.dateFrom || '')))
    .slice(0, 6).map(x => x.s);
  if (!others.length) return '';
  return `<section class="wrap related hanukkah-more">
    <h2 class="section-title">Ещё спектакли на Хануку 2026</h2>
    <div class="grid">
${others.map(showCard).join('\n')}
    </div>
    <p class="hanukkah-hub-link"><a href="${HANUKKAH_HUB}">Все спектакли на Хануку 2026 в одном гиде ›</a></p>
  </section>`;
}

// Внутренние ссылки: похожие мероприятия на каждой странице (категория, зал, город, дата)
let ALL_LIVE_SHOWS = [];
// Приглашение в Telegram-канал (под таблицей дат и внизу главной)
function telegramCta() {
  return `<a class="tg-cta" href="https://t.me/topafisha_israel" target="_blank" rel="noopener">
      <span class="tg-cta-icon" aria-hidden="true">✈</span>
      <span class="tg-cta-text"><b>Наш канал в Telegram</b>Новые концерты и спектакли в Израиле каждый день</span>
      <span class="tg-cta-go">Подписаться ›</span>
    </a>`;
}

function relatedShowsSection(show) {
  const set = k => new Set((show.Seances || []).map(x => x[k]).filter(Boolean));
  const cities = set('city'), halls = set('hall');
  const myDate = String(show.dateFrom || '');
  const words = String(show.name).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3);
  const scored = ALL_LIVE_SHOWS.filter(s => s !== show && !showSoldOut(s)).map(s => {
    let sc = 0;
    if (s.section === show.section) sc += 3;
    if ((s.Seances || []).some(x => halls.has(x.hall))) sc += 2;
    if ((s.Seances || []).some(x => cities.has(x.city))) sc += 2;
    const n = String(s.name).toLowerCase();
    if (words.some(w => n.includes(w))) sc += 2;
    const dd = Math.abs(new Date(s.dateFrom || 0) - new Date(myDate || 0)) / 864e5;
    if (dd < 30) sc += 1;
    return { s, sc };
  }).filter(x => x.sc >= 3).sort((a, b) => b.sc - a.sc || String(a.s.dateFrom || '').localeCompare(String(b.s.dateFrom || '')));
  // גיוון: עד 2 כרטיסים מאותו אולם ראשי
  const perHall = {}, picks = [];
  for (const x of scored) {
    const h = (((x.s.Seances || [])[0] || {}).hall || '').split(/ [-—–] /)[0].replace(/ ?(Зал|זאל|אולם) .*/u, '').trim();
    if ((perHall[h] = (perHall[h] || 0) + 1) > 2) continue;
    picks.push(x.s); if (picks.length === 6) break;
  }
  if (!picks.length) return '';
  return `<section class="wrap related related-shows">
    <h2 class="section-title">Вам также может понравиться</h2>
    <div class="grid">
${picks.map(showCard).join('\n')}
    </div>
    <p class="hanukkah-hub-link"><a href="/${encodeURI(categorySlug(show.section))}/">Все мероприятия категории ›</a></p>
  </section>`;
}

// Мероприятия с уникальным текстом, исчезнувшие из фида: страница остаётся (не 404) с текстом и похожими событиями. 90 дней
const ENDED_KEEP_DAYS = 90;
function loadEndedShows(liveShows) {
  let arc = {};
  try { arc = JSON.parse(fs.readFileSync(path.join(__dirname, 'content', 'archive', 'shows-archive.json'), 'utf8')); } catch (e) { return []; }
  const live = new Set(liveShows.map(x => String(x.id)));
  const today = new Date();
  const raw = Object.entries(arc)
    .filter(([id, a]) => !live.has(id) && ENRICHMENTS[id] && ENRICHMENTS[id].paragraph && (today - new Date(a.lastSeen)) / 864e5 <= ENDED_KEEP_DAYS)
    .map(([, a]) => a.show);
  const ended = normalizeShows(raw);
  assignShowUrls(ended);
  // живое событие с тем же названием и адресом (новый id в фиде): страница «завершено» его не перезаписывает
  const liveUrls = new Set(liveShows.map(x => x._url));
  return ended.filter(s => !liveUrls.has(s._url));
}
// מופע שהסתיים בלי תוכן ייחודי, כשאותה הפקה עדיין בלוח במועדים אחרים (למשל אותו מופע באולם אחר):
// עמוד "הסתיים" שמפנה להפקות החיות, ל-90 יום. כל השאר מקבלים הפניה לקטגוריה.
const showBaseName = n => String(n || '').replace(/&nbsp;|\u00a0/g, ' ').split(/ - | – | — |:/)[0].replace(/\s+/g, ' ').trim();
// תחילית כללית (שנה, חג, פסטיבל) היא לא אותה הפקה: "חנוכה 2026: סינדרלה" ו"חנוכה 2026: מיני מאוס"
const GENERIC_BASE = /\d{4}|חנוכה|סוכות|פסח|פסטיבל|Ханука|Суккот|Песах|Фестивал/i;
function loadSiblingEnded(liveShows) {
  let past = {};
  try { past = JSON.parse(fs.readFileSync(path.join(__dirname, 'content', 'archive', 'past-shows.json'), 'utf8')); } catch (e) { return []; }
  const live = new Set(liveShows.map(x => String(x.id)));
  const liveUrls = new Set(liveShows.map(x => x._url));
  const byBase = {};
  for (const s of liveShows) { const b = showBaseName(s.name); if (b.split(' ').filter(Boolean).length >= 2 && !GENERIC_BASE.test(b) && !showSoldOut(s)) (byBase[b] = byBase[b] || []).push(s); }
  const today = new Date();
  const out = Object.entries(past)
    .filter(([id, p]) => !live.has(id) && !ENDED_KEPT_IDS.has(id) && p.name && byBase[showBaseName(p.name)] && (today - new Date(p.lastSeen)) / 864e5 <= ENDED_KEEP_DAYS)
    .map(([id, p]) => ({ id, name: p.name, section: p.section, Seances: [] }));
  normalizeShows(out);
  assignShowUrls(out);
  return out.filter(s => !liveUrls.has(s._url)).map(s => Object.assign(s, { _siblings: byBase[showBaseName(s.name)] }));
}
function buildSiblingEnded(list) {
  for (const show of list) {
    const base = showBaseName(show.name);
    const sibs = show._siblings.slice().sort((a, b) => String(a.dateFrom || '').localeCompare(String(b.dateFrom || ''))).slice(0, 6);
    const nm = dashToComma(String(show.name).replace(/&nbsp;|\u00a0/g, ' '));
    const body = `
<nav class="breadcrumb wrap">
  <a href="/">Главная</a> <span>›</span> <a href="/${categorySlug(show.section)}/">${escText(show.section)}</a> <span>›</span> <span class="current">${escText(nm)}</span>
</nav>
<article class="show-page show-ended">
  <section class="wrap show-hero">
    <div class="show-hero-body">
      <h1>${escText(nm)}</h1>
      <div class="ended-notice"><strong>Показы по этим датам завершены</strong><p>В афише есть другие показы «${escText(base)}», на которые можно купить билеты:</p></div>
    </div>
  </section>
  <section class="wrap related related-shows">
    <h2 class="section-title">«${escText(base)}» в афише</h2>
    <div class="grid">
${sibs.map(showCard).join('\n')}
    </div>
    <p class="hanukkah-hub-link"><a href="/${encodeURI(categorySlug(show.section))}/">Все мероприятия категории ›</a></p>
  </section>
</article>`;
    const html = page({ title: `${nm} | показы завершены`, description: `Показы ${nm} по этим датам завершены. В афише есть другие показы «${base}» со ссылкой на заказ билетов.`.slice(0, 160), canonical: `${BRAND.domain}${show._url}`, body, match: false });
    const dir = path.join(BRAND.outDir, ...show._dir.split('/'));
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  }
}
function buildEndedShows(ended) {
  for (const show of ended) {
    const e = ENRICHMENTS[String(show.id)];
    const canonical = `${BRAND.domain}${show._url}`;
    const related = relatedShowsSection(show).replace(/<h2 class="section-title">[^<]*<\/h2>/, '<h2 class="section-title">Можно купить билеты сейчас</h2>');
    const body = `
<nav class="breadcrumb wrap">
  <a href="/">Главная</a> <span>›</span> <a href="/${categorySlug(show.section)}/">${escText(show.section)}</a> <span>›</span> <span class="current">${escText(show.name)}</span>
</nav>
<article class="show-page show-ended">
  <section class="wrap show-hero">
    <div class="show-hero-body">
      <h1>${escText(show.name)}</h1>
      <div class="ended-notice"><strong>Показы этого мероприятия сейчас завершены</strong><p>Когда появятся новые даты, они будут здесь. А пока похожие события, на которые можно купить билеты:</p></div>
    </div>
  </section>
  ${related}
  <section class="wrap show-enrichment">
    <h2>О мероприятии ${escText(show.name)}</h2>
    <p class="show-enrichment-lead">${escText(e.paragraph)}</p>
    <p class="hanukkah-hub-link"><a href="/${encodeURI(categorySlug(show.section))}/">Все мероприятия категории ›</a></p>
  </section>
</article>`;
    const html = page({ title: `${show.name} | показы завершены`, description: stripTags(e.paragraph).slice(0, 155), canonical, head: show.image ? `<meta property="og:image" content="${esc(show.image)}">` : '', body, match: false });
    const dir = path.join(BRAND.outDir, ...show._dir.split('/'));
    ensureDir(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  }
}

function buildShow(show) {
  const cities = [...new Set((show.Seances || []).map(s => s.city).filter(Boolean))];
  const rows = (show.Seances || []).map(s => seanceRow(show, s)).join('\n');
  const canonical = `${BRAND.domain}${show._url}`;
  const sold = showSoldOut(show);

  // Вступительный фактический абзац для AI Overviews (динамически из фида)
  const se0 = firstUpcomingSeance(show);
  const leadDate = (se0.date || show.dateFrom) ? formatDate(se0.date || show.dateFrom) : '';
  const leadTime = se0.time ? formatTime(se0.time) : '';
  const leadVenue = se0.hall ? escText(se0.hall) : '';
  const leadCity = se0.city ? escText(se0.city) : (cities[0] ? escText(cities[0]) : '');
  const leadPrice = Number(show.priceMin) ? `${Number(show.priceMin)}` : '';
  const aiLede = sold
    ? `${escText(show.name)}${leadVenue ? `, площадка ${leadVenue}` : ''}${leadCity ? `, ${leadCity}` : ''}. Билеты на данный момент распроданы.`
    : `${escText(show.name)} состоится${leadDate ? ` ${leadDate}` : ''}${leadTime ? ` в ${leadTime}` : ''}${leadVenue ? ` в ${leadVenue}` : ''}${leadCity ? `, ${leadCity}` : ''}. Билеты можно заказать на сайте${leadPrice ? ` по цене от ${leadPrice} шекелей` : ''}.`;
  const metaDesc = showMetaDesc(show, aiLede);


  // סיכום לוח ההופעות (מחושב מהפיד, תמיד עדכני): מספר הופעות, ערים וטווח תאריכים
  const sesSorted = (show.Seances || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const sumCities = [...new Set(sesSorted.map(z => z.city).filter(Boolean))];
  const dm = d => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(String(d).slice(0, 10) + 'T00:00:00Z'));
  const n = sesSorted.length, n10 = n % 10, n100 = n % 100;
  const pokaz = n10 === 1 && n100 !== 11 ? 'показ' : (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) ? 'показа' : 'показов';
  const scheduleSummary = (!sold && sesSorted.length > 1)
    ? ` Всего ${sesSorted.length} ${pokaz}${sumCities.length > 1 ? ` в ${sumCities.length} городах (${sumCities.slice(0, 6).join(', ')}${sumCities.length > 6 ? ' и др.' : ''})` : ''}, с ${dm(sesSorted[0].date)} по ${dm(sesSorted[sesSorted.length - 1].date)}.`
    : '';

  const body = `
<nav class="breadcrumb wrap">
  <a href="/">Главная</a> <span>›</span> <a href="/${categorySlug(show.section)}/">${escText(show.section)}</a> <span>›</span> <span class="current">${escText(show.name)}</span>
</nav>

<article class="show">
  <div class="show-hero">
    <div class="wrap show-hero-inner">
      <div class="show-cover">
        <img src="${esc(show.image)}" alt="${esc(show.name)}">
      </div>
      <div class="show-head">
        <span class="pill">${escText(show.section)}</span>
        <h1 class="show-title">${escText(dashToComma(show.name))}</h1>
        <p class="show-announce">${escText(show.announce || '')}</p>
        ${artistUrlByName[show.name] ? `<p class="show-artist-link"><a href="${esc(artistUrlByName[show.name])}">Все концерты ${escText(show.name)} ›</a></p>` : ''}
        <div class="show-facts">
          <div class="fact"><span class="fact-k">Даты</span><span class="fact-v">${formatDate(show.dateFrom)}</span></div>
          <div class="fact"><span class="fact-k">Место</span><span class="fact-v">${cities.length ? cities.map(c => cityUrlByCity[c] ? `<a href="${cityUrlByCity[c]}">${escText(c)}</a>` : escText(c)).join(' · ') : 'уточняется'}</span></div>
          <div class="fact"><span class="fact-k">Цена</span><span class="fact-v">${priceLabel(show.priceMin, show.priceMax)}</span></div>
        </div>
        ${sold ? `<span class="btn btn-soldout btn-lg">Билеты распроданы</span>` : `<a class="btn btn-primary btn-lg" href="#seances">Заказать билеты</a>`}
      </div>
    </div>
  </div>

  <div class="wrap show-grid">
    <section class="show-desc">
      <p class="show-lead">${aiLede}${escText(scheduleSummary)}</p>
      <h2>О мероприятии</h2>
      <div class="rte">${safeHtml(show.description)}</div>
      ${showGuidesBlock(show)}
    </section>

    <aside class="show-aside">
      <div class="aside-card">
        <span class="aside-price-k">Цена билета</span>
        <span class="aside-price-v${sold ? ' soldout' : ''}">${sold ? 'Билеты распроданы' : priceLabel(show.priceMin, show.priceMax)}</span>
        ${sold ? `<span class="btn btn-soldout btn-block">Билеты распроданы</span>` : `<a class="btn btn-primary btn-block" href="#seances">Выбрать дату</a>`}
        <p class="aside-note">${sold ? 'Мероприятие распродано' : 'Покупка билетов'}</p>
        <p class="faq-hint">Вопросы об отмене или получении билетов? <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">Гид по частым вопросам ›</a></p>
      </div>
    </aside>
  </div>

${enrichmentSection(show)}
  <section id="seances" class="wrap seances">
    <h2>Даты и билеты</h2>
    <div class="table-wrap">
      <table class="seance-table">
        <thead>
          <tr><th>Дата</th><th>Время</th><th>Город</th><th>Зал</th><th>Цена</th><th></th></tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>
    <p class="faq-hint faq-hint-center">Вопросы об отмене или получении билетов? <a href="/magazine/${encodeURI('частые-вопросы-о-покупке-билетов')}/">Читайте гид по частым вопросам ›</a></p>
    ${telegramCta()}
  </section>
${hanukkahLinksSection(show) || relatedShowsSection(show)}
${cityMoreSection(show)}
  ${sold ? '' : `<div class="mobile-cta"><a class="mobile-cta-btn" href="#seances">Купить билеты ›</a></div>`}
</article>`;

  const html = page({
    title: `${show.name} | Билеты ${CUR_YEAR}`,
    description: metaDesc,
    canonical,
    head: eventSchema(show) +
      `\n<meta property="og:image" content="${esc(show.image)}">`,
    body,
    alt: altUrlOf(show),
    match: false,
  });

  const dir = path.join(BRAND.outDir, ...show._dir.split('/'));
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
}

/* --------------------------- Индекс поиска ------------------------------ */
function buildSearchIndex(shows) {
  const index = shows.map(s => {
    const cities = [...new Set((s.Seances || []).map(z => z.city).filter(Boolean))];
    return {
      id: s.id,
      name: s.name,
      section: s.section,
      image: s.image,
      priceMin: s.priceMin,
      priceMax: s.priceMax,
      dateFrom: s.dateFrom,
      dateTo: s.dateTo,
      dates: [...new Set((s.Seances || []).map(z => z.date).filter(Boolean))],
      cities,
      url: s._url,
      announce: stripTags(s.announce || s.description).slice(0, 120),
    };
  });
  ensureDir(path.join(BRAND.outDir, 'data'));
  fs.writeFileSync(path.join(BRAND.outDir, 'data', 'search-index.json'),
    JSON.stringify(index, null, 2), 'utf8');
}

/* --------------------------- Карта сайта и robots --------------------------- */
function buildSitemap(shows) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: BRAND.domain + '/', pri: '1.0' },
    ...HUB_PAGES.map(p => ({ loc: `${BRAND.domain}/${p.slug}`, pri: '0.9' })),
    ...CITY_PAGES.filter(p => CITY_INDEXED.has(p.slug)).map(p => ({ loc: `${BRAND.domain}/${p.slug}/`, pri: '0.9' })),
    ...[...KIDS_INDEXED].map(slug => ({ loc: `${BRAND.domain}/${slug}/`, pri: '0.8' })),
    ...GENRE_PAGES.map(p => ({ loc: `${BRAND.domain}${p.url}`, pri: '0.8' })),
    { loc: `${BRAND.domain}/артисты/`, pri: '0.7' },
    ...ARTIST_REGISTRY.map(a => ({ loc: `${BRAND.domain}${a.url}`, pri: '0.7' })),
    ...VENUE_REGISTRY.map(v => ({ loc: `${BRAND.domain}${v.url}`, pri: '0.7' })),
    { loc: `${BRAND.domain}/magazine/`, pri: '0.7' },
    ...MAGAZINE_ARTICLES.map(a => ({ loc: `${BRAND.domain}${a.url}`, pri: '0.6' })),
    ...LANDING_PAGES.map(a => ({ loc: `${BRAND.domain}${a.url}`, pri: '0.8' })),
    { loc: `${BRAND.domain}/magazine/news/`, pri: '0.7' },
    ...NEWS_ARTICLES.map(a => ({ loc: `${BRAND.domain}${a.url}`, pri: '0.6' })),
    ...shows.map(s => ({ loc: `${BRAND.domain}${s._url}`, pri: '0.8' })),
    ...STATIC_SLUGS.map(slug => ({ loc: `${BRAND.domain}/${slug}`, pri: '0.4' })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc.startsWith('http') ? encodeURI(u.loc).replace(/&/g, '&amp;') : u.loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>${u.pri}</priority>
  </url>`).join('\n')}
</urlset>`;
  fs.writeFileSync(path.join(BRAND.outDir, 'sitemap.xml'), xml, 'utf8');

  const robots = `User-agent: *
Allow: /

Sitemap: ${BRAND.domain}/sitemap.xml
`;
  fs.writeFileSync(path.join(BRAND.outDir, 'robots.txt'), robots, 'utf8');
}

/* ------------------------------ ads.txt (AdSense) --------------------- */
function buildAdsTxt() {
  fs.writeFileSync(path.join(BRAND.outDir, 'ads.txt'), BRAND.adsTxt + '\n', 'utf8');
}

/* ------------------------------ אימות Bing Webmaster ------------------- */
function buildBingAuth() {
  const xml = `<?xml version="1.0"?>
<users>
	<user>84919E5223369CB1E1E5CB1A50CED563</user>
</users>
`;
  fs.writeFileSync(path.join(BRAND.outDir, 'BingSiteAuth.xml'), xml, 'utf8');
  // מפתח IndexNow (Bing / Yandex): הקובץ מוכיח שהאתר שלנו. הפינג עצמו נשלח מ-indexnow.js ב-GitHub Actions
  const key = fs.readFileSync(path.join(__dirname, 'indexnow-key.txt'), 'utf8').trim();
  fs.writeFileSync(path.join(BRAND.outDir, key + '.txt'), key, 'utf8');
}

/* ------------------------------ llms.txt (מפה לכלי AI) ---------------- */
// רק נתונים מהפיד ומהגדרות העמודים, בלי מקפים (חוק ברזל 2)
function buildLlmsTxt(shows) {
  const clean = t => unent(stripTags(String(t || '').replace(/&nbsp;/g, ' '))).replace(/\s+[—–-]+\s+/g, ', ').replace(/[—–]/g, ' ').replace(/\s+/g, ' ').trim();
  const head = t => clean(String(t).split(' | ')[0]);
  const today = ymdStr(israelToday());
  const sections = {};
  shows.forEach(s => { sections[s.section] = (sections[s.section] || 0) + 1; });
  const upcoming = shows
    .map(s => ({ s, z: (s.Seances || []).filter(z => String(z.date) >= today).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0] }))
    .filter(x => x.z && ENRICHMENTS[String(x.s.id)] && ENRICHMENTS[String(x.s.id)].paragraph)
    .sort((a, b) => String(a.z.date).localeCompare(String(b.z.date)))
    .slice(0, 40);
  const ddmm = d => { const [y, m, dd] = String(d).split('-'); return `${+dd}.${+m}.${y}`; };
  const txt = `# ${BRAND.nameHe} (topafisha.co.il)

> ${BRAND.identity} В афише: концерты, спектакли, детские спектакли, балет, опера, стендап и выставки по всей стране (мероприятий в афише: ${shows.length}). Даты, залы и цены обновляются из официальной кассы дважды в день. Билеты заказываются на официальной кассе, ссылка есть на странице каждого мероприятия. Версия на иврите: ${BRAND.altSite}

## Главные разделы
- [Главная](${BRAND.domain}/): вся афиша с фильтрами по дате, городу и жанру
${HUB_PAGES.map(p => `- [${head(p.title)}](${BRAND.domain}/${p.slug}): ${clean(p.desc)}`).join('\n')}

## Жанры
${Object.entries(sections).sort((a, b) => b[1] - a[1]).map(([sec, n]) => `- [${clean(sec)}](${BRAND.domain}/${categorySlug(sec)}/): ${n}`).join('\n')}

## Города
${CITY_PAGES.map(c => `- [${clean(c.h1)}](${BRAND.domain}/${c.slug}/)`).join('\n')}

## Ближайшие мероприятия
${upcoming.map(({ s, z }) => `- [${clean(s.name)}](${BRAND.domain}${s._url}): ${ddmm(z.date)}${z.city ? ', ' + clean(z.city) : ''}`).join('\n')}

## Справка
- [Контакты](${BRAND.domain}/contact)
- [Условия использования](${BRAND.domain}/terms)
`;
  fs.writeFileSync(path.join(BRAND.outDir, 'llms.txt'), txt, 'utf8');
}

/* ------------------------------ Ассеты (CSS/JS) ------------------------- */
function buildAssets() {
  const outAssets = path.join(BRAND.outDir, 'assets');
  ensureDir(outAssets);
  fs.writeFileSync(path.join(outAssets, 'styles.css'), STYLES, 'utf8');
  fs.writeFileSync(path.join(outAssets, 'app.js'), APP_JS, 'utf8');
  fs.writeFileSync(path.join(outAssets, 'accessibility.js'), A11Y_JS, 'utf8');
  fs.writeFileSync(path.join(outAssets, 'live.js'), LIVE_JS, 'utf8');
  const srcAssets = path.join(__dirname, 'assets');
  if (fs.existsSync(srcAssets)) {
    for (const f of fs.readdirSync(srcAssets)) {
      fs.copyFileSync(path.join(srcAssets, f), path.join(outAssets, f));
    }
  }
}

const STYLES = `:root{
  --bg:#f7f4f0; --card:#ffffff; --ink:#181320; --muted:#7a7385;
  --line:#ece7e1; --plum:#6d1f4b; --plum-d:#57173b; --gold:#bf9b48; --gold-d:#a07f2e;
  --accent:linear-gradient(135deg,#6d1f4b 0%,#a63a63 55%,#bf9b48 130%);
  --shadow:0 10px 30px rgba(24,19,32,.08); --shadow-sm:0 4px 14px rgba(24,19,32,.06);
  --radius:18px; --wrap:1160px;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);
  font-family:'Rubik',system-ui,'Segoe UI',Arial,sans-serif;
  font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
img{max-width:100%;display:block}
.wrap{max-width:var(--wrap);margin-inline:auto;padding-inline:20px;width:100%}

/* header */
.site-header{position:sticky;top:0;z-index:50;background:rgba(247,244,240,.85);
  backdrop-filter:saturate(140%) blur(10px);border-bottom:1px solid var(--line)}
.header-inner{display:flex;align-items:center;justify-content:space-between;height:68px}
.brand{display:flex;align-items:center;gap:10px}
.site-logo{height:40px;width:auto;max-width:100%;display:block}
@media(max-width:560px){.site-logo{height:34px}}
.top-nav{display:flex;gap:20px;align-items:center}
.top-nav a{color:var(--muted);font-weight:600}
.top-nav a:hover{color:var(--plum)}
.lang-switch{border:1px solid var(--line);border-radius:999px;padding:5px 12px;font-size:13px;color:var(--plum)}
.lang-switch:hover{background:var(--plum);color:#fff;border-color:var(--plum)}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;
  border:0;cursor:pointer;font-family:inherit;font-weight:700;border-radius:12px;
  padding:12px 20px;font-size:15px;transition:transform .12s ease,box-shadow .2s ease;white-space:nowrap}
.btn-primary{background:var(--accent);color:#fff;box-shadow:0 8px 20px rgba(109,31,75,.28)}
.btn-primary:hover{transform:translateY(-2px);box-shadow:0 12px 26px rgba(109,31,75,.35)}
.btn-sm{padding:9px 14px;font-size:14px;border-radius:10px}
.btn-lg{padding:15px 30px;font-size:17px}
.btn-block{width:100%}

/* hero */
.hero{background:
  radial-gradient(1200px 400px at 90% -10%,rgba(191,155,72,.16),transparent 60%),
  radial-gradient(900px 380px at 0% 0%,rgba(109,31,75,.14),transparent 55%);
  border-bottom:1px solid var(--line)}
.hero-inner{padding:64px 20px 54px;text-align:center}
.hero-eyebrow{color:var(--gold-d);font-weight:700;letter-spacing:.5px;margin:0 0 10px;text-transform:uppercase;font-size:13px}
.hero-title{font-size:clamp(28px,5vw,46px);line-height:1.15;margin:0 0 14px;font-weight:800}
.hero-sub{color:var(--muted);max-width:620px;margin:0 auto 26px;font-size:18px}
.search-box{max-width:560px;margin-inline:auto}
.search-box input{width:100%;padding:16px 20px;border-radius:16px;border:1px solid var(--line);
  background:var(--card);font-family:inherit;font-size:17px;box-shadow:var(--shadow-sm);outline:none}
.date-quick{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:14px}
.date-quick .chip{padding:9px 16px}
@media(max-width:480px){.date-quick{gap:6px}.date-quick .chip{padding:9px 11px;font-size:13px}}
.search-box input:focus{border-color:var(--plum);box-shadow:0 0 0 4px rgba(109,31,75,.12)}

/* filters */
.main{padding-block:34px 60px}
.filters{display:flex;flex-direction:column;gap:14px;margin-bottom:26px}
.filter-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.filter-label{font-weight:700;color:var(--muted);min-width:70px;font-size:14px}
.chips{display:flex;gap:9px;flex-wrap:wrap}
.chip{border:1px solid var(--line);background:var(--card);color:var(--ink);
  padding:8px 15px;border-radius:999px;cursor:pointer;font-family:inherit;font-weight:600;
  font-size:14px;transition:all .15s ease}
.chip:hover{border-color:var(--plum);color:var(--plum)}
.chip.is-active{background:var(--plum);border-color:var(--plum);color:#fff}
.venue-chips .chip{max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

.hanukkah-more{margin-top:34px}
.ended-notice{margin-top:14px;padding:16px 18px;border-radius:12px;background:rgba(255,200,61,.12);border:1px solid rgba(255,200,61,.45)}
.ended-notice p{margin:6px 0 0}
.hanukkah-hub-link{margin-top:16px;font-weight:700;text-align:center}
.related{margin-bottom:34px;padding-bottom:30px;border-bottom:1px solid var(--line)}
.card.is-more{display:none}
.more-wrap{text-align:center;margin:22px 0 8px}
.related .section-title{margin-bottom:16px}
.filters-toggle,.filters-done{display:none}
@media(max-width:767px){
  .filters-toggle{display:flex;align-items:center;gap:10px;width:100%;padding:13px 16px;margin-bottom:16px;border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--ink);font:inherit;font-weight:700;font-size:15px;cursor:pointer;box-shadow:var(--shadow-sm)}
  .filters-toggle>span:first-child{flex:1;text-align:start}
  .filters-toggle::after{content:'';width:8px;height:8px;border-right:2px solid var(--plum);border-bottom:2px solid var(--plum);transform:rotate(45deg);margin-top:-4px;transition:transform .2s}
  .filters-toggle[aria-expanded="true"]::after{transform:rotate(-135deg);margin-top:4px}
  .filters-toggle:focus-visible{outline:2px solid var(--plum);outline-offset:2px}
  .filters-count{background:var(--plum);color:#fff;border-radius:999px;min-width:22px;height:22px;padding:0 7px;font-size:13px;display:inline-flex;align-items:center;justify-content:center}
  .filters-count[hidden]{display:none}
  #filters-panel{display:none}
  #filters-panel.is-open{display:flex}
  .filters-done{display:block;width:100%}
  .results-head{scroll-margin-top:76px}
}
.results-head{scroll-margin-top:84px;display:flex;align-items:baseline;justify-content:space-between;margin-bottom:18px;gap:12px;flex-wrap:wrap}
.section-title{font-size:24px;margin:0;font-weight:800}
.hero-title small{display:block;font-size:.5em;font-weight:700;line-height:1.35;margin-top:12px;color:var(--plum)}
#grid{grid-auto-flow:dense}
.home-mag{grid-column:1/-1;min-width:0;background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:20px}
.home-mag[hidden]{display:none}
.home-mag-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:14px}
.home-mag-head a{color:var(--plum);font-weight:700;font-size:15px;white-space:nowrap}
.home-mag-row{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.home-mag-card{display:flex;flex-direction:column;gap:6px;color:inherit;text-decoration:none;min-width:0}
.home-mag-card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px;background:#efe9e2}
.home-mag-card strong{font-size:17px;line-height:1.35}
.home-mag-card:hover strong{color:var(--plum)}
.home-mag-card span{color:var(--muted);font-size:14px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
@media(max-width:720px){.home-mag{padding:16px}.home-mag-row{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:78%;overflow-x:auto;scroll-snap-type:x mandatory;gap:14px;padding-bottom:6px}.home-mag-card{scroll-snap-align:start}}
.mag-jump{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 22px}
.mag-jump a{border:1px solid var(--line);background:var(--card);border-radius:999px;padding:8px 16px;font-weight:700;font-size:15px;color:var(--plum);text-decoration:none}
.mag-index .mag-section-title{scroll-margin-top:84px}
.results-count{color:var(--muted);font-weight:600}

/* grid + cards */
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:24px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);
  overflow:hidden;display:flex;flex-direction:column;box-shadow:var(--shadow-sm);
  transition:transform .15s ease,box-shadow .2s ease}
.card:hover{transform:translateY(-4px);box-shadow:var(--shadow)}
.card-media{position:relative;aspect-ratio:16/10;overflow:hidden;background:#efe9e2}
.card-media img{width:100%;height:100%;object-fit:cover;transition:transform .4s ease}
.card:hover .card-media img{transform:scale(1.05)}
.card-badge{position:absolute;top:12px;inset-inline-start:12px;background:rgba(24,19,32,.72);
  color:#fff;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:600;backdrop-filter:blur(4px)}
.card-body{padding:16px 18px 18px;display:flex;flex-direction:column;gap:9px;flex:1}
.card-title{font-size:18px;margin:0;line-height:1.3;font-weight:700}
.card-title a:hover{color:var(--plum)}
.card-meta{display:flex;flex-wrap:wrap;gap:6px 14px;color:var(--muted);font-size:13.5px;margin:0}
.card-meta .ico-cal::before{content:"📅 "}
.card-meta .ico-pin::before{content:"📍 "}
.card-announce{color:var(--muted);font-size:14px;margin:0;
  display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.card-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:auto;padding-top:4px}
.card-price{font-weight:800;color:var(--plum);font-size:16px}
.soldout{color:#c0392b;font-weight:800}
.btn-soldout{background:#ece5dd;color:#8a7f72;box-shadow:none}
.btn-soldout:hover{transform:none;box-shadow:none}
span.btn-soldout{cursor:default}
.aside-price-v.soldout{color:#c0392b}
.empty{text-align:center;color:var(--muted);padding:40px;font-size:18px}

/* city select + load more */
.city-select{border:1px solid var(--line);background:var(--card);color:var(--ink);
  padding:8px 15px;border-radius:999px;cursor:pointer;font-family:inherit;font-weight:600;
  font-size:14px;transition:all .15s ease;max-width:230px;
  appearance:none;-webkit-appearance:none;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236d1f4b' stroke-width='3'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right 12px center;padding-inline-end:30px}
.city-select:hover{border-color:var(--plum);color:var(--plum)}
.city-select:focus-visible{outline:2px solid var(--plum);outline-offset:1px}
.load-more-wrap{display:flex;justify-content:center;margin-top:34px}
.load-more-wrap[hidden]{display:none}
.load-more-btn{padding:14px 40px;font-size:16px}

/* breadcrumb */
.breadcrumb{padding-block:18px 4px;color:var(--muted);font-size:14px;display:flex;gap:8px;flex-wrap:wrap}
.breadcrumb a:hover{color:var(--plum)}
.breadcrumb .current{color:var(--ink);font-weight:600}

/* show page */
.show-hero{padding-block:20px 28px}
.show-hero-inner{display:grid;grid-template-columns:minmax(0,420px) 1fr;gap:34px;align-items:start}
.show-cover{border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow);background:#efe9e2;aspect-ratio:16/10}
.show-cover img{width:100%;height:100%;object-fit:cover}
.pill{display:inline-block;background:rgba(109,31,75,.1);color:var(--plum);font-weight:700;
  padding:6px 14px;border-radius:999px;font-size:13px;margin-bottom:12px}
.show-title{font-size:clamp(24px,4vw,36px);margin:0 0 10px;line-height:1.2;font-weight:800}
.show-lead{font-size:17px;line-height:1.7;font-weight:600;color:var(--ink);background:var(--bg);border-radius:10px;padding:14px 16px;margin:0 0 18px;border-inline-start:3px solid var(--plum)}
/* Mobile sticky CTA — изолированный блок, легко отключить (удалить блок и .mobile-cta в шаблоне) */
.mobile-cta{display:none}
@media(max-width:767px){
  .mobile-cta{display:block;position:fixed;inset-inline:0;bottom:0;z-index:80;background:#fff;box-shadow:0 -2px 16px rgba(0,0,0,.14);padding:10px 14px calc(10px + env(safe-area-inset-bottom))}
  .mobile-cta-btn{display:block;text-align:center;background:#16a34a;color:#fff;font-weight:800;font-size:17px;padding:15px;border-radius:12px;text-decoration:none;box-shadow:0 2px 8px rgba(22,163,74,.35)}
  .mobile-cta-btn:active{background:#12833c}
  body:has(.mobile-cta){padding-bottom:84px}
}
.show-announce{color:var(--muted);font-size:18px;margin:0 0 12px}
.show-artist-link{margin:0 0 18px}
.show-artist-link a{color:var(--plum);font-weight:700;font-size:15px}
.show-artist-link a:hover{text-decoration:underline}
.show-facts{display:flex;gap:26px;flex-wrap:wrap;margin-bottom:22px}
.fact{display:flex;flex-direction:column;gap:2px}
.fact-k{color:var(--muted);font-size:13px;font-weight:600}
.fact-v{font-weight:700;font-size:15px}

.show-grid{display:grid;grid-template-columns:1fr 320px;gap:34px;padding-block:20px 10px;align-items:start}
.show-desc h2,.seances h2{font-size:22px;font-weight:800;margin:0 0 14px}
.show-enrichment{padding-block:8px 8px;max-width:820px}
.show-enrichment h2{font-size:22px;font-weight:800;margin:0 0 14px}
.show-enrichment-lead{font-size:17px;line-height:1.8;color:var(--ink);margin:0 0 18px}
.rte{color:#312a3a;font-size:16.5px;line-height:1.85}
.rte strong{color:var(--ink)}
.show-aside{position:sticky;top:88px}
.aside-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);
  padding:22px;box-shadow:var(--shadow-sm);display:flex;flex-direction:column;gap:10px;text-align:center}
.aside-price-k{color:var(--muted);font-size:13px;font-weight:600}
.aside-price-v{font-size:26px;font-weight:800;color:var(--plum)}
.aside-note{color:var(--muted);font-size:12.5px;margin:4px 0 0}

/* seance table */
.seances{padding-block:26px 60px}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);box-shadow:var(--shadow-sm)}
.seance-table{width:100%;border-collapse:collapse;min-width:640px}
.seance-table th,.seance-table td{padding:15px 16px;text-align:start;border-bottom:1px solid var(--line);font-size:15px}
.seance-table thead th{background:#faf7f3;font-weight:700;color:var(--muted);font-size:13.5px}
.seance-table tbody tr:last-child td{border-bottom:0}
.seance-table tbody tr:hover{background:#fbf8f4}

/* footer */
.site-footer{background:#211a2b;color:#cfc7d6;padding-block:50px 22px;margin-top:24px}
.footer-grid{display:grid;grid-template-columns:1.7fr 1fr 1fr 1fr;gap:36px}
.footer-col{min-width:0}
.foot-brand{font-weight:800;color:#fff;font-size:19px;margin-bottom:12px}
.foot-desc{max-width:360px;margin:0;font-size:14px;line-height:1.85;color:#a99fb4}
.footer-title{color:#fff;font-size:15px;font-weight:700;margin:0 0 15px;padding-bottom:9px;
  border-bottom:1px solid rgba(255,255,255,.12)}
.footer-links{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.footer-links a,.footer-links span{color:#b4aabf;font-size:14px;transition:color .15s ease}
.footer-links a:hover{color:var(--gold)}
.footer-links span{cursor:default}
.footer-bottom{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;
  margin-top:36px;padding-top:20px;border-top:1px solid rgba(255,255,255,.1)}
.foot-copy,.foot-disclaimer{font-size:13px;color:#8b8199}
.footer-legal-links{font-size:13px;color:#8b8199;display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:center}
.footer-legal-links a{color:#cfc7d6;font-weight:600}
.footer-legal-links a:hover{color:var(--gold)}

/* footer timing links row */
.footer-timing{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;
  margin-top:30px;padding-top:20px;border-top:1px solid rgba(255,255,255,.1)}
.footer-timing-label{color:#8b8199;font-weight:700;font-size:13px}
.footer-timing a{color:#cfc7d6;font-size:14px;font-weight:600}
.footer-timing a:hover{color:var(--gold)}

/* hub (timing) landing pages */
.hub{padding-block:6px 50px}
.hub .breadcrumb{padding-block:18px 2px}
.hub-title{font-size:clamp(26px,4vw,38px);font-weight:800;margin:8px 0 10px;line-height:1.2}
.hub-intro{color:var(--muted);font-size:17px;max-width:760px;margin:0 0 22px;line-height:1.7}
.genre-seo{max-width:760px;margin:0 0 22px;line-height:1.7}
.genre-seo h2{font-size:clamp(20px,3vw,24px);font-weight:800;color:var(--ink);margin:0 0 12px}
.genre-seo p{color:var(--muted);font-size:16px;margin:0 0 10px}
.genre-seo strong{color:var(--ink);font-weight:700}
.genre-seo p.genre-seo-cta{color:#2563eb;font-weight:700}
.hub .results-head{margin-bottom:18px}
.hub-empty{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);
  padding:28px;box-shadow:var(--shadow-sm);text-align:center;color:var(--muted)}
.hub-empty p{margin:0 0 16px;font-size:17px}
.hub-empty-links{list-style:none;margin:0;padding:0;display:flex;gap:10px 18px;flex-wrap:wrap;justify-content:center}
.hub-empty-links a{color:var(--plum);font-weight:700;text-decoration:underline}
.artist-list-section{margin-top:40px;border-top:1px solid var(--line);padding-top:26px}
.artist-list-section h2{font-size:20px;font-weight:800;margin:0 0 16px}
.artist-list{list-style:none;margin:0;padding:0;columns:3;column-gap:28px}
.artist-list li{margin:0 0 9px;break-inside:avoid}
.artist-list a{color:var(--ink);font-size:14.5px}
.artist-list a:hover{color:var(--plum);text-decoration:underline}
@media(max-width:780px){.artist-list{columns:2}}
@media(max-width:480px){.artist-list{columns:1}}

/* static / legal pages */
.static{padding-block:6px 46px}
.static-inner{max-width:820px}
.static .breadcrumb{padding-block:18px 2px}
.static-title{font-size:clamp(26px,4vw,38px);font-weight:800;margin:8px 0 16px;line-height:1.2}
.static-updated{color:var(--muted);font-size:14px;margin:0 0 22px}
.static-body h2{font-size:20px;font-weight:800;margin:26px 0 10px}
.static-body p{margin:0 0 14px}
.static-body a{color:var(--plum);text-decoration:underline}

/* ===== magazine (editorial layout) ===== */
.mag-index{padding-block:6px 50px}
.mag-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:26px;margin-top:8px}
.mag-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;
  display:flex;flex-direction:column;box-shadow:var(--shadow-sm);transition:transform .15s ease,box-shadow .2s ease}
.mag-card:hover{transform:translateY(-4px);box-shadow:var(--shadow)}
.mag-card-media{display:block;aspect-ratio:16/9;overflow:hidden;background:#efe9e2}
.mag-card-media img{width:100%;height:100%;object-fit:cover}
.mag-card-body{padding:16px 18px 18px;display:flex;flex-direction:column;gap:8px;flex:1}
.mag-card-date{color:var(--gold-d);font-size:12.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px}
.mag-card-title{font-size:19px;margin:0;line-height:1.3;font-weight:800}
.mag-card-title a:hover{color:var(--plum)}
.mag-card-desc{color:var(--muted);font-size:14px;margin:0;flex:1;
  display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.mag-card-link{color:var(--plum);font-weight:700;font-size:14px;margin-top:2px}
.mag-subnav{margin:-6px 0 22px}
.mag-subnav-link{display:inline-block;background:var(--plum);color:#fff;font-weight:700;font-size:15px;padding:9px 18px;border-radius:999px;text-decoration:none;box-shadow:var(--shadow-sm)}
.mag-subnav-link:hover{background:var(--plum-d)}
.mag-section-title{font-size:22px;font-weight:800;margin:26px 0 16px}
.mag-index .mag-section-title:first-of-type{margin-top:8px}
.landing-page{padding-block:6px 50px}
.landing-count{color:var(--muted);font-size:15px;margin:4px 0 18px}
.landing-empty{background:var(--bg);border-left:3px solid var(--gold);border-radius:6px;padding:10px 14px;color:var(--muted);font-style:italic;font-size:14px;margin:0 0 18px}
.landing-related{margin-top:26px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:14px}

/* News Layout — раздел новостей */
.news-hub{padding-block:6px 50px}
.news-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:22px;margin-top:10px}
.news-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;display:flex;flex-direction:column;box-shadow:var(--shadow-sm);transition:transform .15s ease,box-shadow .2s ease}
.news-card:hover{transform:translateY(-4px);box-shadow:var(--shadow)}
.news-card-media{display:block;aspect-ratio:16/9;overflow:hidden;background:#efe9e2}
.news-card-media img{width:100%;height:100%;object-fit:cover}
.news-card-body{padding:14px 16px 16px;display:flex;flex-direction:column;gap:7px;flex:1}
.news-card-kicker{color:var(--gold-d);font-size:11.5px;font-weight:800;letter-spacing:.5px}
.news-card-title{font-size:17px;line-height:1.35;margin:0;flex:1}
.news-card-title a{color:var(--ink);text-decoration:none}
.news-card-title a:hover{color:var(--plum)}
.news-card-date{color:var(--muted);font-size:12.5px;font-weight:600}
.news-article{padding-block:6px 56px}
.news-wrap{max-width:720px}
.news-article .breadcrumb{padding-block:18px 2px}
.news-kicker{display:inline-block;background:var(--gold);color:#fff;font-size:12.5px;font-weight:800;letter-spacing:.5px;padding:4px 12px;border-radius:999px;margin-bottom:8px}
.news-headline{font-size:clamp(26px,4.5vw,38px);font-weight:800;line-height:1.22;margin:6px 0 8px}
.news-dateline{color:var(--muted);font-size:14px;font-weight:600;margin:0 0 18px}
.news-hero{margin:0 0 22px;border-radius:var(--radius);overflow:hidden}
.news-hero img{width:100%;height:auto;display:block}
.news-lede{font-size:19px;line-height:1.6;font-weight:600;color:var(--ink)}
.news-body.rte p{margin:0 0 14px;line-height:1.75}
.news-cta{display:inline-block;background:var(--plum);color:#fff;font-weight:800;padding:11px 22px;border-radius:999px;text-decoration:none;box-shadow:var(--shadow-sm)}
.news-cta:hover{background:var(--plum-d)}
.news-related{font-size:14px;color:var(--muted);border-top:1px solid var(--line);padding-top:14px;margin-top:20px}
.news-back{margin-top:22px}
.news-back a{color:var(--plum);font-weight:700;text-decoration:none}

.mag-article{padding-block:6px 56px}
.mag-wrap{max-width:760px}
.mag-article .breadcrumb{padding-block:18px 2px}
.mag-title{font-size:clamp(28px,5vw,42px);font-weight:800;line-height:1.2;margin:8px 0 10px}
.mag-byline{color:var(--muted);font-size:14.5px;margin:0 0 22px}
.mag-hero{margin:0 0 26px;border-radius:var(--radius);overflow:hidden;box-shadow:var(--shadow)}
.mag-hero img{width:100%;height:auto;display:block}
.mag-body{font-size:18px;line-height:1.9;color:#2c2536}
.mag-body h2{font-size:24px;font-weight:800;margin:32px 0 12px;color:var(--ink);line-height:1.25}
.mag-body h3{font-size:20px;font-weight:700;margin:24px 0 10px}
.mag-body p{margin:0 0 18px}
.mag-body a{color:var(--plum);text-decoration:underline}
.mag-body ul{margin:0 0 18px;padding-inline-start:22px;display:flex;flex-direction:column;gap:10px}
.mag-body blockquote{margin:0 0 18px;padding:12px 18px;border-inline-start:4px solid var(--gold);
  background:#faf7f3;border-radius:0 10px 10px 0;color:#4a4356}
.mag-body figure{margin:0 0 22px}
.mag-body figure img{width:100%;border-radius:var(--radius)}
.mag-picks li{line-height:1.7}
.mag-buy{white-space:nowrap;font-weight:700}
.faq-item{border:1px solid var(--line);border-radius:12px;background:var(--card);margin:0 0 12px;overflow:hidden;box-shadow:var(--shadow-sm)}
.faq-item summary{cursor:pointer;list-style:none;padding:16px 20px;font-weight:700;font-size:17px;color:var(--ink);position:relative;padding-inline-start:46px}
.faq-item summary::-webkit-details-marker{display:none}
.faq-item summary::before{content:"+";position:absolute;inset-inline-start:18px;top:50%;transform:translateY(-50%);width:22px;height:22px;line-height:22px;text-align:center;background:var(--plum);color:#fff;border-radius:50%;font-weight:800;font-size:16px}
.faq-item[open] summary::before{content:"–"}
.faq-item[open] summary{color:var(--plum)}
.faq-answer{padding:0 20px 18px 20px;line-height:1.75;color:var(--ink)}
.faq-answer a{color:var(--plum);font-weight:700}
.faq-foot{margin-top:22px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:15px}
.faq-hint{font-size:13px;color:var(--muted);margin:10px 0 0;line-height:1.5;opacity:.85}
.faq-hint a{color:var(--muted);text-decoration:underline;font-weight:600}
.faq-hint a:hover{color:var(--plum);opacity:1}
.faq-hint-center{text-align:center;margin-top:18px}
.tg-cta{display:flex;align-items:center;gap:12px;max-width:640px;margin:22px auto 0;padding:12px 16px;border-radius:14px;background:#eaf5fc;border:1px solid #c6e3f5;color:#1d3b4f;text-decoration:none}
.tg-cta:hover{background:#dff0fa}
.tg-cta-icon{flex:none;width:38px;height:38px;border-radius:50%;background:#2aabee;color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px}
.tg-cta-text{flex:1;font-size:14px;line-height:1.35}
.tg-cta-text b{display:block;font-size:15px}
.tg-cta-go{flex:none;font-weight:700;color:#1b8ad3;font-size:14px}
@media (max-width:520px){.tg-cta-go{display:none}}
.mag-sect{color:var(--gold-d);font-weight:700;font-size:13px}
.mag-note{display:block;margin-top:10px;padding:10px 14px;background:var(--bg);border-left:3px solid var(--gold);border-radius:6px;color:var(--muted);font-style:italic;font-size:14px}
.mag-picks li{line-height:1.7;margin-bottom:4px}
.show-guide{margin:16px 0 0;padding:10px 14px;background:rgba(109,31,75,.06);border-radius:10px;font-weight:600}
.show-guide a,.genre-guides a,.mag-more a{color:var(--plum);font-weight:700}
.genre-guides{margin:0 0 16px;line-height:1.9}
.mag-more{padding-inline-start:20px;line-height:2}
.mag-body .mag-cards{grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px;margin:0 0 18px;line-height:1.5}
.mag-body .mag-cards a{text-decoration:none;color:inherit}
.mag-body .mag-cards .btn-primary{color:#fff;font-size:14px;padding:8px 14px}
.mag-body .mag-cards .card-title{font-size:17px;margin:0}
.mag-body .mag-cards p{margin:0}
.mag-back{margin-top:30px;padding-top:20px;border-top:1px solid var(--line)}
.mag-back a{color:var(--plum);font-weight:700}
@media(max-width:860px){
  .footer-grid{grid-template-columns:1fr 1fr;gap:30px}
  .foot-desc{max-width:none}
}
@media(max-width:560px){
  .footer-grid{grid-template-columns:1fr;gap:26px}
  .footer-bottom{flex-direction:column;align-items:flex-start;gap:8px}
}

/* responsive */
@media(max-width:860px){
  .show-hero-inner{grid-template-columns:1fr}
  .show-grid{grid-template-columns:1fr}
  .show-aside{position:static}
  .seance-table{min-width:0}
  .seance-table thead{display:none}
  .seance-table,.seance-table tbody,.seance-table tr,.seance-table td{display:block;width:100%}
  .seance-table tr{border-bottom:1px solid var(--line);padding:8px 0}
  .seance-table td{border:0;padding:7px 16px;display:flex;justify-content:space-between;gap:12px;align-items:center}
  .seance-table td::before{content:attr(data-th);color:var(--muted);font-weight:700;font-size:13px}
  .seance-table td:last-child{justify-content:flex-start}
  .seance-table td:last-child .btn{width:100%}
}
@media(max-width:560px){
  .hero-inner{padding:44px 20px 38px}
  .grid{grid-template-columns:1fr;gap:18px}
  .header-inner{height:60px}
}

/* ===== accessibility widget ===== */
.a11y-widget{position:fixed;bottom:20px;left:20px;z-index:1000;font-family:'Rubik',Arial,sans-serif}
.a11y-btn{width:54px;height:54px;border-radius:50%;border:0;cursor:pointer;background:var(--plum);color:#fff;
  display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(0,0,0,.28);transition:transform .15s ease}
.a11y-btn:hover{transform:scale(1.07)}
.a11y-btn:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.a11y-menu{position:absolute;bottom:66px;left:0;width:280px;max-width:calc(100vw - 40px);background:#fff;color:#181320;
  border-radius:16px;box-shadow:0 18px 44px rgba(0,0,0,.3);border:1px solid #e5e0da;overflow:hidden}
.a11y-menu[hidden]{display:none}
.a11y-header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;background:var(--plum);color:#fff}
.a11y-header h3{margin:0;font-size:16px;font-weight:700}
.a11y-close-btn{background:transparent;border:0;color:#fff;font-size:26px;line-height:1;cursor:pointer;padding:0 4px}
.a11y-close-btn:focus-visible{outline:2px solid var(--gold);outline-offset:2px;border-radius:4px}
.a11y-tools{padding:12px;display:flex;flex-direction:column;gap:8px}
.a11y-tool{text-align:start;padding:11px 14px;border:1px solid #e5e0da;background:#faf7f3;border-radius:10px;
  font-family:inherit;font-size:14.5px;font-weight:600;color:#181320;cursor:pointer;transition:all .12s ease}
.a11y-tool:hover{border-color:var(--plum);background:#fff}
.a11y-tool:focus-visible{outline:2px solid var(--plum);outline-offset:1px}
.a11y-tool[aria-pressed="true"]{background:var(--plum);border-color:var(--plum);color:#fff}
.a11y-reset{background:#fff;border-color:#d9b3c2;color:var(--plum)}
.a11y-reset:hover{background:#fbf1f5;border-color:var(--plum)}
.a11y-footer{padding:10px 16px 14px;border-top:1px solid #eee;color:#7a7385;text-align:center;font-size:12px}

/* ===== accessibility states (applied on <html>) ===== */
html.a11y-underline a{text-decoration:underline !important}
html.a11y-readable, html.a11y-readable body, html.a11y-readable :not(.a11y-btn):not(.a11y-btn *){
  font-family:'Arial',sans-serif !important}
html.a11y-readable p,html.a11y-readable li,html.a11y-readable .rte{line-height:1.95 !important;letter-spacing:.02em}
html.a11y-invert{filter:invert(1) hue-rotate(180deg)}
html.a11y-invert img{filter:invert(1) hue-rotate(180deg)}
html.a11y-contrast-high,html.a11y-contrast-high body{background:#000 !important}
html.a11y-contrast-high .card,html.a11y-contrast-high .aside-card,html.a11y-contrast-high .table-wrap,
html.a11y-contrast-high .search-box input,html.a11y-contrast-high .chip,html.a11y-contrast-high .seance-table thead th{
  background:#000 !important;border-color:#fff !important}
html.a11y-contrast-high h1,html.a11y-contrast-high h2,html.a11y-contrast-high h3,html.a11y-contrast-high p,
html.a11y-contrast-high span,html.a11y-contrast-high li,html.a11y-contrast-high td,html.a11y-contrast-high th,
html.a11y-contrast-high .card-title,html.a11y-contrast-high .hero-title,html.a11y-contrast-high label{color:#fff !important}
html.a11y-contrast-high a,html.a11y-contrast-high .card-price,html.a11y-contrast-high .aside-price-v{color:#ffe14d !important}
html.a11y-contrast-high .btn,html.a11y-contrast-high .btn-primary{background:#ffe14d !important;color:#000 !important;box-shadow:none !important}
html.a11y-contrast-high .card-badge,html.a11y-contrast-high .pill{background:#ffe14d !important;color:#000 !important}
@media(max-width:560px){
  .a11y-widget{bottom:14px;left:14px}
}
/* ===== skip link, mobile nav, reduced motion ===== */
.skip-link{position:absolute;top:-80px;left:12px;z-index:1100;background:var(--plum);color:#fff;padding:10px 18px;border-radius:0 0 12px 12px;font-weight:700;transition:top .15s}
.skip-link:focus{top:0;outline:3px solid var(--gold);outline-offset:2px}
#content{outline:none}
.top-nav a{white-space:nowrap}
.brand{flex-shrink:0}
.top-nav{min-width:0}
@media(max-width:480px){.top-nav .nav-home{display:none}}
@media(max-width:560px){
  .top-nav{gap:12px}
  .top-nav a{font-size:14px}
}
@media(max-width:400px){
  .site-logo{height:30px}
  .top-nav{gap:10px}
  .top-nav a{font-size:13px}
}
@media(prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms !important;animation-iteration-count:1 !important;transition-duration:.01ms !important;scroll-behavior:auto !important}
}`;

// עמודים סטטיים נבנים פעם ביום: מועד שכבר התחיל מסומן "אזלו הכרטיסים" בלי כפתור הזמנה פעיל (נטען בכל עמוד, לפני app.js)
const LIVE_JS = `(function(){
  try{
    // ההזמנה נסגרת שעה לפני תחילת ההופעה (שעון ישראל)
    var nowIL=new Date(Date.now()+3600000).toLocaleString('sv-SE',{timeZone:'Asia/Jerusalem'}).replace(' ','T').slice(0,16);
    var SOLD='<span class="soldout">Билеты распроданы</span>';
    // שורת מועד בעמוד מופע
    [].forEach.call(document.querySelectorAll('tr[data-start]'),function(tr){
      var st=tr.getAttribute('data-start');
      if(st && st<nowIL){
        var td=tr.querySelector('td[data-th="Заказ"]');
        if(td) td.innerHTML=SOLD;
      }
    });
    // קישור ישיר לקופה (מגזין, חדשות, כרטיסי 2027): כפתור הופך ל"Билеты распроданы", קישור בתמונה או בכותרת מפסיק להוביל לקופה
    [].forEach.call(document.querySelectorAll('a[data-start]'),function(a){
      var st=a.getAttribute('data-start');
      if(!st || st>=nowIL) return;
      if(a.className.indexOf('card-media')>-1 || (a.parentNode && a.parentNode.className==='card-title')){ a.removeAttribute('href'); a.removeAttribute('target'); return; }
      var s=document.createElement('span');
      s.className=a.className.indexOf('btn')>-1 ? 'btn btn-soldout' : 'soldout';
      s.textContent='Билеты распроданы';
      a.parentNode.replaceChild(s,a);
    });
    // כרטיס מופע: בעמודי "היום" נבדקים רק המועדים של היום, ובשאר העמודים כל המועדים
    var pth=''; try{pth=decodeURIComponent(location.pathname);}catch(e){}
    var todayOnly=pth.toLowerCase().indexOf('сегодня')>-1 && pth.toLowerCase().indexOf('недел')<0, todayIL=new Date().toLocaleString('sv-SE',{timeZone:'Asia/Jerusalem'}).slice(0,10);
    [].forEach.call(document.querySelectorAll('.card[data-starts]'),function(c){
      var st=(c.getAttribute('data-starts')||'').split(',').filter(Boolean);
      if(todayOnly) st=st.filter(function(x){return x.slice(0,10)===todayIL;});
      if(st.length && st.every(function(x){return x<nowIL;})){
        c.className+=' is-soldout';
        var pr=c.querySelector('.card-price'); if(pr) pr.innerHTML=SOLD;
        var b=c.querySelector('.card-foot .btn');
        if(b){ var s=document.createElement('span'); s.className='btn btn-soldout'; s.setAttribute('aria-disabled','true'); s.textContent='Билеты распроданы'; b.parentNode.replaceChild(s,b); }
      }
    });
  }catch(e){}
})();
`;

const APP_JS = `(function(){
  var grid=document.getElementById('grid');
  if(!grid) return;
  var cards=[].slice.call(grid.querySelectorAll('.card'));
  var q=document.getElementById('q');
  var countEl=document.getElementById('count');
  var emptyEl=document.getElementById('empty');
  var citySelect=document.getElementById('city-select');
  var venueSelect=document.getElementById('venue-select');
  var loadMoreWrap=document.getElementById('load-more-wrap');
  var loadMoreBtn=document.getElementById('load-more');
  var state={text:'',section:'',city:'',venue:'',date:'all'};
  var PAGE=24, shownLimit=PAGE;

  function pad(n){return (n<10?'0':'')+n;}
  function ymd(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
  function addDays(base,n){var d=new Date(base);d.setDate(d.getDate()+n);return d;}

  function matchDate(datesStr,mode){
    if(!mode||mode==='all') return true;
    var dates=(datesStr||'').split(',').filter(Boolean);
    if(!dates.length) return false;
    var now=new Date(); now.setHours(0,0,0,0);
    var today=ymd(now);
    if(mode==='today') return dates.indexOf(today)>-1;
    if(mode==='tomorrow') return dates.indexOf(ymd(addDays(now,1)))>-1;
    if(mode==='next-7'||mode==='this-month'){
      var end=ymd(addDays(now, mode==='next-7'?6:29));
      return dates.some(function(d){return d>=today && d<=end;});
    }
    if(mode==='weekend'){
      var day=now.getDay();
      var toThu=(day>=4)? -(day-4) : (4-day);
      var thu=addDays(now,toThu);
      var wk=[ymd(thu),ymd(addDays(thu,1)),ymd(addDays(thu,2))];
      return dates.some(function(d){return wk.indexOf(d)>-1;});
    }
    return true;
  }

  function render(){
    var t=state.text.trim().toLowerCase();
    var matched=0, rendered=0;
    cards.forEach(function(card){
      var name=(card.getAttribute('data-name')||'').toLowerCase();
      var section=card.getAttribute('data-section')||'';
      var cities=(card.getAttribute('data-city')||'').split('|');
      var okText=!t || name.indexOf(t)>-1 || section.toLowerCase().indexOf(t)>-1 || cities.join(' ').toLowerCase().indexOf(t)>-1;
      var okSection=!state.section || section===state.section;
      var okCity=!state.city || cities.indexOf(state.city)>-1;
      var venues=(card.getAttribute('data-venue')||'').split('|');
      var okVenue=!state.venue || venues.indexOf(state.venue)>-1;
      var okDate=matchDate(card.getAttribute('data-dates'), state.date);
      if(okText&&okSection&&okCity&&okVenue&&okDate){
        matched++;
        if(rendered<shownLimit){ card.style.display=''; rendered++; }
        else { card.style.display='none'; }
      } else {
        card.style.display='none';
      }
    });
    if(countEl) countEl.textContent='Найдено: '+matched;
    if(emptyEl) emptyEl.hidden=matched>0;
    [].forEach.call(document.querySelectorAll('.date-quick .chip'),function(c){
      c.setAttribute('aria-pressed', c.getAttribute('data-value')===state.date?'true':'false');
    });
    var hm=document.getElementById('home-mag');
    if(hm) hm.hidden=!!(t||state.section||state.city||state.venue||(state.date&&state.date!=='all'));
    if(loadMoreWrap){
      var more=matched-rendered;
      loadMoreWrap.hidden=!(more>0);
      if(loadMoreBtn && more>0) loadMoreBtn.textContent='Показать ещё (осталось '+more+')';
    }
  }

  function apply(){ shownLimit=PAGE; render(); }
  function loadMore(){ shownLimit+=PAGE; render(); }

  function syncCityUI(v){
    var chipMatch=false;
    [].forEach.call(document.querySelectorAll('.chip[data-filter="city"]'),function(c){
      var on=c.getAttribute('data-value')===v;
      if(on && v) chipMatch=true;
      c.classList.toggle('is-active', on);
    });
    if(citySelect) citySelect.value = chipMatch ? '' : (v || '');
  }

  function syncVenueUI(v){
    var chipMatch=false;
    [].forEach.call(document.querySelectorAll('.chip[data-filter="venue"]'),function(c){
      var on=c.getAttribute('data-value')===v;
      if(on && v) chipMatch=true;
      c.classList.toggle('is-active', on);
    });
    if(venueSelect) venueSelect.value = chipMatch ? '' : (v || '');
  }

  if(q) q.addEventListener('input',function(){state.text=q.value;apply();});

  try{
    var initial=new URLSearchParams(location.search).get('q');
    if(initial && q){q.value=initial;state.text=initial;}
  }catch(e){}

  [].slice.call(document.querySelectorAll('.chip')).forEach(function(chip){
    chip.addEventListener('click',function(){
      var f=chip.getAttribute('data-filter');
      var v=chip.getAttribute('data-value');
      var quick=!!chip.closest('.date-quick');
      if(quick && state.date===v) v='all'; // לחיצה חוזרת על כפתור מהיר מבטלת את הסינון
      state[f]=v;
      if(f==='city'){
        syncCityUI(v);
      } else if(f==='venue'){
        syncVenueUI(v);
      } else {
        [].slice.call(document.querySelectorAll('.chip[data-filter="'+f+'"]')).forEach(function(c){
          c.classList.toggle('is-active', c.getAttribute('data-value')===v);
        });
      }
      apply();
      if(quick && v!=='all'){
        var head=document.querySelector('.results-head');
        if(head) head.scrollIntoView({block:'start'});
      }
    });
  });

  if(citySelect) citySelect.addEventListener('change',function(){
    state.city=citySelect.value;
    syncCityUI(citySelect.value);
    apply();
  });

  if(venueSelect) venueSelect.addEventListener('change',function(){
    state.venue=venueSelect.value;
    syncVenueUI(venueSelect.value);
    apply();
  });

  if(loadMoreBtn) loadMoreBtn.addEventListener('click', loadMore);

  function applyHash(){
    var h=(location.hash||'').replace(/^#/,'');
    if(!h) return;
    var m=/^(section|city)=(.*)$/.exec(decodeURIComponent(h));
    if(!m) return;
    var f=m[1], v=m[2];
    state[f]=v;
    if(f==='city'){
      syncCityUI(v);
    } else {
      [].forEach.call(document.querySelectorAll('.chip[data-filter="'+f+'"]'),function(c){
        c.classList.toggle('is-active', c.getAttribute('data-value')===v);
      });
    }
    apply();
  }
  window.addEventListener('hashchange',applyHash);
  applyHash();

  apply();

  // לחיצה על כפתור תאריך מהיר שקדמה לטעינת הקובץ הזה
  window.__appReady=true;
  if(window.__dq){
    if(window.__dq.getAttribute('data-value')===state.date) state.date='all';
    window.__dq.click();
  }
})();
(function(){
  var btn=document.getElementById('filters-toggle'),panel=document.getElementById('filters-panel');
  if(!btn||!panel) return;
  var badge=document.getElementById('filters-count'),done=document.getElementById('filters-done'),countEl=document.getElementById('count');
  function activeCount(){
    var n=0;
    [].forEach.call(panel.querySelectorAll('.chip.is-active'),function(c){var v=c.getAttribute('data-value');if(v&&v!=='all')n++;});
    [].forEach.call(panel.querySelectorAll('select'),function(el){if(el.value)n++;});
    return n;
  }
  function sync(){
    var n=activeCount();
    badge.textContent=n?String(n):'';
    badge.hidden=!n;
    if(done&&countEl) done.textContent='Показать результаты: '+countEl.textContent.replace(/[^0-9]/g,'');
  }
  function setOpen(open){panel.classList.toggle('is-open',open);btn.setAttribute('aria-expanded',open?'true':'false');}
  btn.addEventListener('click',function(){setOpen(!panel.classList.contains('is-open'));sync();});
  if(done) done.addEventListener('click',function(){
    setOpen(false);
    var head=document.querySelector('.results-head');
    if(head) head.scrollIntoView({block:'start'});
    btn.focus({preventScroll:true});
  });
  panel.addEventListener('click',function(){setTimeout(sync,0);});
  panel.addEventListener('change',function(){setTimeout(sync,0);});
  var quickRow=document.querySelector('.date-quick');
  if(quickRow) quickRow.addEventListener('click',function(){setTimeout(sync,0);});
  sync();
})();`;

const A11Y_JS = `(function(){
  var KEY='topafisha-a11y';
  var root=document.documentElement;
  var widget=document.getElementById('a11y-widget');
  if(!widget) return;
  var trigger=document.getElementById('a11y-trigger');
  var modal=document.getElementById('a11y-modal');
  var closeBtn=document.getElementById('a11y-close');
  var tools=[].slice.call(widget.querySelectorAll('.a11y-tool'));

  function load(){ try{ return JSON.parse(localStorage.getItem(KEY))||{}; }catch(e){ return {}; } }
  function save(){ try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} }
  function clampFont(v){ return Math.max(-2, Math.min(6, v||0)); }

  var state=load();

  function apply(){
    var step=clampFont(state.font);
    root.style.zoom = step ? (1 + step*0.1).toFixed(2) : '';
    root.classList.toggle('a11y-contrast-high', state.contrast==='high');
    root.classList.toggle('a11y-invert', state.contrast==='inverted');
    root.classList.toggle('a11y-underline', !!state.underline);
    root.classList.toggle('a11y-readable', !!state.readable);
    tools.forEach(function(b){
      var a=b.getAttribute('data-action'), on=false;
      if(a==='contrast-high') on=state.contrast==='high';
      else if(a==='contrast-inverted') on=state.contrast==='inverted';
      else if(a==='underline-links') on=!!state.underline;
      else if(a==='readable-font') on=!!state.readable;
      else return;
      b.setAttribute('aria-pressed', on?'true':'false');
    });
  }

  function doAction(a){
    switch(a){
      case 'font-plus': state.font=clampFont((state.font||0)+1); break;
      case 'font-minus': state.font=clampFont((state.font||0)-1); break;
      case 'contrast-high': state.contrast=(state.contrast==='high')?null:'high'; break;
      case 'contrast-inverted': state.contrast=(state.contrast==='inverted')?null:'inverted'; break;
      case 'underline-links': state.underline=!state.underline; break;
      case 'readable-font': state.readable=!state.readable; break;
      case 'reset': state={}; break;
    }
    save(); apply();
  }

  function openMenu(){ modal.hidden=false; trigger.setAttribute('aria-expanded','true'); }
  function closeMenu(){ modal.hidden=true; trigger.setAttribute('aria-expanded','false'); }

  trigger.addEventListener('click', function(){ modal.hidden?openMenu():closeMenu(); });
  closeBtn.addEventListener('click', function(){ closeMenu(); trigger.focus(); });
  tools.forEach(function(b){ b.addEventListener('click', function(){ doAction(b.getAttribute('data-action')); }); });
  document.addEventListener('keydown', function(e){ if(e.key==='Escape' && !modal.hidden){ closeMenu(); trigger.focus(); } });
  document.addEventListener('click', function(e){ if(!modal.hidden && !widget.contains(e.target)) closeMenu(); });

  apply();
})();`;

/* -------------------------------- Запуск --------------------------------- */
// Файл _redirects для Cloudflare Pages: 301 со старых английских слагов магазина на новые
// מופעים שיצאו מהפיד ואין להם עמוד "הסתיים" (בלי תוכן ייחודי): הפניית 301 לקטגוריה שלהם במקום 404,
// כדי לא לאבד את החשיפות בגוגל. נשמר שנה מהפעם האחרונה שהמופע נראה בפיד.
let ENDED_KEPT_IDS = new Set();
function endedRedirectLines(liveShows, maxLines) {
  let past = {};
  try { past = JSON.parse(fs.readFileSync(path.join(__dirname, 'content', 'archive', 'past-shows.json'), 'utf8')); } catch (e) { return []; }
  const live = new Set(liveShows.map(x => String(x.id)));
  const liveUrls = new Set(liveShows.map(x => x._url));
  const today = new Date();
  const gone = Object.entries(past)
    .filter(([id, p]) => !live.has(id) && !ENDED_KEPT_IDS.has(id) && p.name && (today - new Date(p.lastSeen)) / 864e5 <= 365)
    .sort((x, y) => String(y[1].lastSeen).localeCompare(String(x[1].lastSeen)))
    .map(([id, p]) => ({ id, name: p.name, section: p.section, Seances: [] }));
  normalizeShows(gone);
  assignShowUrls(gone);
  const lines = [];
  for (const s of gone) {
    if (liveUrls.has(s._url)) continue;
    const dest = '/' + encodeURI(categorySlug(s.section)) + '/';
    const add = [`${encodeURI(s._url)} ${dest} 301`];
    if (lines.length + add.length > maxLines) break;
    lines.push(...add);
  }
  return lines;
}
function buildRedirects(shows) {
  const lines = [];
  for (const m of [...MAGAZINE_REDIRECTS, ...LANDING_REDIRECTS]) {
    const dest = `/magazine/${encodeURI(m.to)}/`;
    lines.push(`/magazine/${m.from} ${dest} 301`);
    lines.push(`/magazine/${m.from}/ ${dest} 301`);
  }
  {
    // Короткие адреса для видео (302, сезонные): topafisha.co.il/ханука
  for (const k of ["ханука","hanukkah"]) {
    const dest = '/magazine/' + encodeURI('спектакли-ханука-2026') + '/?utm_source=video&utm_medium=short_link&utm_campaign=hanukkah2026';
    lines.push(`/${encodeURI(k)} ${dest} 302`);
    lines.push(`/${encodeURI(k)}/ ${dest} 302`);
  }
  const fixed = lines.slice();
  lines.push(...endedRedirectLines(shows, 1950 - lines.length));
  fs.writeFileSync(path.join(BRAND.outDir, '_redirects'), lines.join('\n') + '\n', 'utf8');
  // אותן הפניות, בלי מגבלת 2000, לרשת הביטחון ב-functions/_middleware.js (נקראת רק כשיש 404)
  const map = {};
  for (const l of [...fixed, ...endedRedirectLines(shows, Infinity)]) {
    const [from, to, code] = l.split(' ');
    if (!from || from.includes('*')) continue;
    let k; try { k = decodeURI(from); } catch (e) { continue; }
    if (!map[k]) map[k] = [to, Number(code) || 301];
  }
  ensureDir(path.join(BRAND.outDir, 'data'));
  fs.writeFileSync(path.join(BRAND.outDir, 'data', 'redirects-map.json'), JSON.stringify(map), 'utf8');
  // הפונקציה רצה רק על עמודים, לא על קבצי עיצוב, תמונות ונתונים
  fs.writeFileSync(path.join(BRAND.outDir, '_routes.json'), JSON.stringify({ version: 1, include: ['/*'], exclude: ['/assets/*', '/data/*', '/_redirects', '/robots.txt', '/sitemap.xml', '/ads.txt', '/llms.txt'] }), 'utf8');
  console.log(`· מפת הפניות לרשת הביטחון: ${Object.keys(map).length}`);
  }
}

function run() {
  const t0 = Date.now();
  console.log('· Загрузка shows.json…');
  const shows = loadShows();
  console.log(`· К обработке: ${shows.length} мероприятий`);
  assignShowUrls(shows);
  assignHubs(shows);
  loadEnrichments();
  computeBoilerplate(shows);

  if (fs.existsSync(BRAND.outDir)) {
    fs.rmSync(BRAND.outDir, { recursive: true, force: true });
  }
  ensureDir(BRAND.outDir);

  buildAssets();
  buildSearchIndex(shows);
  HANUKKAH_SHOWS = shows.filter(isHanukkahShow);
  ALL_LIVE_SHOWS = shows;
  console.log(`· Ссылки на сайт на иврите: ${loadAltUrls()} (${Object.keys(ALT_BY_ID).length} мероприятий)`);
  console.log(`· Гиды журнала для внутренних ссылок: ${loadGuides(shows)}`);
  shows.forEach(buildShow);
  const endedShows = loadEndedShows(shows);
  ENDED_KEPT_IDS = new Set(endedShows.map(x => String(x.id)));
  buildEndedShows(endedShows);
  console.log(`· עמודי "הסתיים" עם תוכן ייחודי: ${endedShows.length}`);
  const siblingEnded = loadSiblingEnded(shows);
  siblingEnded.forEach(x => ENDED_KEPT_IDS.add(String(x.id)));
  buildSiblingEnded(siblingEnded);
  console.log(`· עמודי "הסתיים" של הפקות שממשיכות: ${siblingEnded.length}`);
  buildIndex(shows);
  buildStaticPages();
  const hubCounts = buildHubPages(shows);
  const kidsCounts = buildKidsPages(shows); // до городов: город ссылается на детскую страницу
  const cityCounts = buildCityPages(shows);
  console.log(`  - Детские страницы: городов ${kidsCounts.cities}, сегодня ${kidsCounts.today}, завтра ${kidsCounts.tomorrow}, суббота ${kidsCounts.saturday}, малыши ${kidsCounts.toddlers}`);
  const genreCount = buildGenrePages(shows);
  const artistCount = buildArtistsIndex(shows);
  const artistPageCount = buildArtistPages();
  const venuePageCount = buildVenuePages();
  const landingCount = buildLandingPages(shows);
  const magazineCount = buildMagazine(shows);
  fillHomeMagazine();
  const newsCount = buildNews(shows);
  buildRedirects(shows);
  writeIdsMap(shows);
  buildSitemap([...shows, ...endedShows]); // עמודי "הסתיים" נשארים במפת האתר
  buildAdsTxt();
  buildBingAuth();
  buildLlmsTxt(shows);

  const totalSeances = shows.reduce((n, s) => n + ((s.Seances || []).length), 0);
  const secs = ((Date.now() - t0) / 1000).toFixed(2);
  const totalHtml = shows.length + 2 + STATIC_SLUGS.length + HUB_PAGES.length + CITY_PAGES.length + artistPageCount + venuePageCount;

  console.log('· Созданные файлы:');
  console.log('  - dist/index.html  (главная)');
  console.log(`  - dist/[category]/[slug]-билеты-и-расписание/index.html  (${shows.length} страниц)`);
  console.log(`  - dist/data/search-index.json  (${shows.length} записей)`);
  console.log('  - dist/privacy.html, terms.html, contact.html');
  console.log(`  - Hub-страницы (${HUB_PAGES.length}):`);
  HUB_PAGES.forEach(p => console.log(`      ${p.slug}  (${hubCounts[p.slug]})`));
  console.log(`  - Страницы городов (${CITY_PAGES.length}):`);
  CITY_PAGES.forEach(p => console.log(`      ${p.slug}/  (${cityCounts[p.slug]})`));
  console.log(`  - dist/артисты/index.html  (${artistCount} артистов)`);
  console.log(`  - dist/artist/[slug]/  (${artistPageCount} страниц артистов)`);
  console.log(`  - dist/venues/[slug]/  (${venuePageCount} страниц залов)`);
  console.log(`  - dist/sitemap.xml  (${totalHtml} URL), robots.txt, ads.txt`);
  console.log('────────────────────────────────────────');
  console.log(`  Мероприятий:   ${shows.length}`);
  console.log(`  Сеансов:       ${totalSeances}`);
  console.log(`  HTML-страниц:  ${totalHtml}`);
  console.log(`  Время сборки:  ${secs} сек`);
  console.log('✓ Сборка завершена.');
}

run();
