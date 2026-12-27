import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';

/**
 * Measures the active tab/segment button inside a relative container and returns
 * sub-pixel coordinates for an Apple iOS 26 Sliding Glass Lens indicator.
 * Works identically in RTL (fa/ku) and LTR (en) via getBoundingClientRect().
 */
export function useSlidingLens(activeId, depsKey = '') {
  const containerRef = useRef(null);
  const itemRefs = useRef(new Map());
  const hasMeasuredRef = useRef(false);
  const [lens, setLens] = useState({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    visible: false,
    animated: false
  });

  const setItemRef = useCallback(
    (id) => (node) => {
      if (node) {
        itemRefs.current.set(id, node);
      } else {
        itemRefs.current.delete(id);
      }
    },
    []
  );

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeEl = itemRefs.current.get(activeId);
    if (!container || !activeEl) return;

    const cRect = container.getBoundingClientRect();
    const iRect = activeEl.getBoundingClientRect();
    if (cRect.width === 0 || iRect.width === 0) return;

    const nextX = Math.round((iRect.left - cRect.left - container.clientLeft) * 100) / 100;
    const nextY = Math.round((iRect.top - cRect.top - container.clientTop) * 100) / 100;
    const nextW = Math.round(iRect.width * 100) / 100;
    const nextH = Math.round(iRect.height * 100) / 100;

    const wasMeasured = hasMeasuredRef.current;
    hasMeasuredRef.current = true;

    setLens((prev) => {
      if (
        prev.visible &&
        prev.x === nextX &&
        prev.y === nextY &&
        prev.width === nextW &&
        prev.height === nextH
      ) {
        return prev;
      }
      return {
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
        visible: true,
        animated: wasMeasured
      };
    });

    if (!wasMeasured) {
      requestAnimationFrame(() => {
        setLens((prev) => (prev.visible && !prev.animated ? { ...prev, animated: true } : prev));
      });
    }
  }, [activeId]);

  useLayoutEffect(() => {
    measure();
  }, [measure, depsKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(container);
      const activeEl = itemRefs.current.get(activeId);
      if (activeEl) ro.observe(activeEl);
    }

    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(measure).catch(() => {});
    }

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [measure, activeId, depsKey]);

  return { containerRef, setItemRef, lens };
}
