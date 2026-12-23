import { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import scarrowUrl from "../../assets/SCARROW.svg";

/** At the end of the page, once there is enough page to be worth going back up. */
const BOTTOM_THRESHOLD_PX = 8;
const PAGE_OVERFLOW_MIN_PX = 96;
const MIN_SCROLL_Y_FOR_UP = 160;

/** Things that keep their own cursor and click on the landing screen. */
const OWN_CLICK = "a, button, article";

const Cursor = styled.div`
  position: fixed;
  left: 0;
  top: 0;
  z-index: 20;
  pointer-events: none;
  user-select: none;
  visibility: ${(p) => (p.$direction ? "visible" : "hidden")};
  /* Dark on the page, light over dark text and pictures. */
  mix-blend-mode: difference;

  img {
    display: block;
    filter: invert(1);
    height: clamp(1.5rem, 6vw, 3.5rem);
    width: auto;
    transform: translate(-50%, -50%) rotate(${(p) => (p.$direction === "up" ? -90 : 90)}deg);
  }
`;

function isAtBottom() {
  const { scrollHeight } = document.documentElement;
  return (
    scrollHeight > window.innerHeight + PAGE_OVERFLOW_MIN_PX &&
    window.scrollY >= MIN_SCROLL_Y_FOR_UP &&
    window.scrollY + window.innerHeight >= scrollHeight - BOTTOM_THRESHOLD_PX
  );
}

/**
 * Turns the pointer into an arrow over `areaRef`: down on the first screen, which
 * scrolls to `getTarget()`, and up at the end of the page, which returns to the
 * top. For mouse users only; touch and keyboard scrolling are left alone.
 *
 * The position is written straight to the element, so moving the mouse doesn't
 * re-render the page.
 */
function ArrowCursor({ areaRef, getTarget }) {
  const [direction, setDirection] = useState(null);
  const cursorRef = useRef(null);
  const getTargetRef = useRef(getTarget);
  useEffect(() => {
    getTargetRef.current = getTarget;
  });

  useEffect(() => {
    const area = areaRef.current;
    if (!area || !window.matchMedia("(hover: hover)").matches) return;

    let pointer = null;
    let current = null;

    function directionAt(target) {
      if (!pointer || !area.contains(target)) return null;
      if (isAtBottom()) return "up";
      const onFirstScreen = pointer.y + window.scrollY < window.innerHeight;
      return onFirstScreen && !target.closest(OWN_CLICK) ? "down" : null;
    }

    function update(target) {
      const next = directionAt(target);
      if (pointer) {
        cursorRef.current.style.transform = `translate(${pointer.x}px, ${pointer.y}px)`;
      }
      if (next === current) return;
      current = next;
      area.toggleAttribute("data-arrow-cursor", next !== null);
      setDirection(next);
    }

    const onMove = (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      update(e.target);
    };
    const onLeave = () => {
      pointer = null;
      update(null);
    };
    // The page moves under a still mouse.
    const onScroll = () => {
      if (pointer) update(document.elementFromPoint(pointer.x, pointer.y));
    };
    const onClick = (e) => {
      const selecting = String(window.getSelection()) !== "";
      if (!current || e.button !== 0 || selecting) return;
      e.preventDefault();
      e.stopPropagation();
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const top = current === "up" ? 0 : getTargetRef.current();
      window.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
    };

    area.addEventListener("mousemove", onMove);
    area.addEventListener("mouseleave", onLeave);
    area.addEventListener("click", onClick, true);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      area.removeEventListener("mousemove", onMove);
      area.removeEventListener("mouseleave", onLeave);
      area.removeEventListener("click", onClick, true);
      window.removeEventListener("scroll", onScroll);
      area.removeAttribute("data-arrow-cursor");
    };
  }, [areaRef]);

  return (
    <Cursor ref={cursorRef} $direction={direction} aria-hidden>
      <img src={scarrowUrl} alt="" />
    </Cursor>
  );
}

export default ArrowCursor;
