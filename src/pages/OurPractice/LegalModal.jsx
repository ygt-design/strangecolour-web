import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styled, { css } from "styled-components";
import CursorArrow from "../../components/CursorArrow";
import { Grid, GridCell, GRID } from "../../grid";
import scarrowUrl from "../../assets/SCARROW.svg";

/** Shown until the "Notes and Legal" block is filled in on Are.na. */
const LEGAL_PHOTO_CREDITS = [
  "Tom Arban — Limberlost Place, The Interchange, 90 Queen West",
  "Name — Project, Project, Project",
  "Name — Project, Project, Project",
  "Name — Project, Project, Project",
];

/** Full viewport layer; scrollable content lives inside. */
const LegalModalRoot = styled.div`
  position: fixed;
  inset: 0;
  z-index: 10050;
  min-height: 100vh;
  min-height: 100dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #000;
  color: #fff;
  outline: none;

  /* The arrow stands in for the pointer, except on links. */
  &[data-arrow-cursor],
  &[data-arrow-cursor] *:not(a, a *) { cursor: none; }

  &:focus-visible {
    outline: 2px solid rgb(255 255 255 / 0.4);
    outline-offset: -2px;
  }
`;

/** Full-height shell; horizontal padding comes from inner <Grid> (same as the rest of the page). */
const LegalModalShell = styled.div`
  box-sizing: border-box;
  min-height: 100%;
  padding-top: calc(3.75rem + 2rem);
  padding-bottom: 4rem;
`;

const LegalModalBackButton = styled.button`
  position: fixed;
  left: ${GRID.PADDING}px;
  bottom: 2.5rem;
  z-index: 10060;
  width: clamp(1.5rem, 4.5vw, 2.4rem);
  height: clamp(1.5rem, 4.5vw, 2.4rem);
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--color-accent-green);
    outline-offset: 4px;
  }

  /* With a mouse, clicking anywhere goes back; the button is for the keyboard. */
  @media (hover: hover) {
    &:not(:focus-visible) { opacity: 0; pointer-events: none; }
  }

  /* On touch screens it is a bar along the top, so text never runs under it. */
  @media (hover: none) {
    top: 0;
    left: 0;
    bottom: auto;
    width: 100%;
    height: 4rem;
    padding: 0 ${GRID.PADDING_TABLET}px;
    background: #000;

    img { width: 1.75rem; }
  }

  @media (hover: none) and ${GRID.MEDIA_MOBILE} { padding: 0 ${GRID.PADDING_MOBILE}px; }
`;

const LegalModalBackArrow = styled.img`
  display: block;
  width: 100%;
  height: auto;
  transform: scaleX(-1);
  filter: invert(1);
`;

/**
 * Notes & Legal sheet — quiet reference layout: sentence case, white on black,
 * comfortable line length feel (~1.5 leading), clear space between blocks.
 */
const LEGAL_MODAL_BLOCK_GAP = "1.1em";
const LEGAL_MODAL_LIST_GAP = "0.35em";

const legalModalCopy = css`
  font-family: inherit;
  font-weight: 400;
  font-size: clamp(1.05rem, 2.15vw, 1.35rem);
  line-height: 1.5;
  color: inherit;
  text-align: left;
  text-transform: none;
  white-space: normal;

  strong,
  b {
    font-weight: 500;
  }
`;

const LegalModalBody = styled.div`
  ${legalModalCopy}
  display: flex;
  flex-direction: column;
  gap: ${LEGAL_MODAL_BLOCK_GAP};
  align-items: stretch;

  p {
    margin: 0;
  }
`;

const LegalModalPhotoLabel = styled.p`
  ${legalModalCopy}
  margin: ${LEGAL_MODAL_BLOCK_GAP} 0 ${LEGAL_MODAL_LIST_GAP} 0;
`;

const LegalModalPhotoList = styled.ul`
  ${legalModalCopy}
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: ${LEGAL_MODAL_LIST_GAP};
`;

const LegalModalPhotoItem = styled.li`
  margin: 0;
`;

/** CMS HTML — same typographic treatment; flex gap registers space between block items. */
const LegalModalRichBody = styled.div`
  ${legalModalCopy}
  display: flex;
  flex-direction: column;
  gap: ${LEGAL_MODAL_BLOCK_GAP};
  align-items: stretch;

  * {
    color: inherit !important;
    background: none !important;
    font-family: inherit !important;
    font-size: inherit !important;
    line-height: inherit !important;
  }

  p {
    margin: 0;
  }

  ul,
  ol {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: ${LEGAL_MODAL_LIST_GAP};
  }

  ul li,
  ol li {
    margin: 0;
    padding: 0;
    text-transform: none;
  }

  a {
    text-decoration: underline;
    text-underline-offset: 0.15em;

    &:hover,
    &:focus-visible {
      color: var(--color-accent-green) !important;
      text-decoration-color: var(--color-accent-green);
    }
  }
`;

// ─── Component ───────────────────────────────────────────

/**
 * Notes and Legal, over the whole page. With a mouse the pointer is a back arrow
 * and a click anywhere returns; touch and keyboard get a back button, and Escape
 * works too. `pointer` is where the mouse was when it opened, so the arrow is
 * there from the start.
 */
function LegalModal({ html, pointer, onClose }) {
  const rootRef = useRef(null);
  const cursorRef = useRef(null);
  const [showArrow, setShowArrow] = useState(false);
  const hasText = (html ?? "").replace(/<[^>]*>/g, "").trim().length > 0;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    rootRef.current.focus();

    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const root = rootRef.current;
    if (!window.matchMedia("(hover: hover)").matches) return;

    const moveTo = (x, y, target) => {
      cursorRef.current.style.transform = `translate(${x}px, ${y}px)`;
      const visible = !target?.closest?.("a, button");
      root.toggleAttribute("data-arrow-cursor", visible);
      setShowArrow(visible);
    };
    const onMove = (e) => moveTo(e.clientX, e.clientY, e.target);
    const onLeave = () => setShowArrow(false);

    if (pointer) moveTo(pointer.x, pointer.y, null);
    root.addEventListener("mousemove", onMove);
    root.addEventListener("mouseleave", onLeave);
    return () => {
      root.removeEventListener("mousemove", onMove);
      root.removeEventListener("mouseleave", onLeave);
    };
  }, [pointer]);

  function handleClick(e) {
    if (!window.matchMedia("(hover: hover)").matches) return;
    const selecting = String(window.getSelection()) !== "";
    if (!selecting && !e.target.closest("a, button")) onClose();
  }

  return createPortal(
    <LegalModalRoot
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Notes and Legal"
      onClick={handleClick}
    >
      <LegalModalBackButton type="button" onClick={onClose} aria-label="Back">
        <LegalModalBackArrow src={scarrowUrl} alt="" aria-hidden />
      </LegalModalBackButton>
      <LegalModalShell>
        <Grid as="div">
          <GridCell $start={1} $span={6} $startTablet={1} $spanTablet={4} $startMobile={1} $spanMobile={4}>
            {hasText ? (
              <LegalModalRichBody dangerouslySetInnerHTML={{ __html: html }} />
            ) : (
              <>
                <LegalModalBody>
                  <p>This website is built with Vite and React.</p>
                  <p>The typeface used is Citerne by FEED Type, Montreal.</p>
                  <p>
                    Unless otherwise credited or noted, all content is © 2018–2026 Strange
                    Colour Inc.
                    <br />
                    All rights reserved.
                  </p>
                  <p>
                    Every reasonable attempt has been made to identify authors and owners of
                    copyrights.
                    <br />
                    Please be in touch if you believe there is an error or omission, or for
                    image usage.
                  </p>
                </LegalModalBody>
                <LegalModalPhotoLabel>Additional select photography provided by:</LegalModalPhotoLabel>
                <LegalModalPhotoList>
                  {LEGAL_PHOTO_CREDITS.map((line) => (
                    <LegalModalPhotoItem key={line}>{line}</LegalModalPhotoItem>
                  ))}
                </LegalModalPhotoList>
              </>
            )}
          </GridCell>
        </Grid>
      </LegalModalShell>
      <CursorArrow ref={cursorRef} direction={showArrow ? "left" : null} />
    </LegalModalRoot>,
    document.body,
  );
}

export default LegalModal;
