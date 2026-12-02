export type ExtractedArtist = {
  platform: string;          // 'x', 'web', ...
  platformUserId?: string;   // stable id when the site provides one
  handle?: string;
  displayName?: string;
  profileUrl?: string;
  avatarUrl?: string;
};

export type ExtractedImage = {
  url: string;               // best available resolution
  width?: number;
  height?: number;
};

export type ExtractResult = {
  sourceUrl: string;
  sourcePlatform: string;
  sourcePostId?: string;
  artist?: ExtractedArtist;
  title?: string;
  postText?: string;
  postedAt?: string;         // ISO date
  images: ExtractedImage[];
  tags: string[];
  /** Index of the image the link pointed at (e.g. /photo/2 -> 1). */
  selectedIndex?: number;
  /** Which method produced the data: useful when debugging extraction. */
  via: string;
};
