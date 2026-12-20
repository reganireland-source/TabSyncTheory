// "deno task test" to run this test

import { assertEquals } from "jsr:@std/assert@^1.0.17";
import * as path from "@std/path";

// The data folder has to be set before the code that reads it is loaded
const tempDir = await Deno.makeTempDir();
Deno.env.set("DATA_DIR", tempDir);
const { getLayout, parseLayoutMode, resetLayout, saveLayout } = await import("./layout.ts");

const songDir = path.join(tempDir, "tabs", "1");
await Deno.mkdir(songDir, { recursive: true });

const layoutOf = (...ids: string[]) => ({ widgets: ids.map((id, i) => ({ id, x: i, y: 0, w: 4, h: 6 })), hidden: [] });

Deno.test("layout: unknown or missing modes mean learn", () => {
    assertEquals(parseLayoutMode(undefined), "learn");
    assertEquals(parseLayoutMode("nonsense"), "learn");
    assertEquals(parseLayoutMode("perform"), "perform");
    assertEquals(parseLayoutMode("learn"), "learn");
});

Deno.test("layout: each mode keeps its own arrangement", async () => {
    assertEquals(await getLayout("1", "learn"), null);
    assertEquals(await getLayout("1", "perform"), null);

    await saveLayout("1", layoutOf("tab", "chords"), "learn");
    await saveLayout("1", layoutOf("tab", "nextLyric"), "perform");
    assertEquals((await getLayout("1", "learn"))!.widgets.map((w) => w.id), ["tab", "chords"]);
    assertEquals((await getLayout("1", "perform"))!.widgets.map((w) => w.id), ["tab", "nextLyric"]);

    // Resetting one leaves the other alone
    await resetLayout("1", "perform");
    assertEquals(await getLayout("1", "perform"), null);
    assertEquals((await getLayout("1", "learn"))!.widgets.length, 2);
    await resetLayout("1", "learn");
    assertEquals(await getLayout("1", "learn"), null);
});

Deno.test("layout: a layout saved before there were modes is the learn layout, and is replaced by the first save", async () => {
    await Deno.writeTextFile(path.join(songDir, "layout.json"), JSON.stringify(layoutOf("tab", "key")));
    assertEquals((await getLayout("1", "learn"))!.widgets.map((w) => w.id), ["tab", "key"]);
    assertEquals(await getLayout("1", "perform"), null); // not borrowed by the other mode

    await saveLayout("1", layoutOf("tab", "lyrics"), "learn");
    assertEquals((await getLayout("1", "learn"))!.widgets.map((w) => w.id), ["tab", "lyrics"]);
    assertEquals(await Deno.stat(path.join(songDir, "layout.json")).then(() => true, () => false), false);
});

Deno.test("layout: widgets switched off keep the place they had", async () => {
    const layout = { ...layoutOf("tab"), hidden: [{ id: "key", x: 6, y: 0, w: 6, h: 5 }] };
    await saveLayout("1", layout, "perform");
    assertEquals((await getLayout("1", "perform"))!.hidden, layout.hidden);

    // A file written before this existed has none
    await Deno.writeTextFile(path.join(songDir, "layout.learn.json"), JSON.stringify({ widgets: [{ id: "tab", x: 0, y: 0, w: 8, h: 8 }] }));
    assertEquals((await getLayout("1", "learn"))!.hidden, []);
});

Deno.test("layout: reset removes an old single-file layout too", async () => {
    await Deno.writeTextFile(path.join(songDir, "layout.json"), JSON.stringify(layoutOf("tab")));
    await resetLayout("1", "learn");
    assertEquals(await getLayout("1", "learn"), null);
});
