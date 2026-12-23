import { GRID } from "./grid/config.js";

/**
 * A block's picture as <img> props: resized versions for the browser to choose
 * from, plus dimensions so space is reserved before it loads. Null if the block
 * has no picture.
 *
 * Are.na doesn't resize GIFs (it would drop the animation), so those keep their
 * original file.
 */
export function getPicture(block) {
  const image = block?.image;
  if (!image?.src) return null;

  const { width, height } = image;
  const picture = { src: image.src, width, height };
  if (image.content_type === "image/gif" || !width) return picture;

  // Sizes are capped by height too, so read each version's real width.
  const versions = [
    [image.small?.src, image.small?.width],
    [image.small?.src_2x, image.small?.width * 2],
    [image.medium?.src, image.medium?.width],
    [image.large?.src, image.large?.width],
    [image.medium?.src_2x, image.medium?.width * 2],
  ].filter(([src, w]) => src && w);

  const byWidth = new Map();
  versions.forEach(([src, w]) => {
    const actual = Math.min(w, width);
    if (!byWidth.has(actual)) byWidth.set(actual, src);
  });
  if (byWidth.size === 0) return picture;

  return {
    ...picture,
    src: image.medium?.src ?? image.src,
    srcSet: [...byWidth].map(([w, src]) => `${src} ${w}w`).join(", "),
  };
}

/** One URL for places that can't offer a choice, such as CSS backgrounds. */
export function getLargeUrl(block) {
  const image = block?.image;
  if (!image?.src) return null;
  return image.content_type === "image/gif" ? image.src : image.large?.src ?? image.src;
}

/** `sizes` for a picture spanning grid columns; full width on phones. */
export function gridSizes(span, spanTablet) {
  const share = (n, columns) => `${Math.ceil((n / columns) * 100)}vw`;
  return [
    `${GRID.MEDIA_MOBILE} 100vw`,
    `${GRID.MEDIA_TABLET} ${share(spanTablet, GRID.COLUMNS_TABLET)}`,
    share(span, GRID.COLUMNS),
  ].join(", ");
}

/** Fetch ahead of time the same version the <img> will pick. */
export function preloadPicture(picture, sizes) {
  if (!picture) return;
  const img = new Image();
  img.fetchPriority = "low";
  if (picture.srcSet) {
    img.sizes = sizes;
    img.srcset = picture.srcSet;
  }
  img.src = picture.src;
}
