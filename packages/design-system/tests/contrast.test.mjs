import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const css = await readFile(new URL("../dist/styles.css", import.meta.url), "utf8");

function token(name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(escapedName + ":\\s*(#[0-9A-Fa-f]{6})"));
  assert.ok(match, "missing CSS token " + name);
  return match[1];
}

function luminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((channel) => parseInt(channel, 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a, b) {
  const left = luminance(a);
  const right = luminance(b);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

test("semantic foreground tokens meet text and UI contrast targets", () => {
  const pairs = [
    ["--tds-color-border-default", "#FFFFFF", 3],
    ["--tds-color-border-default", "#F4F4F4", 3],
    ["--tds-color-disabled-text", "--tds-color-disabled-surface", 4.5],
    ["--tds-color-focus", "#FFFFFF", 3],
    ["--tds-color-focus", "#F4F4F4", 3],
    ["--tds-color-success-text", "--tds-color-success-surface", 4.5],
    ["--tds-color-warning-text", "--tds-color-warning-surface", 4.5],
    ["--tds-color-error-text", "--tds-color-error-surface", 4.5],
    ["--tds-color-info-text", "--tds-color-info-surface", 4.5],
    ["--tds-color-brand", "#FFFFFF", 4.5],
  ];

  for (const [foregroundToken, backgroundToken, minimum] of pairs) {
    const foreground = foregroundToken.startsWith("--") ? token(foregroundToken) : foregroundToken;
    const background = backgroundToken.startsWith("--") ? token(backgroundToken) : backgroundToken;
    assert.ok(contrast(foreground, background) >= minimum, foregroundToken + " on " + backgroundToken);
  }
});

test("approved accent red remains limited to uses meeting normal-text contrast", () => {
  const red = token("--tds-color-brand");
  assert.ok(contrast(red, "#FFFFFF") >= 4.5);
  assert.ok(contrast(red, "#F4F4F4") < 4.5);
});
