import { fetchPage } from "../arena";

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
    // The Page / Loading channel, managed in the CMS.
    const { contents } = await fetchPage("loading");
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
