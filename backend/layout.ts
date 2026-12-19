import * as path from "@std/path";
import * as z from "zod";
import { tabDir } from "./util.ts";

/**
 * Where each widget sits on a song's page. The grid unit is a column/row cell,
 * so the same layout works at any screen size. Widget ids are defined by the
 * frontend registry; unknown ids are ignored there, so old files stay valid.
 */
export const LayoutSchema = z.object({
    widgets: z.array(z.object({
        id: z.string().min(1).max(64),
        x: z.number().int().min(0),
        y: z.number().int().min(0),
        w: z.number().int().min(1),
        h: z.number().int().min(1),
    })).max(64),
});
export type Layout = z.infer<typeof LayoutSchema>;

function layoutPath(id: string): string {
    return path.join(tabDir, id, "layout.json");
}

/** The saved layout, or null when the song still uses the default. */
export async function getLayout(id: string): Promise<Layout | null> {
    try {
        return LayoutSchema.parse(JSON.parse(await Deno.readTextFile(layoutPath(id))));
    } catch {
        return null;
    }
}

export async function saveLayout(id: string, layout: Layout): Promise<void> {
    await Deno.writeTextFile(layoutPath(id), JSON.stringify(layout, null, 2));
}

export async function resetLayout(id: string): Promise<void> {
    await Deno.remove(layoutPath(id)).catch(() => {});
}
