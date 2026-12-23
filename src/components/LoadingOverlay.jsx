import { useState, useEffect, useRef } from "react";
import styled from "styled-components";
import scLogo from "../assets/icons/SCLogo.gif";
import { GRID } from "../grid";
import getLoadingImages from "./loadingImages";

/** Time each picture is shown. */
const STEP_MS = 240;
/** Shortest time the logo version stays up. */
const LOGO_MIN_MS = 1000;
/** Show the logo if no picture has arrived by then. */
const LOGO_DELAY_MS = 1200;
/** On slow connections, stop waiting for pictures once the page is ready. */
const PICTURES_MAX_MS = 5000;
const FADE_MS = 350;

/** The pictures play once per visit; moving between pages shows the logo. */
let picturesPlayed = false;

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: white;
  opacity: ${(p) => (p.$fading ? 0 : 1)};
  transition: opacity ${FADE_MS}ms ease;
  pointer-events: ${(p) => (p.$fading ? "none" : "auto")};
`;

const LogoImage = styled.img`
  width: 120px;
  height: 120px;
  object-fit: contain;
  display: block;
`;

const PictureFrame = styled.div`
  position: relative;
  width: min(36vw, 60vh);
  height: min(36vw, 60vh);

  @media ${GRID.MEDIA_MOBILE} {
    width: 66vw;
    height: 66vw;
  }
`;

const Picture = styled.img`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  visibility: ${(p) => (p.$current ? "visible" : "hidden")};
`;

function preload(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(url);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Full-screen loader shown until the page's content is in.
 *
 * onReveal fires when the overlay starts to lift: start page intros there, not
 * when the data arrives, or they play unseen behind it.
 */
function LoadingOverlay({ isLoaded, onReveal }) {
  const [withPictures] = useState(() => !picturesPlayed);
  /** Loaded picture URLs, in playing order. */
  const [pictures, setPictures] = useState([]);
  /** How many pictures will play; null until the list is known. */
  const [total, setTotal] = useState(withPictures ? null : 0);
  /** Pictures shown so far; keeps counting if they loop while content loads. */
  const [shown, setShown] = useState(0);
  const [elapsed, setElapsed] = useState({ logoMin: false, logoDelay: false, max: false });
  const [picturesDone, setPicturesDone] = useState(false);
  const [removed, setRemoved] = useState(false);

  const onRevealRef = useRef(onReveal);
  useEffect(() => {
    onRevealRef.current = onReveal;
  });

  useEffect(() => {
    const mark = (key, ms) =>
      setTimeout(() => setElapsed((prev) => ({ ...prev, [key]: true })), ms);
    const timers = [
      mark("logoMin", LOGO_MIN_MS),
      mark("logoDelay", LOGO_DELAY_MS),
      mark("max", PICTURES_MAX_MS),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!withPictures) return;
    let cancelled = false;

    async function load() {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const urls = (await getLoadingImages()).slice(0, reduceMotion ? 1 : undefined);
      if (cancelled) return;
      setTotal(urls.length);

      // Download together, reveal in order.
      const loads = urls.map(preload);
      for (const load of loads) {
        const url = await load;
        if (cancelled) return;
        if (url) setPictures((prev) => [...prev, url]);
        else setTotal((n) => n - 1);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [withPictures]);

  const count = pictures.length;
  const allIn = total !== null && count === total;
  const canLeave =
    isLoaded &&
    (total !== null && total <= 1 ? elapsed.logoMin : picturesDone || elapsed.max);

  // At the end of each turn: leave if the page is ready and every picture has
  // had its turn, otherwise show the next one (looping while content loads).
  useEffect(() => {
    if (canLeave || count === 0) return;
    const playedAll = allIn && shown >= count;
    const hasNext = shown < count || (allIn && count > 1);
    if (!hasNext) return;
    const timer = setTimeout(
      () => (playedAll && isLoaded ? setPicturesDone(true) : setShown((n) => n + 1)),
      shown === 0 ? 0 : STEP_MS,
    );
    return () => clearTimeout(timer);
  }, [canLeave, count, allIn, shown, isLoaded]);

  useEffect(() => {
    if (!canLeave) return;
    picturesPlayed = true;
    onRevealRef.current?.();
    const timer = setTimeout(() => setRemoved(true), FADE_MS);
    return () => clearTimeout(timer);
  }, [canLeave]);

  if (removed) return null;

  const showLogo = total === 0 || (shown === 0 && elapsed.logoDelay);

  return (
    <Overlay $fading={canLeave} aria-hidden>
      {showLogo ? (
        <LogoImage src={scLogo} alt="" />
      ) : (
        <PictureFrame>
          {pictures.map((url, i) => (
            <Picture key={url} src={url} alt="" $current={shown > 0 && i === (shown - 1) % count} />
          ))}
        </PictureFrame>
      )}
    </Overlay>
  );
}

export default LoadingOverlay;
