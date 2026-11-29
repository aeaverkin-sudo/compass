import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

register(new URL("../../features/contact-collect/voice-reading.alias-hook.mjs", import.meta.url), pathToFileURL("./"));

const { carriedCustomZones } = await import("./card-zones.ts");

test("custom shelves continue in the order they were created, and a later rename wins", () => {
  const zones = carriedCustomZones([
    {
      createdAt: "2026-11-28T10:00:00.000Z",
      rubricOrder: ["position", "extra-1", "extra-2"],
      rubricLabels: { "extra-1": "Spotify", "extra-2": "Press" },
    },
    {
      createdAt: "2026-11-29T10:00:00.000Z",
      rubricOrder: ["position", "extra-1", "extra-3"],
      rubricLabels: { "extra-1": "Playlist", "extra-3": "Awards" },
    },
  ]);
  assert.deepEqual(zones, [
    { id: "extra-1", title: "Playlist" },
    { id: "extra-2", title: "Press" },
    { id: "extra-3", title: "Awards" },
  ]);
});

test("an untitled custom shelf is not carried", () => {
  assert.deepEqual(
    carriedCustomZones([
      { createdAt: "2026-11-28T10:00:00.000Z", rubricOrder: ["extra-1"], rubricLabels: { "extra-1": "  " } },
    ]),
    [],
  );
});
