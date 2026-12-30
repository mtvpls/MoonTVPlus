import type { HongguoDrama } from '@/lib/hongguo';
import VideoCard from '@/components/VideoCard';

export default function HongguoDramaCard({ drama }: { drama: HongguoDrama }) {
  return (
    <VideoCard
      from='search'
      title={drama.title}
      poster={drama.poster}
      episodes={drama.episodes || undefined}
      rate={drama.rating}
      type='tv'
      hongguoId={drama.id}
      isAggregate
      isDuanju
      cmsData={{ desc: drama.description }}
    />
  );
}
