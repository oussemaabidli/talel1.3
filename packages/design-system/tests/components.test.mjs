import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as designSystem from "../dist/index.js";

const expectedExports = [
  "Avatar",
  "Button",
  "Card",
  "ConfirmDialog",
  "Dialog",
  "EmptyState",
  "Pagination",
  "Rating",
  "SelectField",
  "Skeleton",
  "StatusBadge",
  "Tabs",
  "TextField",
  "ToastViewport",
];

test("all Phase 1 components are exported", () => {
  for (const name of expectedExports) {
    assert.equal(typeof designSystem[name], "function", name + " should be a function export");
  }
});

test("button exposes its native disabled state", () => {
  const markup = renderToStaticMarkup(createElement(designSystem.Button, { disabled: true }, "Save"));
  assert.match(markup, /disabled/);
  assert.match(markup, /Save/);
});

test("text field associates its label, hint, and error", () => {
  const markup = renderToStaticMarkup(createElement(designSystem.TextField, {
    id: "email",
    label: "Email",
    hint: "Use your account email.",
    error: "Email is required.",
  }));
  assert.match(markup, /for="email"/);
  assert.match(markup, /aria-describedby="email-hint email-error"/);
  assert.match(markup, /aria-invalid="true"/);
});

test("toast viewport is presentational and exposes accessible dismiss controls", () => {
  const dismissed = [];
  const markup = renderToStaticMarkup(createElement(designSystem.ToastViewport, {
    items: [{ id: "one", type: "success", message: "Saved." }],
    onDismiss: (id) => dismissed.push(id),
  }));
  assert.match(markup, /role="status"/);
  assert.match(markup, /Saved\./);
  assert.match(markup, /aria-label="Dismiss notification: Saved\."/);
  assert.deepEqual(dismissed, []);
});

test("dialog renders modal semantics and an accessible close action", () => {
  const markup = renderToStaticMarkup(createElement(designSystem.Dialog, {
    open: true,
    title: "Remove vehicle",
    description: "This cannot be undone.",
    onClose() {},
    children: "Confirm removal?",
  }));
  assert.match(markup, /role="dialog"/);
  assert.match(markup, /aria-modal="true"/);
  assert.match(markup, /aria-labelledby=/);
  assert.match(markup, /aria-describedby=/);
  assert.match(markup, /aria-label="Close dialog"/);
});

test("tabs expose a labelled tablist, selected state, and roving tab stop", () => {
  const markup = renderToStaticMarkup(createElement(designSystem.Tabs, {
    items: [{ id: "requests", label: "Requests", panelId: "requests-panel" }, { id: "orders", label: "Orders" }],
    value: "requests",
    onChange() {},
    label: "Account sections",
  }));
  assert.match(markup, /role="tablist" aria-label="Account sections"/);
  assert.match(markup, /role="tab" aria-selected="true" aria-controls="requests-panel" tabindex="0"/);
  assert.match(markup, /aria-selected="false" tabindex="-1"/);
});

test("interactive rating exposes an oriented radio group and one tab stop", () => {
  const markup = renderToStaticMarkup(createElement(designSystem.Rating, {
    value: 3,
    onChange() {},
    label: "Seller rating",
  }));
  assert.match(markup, /role="radiogroup" aria-label="Seller rating" aria-orientation="horizontal"/);
  assert.equal((markup.match(/tabindex="0"/g) ?? []).length, 1);
  assert.equal((markup.match(/role="radio"/g) ?? []).length, 5);
  assert.match(markup, /aria-checked="true"/);
});

test("published stylesheet contains foundation tokens and reduced-motion rules", async () => {
  const css = await readFile(new URL("../dist/styles.css", import.meta.url), "utf8");
  assert.match(css, /--tds-color-focus/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /@layer talel-design-system/);
});
