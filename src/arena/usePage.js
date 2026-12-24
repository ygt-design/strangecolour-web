import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPage, prefetchPages } from "./client.js";

/** Coming back to the tab checks for new content, at most this often. */
const REFRESH_EVERY_MS = 60 * 1000;

/**
 * A page's content from Are.na: { page, failed, retry }.
 *
 * `page` is null until loaded, and stays the same object when a refresh brings
 * nothing new, so pages can derive from it with useMemo. `failed` is only true
 * while there is nothing to show.
 */
export default function usePage(name) {
  const [page, setPage] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const textRef = useRef("");

  const receive = useCallback((next) => {
    const text = JSON.stringify(next);
    if (text === textRef.current) return;
    textRef.current = text;
    setPage(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchPage(name)
      .then((next) => {
        if (cancelled) return;
        receive(next);
        prefetchPages();
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setFailed(true);
      });
    return () => { cancelled = true; };
  }, [name, attempt, receive]);

  useEffect(() => {
    let cancelled = false;
    let last = Date.now();
    function refresh() {
      if (document.visibilityState !== "visible" || Date.now() - last < REFRESH_EVERY_MS) return;
      last = Date.now();
      fetchPage(name, { skipCache: true })
        .then((next) => { if (!cancelled) receive(next); })
        .catch(() => { /* keep showing what we have */ });
    }
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [name, receive]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  return { page, failed: failed && !page, retry };
}
