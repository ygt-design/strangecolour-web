import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import styled from "styled-components";
import gsap from "gsap";
import {
  getChannelContentsByTitle,
  fetchAllChannelContents,
  useArenaRefresh,
} from "../../arena";
import { Grid, GridCell, GRID } from "../../grid";
import ThumbnailItem from "../../components/ThumbnailItem";
import LoadingOverlay from "../../components/LoadingOverlay";
import { typeHeadingLg } from "../../styles";
import { getPicture, gridSizes } from "../../pictures";
import ArrowCursor from "./ArrowCursor";
import {
  parseLayoutConfig,
  rowToBlocks,
  scaleRow,
} from "./layoutConfig";

const LargeText = styled.div`
  ${typeHeadingLg}
  max-width: 100%;
  margin-top: 0rem !important;

  @media ${GRID.MEDIA_LARGE} {
    font-size: 4.5rem;
  }

  p {
    margin: 0 0 0.5em;
  }

  p:last-child {
    margin-bottom: 0;
  }
`;

const IntroText = styled(LargeText)`
  margin-top: ${(p) => (p.$afterDate ? "0.5rem" : "3.5rem")};

  @media ${GRID.MEDIA_LARGE} {
    margin-top: ${(p) => (p.$afterDate ? "0.5rem" : "5.5rem")};
  }

  @media ${GRID.MEDIA_MOBILE} {
    margin-top: ${(p) => (p.$afterDate ? "0.2rem" : "2.75rem")};
  }

  a {
    color: inherit;
    text-decoration: none;
  }

  /* Point at a paragraph and it stays black while the others fade back. */
  > p {
    transition: color 0.45s ease;

    @media (prefers-reduced-motion: reduce) { transition: none; }
  }

  @media (hover: hover) {
    &:has(> p:hover) > p:not(:hover) { color: var(--color-muted-light); }
  }

  &:has(> p :focus-visible) > p:not(:focus-within) { color: var(--color-muted-light); }
`;

const Main = styled.main`
  &[data-arrow-cursor],
  &[data-arrow-cursor] * { cursor: none !important; }
`;

const IntroWrap = styled.div`
  grid-column: 1 / -1;
  margin-bottom: 35vh;

  @media ${GRID.MEDIA_MOBILE} {
    margin-bottom: 4rem;
  }
`;

const CurrentGrid = styled(Grid)`
  row-gap: 3rem;

  @media ${GRID.MEDIA_TABLET} {
    row-gap: 2.25rem;
  }

  @media ${GRID.MEDIA_MOBILE} {
    row-gap: 3rem;
  }

  > :nth-last-child(1) {
    margin-bottom: 9rem;
  }
`;

/**
 * Are.na needs a title, so the CMS names untitled entries with the time they were
 * added ("// 2026-12-23T21:54:12.715Z"). Those get no caption.
 */
function getCaption(title) {
  return /^\/\/\s*\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(title ?? "") ? null : title;
}

function findByTitle(items, title) {
  const t = title.toLowerCase();
  return items.find(
    (item) => item.title?.toLowerCase() === t
  ) ?? null;
}

const DEFAULT_ROW_PATTERN = [1, 2, 2, 1, 2, 2, 2, 1, 2, 2, 2];
const DEFAULT_SHIFT_PATTERN = [0, 1, -1, 0, 1, 0, -1, 1, 0];

function parsePattern(str) {
  const arr = str.split(",").map((s) => parseInt(s.trim(), 10));
  return arr.every((n) => !Number.isNaN(n)) && arr.length > 0 ? arr : null;
}

function buildRows(thumbnails, rowPattern = DEFAULT_ROW_PATTERN) {
  const rows = [];
  let i = 0;
  let rowIndex = 0;

  while (i < thumbnails.length) {
    const remaining = thumbnails.length - i;
    const want = rowPattern[rowIndex % rowPattern.length];
    const count = Math.min(want, remaining);
    rows.push(thumbnails.slice(i, i + count));
    i += count;
    rowIndex++;
  }

  return rows;
}

/**
 * Calculate column span from aspect ratio using sqrt(ar) scaling
 * (equal visual area approach). Used only in legacy (non-JSON) mode.
 */
function itemSpan(thumbnail, maxSpan) {
  const ar = thumbnail?.image?.aspect_ratio ?? 1;
  return Math.max(3, Math.min(Math.round(Math.sqrt(ar) * 4.5), maxSpan));
}

/**
 * Legacy placement: spans derived from image aspect ratio.
 */
function distributeColumns(row, totalCols, rowIndex, shiftPattern = DEFAULT_SHIFT_PATTERN) {
  const half = totalCols / 2;
  const shift = shiftPattern[rowIndex % shiftPattern.length];

  if (row.length === 1) {
    const span = itemSpan(row[0].thumbnail, half);
    let start = Math.floor((totalCols - span) / 2) + 1 + shift;
    start = Math.max(1, Math.min(start, totalCols - span + 1));
    return [{ start, span }];
  }

  const leftSpan = itemSpan(row[0].thumbnail, half);
  const rightSpan = itemSpan(row[1].thumbnail, half);

  let leftStart = half + shift - leftSpan + 1;
  let rightStart = half + shift + 1;

  if (leftStart < 1) { leftStart = 1; rightStart = leftStart + leftSpan; }
  if (rightStart + rightSpan - 1 > totalCols) { rightStart = totalCols - rightSpan + 1; leftStart = rightStart - leftSpan; }

  return [
    { start: leftStart, span: leftSpan },
    { start: rightStart, span: rightSpan },
  ];
}

function distributeColumnsFromConfig(template, totalCols) {
  if (totalCols === 12) return rowToBlocks(template, 12);
  const scaled = scaleRow(template, totalCols, 12);
  return rowToBlocks(scaled, totalCols);
}

/** Space between the navigation and the grid after scrolling down to it. */
const GRID_TOP_GAP_PX = 24;

/** Longest a picture stays hidden while its file arrives. */
const PICTURE_WAIT_MS = 1200;

const EASE = "cubic-bezier(0.1,0.7,0.5,1)";

/**
 * Walk an element's text nodes, wrap every word in a <span>,
 * and return the array of word spans for animation.
 */
function wrapWords(el) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  const spans = [];
  textNodes.forEach((node) => {
    const parts = node.textContent.split(/(\s+)/);
    const frag = document.createDocumentFragment();
    parts.forEach((part) => {
      if (/^\s+$/.test(part)) {
        frag.appendChild(document.createTextNode(part));
      } else if (part) {
        const span = document.createElement("span");
        span.style.display = "inline-block";
        span.style.opacity = "0";
        span.textContent = part;
        frag.appendChild(span);
        spans.push(span);
      }
    });
    node.parentNode.replaceChild(frag, node);
  });
  return spans;
}

function Current() {
  const [data, setData] = useState(null);
  const [isRevealed, setIsRevealed] = useState(false);
  const mainRef = useRef(null);
  const textRefs = useRef([]);
  const thumbCellRefs = useRef([]);
  const hasAnimated = useRef(false);
  const revealedCells = useRef(new WeakSet());
  const refreshKey = useArenaRefresh();

  useEffect(() => {
    let cancelled = false;
    const skipCache = refreshKey > 0;

    async function load() {
      const contents = await getChannelContentsByTitle("Page / Current", undefined, { skipCache });

      const dateBlock = findByTitle(contents, "Date");
      const introBlock = findByTitle(contents, "Intro");

      // Layout patterns (editable via CMS)
      const layoutConfigBlock = findByTitle(contents, "Current Grid Layout");
      const rowPatternBlock = findByTitle(contents, "Row Pattern");
      const shiftPatternBlock = findByTitle(contents, "Shift Pattern");
      const getBlockText = (b) =>
        (b?.content?.plain ?? b?.content ?? "").toString().trim();

      let layoutRows = null;
      if (layoutConfigBlock) {
        const config = parseLayoutConfig(getBlockText(layoutConfigBlock));
        if (config) layoutRows = config.rows;
      }

      const rowPattern = rowPatternBlock
        ? parsePattern(getBlockText(rowPatternBlock)) ?? DEFAULT_ROW_PATTERN
        : DEFAULT_ROW_PATTERN;
      const shiftPattern = shiftPatternBlock
        ? parsePattern(getBlockText(shiftPatternBlock)) ?? DEFAULT_SHIFT_PATTERN
        : DEFAULT_SHIFT_PATTERN;

      // `Page / Current` is the source of truth. Disconnecting a `//` channel in the CMS
      // removes it here; the Are.na group isn't used as a fallback since group membership
      // persists after disconnection and would resurrect removed items.
      const slashChannels = contents.filter(
        (item) =>
          item.type === "Channel" &&
          typeof item.title === "string" &&
          item.title.startsWith("//")
      );

      // Fetch each // channel's contents in parallel (single request per channel)
      const thumbnails = await Promise.all(
        slashChannels.map(async (channel) => {
          const slug = channel.slug ?? String(channel.id);
          const channelContents = await fetchAllChannelContents(slug, { skipCache });
          const thumbnail = findByTitle(channelContents, "Thumbnail");
          const subtitle = findByTitle(channelContents, "Subtitle");

          // Thumbnail first, then any other pictures
          const others = channelContents
            .filter(
              (block) =>
                block !== thumbnail &&
                block.type !== "Channel" &&
                block.title?.toLowerCase() !== "subtitle" &&
                block.image
            );
          const images = [thumbnail, ...others].map(getPicture).filter(Boolean);

          if (import.meta.env.DEV) {
            console.log("[Current] //channel:", channel.title, {
              slug,
              totalBlocks: channelContents.length,
              thumbnail: thumbnail
                ? { type: thumbnail.type, hasImage: !!thumbnail.image, keys: Object.keys(thumbnail) }
                : null,
              totalImages: images.length,
            });
          }

          return { channel, thumbnail, subtitle, images };
        })
      );

      const excludeIds = new Set(
        [dateBlock?.id, introBlock?.id, layoutConfigBlock?.id, rowPatternBlock?.id, shiftPatternBlock?.id].filter(Boolean)
      );
      const restTextBlocks = contents.filter(
        (item) =>
          item.type === "Text" &&
          !excludeIds.has(item.id)
      );

      if (!cancelled) {
        setData({ dateBlock, introBlock, restTextBlocks, thumbnails, rowPattern, shiftPattern, layoutRows });
      }
    }

    load().catch((err) => console.error("Current: fetch failed", err));
    return () => { cancelled = true; };
  }, [refreshKey]);

  useEffect(() => {
    if (!data || !isRevealed || hasAnimated.current) return;
    hasAnimated.current = true;

    const texts = textRefs.current.filter(Boolean);
    const allWords = [];
    texts.forEach((el) => {
      el.style.opacity = "1";
      allWords.push(...wrapWords(el));
    });
    if (allWords.length) {
      gsap.fromTo(
        allWords,
        { opacity: 0, y: "0.3em" },
        { opacity: 1, y: 0, duration: 0.25, stagger: 0.012, ease: EASE },
      );
    }
  }, [data, isRevealed]);

  // Fade-in on scroll for thumbnail cells (GSAP only — no ScrollTrigger / IO overlay).
  useEffect(() => {
    if (!data || !isRevealed) return;
    // Content refreshes when the tab regains focus; leave cells already shown alone.
    const revealed = revealedCells.current;
    const cells = thumbCellRefs.current.filter((cell) => cell && !revealed.has(cell));
    if (!cells.length) return;

    const vReveal = () => window.innerHeight * 0.9;

    gsap.set(cells, { opacity: 0, pointerEvents: "none" });

    function tick() {
      const vhLine = vReveal();
      cells.forEach((cell) => {
        if (revealed.has(cell)) return;
        const { top, bottom } = cell.getBoundingClientRect();
        if (top <= vhLine && bottom > 0) {
          revealed.add(cell);
          const reveal = () =>
            gsap.to(cell, {
              opacity: 1,
              pointerEvents: "auto",
              duration: 0.8,
              ease: "power2.out",
            });
          // Fade in the picture, not the gap where it is about to appear. Don't
          // wait long, though: a big GIF can start playing while it downloads.
          const img = cell.querySelector("img");
          if (!img || img.complete) reveal();
          else {
            const ready = new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
              setTimeout(resolve, PICTURE_WAIT_MS);
            });
            ready.then(reveal);
          }
        }
      });
    }

    tick();
    window.addEventListener("scroll", tick, { passive: true });
    window.addEventListener("resize", tick);
    return () => {
      window.removeEventListener("scroll", tick);
      window.removeEventListener("resize", tick);
    };
  }, [data, isRevealed]);

  /** Scroll position that brings the first picture just under the navigation. */
  const getGridTop = useCallback(() => {
    const first = thumbCellRefs.current.find(Boolean);
    if (!first) return window.innerHeight;
    const navHeight = document.querySelector("header")?.offsetHeight ?? 0;
    return first.getBoundingClientRect().top + window.scrollY - navHeight - GRID_TOP_GAP_PX;
  }, []);

  const { dateBlock, introBlock, restTextBlocks, thumbnails, rowPattern, shiftPattern, layoutRows } = data ?? {};

  // Stable innerHTML objects — React 19 re-applies dangerouslySetInnerHTML when the
  // prop object reference changes, which wipes out DOM modifications made by wrapWords.
  // Memoising keeps the same object across re-renders.
  const textBlockHtml = useMemo(() => {
    if (!data) return {};
    const map = {};
    [data.dateBlock, data.introBlock, ...(data.restTextBlocks || [])].filter(Boolean).forEach((block) => {
      map[block.id] = { __html: block.content?.html };
    });
    return map;
  }, [data]);

  // Date: with `/* dateBlock, */` commented out, the date is hidden. To show: uncomment it and set IntroText to $afterDate={!!dateBlock}.
  const textCells = data
    ? [
        /* dateBlock, */
        introBlock,
        ...restTextBlocks,
      ]
        .filter(Boolean)
        .map((block, i) => {
          const isDate = block.id === dateBlock?.id;
          const isIntro = block.id === introBlock?.id;
          const body = isDate ? (
            <DateBlock dangerouslySetInnerHTML={textBlockHtml[block.id]} />
          ) : isIntro ? (
            <IntroText
              $afterDate={false}
              dangerouslySetInnerHTML={textBlockHtml[block.id]}
            />
          ) : (
            <LargeText dangerouslySetInnerHTML={textBlockHtml[block.id]} />
          );
          const cell = (
            <GridCell
              key={block.id}
              ref={(el) => { textRefs.current[i] = el; }}
              style={{ opacity: 0 }}
              $start={1}
              $span={12}
              $spanMobile={4}
            >
              {body}
            </GridCell>
          );
          return block.id === introBlock?.id ? (
            <IntroWrap key={block.id}>{cell}</IntroWrap>
          ) : (
            cell
          );
        })
    : null;

  const useJsonLayout = !!layoutRows;
  const effectiveRowPattern = useJsonLayout
    ? layoutRows.map((r) => r.spans.length)
    : rowPattern;

  let thumbIdx = 0;
  const thumbnailCells = data
    ? buildRows(thumbnails, effectiveRowPattern).flatMap((row, rowIdx) => {
        let desktopLayouts, tabletLayouts, rowAlign;

        if (useJsonLayout) {
          const template = layoutRows[rowIdx % layoutRows.length];
          desktopLayouts = distributeColumnsFromConfig(template, 12);
          tabletLayouts = distributeColumnsFromConfig(template, 8);
          rowAlign = template.align;
        } else {
          desktopLayouts = distributeColumns(row, 12, rowIdx, shiftPattern);
          tabletLayouts = distributeColumns(row, 8, rowIdx, shiftPattern);
          rowAlign = undefined;
        }

        return row.map(({ channel, subtitle, images }, j) => {
          const refIdx = thumbIdx++;
          return (
            <GridCell
              key={channel.id}
              ref={(el) => { thumbCellRefs.current[refIdx] = el; }}
              $start={desktopLayouts[j].start}
              $span={desktopLayouts[j].span}
              $startTablet={tabletLayouts[j].start}
              $spanTablet={tabletLayouts[j].span}
              $spanMobile={4}
            >
              <ThumbnailItem
                title={getCaption(channel.title)}
                images={images}
                sizes={gridSizes(desktopLayouts[j].span, tabletLayouts[j].span)}
                subtitleHtml={subtitle?.content?.html ?? null}
                align={rowAlign}
                captionGap="0.5rem"
              />
            </GridCell>
          );
        });
      })
    : null;

  return (
    <>
      <LoadingOverlay isLoaded={!!data} onReveal={() => setIsRevealed(true)} />
      {data && (
        <Main ref={mainRef}>
          <CurrentGrid as="div">
            {textCells}
            {thumbnailCells}
          </CurrentGrid>
          <ArrowCursor areaRef={mainRef} getTarget={getGridTop} />
        </Main>
      )}
    </>
  );
}

export default Current;
