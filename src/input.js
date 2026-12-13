const DRIVE_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "Space",
]);

export function createInput(handlers = {}) {
  const keys = new Set();
  let padStartPressed = false;

  function onKeyDown(e) {
    if (DRIVE_KEYS.has(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;

    switch (e.code) {
      case "Enter":
        handlers.onStart?.();
        break;
      case "Escape":
        handlers.onPause?.();
        break;
      case "KeyR":
        handlers.onReset?.();
        break;
      case "KeyC":
        handlers.onCamera?.();
        break;
      case "KeyM":
        handlers.onMute?.();
        break;
      case "KeyQ":
        handlers.onQuit?.();
        break;
      default:
        break;
    }
  }

  function onKeyUp(e) {
    if (DRIVE_KEYS.has(e.code)) e.preventDefault();
    keys.delete(e.code);
  }

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => keys.clear());

  function readPad() {
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      const dead = (v) => (Math.abs(v) < 0.12 ? 0 : v);
      const throttle = pad.buttons[7]?.value ?? 0;
      const brake = pad.buttons[6]?.value ?? 0;
      const steer = dead(pad.axes[0] ?? 0);
      const handbrake = Boolean(pad.buttons[0]?.pressed);
      const start = Boolean(pad.buttons[9]?.pressed);
      if (start && !padStartPressed) handlers.onStart?.();
      padStartPressed = start;
      return { throttle, brake, steer, handbrake };
    }
    padStartPressed = false;
    return { throttle: 0, brake: 0, steer: 0, handbrake: false };
  }

  function poll() {
    const pad = readPad();

    const steer =
      (keys.has("KeyA") || keys.has("ArrowLeft") ? -1 : 0) +
      (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0);
    const throttle = keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0;
    const brake = keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0;
    const handbrake = keys.has("Space");

    return {
      throttle: Math.max(throttle, pad.throttle),
      brake: Math.max(brake, pad.brake),
      steer: steer !== 0 ? steer : pad.steer,
      handbrake: handbrake || pad.handbrake,
    };
  }

  return { poll };
}
