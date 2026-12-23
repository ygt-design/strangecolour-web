import { useState, useEffect, useRef, useCallback } from "react";
import styled from "styled-components";
import {
  getChannelContentsByTitle,
  fetchAllChannelContents,
  useArenaRefresh,
} from "../../arena";
import { Grid, GridCell, GRID } from "../../grid";
import { typeBody, typeSmallMixed } from "../../styles";
import LoadingOverlay from "../../components/LoadingOverlay";
import { getPicture, preloadPicture } from "../../pictures";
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



/** How many slides ahead and behind to have ready. */
const PRELOAD_SLIDES = 2;

/** Slides fill 10 of 12 columns, unless the screen height limits them first. */
function slideSizes({ width, height }) {
  if (!width || !height) return "100vw";
  return `min(100vw, calc((100vh - 10rem) * ${(width / height).toFixed(3)}))`;
}

const FADE_MS = 220;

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

const SlideContent = styled.div`
  flex: 1;
`;

const FadeWrap = styled.div`
  width: 100%;
  opacity: ${(p) => (p.$isVisible ? 1 : 0)};
  transition: opacity ${FADE_MS}ms ease;
`;

const ImageWrap = styled.div`
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    display: block;
    width: 100%;
    height: auto;
    object-fit: contain;
    max-height: calc(100dvh - 10rem);

    @media ${GRID.MEDIA_LARGE} {
      max-height: calc(100dvh - 13rem);
    }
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
  z-index: 1;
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
  pointer-events: none;
  z-index: 2;
  transform: translate(-50%, -50%);
  user-select: none;

  @media (hover: none) {
    display: none;
  }
`;

const CursorArrowImg = styled.img`
  display: block;
  height: clamp(1.5rem, 7vw, 4rem);
  width: auto;
  object-fit: contain;
  transform: ${(p) => (p.$flip ? "scaleX(-1)" : "none")};
`;

// ─── Component ───────────────────────────────────────────

function Past() {
  const [projects, setProjects] = useState(null);
  const [slides, setSlides] = useState([]);
  const [index, setIndex] = useState(0);
  const [isImageVisible, setIsImageVisible] = useState(true);
  const [isTextVisible, setIsTextVisible] = useState(true);
  const [cursor, setCursor] = useState(null);
  const transitioningRef = useRef(false);
  const pendingIndexRef = useRef(null);
  const refreshKey = useArenaRefresh();

  const handleMouseMove = useCallback((e, direction) => {
    setCursor({ x: e.clientX, y: e.clientY, direction });
  }, []);
  const handleMouseLeave = useCallback(() => setCursor(null), []);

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

          if (import.meta.env.DEV) {
            console.log("[Past] → channel:", channel.title, {
              slug,
              totalBlocks: channelContents.length,
              titles: channelContents.map((b) => b.title),
              types: channelContents.map((b) => b.type),
            });
          }

          const pictures = collectProjectPictures(channelContents);
          const name = parseProjectName(channel.title);
          const client = getPlainText(findByTitle(channelContents, "Client"));

          return { channel, pictures, name, client };
        })
      );

      if (!cancelled) {
        const flatSlides = [];
        loaded.forEach((proj, projectIndex) => {
          proj.pictures.forEach((picture, imageIndex) => {
            flatSlides.push({
              picture,
              projectIndex,
              imageIndex,
              name: proj.name,
              client: proj.client,
            });
          });
        });

        setProjects(loaded);
        setSlides(flatSlides);
        setIndex(0);
      }
    }

    load().catch((err) => console.error("Past: fetch failed", err));
    return () => { cancelled = true; };
  }, [refreshKey]);

  useEffect(() => {
    const count = slides.length;
    for (let step = 1; step <= Math.min(PRELOAD_SLIDES, count - 1); step++) {
      [index + step, index - step].forEach((i) => {
        const { picture } = slides[(i + count) % count];
        preloadPicture(picture, slideSizes(picture));
      });
    }
  }, [slides, index]);

  const showSlide = useCallback(() => {
    setIsImageVisible(true);
    setIsTextVisible(true);
    transitioningRef.current = false;
  }, []);

  const handleImageLoad = useCallback(() => {
    if (pendingIndexRef.current !== null) {
      pendingIndexRef.current = null;
      showSlide();
    }
  }, [showSlide]);

  const changeSlide = useCallback((direction) => {
    if (!slides || slides.length < 2 || transitioningRef.current) return;
    transitioningRef.current = true;

    const nextIndex = direction === "prev"
      ? (index <= 0 ? slides.length - 1 : index - 1)
      : (index >= slides.length - 1 ? 0 : index + 1);

    const currentSlide = slides[index];
    const nextSlide = slides[nextIndex];
    const sameText =
      currentSlide?.name === nextSlide?.name &&
      currentSlide?.client === nextSlide?.client;

    setIsImageVisible(false);
    if (!sameText) setIsTextVisible(false);

    setTimeout(() => {
      pendingIndexRef.current = nextIndex;
      setIndex(nextIndex);

      if (!nextSlide?.picture) {
        showSlide();
      }
    }, FADE_MS);
  }, [slides, index, showSlide]);

  const prev = useCallback(() => changeSlide("prev"), [changeSlide]);
  const next = useCallback(() => changeSlide("next"), [changeSlide]);

  const current = slides[index];
  const picture = current?.picture ?? null;
  const name = current?.name ?? "";
  const client = current?.client ?? "";
  const hasMultiple = slides.length > 1;

  return (
    <>
    <LoadingOverlay isLoaded={!!projects} />
    {projects && slides.length === 0 && (
      <Stage>
        <Grid as="div">
          <GridCell $span={12} $spanMobile={4}>
            <Caption>No past projects found.</Caption>
          </GridCell>
        </Grid>
      </Stage>
    )}
    {projects && slides.length > 0 && <Stage>
      {hasMultiple && (
        <>
          <PrevButton
            type="button"
            aria-label="Previous project"
            onClick={prev}
            onMouseMove={(e) => handleMouseMove(e, "prev")}
            onMouseLeave={handleMouseLeave}
          />
          <NextButton
            type="button"
            aria-label="Next project"
            onClick={next}
            onMouseMove={(e) => handleMouseMove(e, "next")}
            onMouseLeave={handleMouseLeave}
          />

          {cursor && (
            <CustomCursor style={{ left: cursor.x, top: cursor.y }}>
              <CursorArrowImg
                src={scarrowUrl}
                alt=""
                aria-hidden
                $flip={cursor.direction === "prev"}
              />
            </CustomCursor>
          )}
        </>
      )}

      <SlideContent>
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
            <FadeWrap $isVisible={isImageVisible}>
              {picture && (
                <ImageWrap>
                  <img
                    {...picture}
                    sizes={slideSizes(picture)}
                    alt={name}
                    onLoad={handleImageLoad}
                    onError={handleImageLoad}
                  />
                </ImageWrap>
              )}
            </FadeWrap>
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
            <FadeWrap $isVisible={isTextVisible}>
              <MetaLine>
                {[name, client].filter(Boolean).join(", ")}
              </MetaLine>
            </FadeWrap>
          </GridCell>
        </SlideGrid>
      </SlideContent>
    </Stage>}
    </>
  );
}

export default Past;
