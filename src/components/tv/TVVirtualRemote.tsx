'use client';

import { isTVBackKey, navigateTVBack } from '@/lib/tv-navigation';


import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CornerDownLeft,
  Home,
  Menu,
  Power,
  RotateCcw,
} from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';

import { fireTVRemoteKey } from '@/lib/tv-remote-core';

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const shelfMemory = new Map<string, string>();
const pageMemory = new Map<string, string>();
const cataloguePath = /^\/tv(?:\/(?:movie|series|anime|variety))?$/;
const shelfSelector = '[data-tv-shelf]';

function rememberBounded(map: Map<string, string>, key: string, value: string) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 200) { const first = map.keys().next().value; if (first !== undefined) map.delete(first); }
}

function findByFocusId(elements: HTMLElement[], id?: string) {
  return id ? elements.find(element => element.dataset.tvFocusId === id) : undefined;
}

function isVisible(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return (
    !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    !element.matches(':disabled') &&
    rect.width > 0 &&
    rect.height > 0 &&
    style.visibility !== 'hidden' &&
    style.display !== 'none'
  );
}

function getScopedFocusableElements() {
  const scope = document.querySelector<HTMLElement>('[aria-modal="true"]') || document.querySelector<HTMLElement>(
    '[data-tv-focus-scope="active"]'
  );
  if (scope) {
    return Array.from(scope.querySelectorAll<HTMLElement>(focusableSelector))
      .filter((element) => !element.closest('[data-tv-remote]'))
      .filter((element) => !element.closest('[data-tv-no-focus="true"]'))
      .filter(isVisible);
  }

  return null;
}

function getFocusableElements() {
  const scopedElements = getScopedFocusableElements();
  if (scopedElements) {
    return document.querySelector('[aria-modal="true"]') ? scopedElements : Array.from(
      new Set([...getTopNavigationElements(), ...scopedElements])
    );
  }

  const root = document.querySelector<HTMLElement>('[data-tv-content="true"]');
  if (root) return [...getTopNavigationElements(), ...getContentFocusableElements()];
  return Array.from(document.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => !element.closest('[data-tv-remote]'))
    .filter((element) => !element.closest('[data-tv-no-focus="true"]'))
    .filter(isVisible);
}

function getScrollableParent(element: HTMLElement) {
  let current = element.parentElement;
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current);
    const canScrollY =
      /(auto|scroll)/.test(style.overflowY) &&
      current.scrollHeight > current.clientHeight;
    const canScrollX =
      /(auto|scroll)/.test(style.overflowX) &&
      current.scrollWidth > current.clientWidth;
    if (canScrollY || canScrollX) return current;
    current = current.parentElement;
  }
  return null;
}

function scrollIntoScrollableParent(element: HTMLElement) {
  const parent = getScrollableParent(element);
  if (!parent) return false;

  const elementRect = element.getBoundingClientRect();
  const parentRect = parent.getBoundingClientRect();
  const padding = 16;

  if (elementRect.top < parentRect.top + padding) {
    parent.scrollBy({
      top: elementRect.top - parentRect.top - padding,
      behavior: 'smooth',
    });
  } else if (elementRect.bottom > parentRect.bottom - padding) {
    parent.scrollBy({
      top: elementRect.bottom - parentRect.bottom + padding,
      behavior: 'smooth',
    });
  }

  if (elementRect.left < parentRect.left + padding) {
    parent.scrollBy({
      left: elementRect.left - parentRect.left - padding,
      behavior: 'smooth',
    });
  } else if (elementRect.right > parentRect.right - padding) {
    parent.scrollBy({
      left: elementRect.right - parentRect.right + padding,
      behavior: 'smooth',
    });
  }

  return true;
}

function isTopNavigationElement(element: HTMLElement) {
  return Boolean(element.closest('header'));
}

function getTopNavigationElements() {
  const header = document.querySelector<HTMLElement>('[data-tv-side-nav="true"]') || document.querySelector<HTMLElement>('header');
  if (!header) return [];

  return Array.from(header.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => !element.closest('[data-tv-no-focus="true"]'))
    .filter(isVisible);
}

function getContentFocusableElements() {
  const scopedElements = getScopedFocusableElements();
  if (scopedElements)
    return scopedElements.filter(
      (element) => element.dataset.tvFocusExplicit !== 'true'
    );

  const root = document.querySelector<HTMLElement>('[data-tv-content="true"]') || document;
  return Array.from(root.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => !element.closest('header'))
    .filter((element) => !element.closest('[data-tv-remote]'))
    .filter((element) => !element.closest('[data-tv-no-focus="true"]'))
    .filter((element) => element.dataset.tvFocusExplicit !== 'true')
    .filter(isVisible);
}

function focusNearestTopNavigationElement(active: HTMLElement) {
  const topNavigationElements = getTopNavigationElements();
  if (topNavigationElements.length === 0) return false;

  const pathname = window.location.pathname;
  const activeNavigationElement = topNavigationElements.find((element) => {
    if (!(element instanceof HTMLAnchorElement)) return false;
    const href = element.getAttribute('href');
    if (!href) return false;
    return href === '/tv'
      ? pathname === '/tv'
      : pathname === href || pathname.startsWith(`${href}/`);
  });

  if (activeNavigationElement) {
    focusElement(activeNavigationElement);
    return true;
  }

  const activeRect = active.getBoundingClientRect();
  const activeCenterX = activeRect.left + activeRect.width / 2;
  const bestNavigationElement =
    topNavigationElements.reduce<HTMLElement | null>((best, element) => {
      if (!best) return element;
      const rect = element.getBoundingClientRect();
      const bestRect = best.getBoundingClientRect();
      const distance = Math.abs(rect.left + rect.width / 2 - activeCenterX);
      const bestDistance = Math.abs(
        bestRect.left + bestRect.width / 2 - activeCenterX
      );
      return distance < bestDistance ? element : best;
    }, null);

  if (!bestNavigationElement) return false;
  focusElement(bestNavigationElement);
  return true;
}

function moveTopNavigationFocus(
  active: HTMLElement,
  direction: 'left' | 'right'
) {
  const topNavigationElements = getTopNavigationElements();
  const currentIndex = topNavigationElements.indexOf(active);
  if (currentIndex === -1) return false;

  const nextIndex =
    direction === 'right'
      ? Math.min(currentIndex + 1, topNavigationElements.length - 1)
      : Math.max(currentIndex - 1, 0);

  if (nextIndex === currentIndex) return true;

  focusElement(topNavigationElements[nextIndex]);
  return true;
}

function moveHorizontalRowFocus(
  active: HTMLElement,
  direction: 'left' | 'right'
) {
  const row = active.closest<HTMLElement>('[data-tv-focus-row="horizontal"]');
  if (!row) return false;

  const rowElements = Array.from(
    row.querySelectorAll<HTMLElement>(focusableSelector)
  )
    .filter((element) => !element.closest('[data-tv-no-focus="true"]'))
    .filter(
      (element) =>
        element === active || element.dataset.tvFocusExplicit !== 'true'
    )
    .filter(isVisible);
  const currentIndex = rowElements.indexOf(active);
  if (currentIndex === -1) return false;

  const nextIndex =
    direction === 'right'
      ? Math.min(currentIndex + 1, rowElements.length - 1)
      : Math.max(currentIndex - 1, 0);

  if (nextIndex === currentIndex) return true;

  focusElement(rowElements[nextIndex]);
  return true;
}

function focusElement(element: HTMLElement, alignShelf = false) {
  try { element.focus({ preventScroll: true }); } catch { element.focus(); }
  const inFixedChrome = Boolean(element.closest('header, [data-tv-remote], [data-tv-player-control], [data-tv-player-root]'));
  if (inFixedChrome) { scrollIntoScrollableParent(element); return; }

  // Scroll exactly once for each key press. The banner is ordinary page content,
  // never a reserved area; the shelf title should stay visible whenever it fits.
  const cinema = Boolean(element.closest('[data-tv-content="true"]'));
  element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: cinema ? 'auto' : 'smooth' });
  window.requestAnimationFrame(() => {
    if (document.activeElement !== element || !element.isConnected) return;
    const rect = element.getBoundingClientRect();
    const header = document.querySelector('header');
    const safeTop = header && !header.hasAttribute('data-tv-side-nav') ? header.getBoundingClientRect().bottom + 24 : 20;
    const safeBottom = window.innerHeight - (cinema ? 20 : 96);
    const shelf = element.closest<HTMLElement>(shelfSelector);
    const top = shelf ? shelf.getBoundingClientRect().top : rect.top;
    const canShowTitle = Boolean(shelf && rect.bottom - top <= safeBottom - safeTop);
    if (alignShelf && canShowTitle) {
      window.scrollBy({ top: top - safeTop, behavior: 'auto' });
    } else if (rect.top < safeTop || (canShowTitle && top < safeTop)) {
      window.scrollBy({ top: (canShowTitle ? top : rect.top) - safeTop, behavior: cinema ? 'auto' : 'smooth' });
    } else if (rect.bottom > safeBottom) {
      window.scrollBy({ top: rect.bottom - safeBottom, behavior: cinema ? 'auto' : 'smooth' });
    }
  });
}

function shelfCards(shelf: HTMLElement, elements: HTMLElement[]) {
  return elements.filter(el => shelf.contains(el) && Boolean(el.closest('[data-tv-focus-row="horizontal"]')) && el.dataset.tvFocusExplicit !== 'true');
}

function moveShelfVertically(active: HTMLElement, direction: 'up' | 'down', elements: HTMLElement[]) {
  const shelf = active.closest<HTMLElement>(shelfSelector);
  if (!shelf) return false;
  const shelves = Array.from(document.querySelectorAll<HTMLElement>(shelfSelector)).filter(s => shelfCards(s, elements).length > 0);
  const index = shelves.indexOf(shelf);
  if (index < 0) return false;
  const entry = elements.find(el => shelf.contains(el) && el.dataset.tvCategoryEntry === 'true');
  if (entry) {
    const cards = shelfCards(shelf, elements);
    if (active === entry && direction === 'down') {
      const target = findByFocusId(cards, shelfMemory.get(window.location.pathname + ':' + shelf.dataset.tvShelf)) || cards[0];
      if (target) focusElement(target, true);
      return true;
    }
    if (active !== entry && direction === 'up') {
      focusElement(entry, true);
      return true;
    }
    const next = shelves[index + (direction === 'down' ? 1 : -1)];
    if (next) {
      const nextCards = shelfCards(next, elements);
      const nextEntry = elements.find(el => next.contains(el) && el.dataset.tvCategoryEntry === 'true');
      const target = direction === 'up'
        ? findByFocusId(nextCards, shelfMemory.get(window.location.pathname + ':' + next.dataset.tvShelf)) || nextCards[0] || nextEntry
        : findByFocusId(nextCards, shelfMemory.get(window.location.pathname + ':' + next.dataset.tvShelf)) || nextCards[0] || nextEntry;
      if (target) focusElement(target, true);
    } else if (direction === 'up') {
      const hero = elements.find(el => el.dataset.tvFocusId === 'cinema-featured');
      if (hero) focusElement(hero);
    }
    return true;
  }
  const action = elements.find(el => shelf.contains(el) && el.dataset.tvShelfAction === 'true');
  if (action && direction === 'up' && active !== action) { focusElement(action); return true; }
  if (active === action && direction === 'down') {
    const cards = shelfCards(shelf, elements);
    const target = findByFocusId(cards, shelfMemory.get(window.location.pathname + ':' + shelf.dataset.tvShelf)) || cards[0];
    if (target) focusElement(target, true);
    return true;
  }
  const next = shelves[index + (direction === 'down' ? 1 : -1)];
  if (!next) {
    if (direction === 'up') {
      const hero = elements.find(el => el.dataset.tvFocusId === 'cinema-featured');
      if (hero) focusElement(hero);
    }
    return true; // End of list: never jump diagonally to the rail.
  }
  const entryNext = elements.find(el => next.contains(el) && el.dataset.tvCategoryEntry === 'true');
  if (entryNext && direction === 'up') { focusElement(entryNext, true); return true; }
  const cards = shelfCards(next, elements);
  const remembered = findByFocusId(cards, shelfMemory.get(window.location.pathname + ':' + next.dataset.tvShelf));
  if (remembered) { focusElement(remembered, true); return true; }
  const rect = active.getBoundingClientRect();
  const x = (rect.left + rect.right) / 2;
  const track = next.querySelector<HTMLElement>('[data-tv-focus-row="horizontal"]');
  const bounds = track?.getBoundingClientRect();
  const visible = cards.filter(el => {
    const r = el.getBoundingClientRect();
    return !bounds || (r.left >= bounds.left - 2 && r.right <= bounds.right + 2);
  });
  const targets = visible.length ? visible : cards;
  const nearest = targets.reduce<HTMLElement | undefined>((best, el) => {
    if (!best) return el;
    const a = el.getBoundingClientRect(), b = best.getBoundingClientRect();
    return Math.abs((a.left + a.right) / 2 - x) < Math.abs((b.left + b.right) / 2 - x) ? el : best;
  }, undefined);
  if (nearest) focusElement(nearest, true);
  return true;
}

function moveGridFocus(active: HTMLElement, direction: 'up' | 'down' | 'left' | 'right', elements: HTMLElement[]) {
  const grid = active.closest<HTMLElement>('[data-tv-focus-grid]');
  if (!grid) return false;
  const cells = elements.filter(el => grid.contains(el) && el.dataset.tvFocusExplicit !== 'true');
  if (!cells.includes(active)) return false;
  const rect = active.getBoundingClientRect();
  const sameRow = cells.filter(el => Math.abs(el.getBoundingClientRect().top - rect.top) < 12);
  sameRow.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  if (direction === 'left' || direction === 'right') {
    const next = sameRow[sameRow.indexOf(active) + (direction === 'right' ? 1 : -1)];
    if (next) { focusElement(next); return true; }
    return false; // allow leaving the grid toward neighbouring controls
  }
  const adjacent = cells.filter(el => {
    const y = el.getBoundingClientRect().top - rect.top;
    return direction === 'down' ? y >= 12 : y <= -12;
  });
  if (!adjacent.length) return false;
  const nearestTop = direction === 'down'
    ? Math.min(...adjacent.map(el => el.getBoundingClientRect().top))
    : Math.max(...adjacent.map(el => el.getBoundingClientRect().top));
  const x = (rect.left + rect.right) / 2;
  const row = adjacent.filter(el => Math.abs(el.getBoundingClientRect().top - nearestTop) < 12);
  row.sort((a, b) => {
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return Math.abs((ra.left + ra.right) / 2 - x) - Math.abs((rb.left + rb.right) / 2 - x);
  });
  if (row[0]) { focusElement(row[0]); return true; }
  return false;
}

function moveSpatialFocus(
  direction: 'up' | 'down' | 'left' | 'right',
  lastFocused?: HTMLElement | null
) {
  const elements = getFocusableElements();
  if (elements.length === 0) return;

  const active =
    document.activeElement instanceof HTMLElement &&
    !document.activeElement.closest('[data-tv-remote]')
      ? document.activeElement
      : lastFocused && document.body.contains(lastFocused)
      ? lastFocused
      : null;

  if (!active || !elements.includes(active)) {
    const first = elements.find(
      (element) => element.dataset.tvFocusExplicit !== 'true'
    );
    if (first) focusElement(first);
    return;
  }

  // 页面指定的相邻按钮优先于按距离选择，避免跳过偏离当前列的操作。
  const targetSelector = active.getAttribute(`data-tv-focus-${direction}`);
  if (targetSelector) {
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (target && elements.includes(target)) {
      focusElement(target);
      return;
    }
  }

  // TV navigation is deterministic: the rail never expands, and only Left
  // from the content's left edge can enter it. Modal/player scopes remain local.
  const sideRail = document.querySelector<HTMLElement>('[data-tv-side-nav="true"]');
  const modal = document.querySelector('[aria-modal="true"]');
  const nav = sideRail && !modal ? getTopNavigationElements() : [];
  const content = nav.length ? getContentFocusableElements() : [];
  if (sideRail && nav.length) {
    if (sideRail.contains(active)) {
      if (direction === 'up' || direction === 'down') {
        const index = nav.indexOf(active);
        const next = nav[Math.max(0, Math.min(nav.length - 1, index + (direction === 'down' ? 1 : -1)))];
        if (next) focusElement(next);
      } else if (direction === 'right') {
        const remembered = findByFocusId(content, pageMemory.get(window.location.pathname));
        const firstCard = content.find(el => el.closest(shelfSelector) && el.dataset.tvCardId);
        const visible = content.find(el => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= sideRail.getBoundingClientRect().right && r.right <= window.innerWidth;
        });
        const target = remembered || firstCard || visible || content[0];
        if (target) focusElement(target, Boolean(target.closest(shelfSelector)));
      }
      return;
    }
    if (active.dataset.tvCategoryEntry === 'true') {
      if (direction === 'right') {
        const shelf = active.closest<HTMLElement>(shelfSelector);
        const first = shelf && shelfCards(shelf, content)[0];
        if (first) focusElement(first, true);
        return;
      }
      if (direction === 'left') {
        const target = nav.find(el => el.getAttribute('aria-current') === 'page') || nav[0];
        if (target) focusElement(target);
        return;
      }
    }
    if (direction === 'left') {
      const row = active.closest<HTMLElement>('[data-tv-focus-row="horizontal"]');
      const first = row ? content.find(el => row.contains(el)) : undefined;
      if (first === active) {
        const shelf = active.closest<HTMLElement>(shelfSelector);
        const entry = shelf && content.find(el => shelf.contains(el) && el.dataset.tvCategoryEntry === 'true');
        if (entry) { focusElement(entry, true); return; }
        const target = nav.find(el => el.getAttribute('aria-current') === 'page') || nav[0];
        if (target) focusElement(target);
        return;
      }
    }
    if ((direction === 'up' || direction === 'down') && moveShelfVertically(active, direction, content)) return;
    if (moveGridFocus(active, direction, content)) return;
    if (direction === 'down' && active.closest('[data-tv-cinema-hero]')) {
      const first = content.find(el => el.dataset.tvCategoryEntry === 'true') || content.find(el => el.closest(shelfSelector) && el.dataset.tvCardId);
      if (first) { focusElement(first, true); return; }
    }
  }

  if (
    (direction === 'left' || direction === 'right') &&
    isTopNavigationElement(active)
  ) {
    if (moveTopNavigationFocus(active, direction)) return;
  }

  if (direction === 'left' || direction === 'right') {
    if (moveHorizontalRowFocus(active, direction)) return;
  }

  if (direction === 'down' && isTopNavigationElement(active)) {
    const contentElements = getContentFocusableElements();
    const firstContentElement =
      contentElements.find((element) =>
        element.closest('[data-tv-focus-row="horizontal"]')
      ) || contentElements[0];
    if (firstContentElement) {
      focusElement(firstContentElement);
      return;
    }
  }

  if (direction === 'up' && !isTopNavigationElement(active)) {
    const activeRect = active.getBoundingClientRect();
    const activeCenterY = activeRect.top + activeRect.height / 2;
    const hasContentAbove = getContentFocusableElements().some((element) => {
      if (element === active) return false;
      const rect = element.getBoundingClientRect();
      return rect.top + rect.height / 2 < activeCenterY - 8;
    });

    if (!hasContentAbove && !sideRail) {
      if (focusNearestTopNavigationElement(active)) return;
    }
  }

  const current = active.getBoundingClientRect();
  const cx = current.left + current.width / 2;
  const cy = current.top + current.height / 2;

  const candidates: Array<{ element: HTMLElement; score: number }> = [];

  for (const element of nav.length ? content : elements) {
    if (element === active || element.dataset.tvFocusExplicit === 'true')
      continue;
    const rect = element.getBoundingClientRect();
    const tx = rect.left + rect.width / 2;
    const ty = rect.top + rect.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    const inDirection =
      direction === 'right'
        ? dx > 8 && Math.abs(dx) >= Math.abs(dy) * 0.25
        : direction === 'left'
        ? dx < -8 && Math.abs(dx) >= Math.abs(dy) * 0.25
        : direction === 'down'
        ? dy > 8 && Math.abs(dy) >= Math.abs(dx) * 0.25
        : dy < -8 && Math.abs(dy) >= Math.abs(dx) * 0.25;

    if (!inDirection) continue;
    // On the TV browse grids, favor strict same-row/same-column moves.
    if (nav.length && (direction === 'left' || direction === 'right') &&
        (rect.bottom <= current.top + 4 || rect.top >= current.bottom - 4)) continue;
    if (nav.length && (direction === 'up' || direction === 'down') &&
        active.closest('[data-tv-focus-grid]') &&
        active.closest('[data-tv-focus-grid]') === element.closest('[data-tv-focus-grid]') &&
        Math.abs(rect.top - current.top) < 12) continue;

    const primary =
      direction === 'left' || direction === 'right'
        ? Math.abs(dx)
        : Math.abs(dy);
    const secondary =
      direction === 'left' || direction === 'right'
        ? Math.abs(dy)
        : Math.abs(dx);
    const score = primary + secondary * 2.4;

    candidates.push({ element, score });
  }

  let eligibleCandidates = candidates;
  if (direction === 'up' && !isTopNavigationElement(active)) {
    const contentCandidates = candidates.filter(
      ({ element }) => !isTopNavigationElement(element)
    );
    if (contentCandidates.length > 0) {
      eligibleCandidates = contentCandidates;
    }
  }

  const best = eligibleCandidates.reduce<{
    element: HTMLElement;
    score: number;
  } | null>(
    (currentBest, candidate) =>
      !currentBest || candidate.score < currentBest.score
        ? candidate
        : currentBest,
    null
  );

  if (best) focusElement(best.element);
  else if (nav.length && direction === 'left') {
    const target = nav.find(el => el.getAttribute('aria-current') === 'page') || nav[0];
    if (target) focusElement(target);
  }
}

function activateFocused() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && !active.closest('[data-tv-remote]')) {
    active.click();
  }
}

function RemoteButton({
  label,
  onClick,
  onRepeat,
  repeatable = false,
  className = '',
  children,
}: {
  label: string;
  onClick: () => void;
  onRepeat?: () => void;
  repeatable?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const delayRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);

  const clearRepeat = () => {
    if (delayRef.current) window.clearTimeout(delayRef.current);
    if (intervalRef.current) window.clearInterval(intervalRef.current);
    delayRef.current = null;
    intervalRef.current = null;
  };

  useEffect(() => clearRepeat, []);

  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      onClick={() => {
        if (!repeatable) onClick();
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        if (!repeatable) return;
        onClick();
        clearRepeat();
        delayRef.current = window.setTimeout(() => {
          intervalRef.current = window.setInterval(onRepeat || onClick, 130);
        }, 360);
      }}
      onPointerUp={clearRepeat}
      onPointerCancel={clearRepeat}
      onPointerLeave={clearRepeat}
      onMouseDown={(event) => event.preventDefault()}
      className={twMerge(
        'flex cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#232325] text-[#ededed] outline-none transition-colors duration-150 hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
        className
      )}
    >
      {children}
    </button>
  );
}

export default function TVVirtualRemote() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        !target.closest('[data-tv-remote]')
      ) {
        lastFocusedRef.current = target;
        const id = target.dataset.tvFocusId;
        const path = window.location.pathname;
        if (id && cataloguePath.test(path) && !target.closest('header')) {
          rememberBounded(pageMemory, path, id);
          const shelf = target.closest<HTMLElement>(shelfSelector);
          if (shelf && target.dataset.tvCardId) rememberBounded(shelfMemory, path + ':' + shelf.dataset.tvShelf, id);
        }
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F1') {
        event.preventDefault();
        setOpen((value) => !value);
        return;
      }

      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;

      // 观看记录菜单自行处理方向、确认和返回，避免焦点跳到菜单外。
      if (document.querySelector('[data-tv-record-menu]')) return;

      if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
      ) {
        // 菜单隐藏时，方向键由播放页处理唤出菜单、快进或换台。
        const playerRoot = document.querySelector<HTMLElement>(
          '[data-tv-player-root]'
        );
        if (playerRoot?.dataset.tvControlsOpen === 'false') return;

        // 播放页选集弹窗有自己的方向键导航和焦点陷阱；
        // 这里如果也执行全局空间焦点移动，会导致一次按键移动两格。
        if (document.querySelector('[data-tv-episode-panel]')) {
          return;
        }

        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          active.closest('[data-tv-danmaku-settings]')
        ) {
          return;
        }

        if (
          active instanceof HTMLInputElement &&
          active.type === 'range' &&
          active.closest('[data-tv-danmaku-settings]')
        ) {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            return;
          }
        }

        if (
          active instanceof HTMLInputElement &&
          active.type === 'range' &&
          active.closest('[data-tv-no-focus="true"]')
        ) {
          return;
        }

        event.preventDefault();
        const direction = event.key.replace('Arrow', '').toLowerCase() as
          | 'up'
          | 'down'
          | 'left'
          | 'right';
        moveSpatialFocus(direction, lastFocusedRef.current);
        return;
      }

      if (event.key === 'Enter') {
        if (event.repeat) { event.preventDefault(); return; }
        if (document.querySelector('[data-tv-episode-panel]')) return;
        const playerRoot = document.querySelector<HTMLElement>(
          '[data-tv-player-root]'
        );
        if (playerRoot?.dataset.tvControlsOpen === 'false') {
          return;
        }

        const active = document.activeElement;
        const modal = document.querySelector('[aria-modal="true"]');
        if (modal && active instanceof HTMLElement && !modal.contains(active)) {
          event.preventDefault();
          const first = getScopedFocusableElements()?.[0];
          if (first) focusElement(first);
          return;
        }
        if (
          active instanceof HTMLElement &&
          !active.closest('input, textarea, select') &&
          !active.closest('[data-tv-remote]')
        ) {
          event.preventDefault();
          activateFocused();
        }
        return;
      }

      if (isTVBackKey(event)) {
        const path = window.location.pathname;
        const playerPage = path === '/tv/play' || path === '/tv/live/play';
        // 播放页需要优先用返回键关闭选集/频道面板，不能被全局遥控器直接 history.back。
        if (!playerPage) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!event.repeat) navigateTVBack(router);
        }
        return;
      }

      if (event.key === 'Home') {
        event.preventDefault();
        router.push('/tv');
      }
    };

    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [router]);

  useEffect(() => {
    const rail = document.querySelector<HTMLElement>('[data-tv-side-nav="true"]');
    if (!rail) return;
    const remembered = cataloguePath.test(pathname) ? pageMemory.get(pathname) : undefined;
    let cancelled = false;
    let observer: MutationObserver | undefined;
    const stop = () => { cancelled = true; observer?.disconnect(); };
    const restore = () => {
      if (cancelled || document.querySelector('[aria-modal="true"]')) return;
      const target = findByFocusId(getContentFocusableElements(), remembered);
      if (target) { focusElement(target, Boolean(target.closest(shelfSelector))); stop(); return; }
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || active === document.body || !active.isConnected) {
        const nav = getTopNavigationElements();
        const current = nav.find(el => el.getAttribute('aria-current') === 'page') || nav[0];
        if (current) focusElement(current);
      }
    };
    const frame = window.requestAnimationFrame(restore);
    if (remembered) {
      observer = new MutationObserver(restore);
      const root = document.querySelector('[data-tv-content="true"]');
      if (root) observer.observe(root, { childList: true, subtree: true });
    }
    // Never steal focus after the user has started navigating the new screen.
    window.addEventListener('keydown', stop, true);
    window.addEventListener('pointerdown', stop, true);
    const timeout = window.setTimeout(stop, 4000);
    return () => {
      stop();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
      window.removeEventListener('keydown', stop, true);
      window.removeEventListener('pointerdown', stop, true);
    };
  }, [pathname]);

  if (!open) return null;

  return (
    <aside
      data-tv-remote
      className='fixed bottom-6 right-6 z-[80] w-[280px] rounded-2xl border border-white/10 bg-[#19191b] p-4 text-[#ededed]'
    >
      <div className='mb-4 flex items-center justify-between'>
        <div>
          <div className='text-xl font-medium'>虚拟遥控器</div>
          <div className='mt-1 text-sm text-[#a1a1a6]'>F1 打开 / 关闭</div>
        </div>
        <RemoteButton
          label='关闭遥控器'
          onClick={() => setOpen(false)}
          className='h-11 w-11'
        >
          <Power className='h-5 w-5' />
        </RemoteButton>
      </div>

      <div className='grid grid-cols-3 gap-3'>
        <RemoteButton
          label='返回'
          onClick={() => fireTVRemoteKey('back')}
          className='h-14'
        >
          <RotateCcw className='h-6 w-6' />
        </RemoteButton>
        <RemoteButton
          label='主页'
          onClick={() => fireTVRemoteKey('home')}
          className='h-14'
        >
          <Home className='h-6 w-6' />
        </RemoteButton>
        <RemoteButton
          label='菜单'
          onClick={() => fireTVRemoteKey('menu')}
          className='h-14'
        >
          <Menu className='h-6 w-6' />
        </RemoteButton>

        <div />
        <RemoteButton
          label='上'
          onClick={() => fireTVRemoteKey('up')}
          onRepeat={() => fireTVRemoteKey('up', true)}
          repeatable
          className='h-16'
        >
          <ChevronUp className='h-9 w-9' />
        </RemoteButton>
        <div />

        <RemoteButton
          label='左'
          onClick={() => fireTVRemoteKey('left')}
          onRepeat={() => fireTVRemoteKey('left', true)}
          repeatable
          className='h-16'
        >
          <ChevronLeft className='h-9 w-9' />
        </RemoteButton>
        <RemoteButton
          label='确认'
          onClick={() => fireTVRemoteKey('ok')}
          className='h-16 bg-[#ededed] text-[#171717] hover:bg-white'
        >
          <CornerDownLeft className='h-8 w-8' />
        </RemoteButton>
        <RemoteButton
          label='右'
          onClick={() => fireTVRemoteKey('right')}
          onRepeat={() => fireTVRemoteKey('right', true)}
          repeatable
          className='h-16'
        >
          <ChevronRight className='h-9 w-9' />
        </RemoteButton>

        <div />
        <RemoteButton
          label='下'
          onClick={() => fireTVRemoteKey('down')}
          onRepeat={() => fireTVRemoteKey('down', true)}
          repeatable
          className='h-16'
        >
          <ChevronDown className='h-9 w-9' />
        </RemoteButton>
        <div />
      </div>

      <div className='mt-4 border-t border-white/[0.08] pt-3 text-center text-sm text-[#a1a1a6]'>
        方向键选片，确认打开，返回退出
      </div>
    </aside>
  );
}
