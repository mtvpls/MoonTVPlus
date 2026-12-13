'use client';
import { Check, Loader2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { deletePlayRecords, getAllPlayRecords, type PlayRecord } from '@/lib/db.client';
import { isTVBackKey } from '@/lib/tv-navigation';
import { isTVRemoteMenuKey } from '@/lib/tv-remote-core';

type Entry = [string, PlayRecord];
const isShortWatch = ([, record]: Entry) =>
  record.origin !== 'live' && record.total_time > 0 &&
  record.play_time >= 0 && record.play_time <= 300 &&
  record.play_time / record.total_time < 0.1;

export default function TVHistoryCleanup({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const deletingRef = useRef(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    getAllPlayRecords().then(records => {
      if (!alive) return;
      setEntries(Object.entries(records).sort((a,b) => (b[1].save_time || 0) - (a[1].save_time || 0)).slice(0,20));
    }).catch(() => { if (alive) setError('无法读取观看记录，请返回后重试。'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>('[data-history-cancel]')?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const back = isTVBackKey(event) || isTVRemoteMenuKey(event);
      const arrow = /^Arrow(Up|Down|Left|Right)$/.test(event.key);
      const ok = event.key === 'Enter' || event.key === ' ';
      if (!back && !arrow && !ok && event.key !== 'Tab' && event.key !== 'Home') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (deletingRef.current) return;
      if (back || event.key === 'Home') { if (!event.repeat) onClose(); return; }
      const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
      if (!buttons.length) return;
      const active = document.activeElement as HTMLButtonElement;
      const index = buttons.indexOf(active);
      if (ok) { if (!event.repeat) buttons[Math.max(index,0)]?.click(); return; }
      const actions = buttons.filter(button => button.closest('[data-history-actions]'));
      const rows = buttons.filter(button => button.hasAttribute('data-history-entry'));
      let target: HTMLButtonElement | undefined;
      if (event.key === 'Tab') {
        target = buttons[(Math.max(index,0) + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length];
      } else if (active?.hasAttribute('data-history-entry')) {
        const row = rows.indexOf(active);
        if (event.key === 'ArrowRight') target = actions.find(button => button.hasAttribute('data-history-confirm')) || actions[0];
        else if (event.key === 'ArrowLeft') target = actions[0];
        else if (event.key === 'ArrowUp') target = rows[row - 1] || actions[0];
        else target = rows[row + 1] || active;
      } else {
        const action = actions.indexOf(active);
        if (event.key === 'ArrowDown') target = rows[0] || active;
        else if (event.key === 'ArrowUp') target = active;
        else target = actions[Math.max(0, Math.min(actions.length - 1, action + (event.key === 'ArrowRight' ? 1 : -1)))];
      }
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const toggle = (id: string) => setSelected(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids,id]);
  const remove = async () => {
    if (!selected.length || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    setError('');
    try {
      await deletePlayRecords(selected);
      onClose();
    } catch { setError('删除失败，请稍后重试。'); }
    finally { deletingRef.current = false; setDeleting(false); }
  };
  return createPortal(
    <div data-tv-record-menu role='dialog' aria-modal='true' aria-labelledby='tv-history-clean-title' className='fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-6 text-white'>
      <div ref={panel} className='flex max-h-[88vh] w-[1000px] max-w-full flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#15171c] p-6'>
        <h2 id='tv-history-clean-title' className='text-3xl font-bold'>清理最近播放记录</h2>
        <p className='mt-2 text-base text-neutral-300'>最近 20 条 · 仅删除选中的观看进度，不影响收藏和影片资源。</p>
        <div data-history-actions className='mt-4 flex flex-wrap gap-3'>
          <button data-history-cancel type='button' onClick={onClose} disabled={deleting} className='tv-focusable rounded-xl bg-white/10 px-4 py-3 text-lg'>取消</button>
          <button type='button' disabled={loading || deleting || !entries.some(isShortWatch)} onClick={() => setSelected(entries.filter(isShortWatch).map(([id]) => id))} className='tv-focusable rounded-xl bg-white/10 px-4 py-3 text-lg disabled:opacity-40'>选中短时观看</button>
          <button type='button' disabled={loading || deleting || !entries.length} onClick={() => setSelected(entries.map(([id]) => id))} className='tv-focusable rounded-xl bg-white/10 px-4 py-3 text-lg disabled:opacity-40'>全选</button>
          <button type='button' disabled={deleting} onClick={() => setSelected([])} className='tv-focusable rounded-xl bg-white/10 px-4 py-3 text-lg disabled:opacity-40'>取消全选</button>
          <button data-history-confirm type='button' disabled={deleting || !selected.length} onClick={() => void remove()} className='tv-focusable ml-auto flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-3 text-lg font-bold disabled:opacity-40'><Trash2 className='h-5 w-5' />{deleting ? '正在删除…' : '确认删除 (' + selected.length + ')'}</button>
        </div>
        <p className='mt-3 text-sm text-neutral-400'>短时观看：非直播、已知片长、观看不超过 5 分钟且进度不足 10%。</p>
        <div className='mt-4 min-h-0 flex-1 overflow-y-auto p-2'>
          {loading ? <p className='flex gap-2 text-xl'><Loader2 className='h-6 w-6 animate-spin'/>读取记录…</p> : entries.length ? entries.map(([id, record]) => {
            const checked = selected.includes(id);
            const progress = record.total_time > 0 ? Math.min(100, Math.round(record.play_time / record.total_time * 100)) + '%' : '未知进度';
            return <button data-history-entry type='button' key={id} aria-pressed={checked} disabled={deleting} onClick={() => toggle(id)} className='tv-focusable mb-2 flex w-full items-center gap-4 rounded-xl bg-white/5 px-4 py-3 text-left'>
              <span className={'flex h-7 w-7 shrink-0 items-center justify-center rounded border ' + (checked ? 'border-cyan-300 bg-cyan-500 text-black' : 'border-white/45')}>{checked && <Check className='h-5 w-5'/>}</span>
              <span className='min-w-0 flex-1'><span className='block truncate text-xl font-semibold'>{record.title}</span><span className='block truncate text-sm text-neutral-400'>{record.source_name} · {record.year || '未知年份'}</span></span>
              <span className='shrink-0 text-lg text-neutral-200'>{record.origin === 'live' ? '直播' : progress}</span>
            </button>;
          }) : <p className='text-xl text-neutral-300'>没有最近播放记录。</p>}
        </div>
        {error && <p role='alert' className='mt-3 text-lg text-rose-300'>{error}</p>}
        <p className='mt-3 text-base text-neutral-400'>上下键浏览 · OK 勾选 · 右键跳到确认 · 返回键取消</p>
      </div>
    </div>, document.body);
}
