export interface TVItem {
  id: string;
  title: string;
  poster?: string;
  backdrop?: string;
  overview?: string;
  genres?: string[];
  rate?: string;
  year?: string;
  type?: 'movie' | 'tv';
  href?: string;
  detailHref?: string;
  currentEpisode?: number;
  totalEpisodes?: number;
  origin?: 'vod' | 'live';
  isInvalid?: boolean;
}

export interface TVSection {
  title: string;
  subtitle?: string;
  href?: string;
  items: TVItem[];
  category?: string;
  nextPage?: number | null;
  updatedAt?: number;
}
