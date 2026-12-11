/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps */
'use client';

import { ArrowLeft, ChevronUp, Loader2 } from 'lucide-react';
import Link from 'next/link';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  CategoryNode,
  getChildCategories,
  getParentCategories,
  isHierarchicalCategories,
  pickDefaultSelection,
} from '@/lib/category-tree';
import type { DuanjuSource } from '@/lib/duanju';
import { SearchResult } from '@/lib/types';

import CapsuleSwitch from '@/components/CapsuleSwitch';
import PageLayout from '@/components/PageLayout';
import VideoCard from '@/components/VideoCard';

// 观影前保存的浏览快照，返回后恢复到上一步操作位置
const DUANJU_STATE_KEY = 'duanju_state';

interface DuanjuSnapshot {
  sources: DuanjuSource[];
  sourceOffset?: number;
  sourcePending?: boolean;
  sourceError?: string;
  nextSourceOffset?: number | null;
  selectedSource: string;
  categories: CategoryNode[];
  categoriesLoaded?: boolean;
  selectedParentCategory: string;
  selectedCategory: string;
  videos: SearchResult[];
  currentPage: number;
  hasMore: boolean;
  videoError?: string;
  scrollTop: number;
}

// 实际滚动容器是 document.body，这里同时兼容 documentElement
const getPageScrollTop = () =>
  document.body.scrollTop || document.documentElement.scrollTop || 0;

const scrollPageTo = (top: number) => {
  document.body.scrollTop = top;
  document.documentElement.scrollTop = top;
};

// 恢复动作需要在绘制前完成，避免闪现顶部；SSR 下退化为 useEffect
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

// 读取并消费快照：只在观影返回后恢复一次
const consumeSnapshot = (): DuanjuSnapshot | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(DUANJU_STATE_KEY);
    sessionStorage.removeItem(DUANJU_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DuanjuSnapshot;
    if (
      !parsed?.selectedSource ||
      !Array.isArray(parsed.sources) ||
      !Array.isArray(parsed.categories) ||
      !Array.isArray(parsed.videos) ||
      parsed.videos.length === 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

function DuanjuPageClient() {
  const [sourceOffset, setSourceOffset] = useState(0);
  const [nextSourceOffset, setNextSourceOffset] = useState<number | null>(null);
  const [sourceRetry, setSourceRetry] = useState(0);
  const [sourceError, setSourceError] = useState('');
  const skipSourceFetchRef = useRef(false);
  const [sources, setSources] = useState<DuanjuSource[]>([]);
  const [selectedSource, setSelectedSource] = useState('');
  // null 表示尚未成功取得分类，空数组表示来源已确认没有分类。
  const [loadedCategories, setCategories] = useState<CategoryNode[] | null>(null);
  const categories = loadedCategories ?? [];
  const [selectedParentCategory, setSelectedParentCategory] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [videoError, setVideoError] = useState('');
  const [videoRetry, setVideoRetry] = useState(0);
  const [videos, setVideos] = useState<SearchResult[]>([]);
  const [isLoadingSources, setIsLoadingSources] = useState(true);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [showBackToTop, setShowBackToTop] = useState(false);
  // 快照读取完成前不发请求，避免覆盖恢复的数据
  const [restoreChecked, setRestoreChecked] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const sourceScrollContainerRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<DuanjuSnapshot | null>(null);
  const pendingScrollTopRef = useRef<number | null>(null);
  const skipVideoFetchRef = useRef(false);
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const scrollLeftRef = useRef(0);

  // 读取观影前保存的快照，恢复到上一步操作位置
  useIsomorphicLayoutEffect(() => {
    const snapshot = consumeSnapshot();
    if (snapshot) {
      skipVideoFetchRef.current = true;
      pendingScrollTopRef.current = snapshot.scrollTop;
      setSources(snapshot.sources);
      if (snapshot.nextSourceOffset !== undefined) {
        const pending = snapshot.sourcePending ?? (snapshot.sourceOffset === snapshot.nextSourceOffset && !snapshot.sourceError);
        skipSourceFetchRef.current = !pending;
        setSourceOffset(snapshot.sourceOffset ?? 0);
        setSourceError(snapshot.sourceError ?? '');
        setNextSourceOffset(snapshot.nextSourceOffset);
        setIsLoadingSources(pending);
      }
      setSelectedSource(snapshot.selectedSource);
      // 旧快照中只有非空分类能确定当时已加载完成。
      const loaded = snapshot.categoriesLoaded ?? snapshot.categories.length > 0;
      setCategories(loaded ? snapshot.categories : null);
      // 旧快照没有一级分类时，从已选分类反推
      setSelectedParentCategory(
        snapshot.selectedParentCategory ||
          snapshot.categories.find((item) => item.id === snapshot.selectedCategory)
            ?.pid ||
          ''
      );
      setSelectedCategory(snapshot.selectedCategory);
      setVideos(snapshot.videos);
      setCurrentPage(snapshot.currentPage);
      setHasMore(snapshot.hasMore);
      setVideoError(snapshot.videoError || '');
    }
    setRestoreChecked(true);
  }, []);

  // 列表渲染完成后再恢复滚动位置
  useIsomorphicLayoutEffect(() => {
    const target = pendingScrollTopRef.current;
    if (target == null || videos.length === 0) return;

    pendingScrollTopRef.current = null;
    scrollPageTo(target);
    const rafId = requestAnimationFrame(() => scrollPageTo(target));
    return () => cancelAnimationFrame(rafId);
  }, [videos]);

  // 镜像最新状态，供跳转播放页前保存快照
  useEffect(() => {
    snapshotRef.current = {
      sources,
      sourcePending: isLoadingSources,
      sourceOffset,
      sourceError,
      nextSourceOffset,
      selectedSource,
      categories: loadedCategories ?? [],
      categoriesLoaded: loadedCategories !== null,
      selectedParentCategory,
      selectedCategory,
      videos,
      // 当前页还在请求中，回退一页以便返回后重新拉取，避免缺页
      currentPage: isLoadingVideos && currentPage > 1 ? currentPage - 1 : currentPage,
      hasMore,
      videoError,
      scrollTop: 0,
    };
  }, [
    isLoadingSources,
    sourceOffset,
    sourceError,
    nextSourceOffset,
    sources,
    selectedSource,
    loadedCategories,
    selectedParentCategory,
    selectedCategory,
    videos,
    currentPage,
    hasMore,
    videoError,
    isLoadingVideos,
  ]);

  // 跳转播放页前保存当前浏览位置
  const saveSnapshot = useCallback(() => {
    const snapshot = snapshotRef.current;
    if (!snapshot || snapshot.videos.length === 0) return;
    try {
      sessionStorage.setItem(
        DUANJU_STATE_KEY,
        JSON.stringify({ ...snapshot, scrollTop: getPageScrollTop() })
      );
    } catch {
      // 忽略 sessionStorage 写入失败（如超出配额）
    }
  }, []);

  // 加载包含短剧分类的采集源
  useEffect(() => {
    if (!restoreChecked) return;

    if (skipSourceFetchRef.current) {
      skipSourceFetchRef.current = false;
      return;
    }
    const controller = new AbortController();
    const fetchSources = async () => {
      setIsLoadingSources(true);
      setSourceError('');
      try {
        const response = await fetch(`/api/duanju/sources?offset=${sourceOffset}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok || data.code !== 200 || !Array.isArray(data.data)) {
          throw new Error(data.message || '加载短剧来源失败');
        }
        if (controller.signal.aborted) return;
        const list = data.data as DuanjuSource[];
        setNextSourceOffset(data.nextOffset ?? null);
        setSources(prev => Array.from(new Map(
          [...prev, ...list].map(source => [source.key, source])
        ).values()));
        if (list.length) {
          setSelectedSource(prev => {
            if (prev) return prev;
            return list[0].key;
          });
        }
        if (data.failed > 0) setSourceError('部分站点未能返回分类，可以重试或继续查找。');
      } catch (error) {
        if (!controller.signal.aborted) setSourceError(error instanceof Error ? error.message : '加载短剧来源失败');
      } finally {
        if (!controller.signal.aborted) setIsLoadingSources(false);
      }
    };
    void fetchSources();
    return () => controller.abort();
  }, [restoreChecked, sourceOffset, sourceRetry]);

  const loadSourceBatch = (offset: number) => {
    setIsLoadingSources(true);
    if (offset === sourceOffset) setSourceRetry(prev => prev + 1);
    else setSourceOffset(offset);
  };

  const resetVideoList = (category: string) => {
    setSelectedCategory(category);
    setCurrentPage(1);
    setVideos([]);
    setVideoError('');
    setHasMore(true);
    setIsLoadingVideos(Boolean(category));
  };

  const handleCategoryChange = (value: string) => {
    if (value !== selectedCategory) resetVideoList(value);
  };

  const handleSourceChange = (sourceKey: string) => {
    if (sourceKey === selectedSource) return;
    const source = sources.find((item) => item.key === sourceKey);
    setSelectedSource(sourceKey);
    setCategories(null);
    setSelectedParentCategory('');
    // 先用采集源标记的短剧分类直接拉列表，分类加载后再细化选择
    resetVideoList(source?.typeId || '');
  };

  // 当选择的源变化时，加载该源的短剧分类（含二级分类）
  useEffect(() => {
    if (!restoreChecked || !selectedSource || loadedCategories !== null) return;

    const controller = new AbortController();
    const fetchCategories = async () => {
      try {
        const response = await fetch(
          `/api/duanju/categories?source=${encodeURIComponent(selectedSource)}`, { signal: controller.signal }
        );
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || data.code !== 200) throw new Error(data.message || '读取短剧分类失败');
        if (Array.isArray(data.data)) {
          const list = data.data as CategoryNode[];
          setCategories(list);
          if (list.length === 0) {
            setSelectedParentCategory('');
            return;
          }

          const ids = new Set(list.map((item) => item.id));
          const parents = isHierarchicalCategories(list)
            ? getParentCategories(list)
            : [];
          const multiParent = parents.length > 1;
          // 默认选中采集源标记的短剧分类，没有时取列表默认项
          const source = sources.find((item) => item.key === selectedSource);
          const preferred = source?.typeId || '';

          if (preferred && ids.has(preferred)) {
            const preferredPid = list.find((item) => item.id === preferred)?.pid;
            if (multiParent) {
              const children = getChildCategories(list, preferred);
              setSelectedParentCategory(
                preferredPid && ids.has(preferredPid) ? preferredPid : preferred
              );
              // 与切换类型的行为保持一致：选中有子分类的类型时落到第一个子分类
              handleCategoryChange(
                children.length > 0 ? children[0].id : preferred
              );
            } else {
              setSelectedParentCategory('');
              handleCategoryChange(preferred);
            }
          } else {
            const { parent, category } = pickDefaultSelection(list);
            setSelectedParentCategory(multiParent ? parent : '');
            handleCategoryChange(category);
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error('Failed to load duanju categories:', error);
        // 分类加载失败时回退到采集源标记的短剧分类，保证列表可用
        const source = sources.find((item) => item.key === selectedSource);
        if (source?.typeId) {
          setSelectedParentCategory('');
          handleCategoryChange(source.typeId);
        }
      }
    };

    fetchCategories();
    return () => controller.abort();
  }, [restoreChecked, selectedSource, loadedCategories]);

  // 切换一级分类（类型）时，落到该类型下第一个子分类并重置到第一页
  const handleParentCategoryChange = (value: string) => {
    if (value === selectedParentCategory) return;
    setSelectedParentCategory(value);
    const children = getChildCategories(categories, value);
    handleCategoryChange(children.length > 0 ? children[0].id : value);
  };

  // 分类展示形态：多个一级分类时为「类型 → 分类」联动；
  // 只有一个一级分类时合并为单行（含一级自身，可直接浏览挂在一级下的内容）
  const isHierarchical = isHierarchicalCategories(categories);
  const parentCategories = isHierarchical
    ? getParentCategories(categories)
    : [];
  const isMultiParent = isHierarchical && parentCategories.length > 1;
  const subCategories =
    isMultiParent && selectedParentCategory
      ? getChildCategories(categories, selectedParentCategory)
      : [];
  const flatCategories = !isHierarchical
    ? categories
    : parentCategories.length === 1
      ? [
          parentCategories[0],
          ...getChildCategories(categories, parentCategories[0].id),
        ]
      : categories;

  // 当选择的分类或页码变化时，加载视频列表
  useEffect(() => {
    if (!restoreChecked || !selectedSource || !selectedCategory) return;

    // 恢复场景下列表已来自快照，跳过本次请求
    if (skipVideoFetchRef.current) {
      skipVideoFetchRef.current = false;
      return;
    }

    const controller = new AbortController();
    const fetchVideos = async () => {
      setVideoError('');
      setIsLoadingVideos(true);
      try {
        const response = await fetch(
          `/api/duanju/videos?source=${encodeURIComponent(selectedSource)}&categoryId=${encodeURIComponent(selectedCategory)}&page=${currentPage}`, { signal: controller.signal }
        );
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || data.code !== 200) throw new Error(data.message || '读取短剧列表失败');
        if (Array.isArray(data.data)) {
          if (currentPage === 1) {
            setVideos(data.data);
          } else {
            setVideos((prev) => [...prev, ...data.data]);
          }
          setHasMore(data.page < data.pageCount);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setVideoError(error instanceof Error ? error.message : '读取短剧列表失败');
        // The same page remains retryable; only a successful response can mark the end.
      } finally {
        if (!controller.signal.aborted) setIsLoadingVideos(false);
      }
    };

    fetchVideos();
    return () => controller.abort();
  }, [restoreChecked, selectedSource, selectedCategory, currentPage, videoRetry]);

  // Intersection Observer for infinite scroll
  // 哨兵节点仅在列表非空时渲染；快照恢复不发请求、isLoadingVideos 不翻转，
  // 需要依赖列表出现才能（重新）挂载观察器
  const hasVideos = videos.length > 0;
  useEffect(() => {
    if (!hasVideos || !loadMoreRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const target = entries[0];
        if (target.isIntersecting && hasMore && !videoError && !isLoadingVideos) {
          setCurrentPage((prev) => prev + 1);
        }
      },
      { rootMargin: '240px 0px', threshold: 0.1 }
    );

    observer.observe(loadMoreRef.current);

    return () => {
      observer.disconnect();
    };
  }, [hasVideos, hasMore, videoError, isLoadingVideos]);

  // 滚动超过一屏后显示置顶按钮
  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(getPageScrollTop() > 300);
    };

    handleScroll();
    document.body.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      document.body.removeEventListener('scroll', handleScroll);
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  // 返回顶部
  const scrollToTop = () => {
    try {
      document.body.scrollTo({ top: 0, behavior: 'smooth' });
      document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      scrollPageTo(0);
    }
  };

  return (
    <PageLayout activePath='/duanju'>
      <div className='px-4 sm:px-10 py-4 sm:py-8 md:pt-16 overflow-visible mb-10'>
        <div className='mb-6 flex items-start justify-between gap-4'>
          <div>
            <h1 className='text-2xl font-bold text-gray-800 dark:text-gray-200'>
              短剧
            </h1>
            <p className='text-sm text-gray-500 dark:text-gray-400 mt-1'>
              浏览 CMS 和 TVBox 站点提供的短剧分类
            </p>
          </div>
          <Link
            href='/duanju'
            className='inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-gray-100'
          >
            <ArrowLeft className='h-4 w-4' />
            返回短剧目录
          </Link>
        </div>

        <div className='max-w-4xl mx-auto mb-8'>
          <div className='relative'>
            <div className='text-xs text-gray-500 dark:text-gray-400 mb-2 px-4'>
              服务
            </div>
            {isLoadingSources && !sources.length ? (
              <div className='flex items-center justify-center h-12 bg-gray-50/80 rounded-lg border border-gray-200/50 dark:bg-gray-800 dark:border-gray-700'>
                <Loader2 className='h-5 w-5 animate-spin text-gray-400' />
                <span className='ml-2 text-sm text-gray-500 dark:text-gray-400'>
                  加载采集源中...
                </span>
              </div>
            ) : sources.length === 0 ? (
              <div className='flex items-center justify-center h-12 bg-gray-50/80 rounded-lg border border-gray-200/50 dark:bg-gray-800 dark:border-gray-700'>
                <span className='text-sm text-gray-500 dark:text-gray-400'>
                  {sourceError || (nextSourceOffset !== null ? '本批来源未发现短剧分类' : '当前可用来源未发现短剧分类')}
                </span>
              </div>
            ) : (
              <div className='relative'>
                <div
                  ref={sourceScrollContainerRef}
                  className='overflow-x-auto scrollbar-hide cursor-grab active:cursor-grabbing'
                  onMouseDown={(e) => {
                    if (!sourceScrollContainerRef.current) return;
                    isDraggingRef.current = true;
                    startXRef.current = e.pageX - sourceScrollContainerRef.current.offsetLeft;
                    scrollLeftRef.current = sourceScrollContainerRef.current.scrollLeft;
                    sourceScrollContainerRef.current.style.cursor = 'grabbing';
                    sourceScrollContainerRef.current.style.userSelect = 'none';
                  }}
                  onMouseLeave={() => {
                    if (!sourceScrollContainerRef.current) return;
                    isDraggingRef.current = false;
                    sourceScrollContainerRef.current.style.cursor = 'grab';
                    sourceScrollContainerRef.current.style.userSelect = 'auto';
                  }}
                  onMouseUp={() => {
                    if (!sourceScrollContainerRef.current) return;
                    isDraggingRef.current = false;
                    sourceScrollContainerRef.current.style.cursor = 'grab';
                    sourceScrollContainerRef.current.style.userSelect = 'auto';
                  }}
                  onMouseMove={(e) => {
                    if (!isDraggingRef.current || !sourceScrollContainerRef.current) return;
                    e.preventDefault();
                    const x = e.pageX - sourceScrollContainerRef.current.offsetLeft;
                    const walk = (x - startXRef.current) * 2;
                    sourceScrollContainerRef.current.scrollLeft = scrollLeftRef.current - walk;
                  }}
                >
                  <div className='flex gap-2 px-4 min-w-min'>
                    {sources.map((source) => (
                      <button
                        key={source.key}
                        onClick={() => handleSourceChange(source.key)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 ${
                          selectedSource === source.key
                            ? 'bg-blue-600 text-white'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                        }`}
                      >
                        {source.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div className="mt-2 flex items-center gap-3 px-4 text-sm">
              {sourceError && <button disabled={isLoadingSources} onClick={() => loadSourceBatch(sourceOffset)}>重新检查</button>}
              {nextSourceOffset !== null && (
                <button disabled={isLoadingSources} onClick={() => loadSourceBatch(nextSourceOffset)}
                  className="text-blue-600 disabled:text-gray-500">
                  {isLoadingSources ? '正在检查来源…' : '查找更多短剧来源'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 分类选择：源有二级分类时联动展示 */}
        {selectedSource && categories.length > 1 && (
          <div className='max-w-4xl mx-auto mb-8'>
            {isMultiParent ? (
              <>
                <div className='text-xs text-gray-500 dark:text-gray-400 mb-2 px-4'>
                  类型
                </div>
                <div className='flex px-4 mb-4'>
                  <CapsuleSwitch
                    options={parentCategories.map((category) => ({
                      label: category.name,
                      value: category.id,
                    }))}
                    active={selectedParentCategory}
                    onChange={handleParentCategoryChange}
                  />
                </div>
                {subCategories.length > 0 && (
                  <div>
                    <div className='text-xs text-gray-500 dark:text-gray-400 mb-2 px-4'>
                      分类
                    </div>
                    <div className='flex px-4'>
                      <CapsuleSwitch
                        options={subCategories.map((category) => ({
                          label: category.name,
                          value: category.id,
                        }))}
                        active={selectedCategory}
                        onChange={handleCategoryChange}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div>
                <div className='text-xs text-gray-500 dark:text-gray-400 mb-2 px-4'>
                  分类
                </div>
                <div className='flex px-4'>
                  <CapsuleSwitch
                    options={flatCategories.map((category) => ({
                      label: category.name,
                      value: category.id,
                    }))}
                    active={selectedCategory}
                    onChange={handleCategoryChange}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {selectedSource && !selectedCategory && (
          <div className='text-center text-gray-500 py-8 dark:text-gray-400'>
            当前采集源暂无短剧分类
          </div>
        )}

        {selectedSource && selectedCategory && (
          <div className='max-w-[95%] mx-auto mt-8'>
            <div className='mb-4'>
              <h2 className='text-xl font-bold text-gray-800 dark:text-gray-200'>
                短剧列表
              </h2>
            </div>

            {videoError && (
              <p role="status" className="py-3 text-center">
                {videoError} <button onClick={() => setVideoRetry(v => v + 1)}>重新加载</button>
              </p>
            )}
            {isLoadingVideos && currentPage === 1 ? (
              <div className='flex justify-center items-center h-40'>
                <div className='animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500'></div>
              </div>
            ) : videos.length === 0 ? (
              <div className='text-center text-gray-500 py-8 dark:text-gray-400'>
                {videoError ? '' : '暂无短剧'}
              </div>
            ) : (
              <>
                <div className='grid grid-cols-3 gap-x-2 gap-y-14 sm:gap-y-20 px-0 sm:px-2 sm:grid-cols-[repeat(auto-fill,_minmax(11rem,_1fr))] sm:gap-x-8'>
                  {videos.map((item) => (
                    <div key={`${item.source}-${item.id}`} className='w-full'>
                      <VideoCard
                        id={item.id}
                        title={item.title}
                        poster={item.poster}
                        episodes={item.episodes.length || item.vod_total || undefined}
                        source={item.source}
                        source_name={item.source_name}
                        douban_id={item.douban_id}
                        year={item.year}
                        from='source-search'
                        type='tv'
                        isDuanju
                        cmsData={{
                          desc: item.desc,
                          episodes: item.episodes,
                          episodes_titles: item.episodes_titles,
                        }}
                        onBeforeNavigate={saveSnapshot}
                      />
                    </div>
                  ))}
                </div>

                <div ref={loadMoreRef} className='flex justify-center items-center py-8'>
                  {isLoadingVideos && (
                    <div className='animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500'></div>
                  )}
                  {!videoError && !hasMore && videos.length > 0 && (
                    <span className='text-sm text-gray-500 dark:text-gray-400'>
                      没有更多了
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 置顶（返回顶部）悬浮按钮 */}
      <button
        onClick={scrollToTop}
        className={`fixed bottom-20 md:bottom-6 right-6 z-[500] w-12 h-12 bg-green-500/90 hover:bg-green-500 text-white rounded-full shadow-lg backdrop-blur-sm transition-all duration-300 ease-in-out flex items-center justify-center group ${
          showBackToTop
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-4 pointer-events-none'
        }`}
        aria-label='返回顶部'
      >
        <ChevronUp className='w-6 h-6 transition-transform group-hover:scale-110' />
      </button>
    </PageLayout>
  );
}

export default function DuanjuPage() {
  return (
    <Suspense>
      <DuanjuPageClient />
    </Suspense>
  );
}
