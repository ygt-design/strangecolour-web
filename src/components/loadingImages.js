import { getChannelContentsByTitle } from "../arena";

/** Are.na channel holding the loading pictures (managed in the CMS). */
const LOADING_CHANNEL = "Page / Loading";
const MAX_IMAGES = 8;

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function loadImageUrls() {
  try {
    const contents = await getChannelContentsByTitle(LOADING_CHANNEL);
    // Resized versions only: originals run to several MB each.
    const urls = contents
      .map((block) => block.image?.small?.src_2x ?? block.image?.small?.src)
      .filter(Boolean);
    return shuffle(urls).slice(0, MAX_IMAGES);
  } catch {
    return []; // the overlay falls back to the logo
  }
}

// Requested as soon as the site's code runs, so pictures are on their way
// before the first page mounts. One random order per visit.
const imageUrls = loadImageUrls();

export default function getLoadingImages() {
  return imageUrls;
}
