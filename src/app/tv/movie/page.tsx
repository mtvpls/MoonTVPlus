import TVBrowsePage from '@/components/tv/TVBrowsePage';

export default function TVCataloguePage() {
  return <TVBrowsePage title='电影' sections={["dbHot","dbNew","dbChinese","dbWestern","dbKorean","dbJapanese","dbTop","dbRare","asianMovies","action","scifi","newMovies","classic"]} />;
}
