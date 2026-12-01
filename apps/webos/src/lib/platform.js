const FOCUSABLE_SELECTOR = 'button, input, select, [role="button"], [role="slider"], [tabindex]:not([tabindex="-1"])';
const HIDDEN_CONTROLS_SELECTOR = '.controls-hidden .player-topbar, .controls-hidden .player-controls, .controls-hidden .player-center, .controls-hidden .live-stage-controls';
const OVERLAY_SCOPE_SELECTOR = '.modal-scrim, .player-page, .live-stage.is-fullscreen, .live-fullscreen-channel-panel';
const TOPBAR_SAFE_TOP = 112;
const VIEWPORT_SAFE_BOTTOM = 36;

const PAGE_ENTRY_SELECTORS = {
  home: ['.hero-actions .primary-action', '.poster-card'],
  search: ['.search-form input', '.suggestion', '.poster-card'],
  movies: ['.browse-page .poster-card', '.poster-row .poster-card', '.browse-grid .poster-card'],
  series: ['.browse-page .poster-card', '.poster-row .poster-card', '.browse-grid .poster-card'],
  anime: ['.browse-page .poster-card', '.poster-row .poster-card', '.browse-grid .poster-card'],
  variety: ['.browse-page .poster-card', '.poster-row .poster-card', '.browse-grid .poster-card'],
  live: ['.channel-card.is-selected', '.channel-card', '.live-source-trigger', '.live-stage-controls button'],
  my: ['.my-link', '.settings-card input'],
  detail: ['.detail-copy .primary-action', '.episode-button'],
  player: ['.player-control', '.player-progress-bar', '.player-source-trigger', '.player-back'],
};

export function isWebOS() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Web0S|WebOS/i.test(ua)
    || (typeof window !== 'undefined' && Boolean(window.webOSSystem || window.PalmSystem));
}

export function getWebOSInfo() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const version = ua.match(/Web0S[^;]*.*?Chrome\/([\d.]+)/i)?.[1] || 'unknown';
  return { isWebOS: isWebOS(), engine: version };
}

function isHtmlElement(value) {
  if (!value || typeof value !== 'object') return false;
  if (typeof HTMLElement !== 'undefined') return value instanceof HTMLElement;
  return value.nodeType === 1;
}

function isEditable(element) {
  if (!isHtmlElement(element)) return false;
  if (element.isContentEditable) return true;
  const tag = String(element.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = String(element.type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'image'].includes(type);
  }
  return false;
}

function isHiddenByControls(element) {
  if (!isHtmlElement(element)) return false;
  if (typeof element.closest === 'function' && element.closest(HIDDEN_CONTROLS_SELECTOR)) return true;
  if (typeof element.matches === 'function' && element.matches(HIDDEN_CONTROLS_SELECTOR)) return true;
  return false;
}

function isVisibleElement(element) {
  if (!isHtmlElement(element)) return false;
  if (element.hasAttribute?.('hidden')) return false;
  if (element.matches?.('[aria-hidden="true"]')) return false;
  if (element.closest?.('[aria-hidden="true"], [hidden]')) return false;
  const style = typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
    ? window.getComputedStyle(element)
    : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) {
    return false;
  }
  const rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
  return Boolean(rect && rect.width > 0 && rect.height > 0);
}

function isFocusable(element) {
  if (!isHtmlElement(element)) return false;
  if (typeof element.matches === 'function' && !element.matches(FOCUSABLE_SELECTOR)) return false;
  if (element.disabled === true) return false;
  if (element.matches?.('[disabled], [aria-hidden="true"], [tabindex="-1"]')) return false;
  if (isHiddenByControls(element)) return false;
  return isVisibleElement(element);
}

function isElementInScope(element, scope) {
  if (!isHtmlElement(element) || !scope) return false;
  if (typeof document !== 'undefined' && scope === document) {
    if (typeof element.isConnected === 'boolean') return element.isConnected;
    return typeof document.contains === 'function' ? document.contains(element) : true;
  }
  if (element === scope) return true;
  return typeof scope.contains === 'function' ? scope.contains(element) : false;
}

function getArrowDirection(event) {
  const key = event?.key;
  if (key === 'ArrowLeft' || key === 'Left') return 'left';
  if (key === 'ArrowRight' || key === 'Right') return 'right';
  if (key === 'ArrowUp' || key === 'Up') return 'up';
  if (key === 'ArrowDown' || key === 'Down') return 'down';
  const keyCode = Number(event?.keyCode || event?.which || 0);
  if (keyCode === 37) return 'left';
  if (keyCode === 39) return 'right';
  if (keyCode === 38) return 'up';
  if (keyCode === 40) return 'down';
  return null;
}

function findFirstFocusableBySelector(scope, selectorInput) {
  if (!scope || !selectorInput) return null;
  const selectors = Array.isArray(selectorInput)
    ? selectorInput
    : String(selectorInput).split(',').map((item) => item.trim()).filter(Boolean);

  for (const selector of selectors) {
    try {
      const matches = scope.querySelectorAll?.(selector);
      if (!matches) continue;
      for (const candidate of matches) {
        if (isFocusable(candidate)) return candidate;
      }
    } catch {
      // Ignore invalid selectors gracefully.
    }
  }
  return null;
}

export function focusWithoutScroll(element) {
  if (!isHtmlElement(element) || typeof element.focus !== 'function') return;
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

export function getActiveFocusScope() {
  if (typeof document === 'undefined') return null;

  const modals = [...document.querySelectorAll('.modal-scrim')].filter(isVisibleElement);
  if (modals.length > 0) return modals[modals.length - 1];

  const channelPanels = [...document.querySelectorAll('.live-fullscreen-channel-panel')].filter(isVisibleElement);
  if (channelPanels.length > 0) return channelPanels[channelPanels.length - 1];

  const activeScopes = [...document.querySelectorAll('[data-tv-focus-scope="active"]')].filter(isVisibleElement);
  if (activeScopes.length > 0) return activeScopes[activeScopes.length - 1];

  return document;
}

export function focusableElements(scope = getActiveFocusScope()) {
  if (!scope || typeof scope.querySelectorAll !== 'function') return [];
  return [...scope.querySelectorAll(FOCUSABLE_SELECTOR)].filter(isFocusable);
}

export function scrollWindowToTop({ smooth = true } = {}) {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
  if (smooth) {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    } catch {
      // Fallback for older webOS engines that reject ScrollToOptions.
    }
  }
  window.scrollTo(0, 0);
}

function scrollHorizontalRowIfNeeded(element) {
  const row = element.closest?.('[data-tv-focus-row="horizontal"]');
  if (!row || row.scrollWidth <= row.clientWidth) return;
  const rowRect = row.getBoundingClientRect();
  const elRect = element.getBoundingClientRect();
  const pad = 48;
  if (elRect.left < rowRect.left + pad) {
    row.scrollLeft += elRect.left - (rowRect.left + pad);
  } else if (elRect.right > rowRect.right - pad) {
    row.scrollLeft += elRect.right - (rowRect.right - pad);
  }
}

export function scrollElementIntoTvView(element) {
  if (!isHtmlElement(element)) return;
  const hasWindow = typeof window !== 'undefined' && typeof element.getBoundingClientRect === 'function';
  const isHomePage = typeof document !== 'undefined' && Boolean(document.querySelector('.home-page'));

  if (element.closest?.('.hero')) {
    if (hasWindow && window.scrollY > 0) {
      scrollWindowToTop({ smooth: true });
    }
    return;
  }

  if (element.closest?.('.topbar')) {
    if (hasWindow && isHomePage && window.scrollY > 0) {
      scrollWindowToTop({ smooth: true });
    }
    return;
  }

  if (element.closest?.(OVERLAY_SCOPE_SELECTOR) || element.closest?.('.channel-list')) {
    if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    return;
  }

  if (hasWindow && isHomePage && window.scrollY > 0 && element.closest?.('.home-content > .shelf:first-child')) {
    const viewportHeight = window.innerHeight
      || (typeof document !== 'undefined' ? document.documentElement?.clientHeight || 0 : 0);
    const docBottom = element.getBoundingClientRect().bottom + window.scrollY;
    if (viewportHeight > 0 && docBottom <= viewportHeight) {
      scrollHorizontalRowIfNeeded(element);
      scrollWindowToTop({ smooth: true });
      return;
    }
  }

  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  if (!hasWindow) return;

  const rect = element.getBoundingClientRect();
  const viewportHeight = window.innerHeight
    || (typeof document !== 'undefined' ? document.documentElement?.clientHeight || 0 : 0);
  if (!viewportHeight) return;

  if (rect.top < TOPBAR_SAFE_TOP) {
    window.scrollBy?.(0, rect.top - TOPBAR_SAFE_TOP);
  } else if (rect.bottom > viewportHeight - VIEWPORT_SAFE_BOTTOM) {
    window.scrollBy?.(0, rect.bottom - (viewportHeight - VIEWPORT_SAFE_BOTTOM));
  }

  if (isHomePage && window.scrollY > 0 && window.scrollY < 160) {
    scrollWindowToTop({ smooth: true });
  }
}

export function focusPageEntry(page) {
  const scope = getActiveFocusScope();
  if (!scope) return false;
  let resolvedPage = page;
  if (!resolvedPage && isHtmlElement(scope) && scope.matches?.('.player-page, [data-tv-player-root="true"]')) {
    resolvedPage = 'player';
  }
  const pageSelectors = resolvedPage ? PAGE_ENTRY_SELECTORS[resolvedPage] : null;
  const scopePreferred = isHtmlElement(scope)
    ? (scope.matches?.('.modal-scrim')
      ? ['.source-option.is-selected', '.episode-button.is-selected', '.source-option', '.episode-button', '.modal-close']
      : scope.matches?.('.live-fullscreen-channel-panel')
        ? ['.fullscreen-channel.is-selected', '.fullscreen-channel']
        : null)
    : null;
  const candidate = (pageSelectors ? findFirstFocusableBySelector(scope, pageSelectors) : null)
    || (scopePreferred ? findFirstFocusableBySelector(scope, scopePreferred) : null)
    || focusableElements(scope)[0]
    || null;
  if (!candidate) return false;
  focusWithoutScroll(candidate);
  return true;
}

export function ensurePageFocus(page, preferredSelector = '') {
  const scope = getActiveFocusScope();
  if (!scope) return false;

  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (isHtmlElement(active)
    && active !== document.body
    && active !== document.documentElement
    && isElementInScope(active, scope)
    && isFocusable(active)) {
    return true;
  }

  if (preferredSelector) {
    const preferred = findFirstFocusableBySelector(scope, preferredSelector);
    if (preferred) {
      focusWithoutScroll(preferred);
      scrollElementIntoTvView(preferred);
      return true;
    }
  }

  return focusPageEntry(page);
}

export function setupBackButton(onBack) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const handledEvents = new WeakSet();

  const goBack = (event) => {
    if (!event || event.defaultPrevented) return;
    if (handledEvents.has(event)) return;
    handledEvents.add(event);

    const isKeyboardEvent = event.type === 'keydown' || event.type === 'keyup';
    const keyCode = Number(event.keyCode || event.which || 0);
    const key = String(event.key || '').toLowerCase();
    const code = String(event.code || '').toLowerCase();
    const isRemoteBackKey = [461, 10009, 27].includes(keyCode)
      || ['goback', 'browserback', 'back', 'escape'].includes(key)
      || ['goback', 'browserback', 'back', 'escape'].includes(code);
    const isKeyboardBackspace = key === 'backspace' || code === 'backspace' || keyCode === 8;

    const activeElement = document.activeElement;
    const editableElement = isEditable(activeElement)
      ? activeElement
      : (isEditable(event.target) ? event.target : null);

    if (editableElement) {
      if (isRemoteBackKey || !isKeyboardEvent) {
        event.preventDefault?.();
        event.stopPropagation?.();
        editableElement.blur?.();
      }
      return;
    }

    const isBack = !isKeyboardEvent || isRemoteBackKey || isKeyboardBackspace;
    if (!isBack) return;

    const handled = onBack?.();
    if (handled !== false) {
      event.preventDefault?.();
      event.stopPropagation?.();
      return;
    }

    const activeScope = getActiveFocusScope();
    const modalClose = isHtmlElement(activeScope) && activeScope.matches?.('.modal-scrim')
      ? findFirstFocusableBySelector(activeScope, '.modal-close')
      : findFirstFocusableBySelector(document, '.modal-scrim .modal-close');
    if (modalClose) {
      event.preventDefault?.();
      event.stopPropagation?.();
      modalClose.click?.();
      return;
    }

    if (typeof window.webOSSystem?.platformBack === 'function') {
      window.webOSSystem.platformBack();
    }
  };

  // LG webOS firmware has emitted all of these forms over time. Newer
  // versions may dispatch a custom backbutton event instead of keydown.
  const handler = (event) => goBack(event);
  window.addEventListener('keydown', handler, true);
  window.addEventListener('backbutton', handler, true);
  document.addEventListener('backbutton', handler, true);
  return () => {
    window.removeEventListener('keydown', handler, true);
    window.removeEventListener('backbutton', handler, true);
    document.removeEventListener('backbutton', handler, true);
  };
}

function findBestCandidate(current, candidates, direction) {
  const currentRect = current.getBoundingClientRect();
  const currentCenter = {
    x: currentRect.left + currentRect.width / 2,
    y: currentRect.top + currentRect.height / 2,
  };
  let best = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const rect = candidate.getBoundingClientRect();
    const center = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    const dx = center.x - currentCenter.x;
    const dy = center.y - currentCenter.y;
    const inDirection = direction === 'left'
      ? dx < -4
      : direction === 'right'
        ? dx > 4
        : direction === 'up'
          ? dy < -4
          : dy > 4;
    if (!inDirection) continue;

    const horizontal = direction === 'left' || direction === 'right';
    const primary = horizontal ? Math.abs(dx) : Math.abs(dy);
    const crossCenter = horizontal ? Math.abs(dy) : Math.abs(dx);
    const overlap = horizontal
      ? Math.max(0, Math.min(currentRect.bottom, rect.bottom) - Math.max(currentRect.top, rect.top))
      : Math.max(0, Math.min(currentRect.right, rect.right) - Math.max(currentRect.left, rect.left));
    const crossGap = overlap > 0
      ? 0
      : horizontal
        ? Math.min(Math.abs(rect.top - currentRect.bottom), Math.abs(currentRect.top - rect.bottom))
        : Math.min(Math.abs(rect.left - currentRect.right), Math.abs(currentRect.left - rect.right));
    const overlapBonus = overlap > 0 ? 0.35 : 1;
    const score = (primary * 2 + crossGap * 2.5 + crossCenter * 0.15) * overlapBonus;
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}

export function setupSpatialNavigation() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  const handler = (event) => {
    if (!event || event.defaultPrevented) return;
    const target = event.target;
    const direction = getArrowDirection(event);

    if (direction) {
      const active = document.activeElement;
      if ((isEditable(target) || isEditable(active)) && (direction === 'left' || direction === 'right')) {
        return;
      }

      const scope = getActiveFocusScope();
      const hasValidFocus = isHtmlElement(active)
        && active !== document.body
        && active !== document.documentElement
        && isElementInScope(active, scope)
        && isFocusable(active);

      if (!hasValidFocus) {
        ensurePageFocus('');
        event.preventDefault?.();
        return;
      }

      const horizontalRow = (direction === 'left' || direction === 'right')
        ? active.closest?.('[data-tv-focus-row="horizontal"]')
        : null;

      if (horizontalRow && isElementInScope(horizontalRow, scope)) {
        const rowCandidates = focusableElements(horizontalRow).filter((element) => element !== active);
        const bestInRow = findBestCandidate(active, rowCandidates, direction);
        if (bestInRow) {
          focusWithoutScroll(bestInRow);
          scrollElementIntoTvView(bestInRow);
        }
        event.preventDefault?.();
        return;
      }

      const activeInTopbar = Boolean(active.closest?.('.topbar'));
      const isHomePage = Boolean(document.querySelector('.home-page'));

      if (activeInTopbar && direction === 'down' && isHomePage) {
        const heroEntry = findFirstFocusableBySelector(scope, '.hero-actions .primary-action');
        if (heroEntry) {
          focusWithoutScroll(heroEntry);
          scrollElementIntoTvView(heroEntry);
          event.preventDefault?.();
          return;
        }
      }

      const candidates = focusableElements(scope).filter((element) => element !== active);
      const isHorizontal = direction === 'left' || direction === 'right';
      const preferContentOverFixedTopbar = !activeInTopbar && (
        isHorizontal
        || (
          direction === 'up'
          && (window.scrollY > 0 || Boolean(active.closest?.('.home-content > .shelf:first-child')))
        )
      );

      let best = null;
      if (preferContentOverFixedTopbar) {
        const nonTopbarCandidates = candidates.filter((element) => !element.closest?.('.topbar'));
        best = findBestCandidate(active, nonTopbarCandidates, direction);
      }
      if (!best && (!isHorizontal || activeInTopbar)) {
        best = findBestCandidate(active, candidates, direction);
      }
      if (best) {
        focusWithoutScroll(best);
        scrollElementIntoTvView(best);
      }
      event.preventDefault?.();
      return;
    }

    const key = String(event.key || '');
    const keyCode = Number(event.keyCode || event.which || 0);
    if (key === 'Enter' || key === 'Accept' || keyCode === 13) {
      const confirmTarget = isHtmlElement(target) ? target : document.activeElement;
      if (!isHtmlElement(confirmTarget) || isEditable(confirmTarget)) return;
      if (isHiddenByControls(confirmTarget)) {
        event.preventDefault?.();
        return;
      }
      const scope = getActiveFocusScope();
      if (!isElementInScope(confirmTarget, scope)) {
        event.preventDefault?.();
        return;
      }
      if (confirmTarget.matches?.('button, [role="button"], [role="slider"]') && isFocusable(confirmTarget)) {
        event.preventDefault?.();
        confirmTarget.click?.();
      }
    }
  };

  window.addEventListener('keydown', handler, false);
  return () => window.removeEventListener('keydown', handler, false);
}

export function setupRemoteKeys(handlers = {}) {
  if (typeof window === 'undefined') return () => {};

  const handler = (event) => {
    if (!event || event.defaultPrevented) return;
    const keyCode = Number(event.keyCode || event.which || 0);
    const key = String(event.key || '').toLowerCase();
    const code = String(event.code || '').toLowerCase();
    let handled = false;

    if (keyCode === 415 || key === 'mediaplay' || code === 'mediaplay') {
      handled = handlers.onPlay?.(event) === true;
    } else if (keyCode === 19 || key === 'mediapause' || code === 'mediapause') {
      handled = handlers.onPause?.(event) === true;
    } else if (keyCode === 179 || key === 'mediaplaypause' || code === 'mediaplaypause') {
      handled = handlers.onPlayPause?.(event) === true;
    } else if (keyCode === 413 || key === 'mediastop' || code === 'mediastop') {
      handled = handlers.onStop?.(event) === true;
    } else if (keyCode === 412 || key === 'mediarewind' || code === 'mediarewind') {
      handled = handlers.onRewind?.(event) === true;
    } else if (keyCode === 417 || key === 'mediafastforward' || code === 'mediafastforward') {
      handled = handlers.onFastForward?.(event) === true;
    } else if (keyCode === 427 || keyCode === 33 || key === 'channelup' || key === 'pageup' || code === 'channelup' || code === 'pageup') {
      handled = handlers.onChannelUp?.(event) === true;
    } else if (keyCode === 428 || keyCode === 34 || key === 'channeldown' || key === 'pagedown' || code === 'channeldown' || code === 'pagedown') {
      handled = handlers.onChannelDown?.(event) === true;
    } else {
      const direction = getArrowDirection(event);
      if (direction) {
        handled = handlers.onArrow?.(direction, event) === true;
      } else if (key === 'enter' || key === 'accept' || keyCode === 13) {
        const target = isHtmlElement(event.target)
          ? event.target
          : (typeof document !== 'undefined' ? document.activeElement : null);
        if (!isEditable(target)) {
          handled = handlers.onConfirm?.(event) === true;
        }
      }
    }

    if (handled) {
      event.preventDefault?.();
      event.stopPropagation?.();
    }
  };

  window.addEventListener('keydown', handler, true);
  return () => window.removeEventListener('keydown', handler, true);
}
