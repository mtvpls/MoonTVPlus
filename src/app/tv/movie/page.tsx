import TVBrowsePage from '@/components/tv/TVBrowsePage';

export default function TVCataloguePage() {
  return <TVBrowsePage title='电影' sections={["movies","newMovies","westernMovies","asianMovies","classic","action","scifi"]} />;
}
