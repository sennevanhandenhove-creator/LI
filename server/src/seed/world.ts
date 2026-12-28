import type { AssetConfig, AssetType, SourceType } from '../types.js';

export const ORG = {
  name: 'Northwind Financial',
  domains: ['northwindfinancial.example', 'nwf-online.example'],
  brands: ['Northwind Financial', 'NWF Pay', 'NorthwindPay'],
  product: 'NWF Mobile Banking',
  repo: 'github.com/northwind-financial',
  bins: ['411111', '555555'],
  swift: 'NWFIUS33',
  ibanPrefix: 'GB82NWFI4005',
  ipRanges: ['203.0.113.0/24', '198.51.100.0/24'],
  vips: [
    { name: 'Amelia Hartwell', title: 'Chief Executive Officer', department: 'Executive', email: 'amelia.hartwell@northwindfinancial.example', phone: '+1 212 555 0148' },
    { name: 'Daniel Okafor', title: 'Chief Financial Officer', department: 'Finance', email: 'daniel.okafor@northwindfinancial.example', phone: '+1 212 555 0163' },
    { name: 'Priya Raman', title: 'Chief Information Security Officer', department: 'Security', email: 'priya.raman@northwindfinancial.example', phone: '+1 212 555 0171' },
  ],
  employees: [
    'Marcus Lindqvist:Engineering', 'Sofia Reyes:Treasury', 'Hannah Becker:Customer Support', 'Tomasz Nowak:Engineering', 'Yuki Tanaka:Risk',
    'Olivia Grant:Compliance', 'Rahul Mehta:Data Platform', 'Chloe Martin:Marketing', 'Ethan Brooks:IT Operations', 'Isabella Rossi:Legal',
    'Noah Fischer:Payments', 'Mia Kowalski:HR', 'Lucas Almeida:Engineering', 'Zainab Hussain:Fraud Operations', 'Oscar Jensen:Treasury',
  ].map((s) => {
    const [name, department] = s.split(':');
    const [f, l] = name.toLowerCase().split(' ');
    return { name, department, email: `${f}.${l}@northwindfinancial.example` };
  }),
};

export interface DemoAsset { type: AssetType; value: string; label?: string; config?: AssetConfig; boost?: number; notes?: string }

export const DEMO_ASSETS: DemoAsset[] = [
  ...ORG.domains.map((d) => ({ type: 'domain' as const, value: d, label: d, notes: 'Primary corporate / customer-facing domain' })),
  { type: 'brand', value: 'Northwind Financial', config: { aliases: ['Northwind Fin', 'NWF Bank'], excludes: ['Northwind Traders'] }, notes: 'Company brand name' },
  { type: 'brand', value: 'NWF Pay', config: { aliases: ['NorthwindPay'] }, label: 'NWF Pay (payments brand)' },
  { type: 'product', value: 'NWF Mobile Banking', config: { aliases: ['nwf-mobile'] } },
  { type: 'code_repo', value: ORG.repo, label: 'GitHub organisation' },
  { type: 'keyword', value: 'northwind sso', config: { aliases: ['nwf sso', 'northwind vpn'] }, label: 'Northwind SSO / VPN' },
  ...ORG.vips.map((v) => ({ type: 'vip' as const, value: v.name, label: `${v.name} (${v.title.replace('Chief ', 'C').replace(' Officer', 'O')})`, config: { emails: [v.email], phones: [v.phone] }, boost: 6 })),
  ...ORG.bins.map((b) => ({ type: 'bin' as const, value: b, label: `Issuer BIN ${b}` })),
  { type: 'swift', value: ORG.swift, label: 'SWIFT / BIC' },
  { type: 'iban', value: ORG.ibanPrefix, label: 'IBAN prefix (corporate accounts)' },
  ...ORG.ipRanges.map((r) => ({ type: 'ip_range' as const, value: r, label: `Corporate range ${r}` })),
];

export const THIRD_PARTIES = [
  ['Halvorsen Logistics', 'halvorsen-logistics.example', 'Transportation', 'NO'], ['Brightwave Payments', 'brightwave-pay.example', 'Financial Services', 'GB'],
  ['Cedarpoint Health', 'cedarpoint-health.example', 'Healthcare', 'US'], ['Mistral Retail Group', 'mistral-retail.example', 'Retail', 'FR'],
  ['Ironbridge Manufacturing', 'ironbridge-mfg.example', 'Manufacturing', 'DE'], ['Lumen Telecom', 'lumen-telecom.example', 'Telecommunications', 'ES'],
  ['Atlas Insurance', 'atlas-insure.example', 'Insurance', 'US'], ['Pinecrest University', 'pinecrest.edu.example', 'Education', 'CA'],
  ['Solaris Energy', 'solaris-energy.example', 'Energy', 'IT'], ['Greystone Legal', 'greystone-legal.example', 'Legal Services', 'GB'],
  ['Kōyō Electronics', 'koyo-electronics.example', 'Technology', 'JP'], ['Baltic Freight Co', 'baltic-freight.example', 'Transportation', 'PL'],
  ['Meridian Credit Union', 'meridian-cu.example', 'Financial Services', 'US'], ['Orchard Foods', 'orchard-foods.example', 'Food & Beverage', 'NL'],
  ['Summit Municipal Services', 'summit-city.example', 'Government', 'US'], ['Vega Aerospace Parts', 'vega-aero.example', 'Aerospace', 'DE'],
  ['Harbor City Hospital', 'harborcity-hospital.example', 'Healthcare', 'AU'], ['Quantum Pharma', 'quantum-pharma.example', 'Pharmaceuticals', 'CH'],
  ['Redwood Capital Partners', 'redwood-capital.example', 'Financial Services', 'US'], ['Nimbus Cloud Hosting', 'nimbus-hosting.example', 'Technology', 'SG'],
  ['Alpine Hotels', 'alpine-hotels.example', 'Hospitality', 'AT'], ['Cobalt Construction', 'cobalt-construction.example', 'Construction', 'BR'],
  ['Evergreen Realty', 'evergreen-realty.example', 'Real Estate', 'US'], ['Tidewater Shipping', 'tidewater-ship.example', 'Transportation', 'GR'],
  ['Falcon Media Group', 'falcon-media.example', 'Media', 'TR'], ['Granite Telecom', 'granite-telecom.example', 'Telecommunications', 'IN'],
  ['Polar Biotech', 'polar-biotech.example', 'Pharmaceuticals', 'DK'], ['Sunrise Bank Ltd', 'sunrise-bank.example', 'Financial Services', 'AE'],
  ['Maple Leaf Auto Parts', 'mapleleaf-auto.example', 'Automotive', 'CA'], ['Andes Mining Corp', 'andes-mining.example', 'Mining', 'CL'],
].map(([name, domain, sector, country]) => ({ name, domain, sector, country }));

export const POPULAR_SERVICES = [
  'accounts.google.com', 'login.microsoftonline.com', 'www.facebook.com', 'github.com', 'www.linkedin.com', 'login.live.com', 'www.amazon.com',
  'slack.com', 'www.dropbox.com', 'salesforce.com', 'zoom.us', 'www.paypal.com', 'app.okta.com', 'vpn.corp-gateway.example', 'mail.yahoo.com',
];

export const STEALER_FAMILIES = ['RedLine', 'Raccoon', 'Vidar', 'Lumma', 'StealC', 'Rhadamanthys', 'Meta', 'Atomic'];
export const COUNTRIES = ['US', 'GB', 'DE', 'FR', 'BR', 'IN', 'PL', 'TR', 'ES', 'IT', 'NL', 'CA', 'AU', 'MX', 'ID', 'PH', 'NG', 'ZA', 'UA', 'AE'];

export const RANSOM_GROUPS = [
  'lockbit5', 'akira', 'play', 'qilin', 'safepay', 'incransom', 'medusa', 'rhysida', 'bianlian', 'hunters', 'blacksuit', 'dragonforce',
  'cactus', 'lynx', 'sarcoma', 'racoon', 'everest', 'killsec', 'nova', 'embargo',
];

export interface DemoSource {
  slug: string; name: string; type: SourceType; description: string; language?: string; reliability: number; onion?: boolean; url?: string; interval?: number;
}

export const DEMO_SOURCES: DemoSource[] = [
  { slug: 'darkledger', name: 'DarkLedger Forum', type: 'forum', description: 'English-language cybercrime forum: access sales, databases, tooling.', language: 'en', reliability: 70, onion: true, url: 'http://darkledgerxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.onion' },
  { slug: 'nullpoint', name: 'NullPoint Forum', type: 'forum', description: 'Established forum with a verified-seller programme.', language: 'en', reliability: 75, onion: false, url: 'https://nullpoint-forum.example' },
  { slug: 'exploitvault', name: 'ExploitVault', type: 'forum', description: 'Russian-language exploit and access forum.', language: 'ru', reliability: 80, onion: true },
  { slug: 'cryptbazaar', name: 'CryptBazaar Boards', type: 'forum', description: 'General underground discussion board.', language: 'en', reliability: 45, onion: true },
  { slug: 'lazarusboard', name: 'LeakHaven', type: 'forum', description: 'Data breach trading forum.', language: 'en', reliability: 60, onion: false, url: 'https://leakhaven.example' },
  { slug: 'sombra', name: 'Sombra Foro', type: 'forum', description: 'Spanish/Portuguese-language carding and fraud forum.', language: 'es', reliability: 50, onion: true },
  { slug: 'nightbazaar', name: 'NightBazaar Market', type: 'marketplace', description: 'Darknet market with data and digital goods categories.', language: 'en', reliability: 55, onion: true },
  { slug: 'ccvault', name: 'VaultShop (cards)', type: 'marketplace', description: 'Carding shop selling card dumps and fullz.', language: 'en', reliability: 65, onion: true },
  { slug: 'accessmart', name: 'AccessMart', type: 'marketplace', description: 'Marketplace for corporate network access.', language: 'en', reliability: 60, onion: true },
  { slug: 'russianmkt', name: 'Genesis-like Bot Market', type: 'stealer_market', description: 'Marketplace of stealer bots with fingerprints and cookies.', language: 'en', reliability: 85, onion: false, url: 'https://botmarket.example' },
  { slug: 'logcloud', name: 'LogCloud Shop', type: 'stealer_market', description: 'Per-log stealer marketplace with screenshots.', language: 'en', reliability: 70, onion: false, url: 'https://logcloud-shop.example' },
  { slug: 'botmine', name: 'BotMine Exchange', type: 'stealer_market', description: 'Botnet data exchange.', language: 'en', reliability: 55, onion: true },
  { slug: 'tg-cloudlogs', name: 'Telegram: @cloud_logs_daily', type: 'telegram', description: 'Public channel posting free stealer log samples.', language: 'en', reliability: 50, url: 'https://t.me/cloud_logs_daily' },
  { slug: 'tg-combo', name: 'Telegram: @combo_fresh_hq', type: 'telegram', description: 'Combolist sharing channel.', language: 'en', reliability: 40, url: 'https://t.me/combo_fresh_hq' },
  { slug: 'tg-cvv', name: 'Telegram: @cvv_updates', type: 'telegram', description: 'Card shop announcements.', language: 'en', reliability: 45, url: 'https://t.me/cvv_updates' },
  { slug: 'tg-access', name: 'Telegram: @initial_access_hub', type: 'telegram', description: 'Initial access broker channel.', language: 'en', reliability: 55, url: 'https://t.me/initial_access_hub' },
  { slug: 'tg-ru-leaks', name: 'Telegram: @bazy_utechki', type: 'telegram', description: 'Russian-language database leak channel.', language: 'ru', reliability: 50, url: 'https://t.me/bazy_utechki' },
  { slug: 'tg-hacktiv', name: 'Telegram: @cyber_front_news', type: 'telegram', description: 'Hacktivist announcements.', language: 'en', reliability: 35, url: 'https://t.me/cyber_front_news' },
  { slug: 'tg-fraud', name: 'Telegram: @bank_fraud_tools', type: 'telegram', description: 'Financial fraud tooling and tips.', language: 'en', reliability: 40, url: 'https://t.me/bank_fraud_tools' },
  { slug: 'tg-sell', name: 'Telegram: @dbs_for_sale', type: 'telegram', description: 'Database sales.', language: 'en', reliability: 45, url: 'https://t.me/dbs_for_sale' },
  { slug: 'dc-ransom', name: 'Discord: Ransomware Affiliates', type: 'discord', description: 'Invite-only affiliate community (observed via authorised bot).', language: 'en', reliability: 50 },
  { slug: 'dc-leaks', name: 'Discord: LeakZone', type: 'discord', description: 'Public data-leak sharing server.', language: 'en', reliability: 40 },
  { slug: 'dc-fraud', name: 'Discord: Fraud Academy', type: 'discord', description: 'Fraud tutorials and carding chatter.', language: 'en', reliability: 35 },
  { slug: 'dc-gaming', name: 'Discord: Account Traders', type: 'discord', description: 'Account and credential trading.', language: 'en', reliability: 30 },
  { slug: 'irc-hack', name: 'IRC: #hackers (irc.darknet-chat.example)', type: 'irc', description: 'Legacy IRC hacking channel.', language: 'en', reliability: 30 },
  { slug: 'irc-leak', name: 'IRC: #leaks', type: 'irc', description: 'Leak announcements.', language: 'en', reliability: 30 },
  { slug: 'paste-onion', name: 'Onion Paste', type: 'paste', description: 'Anonymous paste service frequently used for dumps.', language: 'en', reliability: 40, onion: true },
  { slug: 'ransom-leaks', name: 'Ransomware leak sites (aggregated)', type: 'ransomware_leak', description: 'Victim postings from monitored ransomware leak sites.', language: 'en', reliability: 90, onion: true },
  { slug: 'dwnews', name: 'Dark Web Daily (news)', type: 'news', description: 'Curated dark web and cybercrime news.', language: 'en', reliability: 85, url: 'https://darkwebdaily.example' },
];

export const LIVE_SOURCES = [
  { slug: 'live-ransomware', name: 'ransomware.live (public API)', type: 'ransomware_leak' as const, connector: 'ransomware_live', description: 'Live victim postings from the ransomware.live public API.', config: { baseUrl: 'https://api.ransomware.live/v2', limit: 100 }, interval: 30 },
  { slug: 'live-hibp', name: 'Have I Been Pwned (breach catalog)', type: 'breach_db' as const, connector: 'hibp', description: 'Newly added public breaches from the HIBP catalog.', config: { sinceDays: 120 }, interval: 360 },
  { slug: 'live-telegram', name: 'Telegram public channel (example)', type: 'telegram' as const, connector: 'telegram_public', description: 'Example public-channel connector; set the channel username to monitor.', config: { channel: 'telegram', maxMessages: 30 }, interval: 30 },
  { slug: 'live-tor', name: 'Tor / web crawler (template)', type: 'forum' as const, connector: 'tor_crawler', description: 'Template crawler source. Configure start URLs, proxy and selectors for a source you are authorised to access.', config: { startUrls: '', proxy: 'socks5h://127.0.0.1:9050', maxPages: 10, delayMs: 3000, respectRobots: true }, interval: 120 },
  { slug: 'live-irc', name: 'IRC listener (template)', type: 'irc' as const, connector: 'irc', description: 'Passive IRC listener template.', config: { server: '', port: 6697, tls: true, channels: '#channel', nick: 'umbra-monitor', listenSeconds: 60 }, interval: 30 },
  { slug: 'live-discord', name: 'Discord bot (template)', type: 'discord' as const, connector: 'discord_bot', description: 'Reads channels where your bot is a member.', config: { botToken: '', channelIds: '', limit: 50 }, interval: 30 },
  { slug: 'live-rss', name: 'Threat intel news feed (template)', type: 'news' as const, connector: 'rss', description: 'RSS/Atom feed of threat intelligence news.', config: { feedUrl: 'https://feeds.feedburner.com/TheHackersNews', maxItems: 30 }, interval: 60 },
];

export interface DemoActor {
  handle: string; aliases?: string[]; kind: string; country: string; languages: string[]; rep: number; risk: number;
  ttps: string[]; sectors: string[]; desc: string; tags: string[];
}

export const DEMO_ACTORS: DemoActor[] = [
  { handle: 'v0idbroker', aliases: ['void_broker'], kind: 'initial_access_broker', country: 'RU', languages: ['ru', 'en'], rep: 88, risk: 92, ttps: ['T1078 Valid Accounts', 'T1133 External Remote Services', 'T1190 Exploit Public-Facing Application'], sectors: ['Financial Services', 'Healthcare', 'Manufacturing'], desc: 'Prolific access broker selling VPN/RDP footholds, typically with domain-user privileges. Works closely with ransomware affiliates.', tags: ['access-broker', 'vpn', 'rdp'] },
  { handle: 'ShadowLedger', kind: 'data_broker', country: 'UA', languages: ['en', 'ru'], rep: 76, risk: 80, ttps: ['T1213 Data from Information Repositories', 'T1567 Exfiltration Over Web Service'], sectors: ['Financial Services', 'Insurance'], desc: 'Sells banking and insurance customer databases with verified samples.', tags: ['database', 'pii', 'finance'] },
  { handle: 'cardmancer', kind: 'carder', country: 'BR', languages: ['pt', 'en'], rep: 71, risk: 74, ttps: ['T1657 Financial Theft', 'T1056 Input Capture'], sectors: ['Financial Services', 'Retail'], desc: 'Operates a card shop with daily BIN-sorted dumps and checker service.', tags: ['carding', 'bins'] },
  { handle: 'LogHarvest', kind: 'stealer_operator', country: 'TR', languages: ['en', 'tr'], rep: 82, risk: 85, ttps: ['T1555 Credentials from Password Stores', 'T1539 Steal Web Session Cookie', 'T1185 Browser Session Hijacking'], sectors: ['Technology', 'Financial Services'], desc: 'Runs a stealer-as-a-service panel and resells daily logs with session cookies.', tags: ['stealer', 'cookies'] },
  { handle: 'nullbyte_ops', kind: 'ransomware_affiliate', country: 'RU', languages: ['ru'], rep: 79, risk: 90, ttps: ['T1486 Data Encrypted for Impact', 'T1021 Remote Services', 'T1003 OS Credential Dumping'], sectors: ['Healthcare', 'Manufacturing', 'Education'], desc: 'Affiliate seeking initial access to mid-size enterprises for double-extortion campaigns.', tags: ['ransomware', 'affiliate'] },
  { handle: 'kestrel', kind: 'data_broker', country: 'CN', languages: ['en', 'zh'], rep: 64, risk: 60, ttps: ['T1213 Data from Information Repositories'], sectors: ['Technology', 'Telecommunications'], desc: 'Dumps telecom and SaaS customer records.', tags: ['database', 'telecom'] },
  { handle: 'ph4ntom_dev', kind: 'stealer_operator', country: 'ID', languages: ['en', 'id'], rep: 55, risk: 62, ttps: ['T1555.003 Credentials from Web Browsers'], sectors: ['Technology'], desc: 'Distributes cracked stealer builds and shares free log samples on Telegram.', tags: ['stealer', 'telegram'] },
  { handle: 'ironcurtain', kind: 'initial_access_broker', country: 'BY', languages: ['ru', 'en'], rep: 73, risk: 83, ttps: ['T1190 Exploit Public-Facing Application', 'T1505.003 Web Shell'], sectors: ['Government', 'Energy', 'Financial Services'], desc: 'Sells webshell and Citrix/VPN access to enterprises worldwide.', tags: ['access-broker', 'webshell'] },
  { handle: 'brokenarrow', kind: 'carder', country: 'MX', languages: ['es'], rep: 48, risk: 52, ttps: ['T1657 Financial Theft'], sectors: ['Retail'], desc: 'Small-time carder posting fresh dumps from POS malware.', tags: ['carding', 'pos'] },
  { handle: 'Zeroday_Zed', kind: 'data_broker', country: 'NG', languages: ['en'], rep: 41, risk: 45, ttps: ['T1566 Phishing'], sectors: ['Financial Services'], desc: 'Compiles phishing-sourced credential combolists.', tags: ['combolist', 'phishing'] },
  { handle: 'redwolf', kind: 'hacktivist', country: 'IR', languages: ['fa', 'en'], rep: 38, risk: 55, ttps: ['T1498 Network Denial of Service', 'T1491 Defacement'], sectors: ['Government', 'Financial Services'], desc: 'Hacktivist persona that announces DDoS campaigns against financial institutions.', tags: ['hacktivist', 'ddos'] },
  { handle: 'silentmoth', kind: 'stealer_operator', country: 'VN', languages: ['en', 'vi'], rep: 60, risk: 66, ttps: ['T1539 Steal Web Session Cookie'], sectors: ['Technology', 'Media'], desc: 'Sells social media and SaaS sessions.', tags: ['stealer', 'sessions'] },
  { handle: 'datamerchant', kind: 'data_broker', country: 'RU', languages: ['ru', 'en'], rep: 69, risk: 72, ttps: ['T1213 Data from Information Repositories'], sectors: ['Retail', 'Healthcare'], desc: 'Long-running seller of retail and healthcare databases.', tags: ['database', 'pii'] },
  { handle: 'gh0stwriter', kind: 'initial_access_broker', country: 'PL', languages: ['pl', 'en'], rep: 58, risk: 70, ttps: ['T1078 Valid Accounts', 'T1566 Phishing'], sectors: ['Financial Services', 'Transportation'], desc: 'Phishing-based access broker focused on European finance.', tags: ['access-broker', 'phishing'] },
  { handle: 'crypt0cat', kind: 'ransomware_affiliate', country: 'KZ', languages: ['ru', 'en'], rep: 66, risk: 78, ttps: ['T1486 Data Encrypted for Impact', 'T1490 Inhibit System Recovery'], sectors: ['Manufacturing', 'Legal Services'], desc: 'Affiliate recruiting access sellers.', tags: ['ransomware'] },
  { handle: 'vantablack', kind: 'data_broker', country: 'US', languages: ['en'], rep: 52, risk: 58, ttps: ['T1213 Data from Information Repositories'], sectors: ['Technology'], desc: 'Source code and internal repo leaks.', tags: ['source-code'] },
  { handle: 'epsilon_ops', kind: 'carder', country: 'DE', languages: ['en', 'de'], rep: 62, risk: 68, ttps: ['T1657 Financial Theft', 'T1111 Multi-Factor Authentication Interception'], sectors: ['Financial Services'], desc: 'Offers OTP-bypass services alongside card data.', tags: ['carding', 'otp'] },
  { handle: 'lowtide', kind: 'unknown', country: 'GR', languages: ['en'], rep: 22, risk: 25, ttps: [], sectors: [], desc: 'Low-volume poster.', tags: [] },
  { handle: 'papercut', kind: 'data_broker', country: 'IN', languages: ['en', 'hi'], rep: 47, risk: 50, ttps: ['T1213 Data from Information Repositories'], sectors: ['Education', 'Government'], desc: 'Sells education and gov portal dumps.', tags: ['database'] },
  { handle: 'orbitfalls', kind: 'stealer_operator', country: 'BR', languages: ['pt', 'en'], rep: 57, risk: 63, ttps: ['T1555 Credentials from Password Stores'], sectors: ['Financial Services', 'Retail'], desc: 'Posts daily log drops targeting LATAM banking.', tags: ['stealer', 'latam'] },
  { handle: 'maple_leak', kind: 'data_broker', country: 'CA', languages: ['en', 'fr'], rep: 44, risk: 48, ttps: [], sectors: ['Government'], desc: 'Canadian public sector leaks.', tags: ['database'] },
  { handle: 'blackice', kind: 'initial_access_broker', country: 'XX', languages: ['en'], rep: 74, risk: 88, ttps: ['T1078 Valid Accounts', 'T1190 Exploit Public-Facing Application'], sectors: ['Financial Services', 'Technology'], desc: 'State-aligned broker interested in finance and crypto; sells select access privately.', tags: ['access-broker', 'apt-adjacent'] },
];
