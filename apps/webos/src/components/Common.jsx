import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlay,
  Clock3,
  Heart,
  Home,
  Info,
  LayoutGrid,
  LockKeyhole,
  Maximize2,
  Menu,
  Minimize2,
  Pause,
  Play,
  Radio,
  Search,
  Settings,
  SlidersHorizontal,
  Tv,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';

import { navigation } from '../data';
import { getServerUrl } from '../lib';
import { scrollWindowToTop } from '../lib/platform';
import { posterFallback, useResolvedImage } from '../hooks/useResolvedImage';

const SEARCH_HISTORY_KEY = 'moontvplus.webos.search.history';

export const browseKindMeta = {
  movie: { label: '电影' },
  series: { label: '剧集' },
  anime: { label: '动漫' },
  variety: { label: '综艺' },
};

export function readSearchHistory() {
  try {
    const values = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
    return Array.isArray(values) ? values.filter((value) => typeof value === 'string' && value.trim()).slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(value) {
  const keyword = value.trim();
  if (!keyword) return;
  const next = [keyword, ...readSearchHistory().filter((item) => item !== keyword)].slice(0, 8);
  localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
}

export function formatTime(value) {
  const total = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function buildItemFocusSelector(id) {
  if (id === undefined || id === null || id === '') return '';
  const escaped = String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `[data-tv-item-id="${escaped}"]`;
}

export function findFirstByPriority(selectors, root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  for (const selector of selectors) {
    if (!selector) continue;
    const matches = root.querySelectorAll(selector);
    for (const candidate of matches) {
      if (candidate instanceof HTMLElement && !candidate.disabled) {
        return candidate;
      }
    }
  }
  return null;
}

export function CoverImage({ src, fallback = posterFallback, className = '', alt = '' }) {
  const { src: resolvedSrc, onError } = useResolvedImage(src, fallback);
  return (
    <img
      src={resolvedSrc || undefined}
      alt={alt}
      className={className}
      referrerPolicy="no-referrer"
      style={resolvedSrc ? undefined : { visibility: 'hidden' }}
      onError={onError}
    />
  );
}

export function Icon({ name, size = 22 }) {
  const icons = {
    Search,
    Home,
    Tv,
    Radio,
    UserRound,
    Settings,
    Menu,
    Heart,
    Info,
    Play,
    Pause,
    X,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ArrowLeft,
    LockKeyhole,
    Maximize2,
    Minimize2,
    Volume2,
    SlidersHorizontal,
    LayoutGrid,
    CirclePlay,
    Clock3,
    Check,
  };
  const Component = icons[name] || CirclePlay;
  return <Component size={size} strokeWidth={1.8} aria-hidden="true" />;
}

export function Poster({ item, active = false, onClick, onFocus, focusId, wide = false, showProgress = false }) {
  const subtitleText = [item.episode, item.remaining].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      className={`poster-card tv-focusable ${active ? 'is-active' : ''} ${wide ? 'is-wide' : ''}`}
      data-tv-item-id={focusId ?? item.id}
      onClick={onClick}
      onFocus={onFocus}
      aria-label={`${item.title}，${item.meta}`}
    >
      <div className="poster-art-wrap">
        <CoverImage src={item.poster} fallback={posterFallback} alt="" className="poster-art" />
        {showProgress && (
          <span className="progress-track">
            <span style={{ width: `${Math.round(item.progress * 100)}%` }} />
          </span>
        )}
      </div>
      <span className="poster-title">{item.title}</span>
      {showProgress && subtitleText && <span className="poster-subtitle">{subtitleText}</span>}
    </button>
  );
}

export function TopNav({ active, onNavigate }) {
  const configured = Boolean(getServerUrl());
  const handleTopbarFocus = () => {
    if (active === 'home' && typeof window !== 'undefined' && window.scrollY > 0) {
      scrollWindowToTop({ smooth: true });
    }
  };
  return (
    <header className="topbar" onFocus={handleTopbarFocus}>
      <button type="button" className="brand-button tv-focusable" onClick={() => onNavigate('home')} aria-label="回到首页">
        <span className="brand-wordmark">MoonTV+</span>
      </button>
      <nav className="main-nav" data-tv-focus-row="horizontal" aria-label="主导航">
        {navigation.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`nav-item tv-focusable ${active === item.key ? 'is-current' : ''}`}
            onClick={() => onNavigate(item.key)}
          >
            {item.key === 'search' && <Icon name="Search" size={20} />}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="topbar-status">
        <span className="status-dot" />
        {configured ? '服务器已配置' : '未配置服务器'}
      </div>
    </header>
  );
}

export function PrimaryButton({ children, icon = 'Play', onClick, secondary = false }) {
  return (
    <button type="button" className={`primary-action tv-focusable ${secondary ? 'is-secondary' : ''}`} onClick={onClick}>
      <Icon name={icon} size={21} />
      <span>{children}</span>
    </button>
  );
}

export function Hero({ item, onPlay, onDetail }) {
  const resumeText = [item.episode, item.remaining].filter(Boolean).join(' · ');
  const handleHeroFocus = () => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      scrollWindowToTop({ smooth: true });
    }
  };
  return (
    <section className="hero" aria-label="精选内容" onFocus={handleHeroFocus}>
      <CoverImage className="hero-image" src={item.hero || item.poster} fallback={posterFallback} alt="" />
      <div className="hero-overlay" />
      <div className="hero-copy">
        <span className="eyebrow">MoonTVPlus 推荐</span>
        <h1>{item.title}</h1>
        {item.meta && <p className="hero-meta">{item.meta}</p>}
        {item.description && <p className="hero-description">{item.description}</p>}
        <div className="hero-actions" data-tv-focus-row="horizontal">
          <PrimaryButton onClick={() => onPlay(item)}>继续观看</PrimaryButton>
          <PrimaryButton icon="Info" secondary onClick={() => onDetail(item)}>详情</PrimaryButton>
        </div>
        {resumeText && (
          <p className="resume-line">
            <Icon name="Clock3" size={17} />
            {resumeText}
          </p>
        )}
      </div>
    </section>
  );
}

export function Shelf({ title, items, selectedId, onSelect, onPreview, showProgress = false, action }) {
  return (
    <section className="shelf">
      <div className="section-heading">
        <h2>{title}</h2>
        {action && (
          <button type="button" className="text-action tv-focusable" onClick={action.onClick}>
            {action.label}
            <Icon name="ChevronRight" size={18} />
          </button>
        )}
      </div>
      <div className="poster-row" data-tv-focus-row="horizontal">
        {items.map((item) => (
          <Poster
            key={item.id}
            item={item}
            focusId={item.id}
            active={selectedId === item.id}
            onClick={() => onSelect(item)}
            onFocus={onPreview ? () => onPreview(item) : undefined}
            showProgress={showProgress}
          />
        ))}
      </div>
    </section>
  );
}
