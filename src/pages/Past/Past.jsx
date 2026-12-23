import { useState, useEffect, useMemo, useRef } from "react";
import styled from "styled-components";
import {
  getChannelContentsByTitle,
  fetchAllChannelContents,
  useArenaRefresh,
} from "../../arena";
import { Grid, GridCell, GRID } from "../../grid";
import { typeBody, typeSmallMixed } from "../../styles";
import LoadingOverlay from "../../components/LoadingOverlay";
import { getPicture } from "../../pictures";
import { ORDER_BLOCK_TITLE, orderProjects, parseOrder } from "./projectOrder";
import scarrowUrl from "../../assets/SCARROW.svg";

// ─── Helpers ─────────────────────────────────────────────

function findByTitle(items, title) {
  const t = title.toLowerCase();
  return items.find((item) => item.title?.toLowerCase() === t) ?? null;
}

function collectProjectPictures(channelContents) {
  const pictures = [];
  const seen = new Set();

  const push = (block) => {
    const picture = getPicture(block);
    if (!picture || seen.has(picture.src)) return;
    seen.add(picture.src);
    pictures.push(picture);
  };

  push(findByTitle(channelContents, "Thumbnail"));

  const numberedRegex = /^image\s+(\d+)$/i;
  const numbered = channelContents
    .filter((b) => typeof b.title === "string" && numberedRegex.test(b.title))
    .sort((a, b) => {
      const aN = Number(a.title.match(numberedRegex)[1]);
      const bN = Number(b.title.match(numberedRegex)[1]);
      return aN - bN;
    });
  numbered.forEach(push);

  if (pictures.length === 0) {
    const legacy = findByTitle(channelContents, "Image")
      ?? channelContents.find((b) => b.image);
    push(legacy);
  }

  return pictures;
}

function getPlainText(block) {
  if (!block) return "";
  if (block.content?.plain) return block.content.plain.trim();
  if (block.content?.html)
    return block.content.html.replace(/<[^>]*>/g, "").trim();
  return "";
}

function parseProjectName(channelTitle) {
  if (channelTitle.startsWith("→")) {
    const after = channelTitle.slice(1).trim();
    return after || channelTitle.trim();
  }
  return channelTitle.trim();
}

/** Slides either side of the current one to keep ready. */
const READY_SLIDES = 2;
const FADE_MS = 320;
/** Longest to hold the current slide while the next one arrives. */
const MAX_WAIT_MS = 4000;

/** Slides fill 10 of 12 columns, unless the screen height limits them first. */
function slideSizes({ width, height }) {
  if (!width || !height) return "100vw";
  return `min(100vw, calc((100vh - 10rem) * ${(width / height).toFixed(3)}))`;
}

/** Picture is downloaded and decoded, so showing it can't stall mid-fade. */
function whenReady(img) {
  if (!img) return Promise.resolve();
  return Promise.race([
    img.decode().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS)),
  ]);
}

// ─── Styled components ───────────────────────────────────

const Stage = styled.main`
  position: relative;
  min-height: calc(100dvh - 5rem);
  display: flex;
  flex-direction: column;

  @media ${GRID.MEDIA_LARGE} {
    min-height: calc(100dvh - 7rem);
  }
`;

const SlideGrid = styled(Grid)`
  flex: 1;
  min-height: calc(100dvh - 5rem);
  grid-template-rows: 1fr auto;
  align-content: stretch;

  @media ${GRID.MEDIA_LARGE} {
    min-height: calc(100dvh - 7rem);
  }
`;

/** Layers share one cell, so a slide fades in over the one before it. */
const Stack = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: center;
  width: 100%;

  > * { grid-area: 1 / 1; }
`;

/**
 * The incoming layer sits on top and appears quickly; the outgoing one holds
 * underneath before leaving. That keeps the page from showing white in between.
 */
const Layer = styled.div`
  min-width: 0;
  opacity: ${(p) => (p.$active ? 1 : 0)};
  z-index: ${(p) => (p.$active ? 1 : 0)};
  transition: opacity ${FADE_MS}ms ${(p) => (p.$active ? "ease-out" : "cubic-bezier(0.8, 0, 1, 1)")};

  @media (prefers-reduced-motion: reduce) { transition: none; }
`;

const SlideImage = styled.img`
  display: block;
  width: 100%;
  height: auto;
  object-fit: contain;
  max-height: calc(100dvh - 10rem);

  @media ${GRID.MEDIA_LARGE} {
    max-height: calc(100dvh - 13rem);
  }
`;

const ImageCell = styled(GridCell)`
  display: flex;
  align-items: center;
`;

const Caption = styled.div`
  ${typeBody}
  padding-bottom: 1rem;
  text-align: center;
`;

/** Matches `typeSmallMixed` / nav — site-wide small body line under imagery. */
const MetaLine = styled.div`
  ${typeSmallMixed}
  color: inherit;
  text-align: center;
  padding-bottom: 1rem;
  width: 100%;

  @media ${GRID.MEDIA_LARGE} {
    padding-bottom: 1.5rem;
  }
`;

const NavButton = styled.button`
  position: absolute;
  top: 0;
  bottom: 0;
  width: 50%;
  background: none;
  border: none;
  padding: 0;
  margin: 0;
  z-index: 2;
  cursor: none;
  -webkit-tap-highlight-color: transparent;

  &:focus-visible {
    outline: 2px solid var(--color-accent-green);
    outline-offset: -2px;
  }
`;

const PrevButton = styled(NavButton)`
  left: 0;

  @media ${GRID.MEDIA_MOBILE} {
    width: 30%;
  }
`;

const NextButton = styled(NavButton)`
  right: 0;

  @media ${GRID.MEDIA_MOBILE} {
    width: 70%;
  }
`;

const CustomCursor = styled.div`
  position: fixed;
  top: 0;
  left: 0;
  pointer-events: none;
  z-index: 3;
  user-select: none;
  visibility: ${(p) => (p.$direction ? "visible" : "hidden")};
  /* Dark on the page, light over dark pictures — as on Current. */
  mix-blend-mode: difference;

  img {
    display: block;
    height: clamp(1.5rem, 7vw, 4rem);
    width: auto;
    filter: invert(1);
    transform: translate(-50%, -50%) ${(p) => (p.$direction === "prev" ? "scaleX(-1)" : "")};
  }

  @media (hover: none) {
    display: none;
  }
`;

// ─── Component ───────────────────────────────────────────

const captionOf = ({ name, client }) => [name, client].filter(Boolean).join(", ");

function Past() {
  /** Every picture of every project, in playing order. Null until loaded. */
  const [slides, setSlides] = useState(null);
  /** Slide on screen, by key so it survives a content refresh. */
  const [currentKey, setCurrentKey] = useState(null);
  /** Where the clicks so far lead; ahead of the current slide while it loads. */
  const [targetKey, setTargetKey] = useState(null);
  const [cursorDirection, setCursorDirection] = useState(null);
  const cursorRef = useRef(null);
  const imageRefs = useRef(new Map());
  const refreshKey = useArenaRefresh();

  useEffect(() => {
    let cancelled = false;
    const skipCache = refreshKey > 0;

    async function load() {
      const contents = await getChannelContentsByTitle("Page / Past", undefined, { skipCache });

      const pastChannels = contents.filter(
        (item) =>
          item.type === "Channel" &&
          typeof item.title === "string" &&
          item.title.startsWith("→")
      );

      const loaded = await Promise.all(
        pastChannels.map(async (channel) => {
          const slug = channel.slug ?? String(channel.id);
          const channelContents = await fetchAllChannelContents(slug, { skipCache });
          return {
            id: channel.id,
            pictures: collectProjectPictures(channelContents),
            name: parseProjectName(channel.title),
            client: getPlainText(findByTitle(channelContents, "Client")),
          };
        })
      );
      if (cancelled) return;

      // Projects without pictures have nothing to show here.
      const shown = loaded.filter(({ pictures }) => pictures.length > 0);
      const chosen = parseOrder(findByTitle(contents, ORDER_BLOCK_TITLE));
      const next = orderProjects(shown, chosen).flatMap(({ id, pictures, name, client }) =>
        pictures.map((picture) => ({ key: `${id}:${picture.src}`, projectId: id, picture, name, client })),
      );

      // Refreshing in the background shouldn't move the visitor.
      const keep = (key) => (next.some((slide) => slide.key === key) ? key : next[0]?.key ?? null);
      setSlides(next);
      setCurrentKey(keep);
      setTargetKey(keep);
    }

    load().catch((err) => console.error("Past: fetch failed", err));
    return () => { cancelled = true; };
  }, [refreshKey]);

  // Move on once the slide is ready. Clicking again meanwhile replaces the target.
  useEffect(() => {
    if (targetKey === currentKey) return;
    let replaced = false;
    whenReady(imageRefs.current.get(targetKey)).then(() => {
      if (!replaced) setCurrentKey(targetKey);
    });
    return () => { replaced = true; };
  }, [targetKey, currentKey]);

  const count = slides?.length ?? 0;

  /** Slides around the current one and the target, in the page so they can fade. */
  const layers = useMemo(() => {
    const near = new Map();
    [currentKey, targetKey].forEach((centre) => {
      const index = slides?.findIndex(({ key }) => key === centre) ?? -1;
      if (index === -1) return;
      for (let step = -READY_SLIDES; step <= READY_SLIDES; step++) {
        // Twice around, so a short list never gives a negative index.
        const slide = slides[(index + step + count * READY_SLIDES) % count];
        near.set(slide.key, slide);
      }
    });
    return [...near.values()];
  }, [slides, currentKey, targetKey, count]);

  const captions = useMemo(
    () => [...new Map((slides ?? []).map((slide) => [slide.projectId, slide])).values()],
    [slides],
  );

  function step(by) {
    setTargetKey((from) => {
      const index = slides.findIndex(({ key }) => key === from);
      return slides[(index + by + count) % count].key;
    });
  }

  const moveCursor = (direction) => (e) => {
    cursorRef.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    setCursorDirection(direction);
  };
  const hideCursor = () => setCursorDirection(null);

  const current = slides?.find(({ key }) => key === currentKey);

  return (
    <>
    <LoadingOverlay isLoaded={!!slides} />
    {slides && count === 0 && (
      <Stage>
        <Grid as="div">
          <GridCell $span={12} $spanMobile={4}>
            <Caption>No past projects found.</Caption>
          </GridCell>
        </Grid>
      </Stage>
    )}
    {current && <Stage>
      {count > 1 && (
        <>
          <PrevButton
            type="button"
            aria-label="Previous picture"
            onClick={() => step(-1)}
            onMouseMove={moveCursor("prev")}
            onMouseLeave={hideCursor}
          />
          <NextButton
            type="button"
            aria-label="Next picture"
            onClick={() => step(1)}
            onMouseMove={moveCursor("next")}
            onMouseLeave={hideCursor}
          />
          <CustomCursor ref={cursorRef} $direction={cursorDirection} aria-hidden>
            <img src={scarrowUrl} alt="" />
          </CustomCursor>
        </>
      )}

      <SlideGrid as="div">
        <ImageCell
          $rowStart={1}
          $rowSpan={1}
          $start={2}
          $span={10}
          $startTablet={2}
          $spanTablet={6}
          $spanMobile={4}
        >
          <Stack>
            {layers.map(({ key, picture, name }) => (
              <Layer key={key} $active={key === currentKey} aria-hidden={key !== currentKey}>
                <SlideImage
                  ref={(img) => {
                    if (img) imageRefs.current.set(key, img);
                    else imageRefs.current.delete(key);
                  }}
                  {...picture}
                  sizes={slideSizes(picture)}
                  alt={name}
                />
              </Layer>
            ))}
          </Stack>
        </ImageCell>

        <GridCell
          $rowStart={2}
          $rowSpan={1}
          $start={1}
          $span={12}
          $startTablet={1}
          $spanTablet={8}
          $spanMobile={4}
        >
          <Stack>
            {captions.map((slide) => (
              <Layer
                key={slide.projectId}
                $active={slide.projectId === current.projectId}
                aria-hidden={slide.projectId !== current.projectId}
              >
                <MetaLine>{captionOf(slide)}</MetaLine>
              </Layer>
            ))}
          </Stack>
        </GridCell>
      </SlideGrid>
    </Stage>}
    </>
  );
}

export default Past;
