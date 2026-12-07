export const hongguoCategories = [
  { value: 'real-drama', label: '真人剧' },
  { value: 'comic-drama', label: '漫剧' },
  { value: 'ai-drama', label: 'AI 剧' },
  { value: 'hot', label: '热播榜' },
] as const;

export type HongguoCategory = (typeof hongguoCategories)[number]['value'];

export function isHongguoCategory(value: string): value is HongguoCategory {
  return hongguoCategories.some((category) => category.value === value);
}

export interface HongguoDrama {
  id: string;
  title: string;
  poster: string;
  episodes: number;
  description: string;
  rating: string;
}

export interface HongguoCatalog {
  items: HongguoDrama[];
  genres: Array<{ value: string; label: string }>;
  page: number;
  totalPages: number;
}
