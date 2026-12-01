import { useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

import { ensurePageFocus, getServerUrl, loadTvBrowseSections } from '../lib';
import { Icon, Shelf, browseKindMeta, buildItemFocusSelector } from '../components/Common';

export function BrowsePage({ page, kind, onOpen, restoreItemId }) {
  const kindMeta = browseKindMeta[kind];
  const remote = Boolean(getServerUrl());
  const [sections, setSections] = useState([]);
  const [status, setStatus] = useState({ loading: remote, error: '' });
  const wasLoadingRef = useRef(remote);
  const restoreSelector = buildItemFocusSelector(restoreItemId);

  useEffect(() => {
    if (!remote) {
      setSections([]);
      setStatus({ loading: false, error: '' });
      return undefined;
    }
    let cancelled = false;
    setStatus({ loading: true, error: '' });
    loadTvBrowseSections(kind)
      .then((items) => { if (!cancelled) setSections(items); })
      .catch((error) => { if (!cancelled) setStatus({ loading: false, error: error instanceof Error ? error.message : '获取内容失败' }); })
      .finally(() => { if (!cancelled) setStatus((value) => ({ ...value, loading: false })); });
    return () => { cancelled = true; };
  }, [remote, kind]);

  useEffect(() => {
    const finishedLoading = wasLoadingRef.current && !status.loading;
    wasLoadingRef.current = status.loading;
    if (status.loading) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (finishedLoading && active instanceof HTMLElement && active.closest('.topbar')) {
        active.blur();
      }
      ensurePageFocus(page, restoreSelector);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [status.loading, sections, page, restoreSelector]);

  return (
    <div className="browse-page page-shell">
      <div className="page-heading">
        <div>
          <span className="eyebrow">MoonTVPlus 推荐</span>
          <h1>{kindMeta.label}</h1>
        </div>
      </div>
      {status.error && <div className="inline-error"><Icon name="Info" size={19} />{status.error}</div>}
      {status.loading && remote && (
        <div className="browse-loading">
          <LoaderCircle className="spin" size={30} />
          <span>正在读取 MoonTVPlus 内容…</span>
        </div>
      )}
      {!status.loading && !status.error && sections.map((section) => (
        <Shelf key={section.title} title={section.title} items={section.items} selectedId={null} onSelect={onOpen} />
      ))}
      {!status.loading && !status.error && !sections.length && (
        <div className="empty-state">
          <Icon name="LayoutGrid" size={40} />
          <p>{remote ? `暂无${kindMeta.label}内容` : '请先在“我的”中配置 MoonTVPlus 服务器'}</p>
        </div>
      )}
    </div>
  );
}
