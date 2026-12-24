import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RACE_HOTKEYS,
  hotkeyAllowed,
  isEditableTarget,
  isGuardedTarget,
  resolveEscapeAction,
} from "../src/focus-guard.js";

test("guarded targets include every input type, textarea, select and button", () => {
  for (const type of [
    "text",
    "search",
    "email",
    "password",
    "number",
    "range",
    "checkbox",
    "radio",
    "button",
    "submit",
    "file",
    "date",
    "color",
  ]) {
    assert.equal(isGuardedTarget({ tagName: "INPUT", type }), true, `input ${type}`);
  }
  assert.equal(isGuardedTarget({ tagName: "input" }), true);
  assert.equal(isGuardedTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isGuardedTarget({ tagName: "SELECT" }), true);
  assert.equal(isGuardedTarget({ tagName: "BUTTON" }), true);
  assert.equal(isEditableTarget({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isEditableTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isEditableTarget({ tagName: "SELECT" }), true);
});

test("anchors are guarded only when they carry an href", () => {
  assert.equal(
    isGuardedTarget({
      tagName: "A",
      hasAttribute: (name) => name === "href",
    }),
    true
  );
  assert.equal(
    isGuardedTarget({
      tagName: "A",
      getAttribute: (name) => (name === "href" ? "/docs" : null),
    }),
    true
  );
  assert.equal(isGuardedTarget({ tagName: "A", href: "https://example.test" }), true);
  assert.equal(
    isGuardedTarget({
      tagName: "A",
      hasAttribute: () => false,
    }),
    false
  );
  assert.equal(isGuardedTarget({ tagName: "A" }), false);
  assert.equal(isEditableTarget({ tagName: "A", href: "/x" }), false);
});

test("role=button is guarded via attribute or reflected property", () => {
  assert.equal(
    isGuardedTarget({
      tagName: "DIV",
      getAttribute: (name) => (name === "role" ? "button" : null),
    }),
    true
  );
  assert.equal(isGuardedTarget({ tagName: "SPAN", role: "BUTTON" }), true);
  assert.equal(
    isGuardedTarget({
      tagName: "DIV",
      getAttribute: (name) => (name === "role" ? "slider" : null),
    }),
    false
  );
  assert.equal(isGuardedTarget({ tagName: "DIV", role: "presentation" }), false);
});

test("contenteditable attribute values and isContentEditable are guarded", () => {
  for (const value of ["", "true", "plaintext-only", "TRUE", "Plaintext-Only"]) {
    assert.equal(
      isGuardedTarget({
        tagName: "DIV",
        contentEditable: value,
        isContentEditable: false,
      }),
      true,
      `contentEditable=${JSON.stringify(value)}`
    );
  }
  assert.equal(
    isGuardedTarget({
      tagName: "DIV",
      getAttribute: (name) => (name === "contenteditable" ? "true" : null),
    }),
    true
  );
  assert.equal(
    isGuardedTarget({
      tagName: "DIV",
      contentEditable: "false",
      isContentEditable: false,
    }),
    false
  );
  assert.equal(isGuardedTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isGuardedTarget({ tagName: "DIV", contentEditable: "inherit" }), false);
  assert.equal(isEditableTarget({ tagName: "DIV", isContentEditable: true }), true);
});

test("null, undefined and plain objects are not guarded", () => {
  assert.equal(isGuardedTarget(null), false);
  assert.equal(isGuardedTarget(undefined), false);
  assert.equal(isGuardedTarget({}), false);
  assert.equal(isGuardedTarget({ tagName: "DIV" }), false);
  assert.equal(isGuardedTarget({ tagName: "BODY" }), false);
  assert.equal(isGuardedTarget("input"), false);
  assert.equal(isGuardedTarget(42), false);
  assert.equal(isEditableTarget(null), false);
  assert.equal(isEditableTarget({ tagName: "DIV" }), false);
});

test("throwing property access is handled safely and fails closed", () => {
  const throwingTag = {
    get tagName() {
      throw new Error("blocked tagName");
    },
  };
  assert.equal(isGuardedTarget(throwingTag), true);
  assert.equal(isEditableTarget(throwingTag), true);

  const throwingRole = {
    tagName: "DIV",
    getAttribute(name) {
      if (name === "role") throw new Error("blocked role");
      return null;
    },
  };
  assert.equal(isGuardedTarget(throwingRole), true);

  const throwingContentEditable = {
    tagName: "DIV",
    get contentEditable() {
      throw new Error("blocked contentEditable");
    },
  };
  assert.equal(isGuardedTarget(throwingContentEditable), true);
  assert.equal(isEditableTarget(throwingContentEditable), true);
});

test("hotkeyAllowed accepts race hotkeys only in active driving context", () => {
  const active = {
    running: true,
    paused: false,
    modalOpen: false,
    guardedFocus: false,
  };
  for (const code of RACE_HOTKEYS) {
    assert.equal(hotkeyAllowed({ ...active, code }), true, `${code} active`);
    assert.equal(hotkeyAllowed({ ...active, code, running: false }), false, `${code} garage`);
    assert.equal(hotkeyAllowed({ ...active, code, paused: true }), false, `${code} paused`);
    assert.equal(hotkeyAllowed({ ...active, code, modalOpen: true }), false, `${code} modal`);
    assert.equal(
      hotkeyAllowed({ ...active, code, guardedFocus: true }),
      false,
      `${code} guarded`
    );
  }
  assert.equal(hotkeyAllowed({ ...active, code: "KeyX" }), false);
  assert.equal(hotkeyAllowed({ ...active }), true);
  assert.equal(hotkeyAllowed({}), false);
});

test("hotkeyAllowed never blocks Escape", () => {
  assert.equal(hotkeyAllowed({ code: "Escape" }), true);
  assert.equal(
    hotkeyAllowed({
      code: "Escape",
      running: false,
      paused: true,
      modalOpen: true,
      guardedFocus: true,
    }),
    true
  );
});

test("resolveEscapeAction closes the topmost overlay before pausing", () => {
  assert.equal(resolveEscapeAction({}), "none");
  assert.equal(resolveEscapeAction({ controlsOpen: true, running: true }), "close-controls");
  assert.equal(resolveEscapeAction({ creditsOpen: true, running: true }), "close-credits");
  assert.equal(resolveEscapeAction({ shareOpen: true, resultsOpen: true }), "close-share");
  assert.equal(resolveEscapeAction({ challengeOpen: true, running: true }), "close-challenge");
  assert.equal(resolveEscapeAction({ careerOpen: true, running: true }), "close-career");
  assert.equal(resolveEscapeAction({ replayActive: true, running: true }), "exit-replay");
  assert.equal(resolveEscapeAction({ photoActive: true, running: true }), "exit-photo");
  assert.equal(resolveEscapeAction({ resultsOpen: true, running: true }), "results-garage");
  assert.equal(resolveEscapeAction({ resultsOpen: true, raceFinished: true }), "results-garage");
  assert.equal(resolveEscapeAction({ running: true }), "toggle-pause");
  assert.equal(resolveEscapeAction({ running: true, paused: true }), "toggle-pause");
  assert.equal(resolveEscapeAction({ running: true, raceFinished: true }), "none");
  assert.equal(resolveEscapeAction({ running: false, paused: true }), "none");
});
