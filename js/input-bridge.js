/**
 * Unified Mouse, Keyboard, and Touch Input Bridge.
 *
 * When WebGPU compositing is active, user input lands on #gpu-canvas, so this
 * bridge accurately scales coordinates and forwards mouse, wheel, keyboard, and
 * touch gestures to the underlying runtime canvas (#runtime-canvas).
 *
 * Touch Gestures (keeps the .exe 100% edge-to-edge with zero visible buttons):
 * - Single tap / drag       -> Left mouse button press / move / release
 * - Long press (450 ms)     -> Right-click context menu
 * - Two-finger vertical drag-> Mouse wheel scroll
 * - Three-finger tap        -> Toggles mobile virtual keyboard
 * - Ctrl + Shift + Escape   -> Exits running .exe and returns to ConcreteWeb search
 */
export function attachInputBridge({
  surfaceEl,
  targetEl,
  touchKbdProxy,
  onExit,
}) {
  const cleanups = [];
  const on = (el, evt, fn, opts) => {
    el.addEventListener(evt, fn, opts);
    cleanups.push(() => el.removeEventListener(evt, fn, opts));
  };

  // Map coordinates from visible surfaceEl onto underlying targetEl's pixel grid
  function mapCoords(clientX, clientY) {
    const sRect = surfaceEl.getBoundingClientRect();
    const tRect = targetEl.getBoundingClientRect();
    const nx = sRect.width ? (clientX - sRect.left) / sRect.width : 0;
    const ny = sRect.height ? (clientY - sRect.top) / sRect.height : 0;
    return {
      clientX: tRect.left + nx * (tRect.width || targetEl.width || window.innerWidth),
      clientY: tRect.top + ny * (tRect.height || targetEl.height || window.innerHeight),
    };
  }

  function dispatchMouse(type, clientX, clientY, button = 0, buttons = 0) {
    const mapped = mapCoords(clientX, clientY);
    targetEl.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: mapped.clientX,
        clientY: mapped.clientY,
        button,
        buttons,
      })
    );
  }

  // Forward Mouse & Wheel events when surfaceEl !== targetEl (WebGPU compositor active)
  if (surfaceEl !== targetEl) {
    for (const evt of ["mousedown", "mouseup", "mousemove", "click", "dblclick", "contextmenu"]) {
      on(surfaceEl, evt, (e) => {
        if (evt === "contextmenu") e.preventDefault();
        dispatchMouse(evt, e.clientX, e.clientY, e.button, e.buttons);
      });
    }

    on(
      surfaceEl,
      "wheel",
      (e) => {
        e.preventDefault();
        const mapped = mapCoords(e.clientX, e.clientY);
        targetEl.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            clientX: mapped.clientX,
            clientY: mapped.clientY,
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
          })
        );
      },
      { passive: false }
    );
  } else {
    on(surfaceEl, "contextmenu", (e) => e.preventDefault());
  }

  // Global Keyboard forwarding + Ctrl+Shift+Escape exit hotkey
  on(window, "keydown", (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === "Escape") {
      e.preventDefault();
      onExit?.();
      return;
    }
    if (surfaceEl !== targetEl && document.activeElement === surfaceEl) {
      targetEl.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: e.key,
          code: e.code,
          keyCode: e.keyCode,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
        })
      );
    }
  });

  on(window, "keyup", (e) => {
    if (surfaceEl !== targetEl && document.activeElement === surfaceEl) {
      targetEl.dispatchEvent(
        new KeyboardEvent("keyup", {
          bubbles: true,
          cancelable: true,
          key: e.key,
          code: e.code,
          keyCode: e.keyCode,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          metaKey: e.metaKey,
        })
      );
    }
  });

  // ---- Touch Input Layer (Tap, Drag, Long-Press Right Click, 2-Finger Scroll, 3-Finger Keyboard) ----
  let longPressTimer = null;
  let rightClicked = false;
  let lastTwoFingerY = null;
  let activeTouchId = null;

  on(
    surfaceEl,
    "touchstart",
    (e) => {
      e.preventDefault();
      surfaceEl.focus();

      if (e.touches.length === 3) {
        // 3-finger tap opens/closes the mobile virtual keyboard cleanly
        clearTimeout(longPressTimer);
        if (document.activeElement === touchKbdProxy) {
          touchKbdProxy.blur();
        } else {
          touchKbdProxy.focus();
        }
        return;
      }

      if (e.touches.length === 2) {
        clearTimeout(longPressTimer);
        lastTwoFingerY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        return;
      }

      if (e.touches.length === 1) {
        const t = e.touches[0];
        activeTouchId = t.identifier;
        rightClicked = false;

        dispatchMouse("mousemove", t.clientX, t.clientY, 0, 0);
        dispatchMouse("mousedown", t.clientX, t.clientY, 0, 1);

        longPressTimer = setTimeout(() => {
          rightClicked = true;
          dispatchMouse("mouseup", t.clientX, t.clientY, 0, 0);
          dispatchMouse("mousedown", t.clientX, t.clientY, 2, 2);
          dispatchMouse("mouseup", t.clientX, t.clientY, 2, 0);
        }, 450);
      }
    },
    { passive: false }
  );

  on(
    surfaceEl,
    "touchmove",
    (e) => {
      e.preventDefault();
      clearTimeout(longPressTimer);

      if (e.touches.length === 2 && lastTwoFingerY !== null) {
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const deltaY = (lastTwoFingerY - midY) * 2;
        lastTwoFingerY = midY;
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const mapped = mapCoords(midX, midY);
        targetEl.dispatchEvent(
          new WheelEvent("wheel", {
            bubbles: true,
            cancelable: true,
            clientX: mapped.clientX,
            clientY: mapped.clientY,
            deltaY,
          })
        );
        return;
      }

      const t = Array.from(e.touches).find((item) => item.identifier === activeTouchId);
      if (t && !rightClicked) {
        dispatchMouse("mousemove", t.clientX, t.clientY, 0, 1);
      }
    },
    { passive: false }
  );

  on(
    surfaceEl,
    "touchend",
    (e) => {
      e.preventDefault();
      clearTimeout(longPressTimer);
      lastTwoFingerY = null;

      const t = Array.from(e.changedTouches).find((item) => item.identifier === activeTouchId);
      if (t && !rightClicked) {
        dispatchMouse("mouseup", t.clientX, t.clientY, 0, 0);
        dispatchMouse("click", t.clientX, t.clientY, 0, 0);
      }
      if (e.touches.length === 0) activeTouchId = null;
    },
    { passive: false }
  );

  // Bridge mobile virtual keyboard text input into synthetic key events
  on(touchKbdProxy, "input", () => {
    const val = touchKbdProxy.value;
    touchKbdProxy.value = "";
    for (const ch of val) {
      targetEl.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: ch }));
      targetEl.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: ch }));
    }
  });

  return () => {
    clearTimeout(longPressTimer);
    for (const fn of cleanups) fn();
  };
}
