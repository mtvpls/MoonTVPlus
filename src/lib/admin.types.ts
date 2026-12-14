export type AnimeScheduleDataSource = 'anilist' | 'bangumi' | 'yuc';
export type AnimeScheduleDataSourceSetting = AnimeScheduleDataSource | 'auto';

/** 备用 OpenList 源（可添加无限条，路径用「源名@路径」指定） */
export interface OpenListExtraSource {
  name: string; // 源名字，唯一、非空、不含 @
  url: string; // OpenList 服务器地址
  username: string;
  password: string;
}

export interface AdminConfig {
  ConfigSubscribtion: {
    URL: string;
    AutoUpdate: boolean;
    LastCheck: string;
    // 拉取配置代理：拉取配置订阅时使用的 HTTP 代理，留空则回退到环境变量
    // CONFIG_SUBSCRIPTION_PROXY
    Proxy?: string;
  };
  ConfigFile: string;
  SiteConfig: {
    SiteName: string;
    Announcement: string;
    // 公告显示模式：once=单次显示（每个用户每条公告仅显示一次，换公告则重新显示）；every=每次显示（每次打开首页都显示）
    AnnouncementDisplayMode?: 'once' | 'every';
    SearchDownstreamMaxPage: number;
    SiteInterfaceCacheTime: number;
    DoubanProxyType: string;
    DoubanProxy: string;
    DoubanImageProxyType: string;
    DoubanImageProxy: string;
    DisableYellowFilter: boolean;
    FluidSearch: boolean;
    // 弹幕配置
    DanmakuSourceType?: 'builtin' | 'custom';
    DanmakuApiBase: string;
    DanmakuApiToken: string;
    DanmakuAutoLoadDefault?: boolean; // 是否默认自动加载弹幕（用户可在本地覆盖）
    // TMDB配置
    TMDBApiKey?: string;
    TMDBProxy?: string;
    TMDBReverseProxy?: string;
    // TMDB 图片默认地址：用户未在本地数据源设置中配置时，图片默认使用该地址
    TMDBImageBaseUrl?: string;
    // 动漫/Bangumi配置
    BangumiDataSource?:
      | 'direct'
      | 'server-proxy'
      | 'custom-baseurl'
      | 'sakura';
    BangumiCustomBaseUrl?: string;
    BangumiCustomImageBaseUrl?: string;
    BangumiApiBaseUrl?: string;
    BangumiImageBaseUrl?: string;
    BangumiProxy?: string;
    AnimeScheduleDataSource?: AnimeScheduleDataSourceSetting;
    LiveChartProxy?: string;
    BannerDataSource?: string; // 轮播图数据源：TMDB、TX 或 Douban
    RecommendationDataSource?: string; // 更多推荐数据源：Douban、TMDB、Mixed
    // 本地设置云同步模式：off=关闭，manual=手动（面板右上角备份/恢复按钮），auto=自动（进入网站静默拉取、面板打开静默同步）
    LocalSettingsSyncMode?: 'off' | 'manual' | 'auto';
    // Pansou配置
    PansouApiUrl?: string;
    PansouUsername?: string;
    PansouPassword?: string;
    PansouKeywordBlocklist?: string;
    // 磁链配置
    MagnetProxy?: string;
    MagnetMikanReverseProxy?: string;
    MagnetDmhyReverseProxy?: string;
    MagnetAcgripReverseProxy?: string;
    MagnetNyaaReverseProxy?: string;
    // 评论功能开关
    EnableComments: boolean;
    // 自定义去广告代码
    CustomAdFilterCode?: string;
    CustomAdFilterVersion?: number; // 代码版本号（时间戳）
    // 注册相关配置
    EnableRegistration?: boolean; // 开启注册
    RequireRegistrationInviteCode?: boolean; // 注册时要求邀请码
    RegistrationInviteCode?: string; // 通用注册邀请码
    RegistrationRequireTurnstile?: boolean; // 注册启用Cloudflare Turnstile
    LoginRequireTurnstile?: boolean; // 登录启用Cloudflare Turnstile
    EnableRegistrationEmail?: boolean; // 注册时可选填写关联邮箱（需邮件配置启用）
    EnableEmailLogin?: boolean; // 允许使用邮箱登录
    EnableForgotPassword?: boolean; // 启用邮箱找回密码（需邮件配置启用）
    TurnstileSiteKey?: string; // Cloudflare Turnstile Site Key
    TurnstileSecretKey?: string; // Cloudflare Turnstile Secret Key
    DefaultUserTags?: string[]; // 新注册用户的默认用户组
    // 求片功能配置
    EnableMovieRequest?: boolean; // 启用求片功能
    MovieRequestCooldown?: number; // 求片冷却时间（秒），默认3600
    // OIDC配置
    EnableOIDCLogin?: boolean; // 启用OIDC登录
    EnableOIDCRegistration?: boolean; // 启用OIDC注册
    OIDCIssuer?: string; // OIDC Issuer URL (用于自动发现)
    OIDCAuthorizationEndpoint?: string; // 授权端点
    OIDCTokenEndpoint?: string; // Token端点
    OIDCUserInfoEndpoint?: string; // 用户信息端点
    OIDCClientId?: string; // OIDC Client ID
    OIDCClientSecret?: string; // OIDC Client Secret
    OIDCButtonText?: string; // OIDC登录按钮文字
    OIDCMinTrustLevel?: number; // 最低信任等级（仅LinuxDo网站有效，为0时不判断）
    // 流量统计配置
    AnalyticsEnabled?: boolean; // 是否启用流量统计
    AnalyticsProvider?: 'umami' | 'google' | 'clarity' | 'custom'; // 统计服务提供商
    AnalyticsScriptUrl?: string; // 脚本URL（Umami: umami.js地址; GA: gtag URL; 自定义: 脚本src）
    AnalyticsWebsiteId?: string; // 网站ID（Umami: website_id; GA: Measurement ID如G-XXXX; 自定义: 留空）
    AnalyticsCustomScript?: string; // 自定义统计代码（仅custom模式使用，完整的HTML脚本内容）
  };
  UserConfig: {
    Users: {
      username: string;
      role: 'user' | 'admin' | 'owner';
      banned?: boolean;
      enabledApis?: string[]; // 优先级高于tags限制
      tags?: string[]; // 多 tags 取并集限制
    }[];
    Tags?: {
      name: string;
      enabledApis: string[];
      permissions?: string[];
    }[];
  };
  SpecialSourceApis?: string[]; // 特殊源 key 列表，默认对普通入口隐藏
  VideoSourceOrder?: string[]; // 视频源管理中的统一排序，包含 tvbox:<siteKey>
  SourceConfig: {
    key: string;
    name: string;
    api: string;
    detail?: string;
    from: 'config' | 'custom';
    disabled?: boolean;
    proxyMode?: boolean; // 代理模式开关：启用后由服务器代理m3u8和ts分片
    weight?: number; // 权重：用于排序和优选评分，默认0，范围0-100
  }[];
  CustomCategories: {
    name?: string;
    type: 'movie' | 'tv';
    query: string;
    from: 'config' | 'custom';
    disabled?: boolean;
  }[];
  LiveRefreshIntervalHours?: number; // 电视直播全局刷新间隔（小时），默认12小时
  LiveConfig?: {
    key: string;
    name: string;
    url: string; // m3u 地址
    ua?: string;
    epg?: string; // 节目单
    from: 'config' | 'custom';
    channelNumber?: number;
    disabled?: boolean;
    proxyMode?: 'full' | 'm3u8-only' | 'direct'; // 代理模式：full=全量代理，m3u8-only=仅代理m3u8，direct=直连
    tvbox?: {
      configUrl: string;
      index: number;
      revision: string;
      channels?: unknown[]; // TVBox 订阅内嵌的频道分组
    };
  }[];
  WebLiveConfig?: {
    key: string;
    name: string;
    platform: string; // 直播平台类型，如 'huya'
    roomId: string; // 房间ID
    from: 'config' | 'custom';
    disabled?: boolean;
  }[];
  WebLiveEnabled?: boolean; // 网络直播功能总开关
  ThemeConfig?: {
    enableBuiltInTheme: boolean; // 是否启用内置主题
    builtInTheme: string; // 内置主题名称
    customCSS: string; // 自定义CSS
    enableCache: boolean; // 是否启用浏览器缓存
    cacheMinutes: number; // 缓存时间（分钟）
    cacheVersion: number; // CSS版本号（用于缓存控制）
    loginBackgroundImage?: string; // 登录界面背景图
    registerBackgroundImage?: string; // 注册界面背景图
    homeBackgroundImage?: string; // 首页背景图
    // 进度条图标配置
    progressThumbType?: 'default' | 'preset' | 'custom'; // 图标类型
    progressThumbPresetId?: string; // 预制图标ID
    progressThumbCustomUrl?: string; // 自定义图标URL
    // 初始化加载样式：播放页/直播页首屏加载动画的款式
    loadingStyle?: 'classic' | 'grid' | 'talisman';
    // 评分星标样式：视频卡片右上角评分徽章的款式
    rateBadgeStyle?: 'default' | 'flag' | 'medal';
  };
  OpenListConfig?: {
    Enabled: boolean; // 是否启用私人影库功能
    URL: string; // 主 OpenList 服务器地址
    Username: string; // 账号（用于登录获取Token）
    Password: string; // 密码（用于登录获取Token）
    RootPath?: string; // 旧字段：根目录路径（向后兼容，迁移后删除）
    RootPaths?: string[]; // 根目录路径列表，支持「源名@路径」
    ExtraSources?: OpenListExtraSource[]; // 备用 OpenList 源列表
    OfflineDownloadPath: string; // 离线下载目录，支持「源名@路径」，默认 "/"
    LastRefreshTime?: number; // 上次刷新时间戳
    ResourceCount?: number; // 资源数量
    ScanInterval?: number; // 定时扫描间隔（分钟），0表示关闭，最低60分钟
    ScanMode?: 'torrent' | 'name' | 'hybrid'; // 扫描模式：torrent=种子库匹配，name=名字匹配，hybrid=混合模式（默认）
    DisableVideoPreview?: boolean; // 禁用预览视频，直接返回直连链接
    /**
     * 路径元信息（最长前缀匹配 folder 路径）
     * key: 规范化路径前缀，如 /videos 可匹配 /videos/某影片；
     *      也可写「源名@/videos」只对指定源生效（无前缀则对所有源生效）
     */
    PathMeta?: {
      [path: string]: {
        category: string; // 分类名
        refresh14m: boolean; // 该路径播放时是否启用 14 分钟 URL 续期
        proxyPlay: boolean; // 该路径播放链接是否使用服务器代理播放
        proxyCacheMinutes: number; // 代理播放时链接最终重定向的缓存时长（分钟），默认 60
      };
    };
  };
  NetDiskConfig?: {
    Quark?: {
      Enabled: boolean;
      Cookie: string;
      SavePath: string;
      PlayMode?: 'direct_first' | 'transcode_first';
      MultiThreadPlayback?: boolean;
    };
    Mobile?: {
      Enabled: boolean;
      Authorization: string;
    };
    Baidu?: {
      Enabled: boolean;
      Cookie: string;
    };
    Tianyi?: {
      Enabled: boolean;
      Account: string;
      Password: string;
    };
    Pan123?: {
      Enabled: boolean;
      Account: string;
      Password: string;
    };
    UC?: {
      Enabled: boolean;
      Cookie: string;
      Token?: string;
      SavePath: string;
    };
    Pan115?: {
      Enabled: boolean;
      Cookie: string;
    };
  };
  AIConfig?: {
    Enabled: boolean; // 是否启用AI问片功能
    Provider: 'openai' | 'claude' | 'custom'; // AI服务提供商
    // OpenAI配置
    OpenAIApiKey?: string;
    OpenAIBaseURL?: string; // 自定义API地址（如Azure、国内代理等）
    OpenAIModel?: string; // 模型名称，如gpt-4, gpt-3.5-turbo
    // Claude配置
    ClaudeApiKey?: string;
    ClaudeBaseURL?: string; // Claude Messages API根地址
    ClaudeModel?: string; // 模型名称，如claude-3-opus-20240229
    // 自定义配置（兼容OpenAI格式的API）
    CustomApiKey?: string;
    CustomBaseURL?: string;
    CustomModel?: string;
    // 决策模型配置
    EnableDecisionModel: boolean; // 是否启用决策模型（用AI判断是否需要联网/数据源）
    DecisionProvider?: 'openai' | 'claude' | 'custom'; // 决策模型提供商
    DecisionOpenAIApiKey?: string;
    DecisionOpenAIBaseURL?: string;
    DecisionOpenAIModel?: string;
    DecisionClaudeApiKey?: string;
    DecisionClaudeModel?: string;
    DecisionCustomApiKey?: string;
    DecisionCustomBaseURL?: string;
    DecisionCustomModel?: string;
    // 联网搜索配置
    EnableWebSearch: boolean; // 是否启用联网搜索
    WebSearchProvider?: 'parallel' | 'tavily' | 'serper' | 'serpapi' | 'bing'; // 搜索服务提供商
    TavilyApiKey?: string; // Tavily API密钥
    SerperApiKey?: string; // Serper.dev API密钥
    SerpApiKey?: string; // SerpAPI密钥
    // 新版工具式调用配置
    EnableNewMode?: boolean; // 是否启用新版工具式调用（LLM 工具/function-calling），默认 true
    NewProtocol?: 'openai-completions' | 'openai-responses' | 'claude'; // 新版协议，默认 openai-completions
    MaxContext?: number; // 最大上下文 token 数，默认 131072（128k）
    CompressThreshold?: number; // 上下文压缩触发阈值百分比（0-100），默认 90；0=关闭
    // 功能开关
    EnableHomepageEntry: boolean; // 首页入口开关
    EnableVideoCardEntry: boolean; // VideoCard入口开关
    EnablePlayPageEntry: boolean; // 播放页入口开关
    EnableAIComments: boolean; // AI评论生成开关
    EnableAICommentsToolMode?: boolean; // AI评论走工具式调用（模型自主联网/查豆瓣/TMDB），默认关闭
    // 高级设置
    Temperature?: number; // AI温度参数（0-2），默认0.7
    MaxTokens?: number; // 最大回复token数，默认1000
    SystemPrompt?: string; // 自定义系统提示词
    EnableStreaming?: boolean; // 是否启用流式响应，默认true
    // AI问片默认消息配置
    DefaultMessageNoVideo?: string; // 无视频时的默认消息
    DefaultMessageWithVideo?: string; // 有视频时的默认消息（支持 {title} 替换符）
  };
  EmbyConfig?: {
    // 新格式：多源配置（推荐）
    Sources?: Array<{
      key: string; // 唯一标识，如 'emby1', 'emby2'
      name: string; // 显示名称，如 '家庭Emby', '公司Emby'
      enabled: boolean; // 是否启用
      ServerURL: string; // Emby服务器地址
      ApiKey?: string; // API Key（推荐方式）
      Username?: string; // 用户名（或使用API Key）
      Password?: string; // 密码
      UserId?: string; // 用户ID（登录后获取）
      AuthToken?: string; // 认证令牌（用户名密码登录后获取）
      Libraries?: string[]; // 要显示的媒体库ID（可选，默认全部）
      LastSyncTime?: number; // 最后同步时间戳
      ItemCount?: number; // 媒体项数量
      isDefault?: boolean; // 是否为默认源（用于向后兼容）
      // 高级流媒体选项
      removeEmbyPrefix?: boolean; // 播放链接移除/emby前缀
      appendMediaSourceId?: boolean; // 拼接MediaSourceId参数
      transcodeMp4?: boolean; // 转码mp4
      proxyPlay?: boolean; // 视频播放代理开关
      customUserAgent?: string; // 自定义User-Agent
      embyAuthorizationHeader?: string; // 自定义 X-Emby-Authorization 请求头
    }>;
    // 旧格式：单源配置（向后兼容）
    Enabled?: boolean;
    ServerURL?: string;
    ApiKey?: string;
    Username?: string;
    Password?: string;
    UserId?: string;
    AuthToken?: string;
    Libraries?: string[];
    embyAuthorizationHeader?: string;
    LastSyncTime?: number;
    ItemCount?: number;
  };
  XiaoyaConfig?: {
    Enabled: boolean; // 是否启用
    ServerURL: string; // Alist 服务器地址
    Token?: string; // Token 认证（推荐）
    Username?: string; // 用户名认证（备选）
    Password?: string; // 密码认证（备选）
    DisableVideoPreview?: boolean; // 禁用预览视频，直接返回直连链接
  };
  SuwayomiConfig?: {
    Enabled: boolean; // 是否启用漫画展馆
    ServerURL: string; // Suwayomi 服务地址
    AuthMode?: 'none' | 'basic_auth' | 'simple_login'; // 认证模式
    Username?: string; // 登录用户名
    Password?: string; // 登录密码
    DefaultLang?: string; // 默认语言，如 zh
    SourceIds?: string[]; // 限制可用源
    MaxSources?: number; // 搜索时最多查询多少个源
  };
  OPDSConfig?: {
    Enabled: boolean; // 是否启用电子书馆
    Sources?: Array<{
      id: string;
      name: string;
      type?: 'opds';
      url: string;
      enabled?: boolean;
      authMode?: 'none' | 'basic' | 'header';
      username?: string;
      password?: string;
      headerName?: string;
      headerValue?: string;
      searchTemplate?: string;
      preferFormat?: Array<'epub' | 'pdf'>;
      language?: string;
    }>;
    LegadoSubscriptions?: Array<{
      id: string;
      name: string;
      url: string;
      enabled?: boolean;
      sourceCount?: number;
      lastSyncAt?: number;
      lastSuccessAt?: number;
      lastError?: string;
    }>;
    CacheTTL?: number;
  };
  EmailConfig?: {
    enabled: boolean; // 是否启用邮件通知
    provider: 'smtp' | 'resend'; // 邮件发送方式
    // SMTP配置
    smtp?: {
      host: string; // SMTP服务器地址
      port: number; // SMTP端口（25/465/587）
      secure: boolean; // 是否使用SSL/TLS
      user: string; // SMTP用户名
      password: string; // SMTP密码
      from: string; // 发件人邮箱
    };
    // Resend配置
    resend?: {
      apiKey: string; // Resend API Key
      from: string; // 发件人邮箱
    };
  };
  TelegramConfig?: {
    enabled: boolean; // 是否启用 Telegram Bot
    botToken?: string; // Bot Token，仅服务端使用
    botUsername?: string; // Bot 用户名，用于前端跳转
    webhookSecret?: string; // Webhook Secret Token
    apiProxy?: string; // Telegram Bot API 系统代理（HTTP/HTTPS proxy）
    apiBaseUrl?: string; // Telegram Bot API 反代 Base URL
    loginEnabled?: boolean; // 是否启用 Telegram 登录
    bindingEnabled?: boolean; // 是否启用用户绑定
    registrationEnabled?: boolean; // 是否启用 Telegram 注册
    notificationsEnabled?: boolean; // 是否启用 Telegram 通知
    defaultNotifications?: boolean; // 新绑定用户默认开启通知
  };
  TVBoxBridgeConfig?: {
    Enabled: boolean; // 是否启用 TVBox 桥接
    BaseUrl: string; // 桥接地址，如 http://127.0.0.1:8787
    Token: string; // 桥接 Token，仅服务端使用
    // 已加载的配置地址（用于管理面板回显；桥接侧已持久化快照）
    ConfigUrl?: string;
    // 多仓：已选定的具体仓库地址
    SelectedDepotUrl?: string;
    // 多仓列表快照，供管理面板恢复选择与切换仓库
    Depot?: {
      configUrl: string;
      entries: Array<{ name: string; url: string }>;
    } | null;
    // 已发现的站点及视频源管理设置（key 为桥接 site.key）
    Sites?: Array<{
      key: string;
      name: string;
      enabled: boolean;
      weight?: number;
      api?: string;
      unsupported?: boolean;
      searchable?: number;
    }>;
    // 本地文件类来源屏蔽名单（site.key）
    BlockedLocalSites?: string[];
  };
  MusicConfig?: {
    Enabled?: boolean; // 启用音乐功能
    BaseUrl?: string; // lxserver 地址
    Token?: string; // lxserver x-user-token
    ProxyEnabled?: boolean; // 是否走 stream 代理
    OpenListCacheEnabled?: boolean;
    OpenListCacheURL?: string;
    OpenListCacheUsername?: string;
    OpenListCachePassword?: string;
    OpenListCachePath?: string;
    OpenListCacheProxyEnabled?: boolean;
  };
  /**
   * 实验拓展配置：
   * - FeatureServices 控制「管理面板」中附加功能入口的显示/隐藏（默认全部显示）
   * - Lab 存放实验室测试功能（如多语言预览）
   */
  ExperimentalConfig?: {
    // 功能服务开关：true=在管理面板显示对应入口，false=隐藏；未设置视为 true
    FeatureServices?: {
      music?: boolean; // 音乐
      manga?: boolean; // 漫画
      books?: boolean; // 电子书
      webLive?: boolean; // 网络直播
      ai?: boolean; // AI 设定
      email?: boolean; // 邮件配置
      telegram?: boolean; // Telegram Bot
      mediaLibrary?: boolean; // 私人影库（整组）
      netDisk?: boolean; // 网盘配置
      movieRequest?: boolean; // 求片管理
      animeSubscription?: boolean; // 追番订阅
      category?: boolean; // 分类配置
      adFilter?: boolean; // 自定义去广告
    };
    // 实验室功能
    Lab?: {
      // 国家语言（实验）：语言偏好 + 文案预览，暂不影响全站界面
      language?: {
        enabled?: boolean; // 是否启用语言实验，默认 false
        locale?: string; // 当前选择的语言代码，默认 zh-CN
      };
    };
  };
  AnimeSubscriptionConfig?: {
    Enabled: boolean; // 是否启用追番功能
    DownloadTool?: 'aria2' | 'qBittorrent' | 'Transmission'; // 追番订阅全局下载方式
    Subscriptions: Array<{
      id: string;
      title: string;
      /** 包含关键词：支持 & | ()；无运算符时逗号=AND */
      filterText: string;
      /** 排除关键词：支持 & | ()；无运算符时逗号=OR */
      excludeText?: string;
      source: 'acgrip' | 'mikan' | 'dmhy' | 'nyaa';
      enabled: boolean;
      /** 单集只下载一次（默认 false） */
      onePerEpisode?: boolean;
      /** 缺集重新检索（默认 false） */
      refillMissingEpisodes?: boolean;
      /** 自定义集数提取正则（留空用内置规则，首个捕获组作为集数） */
      episodeRegex?: string;
      /** 覆盖父目录：留空用「离线下载目录」，填写后为「该路径/番剧名」，可用「源名@」指定备用源 */
      downloadPath?: string;
      lastCheckTime: number;
      lastEpisode: number;
      createdAt: number;
      updatedAt: number;
      createdBy: string;
    }>;
  };
}

export interface AdminConfigResult {
  Role: 'owner' | 'admin';
  Config: AdminConfig;
}
