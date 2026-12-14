/**
 * 实验拓展共享常量
 * - 功能服务：管理面板中各附加功能入口的显示开关（默认全部显示）
 * - 国家语言：实验室多语言预览（实验功能，暂不影响全站界面）
 */

/** 功能服务开关键 -> 管理面板导航项 key 的映射 */
export const FEATURE_SERVICE_KEYS = [
  'music',
  'manga',
  'books',
  'webLive',
  'ai',
  'email',
  'telegram',
  'mediaLibrary',
  'netDisk',
  'movieRequest',
  'animeSubscription',
  'category',
  'adFilter',
] as const;

export type FeatureServiceKey = (typeof FEATURE_SERVICE_KEYS)[number];

/** 功能服务开关的中文标题与说明（用于配置界面） */
export const FEATURE_SERVICE_META: Record<
  FeatureServiceKey,
  { label: string; description: string; navKey: string }
> = {
  music: { label: '音乐', description: '管理面板中的音乐配置入口', navKey: 'musicConfig' },
  manga: { label: '漫画', description: '管理面板中的漫画配置入口', navKey: 'suwayomiConfig' },
  books: { label: '电子书', description: '管理面板中的电子书配置入口', navKey: 'opdsConfig' },
  webLive: { label: '网络直播', description: '管理面板中的网络直播配置入口', navKey: 'webLive' },
  ai: { label: 'AI 设定', description: '管理面板中的 AI 设定入口', navKey: 'aiConfig' },
  email: { label: '邮件配置', description: '管理面板中的邮件配置入口', navKey: 'emailConfig' },
  telegram: { label: 'Telegram Bot', description: '管理面板中的 Telegram Bot 入口', navKey: 'telegramConfig' },
  mediaLibrary: { label: '私人影库', description: '管理面板中的私人影库整组入口', navKey: 'mediaLibrary' },
  netDisk: { label: '网盘配置', description: '私人影库中的网盘配置入口', navKey: 'netDiskConfig' },
  movieRequest: { label: '求片管理', description: '私人影库中的求片管理入口', navKey: 'movieRequests' },
  animeSubscription: { label: '追番订阅', description: '私人影库中的追番订阅入口', navKey: 'animeSubscription' },
  category: { label: '分类配置', description: '管理面板中的分类配置入口', navKey: 'categoryConfig' },
  adFilter: { label: '自定义去广告', description: '管理面板中的自定义去广告入口', navKey: 'customAdFilter' },
};

/** 默认所有功能服务均显示 */
export const DEFAULT_FEATURE_SERVICES: Record<FeatureServiceKey, boolean> =
  FEATURE_SERVICE_KEYS.reduce(
    (acc, key) => {
      acc[key] = true;
      return acc;
    },
    {} as Record<FeatureServiceKey, boolean>
  );

/** 语言选项（实验预览用） */
export interface LabLanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
  group: '中文' | '亚洲' | '欧洲' | '中东';
  preview: {
    welcome: string;
    login: string;
    register: string;
    search: string;
    favorite: string;
    home: string;
  };
}

export const LAB_LANGUAGES: LabLanguageOption[] = [
  {
    code: 'zh-CN',
    label: '简体中文',
    nativeLabel: '简体中文',
    group: '中文',
    preview: {
      welcome: '欢迎使用 MoonTVPlus',
      login: '登录',
      register: '注册',
      search: '搜索',
      favorite: '收藏',
      home: '首页',
    },
  },
  {
    code: 'zh-TW',
    label: '繁體中文',
    nativeLabel: '繁體中文',
    group: '中文',
    preview: {
      welcome: '歡迎使用 MoonTVPlus',
      login: '登入',
      register: '註冊',
      search: '搜尋',
      favorite: '收藏',
      home: '首頁',
    },
  },
  {
    code: 'en',
    label: '英语',
    nativeLabel: 'English',
    group: '欧洲',
    preview: {
      welcome: 'Welcome to MoonTVPlus',
      login: 'Sign In',
      register: 'Register',
      search: 'Search',
      favorite: 'Favorites',
      home: 'Home',
    },
  },
  {
    code: 'ja',
    label: '日语',
    nativeLabel: '日本語',
    group: '亚洲',
    preview: {
      welcome: 'MoonTVPlus へようこそ',
      login: 'ログイン',
      register: '登録',
      search: '検索',
      favorite: 'お気に入り',
      home: 'ホーム',
    },
  },
  {
    code: 'ko',
    label: '韩语',
    nativeLabel: '한국어',
    group: '亚洲',
    preview: {
      welcome: 'MoonTVPlus 에 오신 것을 환영합니다',
      login: '로그인',
      register: '회원가입',
      search: '검색',
      favorite: '즐겨찾기',
      home: '홈',
    },
  },
  {
    code: 'fr',
    label: '法语',
    nativeLabel: 'Français',
    group: '欧洲',
    preview: {
      welcome: 'Bienvenue sur MoonTVPlus',
      login: 'Connexion',
      register: "S'inscrire",
      search: 'Rechercher',
      favorite: 'Favoris',
      home: 'Accueil',
    },
  },
  {
    code: 'de',
    label: '德语',
    nativeLabel: 'Deutsch',
    group: '欧洲',
    preview: {
      welcome: 'Willkommen bei MoonTVPlus',
      login: 'Anmelden',
      register: 'Registrieren',
      search: 'Suchen',
      favorite: 'Favoriten',
      home: 'Startseite',
    },
  },
  {
    code: 'es',
    label: '西班牙语',
    nativeLabel: 'Español',
    group: '欧洲',
    preview: {
      welcome: 'Bienvenido a MoonTVPlus',
      login: 'Iniciar sesión',
      register: 'Registrarse',
      search: 'Buscar',
      favorite: 'Favoritos',
      home: 'Inicio',
    },
  },
  {
    code: 'ru',
    label: '俄语',
    nativeLabel: 'Русский',
    group: '欧洲',
    preview: {
      welcome: 'Добро пожаловать в MoonTVPlus',
      login: 'Войти',
      register: 'Регистрация',
      search: 'Поиск',
      favorite: 'Избранное',
      home: 'Главная',
    },
  },
  {
    code: 'it',
    label: '意大利语',
    nativeLabel: 'Italiano',
    group: '欧洲',
    preview: {
      welcome: 'Benvenuto su MoonTVPlus',
      login: 'Accedi',
      register: 'Registrati',
      search: 'Cerca',
      favorite: 'Preferiti',
      home: 'Home',
    },
  },
  {
    code: 'ar',
    label: '阿拉伯语',
    nativeLabel: 'العربية',
    group: '中东',
    preview: {
      welcome: 'مرحباً بك في MoonTVPlus',
      login: 'تسجيل الدخول',
      register: 'التسجيل',
      search: 'بحث',
      favorite: 'المفضلة',
      home: 'الرئيسية',
    },
  },
  {
    code: 'he',
    label: '希伯来语',
    nativeLabel: 'עברית',
    group: '中东',
    preview: {
      welcome: 'ברוכים הבאים ל-MoonTVPlus',
      login: 'התחברות',
      register: 'הרשמה',
      search: 'חיפוש',
      favorite: 'מועדפים',
      home: 'דף הבית',
    },
  },
  {
    code: 'tr',
    label: '土耳其语',
    nativeLabel: 'Türkçe',
    group: '中东',
    preview: {
      welcome: "MoonTVPlus'a hoş geldiniz",
      login: 'Giriş yap',
      register: 'Kayıt ol',
      search: 'Ara',
      favorite: 'Favoriler',
      home: 'Ana sayfa',
    },
  },
  {
    code: 'fa',
    label: '波斯语',
    nativeLabel: 'فارسی',
    group: '中东',
    preview: {
      welcome: 'به MoonTVPlus خوش آمدید',
      login: 'ورود',
      register: 'ثبت نام',
      search: 'جستجو',
      favorite: 'علاقه مندی ها',
      home: 'صفحه اصلی',
    },
  },
];

export const DEFAULT_LAB_LOCALE = 'zh-CN';
