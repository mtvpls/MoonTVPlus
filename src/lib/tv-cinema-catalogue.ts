export type CinemaKind = 'movie' | 'tv' | 'all';
type Catalogue = { title: string; kind: CinemaKind; path: string; params?: Record<string, string>; ttl?: number };
export const CINEMA_CATALOGUE = {
  today: { title: '今日全球热门', kind: 'all', path: '/trending/all/day', ttl: 1800 },
  movies: { title: '本周热门电影', kind: 'movie', path: '/trending/movie/week' },
  newMovies: { title: '最新上映电影', kind: 'movie', path: '/movie/now_playing', ttl: 7200 },
  series: { title: '全球热播剧集', kind: 'tv', path: '/trending/tv/week', ttl: 1800 },
  airing: { title: '正在播出的剧集', kind: 'tv', path: '/tv/on_the_air' },
  china: { title: '国产热播剧', kind: 'tv', path: '/discover/tv', params: { with_origin_country: 'CN', sort_by: 'popularity.desc' } },
  western: { title: '欧美热门剧集', kind: 'tv', path: '/discover/tv', params: { with_origin_country: 'US|GB|FR|DE|CA', sort_by: 'popularity.desc' } },
  korea: { title: '日韩热门剧集', kind: 'tv', path: '/discover/tv', params: { with_origin_country: 'KR|JP', sort_by: 'popularity.desc', without_genres: '16' } },
  anime: { title: '热门动漫', kind: 'tv', path: '/discover/tv', params: { with_genres: '16', sort_by: 'popularity.desc' } },
  newAnime: { title: '近期动漫新番', kind: 'tv', path: '/discover/tv', params: { with_genres: '16', sort_by: 'popularity.desc' } },
  jpAnime: { title: '日本动画', kind: 'tv', path: '/discover/tv', params: { with_genres: '16', with_origin_country: 'JP', sort_by: 'popularity.desc' } },
  cnAnime: { title: '国产动画', kind: 'tv', path: '/discover/tv', params: { with_genres: '16', with_origin_country: 'CN', sort_by: 'popularity.desc' } },
  animationMovies: { title: '动画电影', kind: 'movie', path: '/discover/movie', params: { with_genres: '16', sort_by: 'popularity.desc' } },
  classic: { title: '高分经典电影', kind: 'movie', path: '/movie/top_rated', ttl: 86400 },
  westernMovies: { title: '欧美电影', kind: 'movie', path: '/discover/movie', params: { with_origin_country: 'US|CA|GB|FR|DE|IT|ES|NL|SE|NO|DK|FI|BE|CH|AT|IE|PT|PL|CZ|GR|IS', sort_by: 'popularity.desc' } },
  asianMovies: { title: '亚洲电影', kind: 'movie', path: '/discover/movie', params: { with_origin_country: 'CN|HK|TW|JP|KR|IN|TH|ID|MY|SG|PH|VN|IR|PK|BD|LK|NP|TR|IL|SA|AE', sort_by: 'popularity.desc' } },
  action: { title: '动作电影', kind: 'movie', path: '/discover/movie', params: { with_genres: '28', sort_by: 'popularity.desc' } },
  scifi: { title: '科幻电影', kind: 'movie', path: '/discover/movie', params: { with_genres: '878', sort_by: 'popularity.desc' } },
  variety: { title: '热门综艺', kind: 'tv', path: '/discover/tv', params: { with_genres: '10764|10767', sort_by: 'popularity.desc' } },
  cnVariety: { title: '大陆综艺', kind: 'tv', path: '/discover/tv', params: { with_genres: '10764|10767', with_origin_country: 'CN', sort_by: 'popularity.desc' } },
  krVariety: { title: '韩国综艺', kind: 'tv', path: '/discover/tv', params: { with_genres: '10764|10767', with_origin_country: 'KR', sort_by: 'popularity.desc' } },
  talk: { title: '脱口秀', kind: 'tv', path: '/discover/tv', params: { with_genres: '10767', sort_by: 'popularity.desc' } },
} satisfies Record<string, Catalogue>;
export type CinemaKey = keyof typeof CINEMA_CATALOGUE;
export const HOME_CINEMA_KEYS: CinemaKey[] = ['today','movies','newMovies','series','airing','china','western','korea','newAnime','classic','variety'];
export function cinemaCatalogue(key: string): Catalogue | undefined {
  return Object.prototype.hasOwnProperty.call(CINEMA_CATALOGUE, key) ? CINEMA_CATALOGUE[key as CinemaKey] : undefined;
}
