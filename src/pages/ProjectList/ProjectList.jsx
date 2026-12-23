import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import styled, { css } from "styled-components";
import gsap from "gsap";
import {
  getChannelContentsByTitle,
  fetchAllChannelContents,
  useArenaRefresh,
} from "../../arena";
import { Grid, GridCell, GRID } from "../../grid";
import { typeSmallList, typeSmallListGridRowMargin } from "../../styles";
import { getPicture, preloadPicture } from "../../pictures";
import CursorPreview, { PREVIEW_SIZES } from "./CursorPreview";
import LoadingOverlay from "../../components/LoadingOverlay";

// ─── Helpers ─────────────────────────────────────────────

function findByTitle(items, title) {
  const t = title.toLowerCase();
  return items.find((item) => item.title?.toLowerCase() === t) ?? null;
}

function parseProjectName(channelTitle) {
  if (channelTitle.startsWith("→")) {
    const after = channelTitle.slice(1).trim();
    return after || channelTitle.trim();
  }
  return channelTitle.trim();
}

function getPlainText(block) {
  if (!block) return "";
  if (block.content?.plain) return block.content.plain.trim();
  if (block.content?.html)
    return block.content.html.replace(/<[^>]*>/g, "").trim();
  return "";
}

/** Remove trailing unit tokens so we can parse the numeric part. */
function stripSizeSuffix(raw) {
  return (raw ?? "")
    .replace(/\s*sqm\.?$/i, "")
    .replace(/\s*m\s*²\s*$/i, "")
    .replace(/\s*m2\s*$/i, "")
    .replace(/\s*s\.?f\.?\s*$/i, "")
    .replace(/\s*sq\.?\s*ft\.?\s*$/i, "")
    .replace(/\s*sf\s*$/i, "")
    .trim();
}

/** Leading numeric value (commas / inner spaces allowed). */
function parseSizeNumber(raw) {
  const stripped = stripSizeSuffix((raw ?? "").trim());
  if (!stripped) return NaN;
  const match = stripped.match(/^[\d,.\s]+/);
  if (!match) return NaN;
  const n = parseFloat(match[0].replace(/,/g, "").replace(/\s/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

const SQ_M_TO_SQ_FT = 10.76391041671;

/**
 * Square feet for display + sort. If the string clearly indicates m² / sqm, convert; otherwise treat the number as s.f.
 */
function sizeToSqFt(raw) {
  const rawStr = (raw ?? "").trim();
  const n = parseSizeNumber(rawStr);
  if (!Number.isFinite(n)) return null;
  const isMetric = /\bsqm\b|sq\.?\s*m\.?|m\s*²|\bm2\b/i.test(rawStr);
  if (isMetric) return n * SQ_M_TO_SQ_FT;
  return n;
}

/**
 * List + preview size label.
 * - Numeric values are normalized to s.f.
 * - Non-numeric labels (e.g. LRG / M / SML) are shown as authored.
 */
function formatSizeSf(raw) {
  const rawStr = (raw ?? "").trim();
  if (!rawStr) return "";
  const sqft = sizeToSqFt(raw);
  if (sqft == null) return rawStr;
  const rounded = Math.round(sqft);
  return `${rounded.toLocaleString("en-US")}\u00A0s.f.`;
}

function sortProjects(projects, sortBy, sortDir) {
  const sorted = [...projects];
  const compareWithDir = (cmp) => (sortDir === "desc" ? -cmp : cmp);
  switch (sortBy) {
    case "project":
      return sorted.sort((a, b) => compareWithDir(a.name.localeCompare(b.name)));
    case "client":
    case "sector":
      return sorted.sort((a, b) => {
        // Projects without one go last, whichever way the list runs.
        if (!a[sortBy] !== !b[sortBy]) return a[sortBy] ? -1 : 1;
        return compareWithDir(a[sortBy].localeCompare(b[sortBy])) || a.name.localeCompare(b.name);
      });
    case "size":
      return sorted.sort((a, b) => {
        const av = sizeToSqFt(a.size);
        const bv = sizeToSqFt(b.size);
        const aOk = av != null;
        const bOk = bv != null;
        if (aOk && bOk) return compareWithDir(av - bv);
        if (!aOk && !bOk) {
          return compareWithDir((a.size || "").localeCompare(b.size || ""));
        }
        return aOk ? -1 : 1;
      });
    default:
      return sorted;
  }
}

// ─── Styled components ───────────────────────────────────

const Page = styled.main``;

// ─── List (subgrid: columns snap to site grid tracks) ─

/** The list uses the site grid: 12 columns, 8 on tablets, 4 on phones. */
const listColumn = (desktop, tablet, mobile) => css`
  grid-column: ${desktop};
  @media ${GRID.MEDIA_TABLET} { grid-column: ${tablet}; }
  @media ${GRID.MEDIA_MOBILE} { grid-column: ${mobile}; }
`;

const listColProject = listColumn("1 / span 4", "1 / span 3", "1 / span 2");
const listColClient = listColumn("5 / span 4", "4 / span 2", "3 / span 1");
const listColSector = listColumn("9 / span 2", "6 / span 2", "1 / span 2");
const listColSize = listColumn("11 / span 2", "8 / span 1", "4 / span 1");

const ListContainer = styled.div`
  display: grid;
  grid-template-columns: repeat(${GRID.COLUMNS}, 1fr);
  column-gap: ${GRID.GAP}px;
  width: 100%;
  min-width: 0;

  @media ${GRID.MEDIA_TABLET} {
    grid-template-columns: repeat(${GRID.COLUMNS_TABLET}, 1fr);
    column-gap: ${GRID.GAP_TABLET};
  }

  @media ${GRID.MEDIA_MOBILE} {
    grid-template-columns: repeat(${GRID.COLUMNS_MOBILE}, 1fr);
    column-gap: ${GRID.GAP_MOBILE};
  }
`;

const SortArrow = styled.svg.attrs({
  viewBox: "0 0 233.2 244.42",
  "aria-hidden": true,
  focusable: "false",
})`
  display: inline-block;
  height: 1rem;
  width: 1.25rem;
  fill: currentColor;
  transform: ${(p) => (p.$dir === "asc" ? "rotate(-90deg)" : "rotate(90deg)")};
  opacity: 0;
  transition: transform 0.12s ease, opacity 0.12s ease;
`;

const HeaderButton = styled.button`
  ${typeSmallList}
  font-weight: 400;
  background: none;
  border: none;
  padding: 0;
  padding-bottom: 1.5rem;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  justify-content: flex-start;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: rgb(0, 0, 0);
  transition: color 0.12s;
  cursor: pointer;

  &:hover {
    color: rgb(0, 0, 0);
  }

  @media ${GRID.MEDIA_LARGE} {
    padding-bottom: 2.25rem;
  }

  &:hover ${SortArrow},
  &:focus-visible ${SortArrow} {
    opacity: 1;
  }
`;

const Cell = styled.div`
  ${typeSmallList}
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
`;

const SizeCell = styled(Cell)`
  text-align: right;
`;

/** Counteract `typeSmallList` uppercase so "s.f." stays mixed case. */
const NoUppercase = styled.span`
  text-transform: none;
`;

const SizeHeaderButton = styled(HeaderButton)`
  justify-content: flex-end;
  text-align: right;
`;

const HeaderProject = styled(HeaderButton)`
  ${listColProject}
`;

const HeaderClient = styled(HeaderButton)`
  ${listColClient}
`;

/** On phones the sector sits under the project name, without a heading. */
const HeaderSector = styled(HeaderButton)`
  ${listColSector}
  @media ${GRID.MEDIA_MOBILE} { display: none; }
`;

const HeaderSize = styled(SizeHeaderButton)`
  ${listColSize}
`;

const ListCellProject = styled(Cell)`
  ${listColProject}
`;

const ListCellClient = styled(Cell)`
  ${listColClient}
`;

const ListCellSector = styled(Cell)`
  ${listColSector}
  @media ${GRID.MEDIA_MOBILE} {
    grid-row: 2;
    opacity: 0.5;
  }
`;

const ListCellSize = styled(SizeCell)`
  ${listColSize}
`;

const ListRow = styled.div`
  ${typeSmallListGridRowMargin}
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  cursor: pointer;
  padding: 0;
  transition: color 0.15s ease;
  color: ${(p) => (p.$dimmed ? "var(--color-muted-light)" : "inherit")};

  ${ListCellProject},
  ${ListCellClient},
  ${ListCellSector},
  ${ListCellSize} {
    color: inherit;
  }
`;

const SortArrowIcon = ({ active, dir }) => (
  <SortArrow $dir={active ? dir : "asc"}>
    <polygon points="210.79 116.8 109.85 15.85 98.98 26.72 180.88 108.62 178.31 108.39 20.87 108.39 20.87 125.21 178.31 125.21 180.88 124.99 98.98 206.89 109.85 217.75 210.79 116.8 210.79 116.8" />
  </SortArrow>
);

// ─── Component ───────────────────────────────────────────

function ProjectList() {
  const [projects, setProjects] = useState(null);
  const [isRevealed, setIsRevealed] = useState(false);
  const [sortBy, setSortBy] = useState("client");
  const [sortDir, setSortDir] = useState("asc");
  const [hoveredProject, setHoveredProject] = useState(null);

  const rowsRef = useRef([]);
  const hasAnimated = useRef(false);
  const listRef = useRef(null);

  const sorted = useMemo(
    () => (projects ? sortProjects(projects, sortBy, sortDir) : null),
    [projects, sortBy, sortDir],
  );

  const handleSortClick = useCallback((key) => {
    if (sortBy === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(key);
    setSortDir("asc");
  }, [sortBy]);

  const refreshKey = useArenaRefresh();

  useEffect(() => {
    let cancelled = false;
    const skipCache = refreshKey > 0;

    async function load() {
      const contents = await getChannelContentsByTitle("Page / Project List", undefined, { skipCache });

      const projectChannels = contents.filter(
        (item) =>
          item.type === "Channel" &&
          typeof item.title === "string" &&
          item.title.startsWith("→"),
      );

      const loaded = await Promise.all(
        projectChannels.map(async (channel) => {
          const slug = channel.slug ?? String(channel.id);
          const channelContents = await fetchAllChannelContents(slug, { skipCache });

          if (import.meta.env.DEV) {
            console.log("[ProjectList] channel:", channel.title, {
              slug,
              totalBlocks: channelContents.length,
              titles: channelContents.map((b) => b.title),
            });
          }

          const name = parseProjectName(channel.title);
          const client = getPlainText(findByTitle(channelContents, "Client"));
          const scope = getPlainText(findByTitle(channelContents, "Scope"));
          const architect = getPlainText(findByTitle(channelContents, "Architect"));
          const year = getPlainText(findByTitle(channelContents, "Year"));
          const size = getPlainText(findByTitle(channelContents, "Size"));
          const sector = getPlainText(findByTitle(channelContents, "Sector"));

          const imageBlock = findByTitle(channelContents, "Thumbnail")
            ?? findByTitle(channelContents, "Image")
            ?? channelContents.find((b) => b.image);
          const picture = getPicture(imageBlock);

          return { id: channel.id, name, client, scope, architect, year, size, sector, picture };
        }),
      );

      if (!cancelled) {
        // Previews appear on hover, so have them ready. Phones don't show them.
        if (!window.matchMedia(GRID.MEDIA_MOBILE).matches) {
          loaded.forEach(({ picture }) => preloadPicture(picture, PREVIEW_SIZES));
        }
        setProjects(loaded);
      }
    }

    load().catch((err) => console.error("ProjectList: fetch failed", err));
    return () => { cancelled = true; };
  }, [refreshKey]);

  useEffect(() => {
    if (!sorted || !isRevealed || hasAnimated.current) return;
    hasAnimated.current = true;

    const rows = rowsRef.current.filter(Boolean);
    if (rows.length) {
      gsap.fromTo(
        rows,
        { opacity: 0, y: 6 },
        {
          opacity: 1,
          y: 0,
          duration: 0.35,
          stagger: 0.025,
          ease: "cubic-bezier(0.1,0.7,0.5,1)",
        },
      );
    }
  }, [sorted, isRevealed]);

  /** The column appears once a project has a sector set in the CMS. */
  const hasSectors = sorted?.some(({ sector }) => sector);

  const sortHeader = (key) => ({
    type: "button",
    "aria-pressed": sortBy === key,
    onClick: () => handleSortClick(key),
  });
  const arrow = (key) => <SortArrowIcon active={sortBy === key} dir={sortDir} />;

  return (
    <>
    <LoadingOverlay isLoaded={!!sorted} onReveal={() => setIsRevealed(true)} />
    {sorted && <Page>
      <Grid as="div">
        <GridCell $start={1} $span={12} $startTablet={1} $spanTablet={8} $spanMobile={4}>
          <ListContainer ref={listRef}>
            <HeaderProject {...sortHeader("project")}>Project{arrow("project")}</HeaderProject>
            <HeaderClient {...sortHeader("client")}>Client{arrow("client")}</HeaderClient>
            {hasSectors && (
              <HeaderSector {...sortHeader("sector")}>Sector{arrow("sector")}</HeaderSector>
            )}
            <HeaderSize {...sortHeader("size")}>{arrow("size")}Size</HeaderSize>

            {sorted.map((project, i) => (
              <ListRow
                key={project.id}
                ref={(el) => { rowsRef.current[i] = el; }}
                style={{ opacity: 0 }}
                $dimmed={hoveredProject != null && hoveredProject.id !== project.id}
                onMouseEnter={() => setHoveredProject(project)}
                onMouseLeave={() => setHoveredProject(null)}
              >
                <ListCellProject>{project.name}</ListCellProject>
                <ListCellClient>{project.client}</ListCellClient>
                {project.sector && <ListCellSector>{project.sector}</ListCellSector>}
                <ListCellSize>
                  <NoUppercase>{formatSizeSf(project.size)}</NoUppercase>
                </ListCellSize>
              </ListRow>
            ))}
          </ListContainer>
        </GridCell>
      </Grid>
      <CursorPreview project={hoveredProject} areaRef={listRef} />
    </Page>}
    </>
  );
}

export default ProjectList;
