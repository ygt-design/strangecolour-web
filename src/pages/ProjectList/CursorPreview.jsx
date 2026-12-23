import { useEffect, useLayoutEffect, useRef } from "react";
import styled from "styled-components";
import gsap from "gsap";
import { typeSmallList } from "../../styles";

/** Space between the pointer and the preview, and between it and the window edge. */
const OFFSET_PX = 24;
const EDGE_PX = 16;

/** Preview width; also tells the browser which picture version to fetch. */
export const PREVIEW_SIZES = "min(26vw, 26rem)";

const Panel = styled.div`
  ${typeSmallList}
  position: fixed;
  top: 0;
  left: 0;
  z-index: 50;
  width: ${PREVIEW_SIZES};
  pointer-events: none;

  img {
    display: block;
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 50vh;
  }

  @media (hover: none) { display: none; }
`;

/** White behind the text, so the list doesn't show through it. */
const Details = styled.div`
  width: fit-content;
  background: white;
  padding: 0.4rem 0.5rem 0.4rem 0;

  &:first-child { padding-left: 0.5rem; }
`;

/**
 * The hovered project's picture and details, following the pointer over
 * `areaRef`. Moves to the other side of the pointer near a window edge.
 */
function CursorPreview({ project, areaRef }) {
  const panelRef = useRef(null);
  const pointer = useRef(null);
  const placeRef = useRef(null);

  useEffect(() => {
    const area = areaRef.current;
    const panel = panelRef.current;
    if (!area || !panel) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const follow = { duration: reduceMotion ? 0 : 0.35, ease: "power3.out" };
    const toX = gsap.quickTo(panel, "x", follow);
    const toY = gsap.quickTo(panel, "y", follow);

    placeRef.current = ({ jump = false } = {}) => {
      if (!pointer.current) return;
      const { x, y } = pointer.current;
      const { offsetWidth: w, offsetHeight: h } = panel;
      const fitsRight = x + OFFSET_PX + w + EDGE_PX <= window.innerWidth;
      const left = fitsRight ? x + OFFSET_PX : Math.max(EDGE_PX, x - OFFSET_PX - w);
      const top = Math.max(EDGE_PX, Math.min(y + OFFSET_PX, window.innerHeight - h - EDGE_PX));
      if (jump) {
        // Start where the pointer is instead of gliding in from the last spot.
        toX(left, left);
        toY(top, top);
      } else {
        toX(left);
        toY(top);
      }
    };

    const onMove = (e) => {
      const entering = pointer.current === null;
      pointer.current = { x: e.clientX, y: e.clientY };
      placeRef.current({ jump: entering });
    };
    const onLeave = () => { pointer.current = null; };

    area.addEventListener("mousemove", onMove);
    area.addEventListener("mouseleave", onLeave);
    return () => {
      area.removeEventListener("mousemove", onMove);
      area.removeEventListener("mouseleave", onLeave);
      gsap.killTweensOf(panel);
    };
  }, [areaRef]);

  // Another project can be taller or shorter.
  useLayoutEffect(() => {
    if (project) placeRef.current?.();
  }, [project]);

  const details = project ? [project.year, project.scope, project.architect].filter(Boolean) : [];

  return (
    <Panel ref={panelRef} aria-hidden>
      {project?.picture && (
        <img
          key={project.id}
          {...project.picture}
          sizes={PREVIEW_SIZES}
          alt=""
          onLoad={() => placeRef.current?.()}
        />
      )}
      {details.length > 0 && (
        <Details>
          {details.map((line) => <div key={line}>{line}</div>)}
        </Details>
      )}
    </Panel>
  );
}

export default CursorPreview;
