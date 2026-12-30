export default function EpisodeUpdateBadge({ count }: { count?: number }) {
  if (!count || count < 1) return null;
  return (
    <div
      className='pointer-events-none absolute -right-1.5 -top-1.5 z-[100] h-7 min-w-7'
      aria-label={`新增 ${count} 集`}
    >
      <span
        className='absolute inset-0 rounded-full bg-sky-500'
        style={{
          animation: 'ping-scale 1.5s cubic-bezier(0, 0, 0.2, 1) infinite',
        }}
      />
      <span
        className='absolute inset-0 rounded-full bg-sky-500'
        style={{
          animation: 'pulse-scale 2.5s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        }}
      />
      <span
        className='relative flex h-full items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-sky-600 px-1 text-[11px] font-bold text-white shadow-lg'
        style={{ animation: 'badge-scale 2s ease-in-out infinite' }}
      >
        +{count}
      </span>
    </div>
  );
}
