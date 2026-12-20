import * as path from "@std/path";
import * as z from "zod";
import { tabDir } from "./util.ts";

/**
 * Where each widget sits on a song's page. The grid unit is a column/row cell, so the same layout works at any
 * screen size. Widget ids are defined by the frontend registry; unknown ids are ignored there, so old files stay valid.
 *
 * A song has one layout per mode: "learn" for studying a song, "perform" for playing it.
 */
const PlacedWidget = z.object({
    id: z.string().min(1).max(64),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    w: z.number().int().min(1),
    h: z.number().int().min(1),
});

export const LayoutSchema = z.object({
    widgets: z.array(PlacedWidget).max(64),
    // Widgets switched off, with the place they had, so switching one back on can return it there
    hidden: z.array(PlacedWidget).max(64).default([]),
});
export type Layout = z.infer<typeof LayoutSchema>;

export const LAYOUT_MODES = ["learn", "perform"] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];

/** The mode named in a request, or "learn" if it names none or an unknown one. */
export function parseLayoutMode(value: string | undefined): LayoutMode {
    return (LAYOUT_MODES as readonly string[]).includes(value ?? "") ? (value as LayoutMode) : "learn";
}

function layoutPath(id: string, mode: LayoutMode): string {
    return path.join(tabDir, id, `layout.${mode}.json`);
}

// Before there were modes, a song had a single layout.json. It is the learn layout.
function legacyPath(id: string): string {
    return path.join(tabDir, id, "layout.json");
}

async function read(file: string): Promise<Layout | null> {
    try {
        return LayoutSchema.parse(JSON.parse(await Deno.readTextFile(file)));
    } catch {
        return null;
    }
}

/** The saved layout for a mode, or null while the song still uses the default. */
export async function getLayout(id: string, mode: LayoutMode = "learn"): Promise<Layout | null> {
    return (await read(layoutPath(id, mode))) ?? (mode === "learn" ? await read(legacyPath(id)) : null);
}

export async function saveLayout(id: string, layout: Layout, mode: LayoutMode = "learn"): Promise<void> {
    await Deno.writeTextFile(layoutPath(id, mode), JSON.stringify(layout, null, 2));
    if (mode === "learn") {
        await Deno.remove(legacyPath(id)).catch(() => {}); // superseded by the file just written
    }
}

/** Back to the default for one mode. */
export async function resetLayout(id: string, mode: LayoutMode = "learn"): Promise<void> {
    await Deno.remove(layoutPath(id, mode)).catch(() => {});
    if (mode === "learn") {
        await Deno.remove(legacyPath(id)).catch(() => {});
    }
}
