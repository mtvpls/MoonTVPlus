import TVBrowsePage from '@/components/tv/TVBrowsePage';

export default function TVCataloguePage() {
  return <TVBrowsePage title='剧集' sections={["dbSeries","dbChinaTV","dbWesternTV","dbJapanTV","dbKoreaTV","dbDocumentary","airing","series"]} />;
}
