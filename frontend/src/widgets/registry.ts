/**
 * Widgets a song page can show. The grid itself lives in WidgetGrid.vue; this
 * file only says what exists and where things go by default. To add a widget:
 * add an entry here, put it in a row of `defaultRows` if it should start on the
 * page, then give Tab.vue a slot with the same id.
 */

export const GRID_COLS = 12;
export const ROW_HEIGHT = 30;
export const GRID_MARGIN = 8;

export interface WidgetDef {
    id: string;
    title: string;
    /** The tab is the page; everything else can be closed and re-added. */
    removable: boolean;
    minW: number;
    minH: number;
    /** Size in grid cells when the widget is (re-)added by hand. A height of 0 means "fill the screen". */
    w: number;
    h: number;
}

export const widgetDefs: WidgetDef[] = [
    { id: "tab", title: "Tab", removable: false, minW: 4, minH: 8, w: 8, h: 0 },
    { id: "lyrics", title: "Lyrics", removable: true, minW: 2, minH: 6, w: 4, h: 0 },
    { id: "key", title: "Key", removable: true, minW: 3, minH: 8, w: 3, h: 12 },
    { id: "legend", title: "Colors", removable: true, minW: 3, minH: 8, w: 3, h: 12 },
    { id: "chords", title: "Chords", removable: true, minW: 4, minH: 8, w: 6, h: 12 },
    { id: "shapes", title: "Chord Shapes", removable: true, minW: 6, minH: 6, w: 12, h: 9 },
];

/**
 * The layout of a song nobody has arranged yet: the harmony widgets tiled across the top
 * (chords, key, colours), the chord shapes in a strip under them, the score and its lyrics beneath.
 * Widths in each row add up to 12.
 */
const defaultRows: { height: number; items: { id: string; w: number }[] }[] = [
    {
        height: 12,
        items: [{ id: "chords", w: 6 }, { id: "key", w: 3 }, { id: "legend", w: 3 }],
    },
    {
        height: 9,
        items: [{ id: "shapes", w: 12 }],
    },
    {
        height: 0, // fill the screen
        items: [{ id: "tab", w: 8 }, { id: "lyrics", w: 4 }],
    },
];

/** vue-grid-layout style item: `i` is the widget id. */
export interface LayoutItem {
    i: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

export function getWidgetDef(id: string): WidgetDef | undefined {
    return widgetDefs.find((d) => d.id === id);
}

/** Rows that fit between the page header and the bottom toolbar. */
export function rowsToFillScreen(): number {
    // Grid starts ~230px down (nav bar + song title + layout bar); the fixed
    // toolbar at the bottom needs ~60px, plus a little breathing room.
    const chrome = 230 + 60 + 20;
    return Math.max(10, Math.floor((window.innerHeight - chrome) / (ROW_HEIGHT + GRID_MARGIN)));
}

function fullHeight(def: WidgetDef): number {
    return def.h > 0 ? def.h : rowsToFillScreen();
}

export function defaultLayout(): LayoutItem[] {
    const items: LayoutItem[] = [];
    let y = 0;
    for (const row of defaultRows) {
        // The score row is never shorter than a few systems, even on a small window
        const height = row.height > 0 ? row.height : Math.max(14, rowsToFillScreen());
        let x = 0;
        for (const { id, w } of row.items) {
            items.push({ i: id, x, y, w, h: height });
            x += w;
        }
        y += height;
    }
    return items;
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * A new item for a widget being added: the first free spot (top to bottom, then
 * left to right) that fits it, or under everything else if there isn't one.
 */
export function newLayoutItem(def: WidgetDef, existing: LayoutItem[]): LayoutItem {
    const h = fullHeight(def);
    const bottom = existing.reduce((max, item) => Math.max(max, item.y + item.h), 0);
    for (let y = 0; y <= bottom; y++) {
        for (let x = 0; x + def.w <= GRID_COLS; x++) {
            const candidate = { i: def.id, x, y, w: def.w, h };
            if (!existing.some((item) => overlaps(candidate, item))) {
                return candidate;
            }
        }
    }
    return { i: def.id, x: 0, y: bottom, w: def.w, h };
}

/**
 * Turn a saved layout into one the grid can show: drop widgets that no longer
 * exist and always keep the tab, so a stale file can never leave a blank page.
 */
export function sanitizeLayout(saved: LayoutItem[]): LayoutItem[] {
    const items = saved.filter((item) => getWidgetDef(item.i));
    if (!items.some((item) => item.i === "tab")) {
        return defaultLayout();
    }
    return items.map((item) => {
        const def = getWidgetDef(item.i)!;
        return {
            ...item,
            w: Math.min(Math.max(item.w, def.minW), GRID_COLS),
            h: Math.max(item.h, def.minH),
        };
    });
}
