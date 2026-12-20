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

// The order here is the order of the switches across the top of the page
export const widgetDefs: WidgetDef[] = [
    { id: "chords", title: "Chords", removable: true, minW: 4, minH: 6, w: 6, h: 10 },
    { id: "key", title: "Key", removable: true, minW: 3, minH: 4, w: 6, h: 5 },
    { id: "legend", title: "Colors", removable: true, minW: 3, minH: 4, w: 6, h: 5 },
    { id: "nextLyric", title: "Next Lyric", removable: true, minW: 4, minH: 3, w: 12, h: 5 },
    { id: "shapes", title: "Chord Shapes", removable: true, minW: 6, minH: 6, w: 12, h: 11 },
    { id: "fretboard", title: "Fretboard", removable: true, minW: 6, minH: 4, w: 12, h: 9 },
    { id: "tab", title: "Tab", removable: false, minW: 4, minH: 8, w: 8, h: 0 },
    { id: "lyrics", title: "Lyrics", removable: true, minW: 2, minH: 6, w: 4, h: 0 },
];

/**
 * A song has two layouts: one for studying it ("learn") and one for playing it ("perform"). Each is saved
 * separately, and each starts from its own default.
 */
export type LayoutMode = "learn" | "perform";

export const layoutModes: { id: LayoutMode; title: string; hint: string }[] = [
    { id: "learn", title: "Learn", hint: "Study layout: the theory, chords and shapes around the tab" },
    { id: "perform", title: "Perform", hint: "Performance layout: what you need in front of you while playing" },
];

interface Row {
    height: number;
    // `h` is a height within the row; `below` puts the widget under the one before it, in the same columns
    items: { id: string; w: number; h?: number; below?: boolean }[];
}

/**
 * The layout of a song nobody has arranged yet: the harmony widgets tiled across the top (chords, key, colours), the
 * line being sung and the chord shapes in strips under them, the score and its lyrics beneath. Widths in each row add
 * up to 12.
 */
const standardRows: Row[] = [
    {
        height: 10,
        items: [{ id: "chords", w: 6 }, { id: "key", w: 6, h: 5 }, { id: "legend", w: 6, h: 5, below: true }],
    },
    {
        height: 5,
        items: [{ id: "nextLyric", w: 12 }],
    },
    {
        height: 11,
        items: [{ id: "shapes", w: 12 }],
    },
    {
        height: 9,
        items: [{ id: "fretboard", w: 12 }],
    },
    {
        height: 0, // fill the screen
        items: [{ id: "tab", w: 8 }, { id: "lyrics", w: 4 }],
    },
];

// For now both modes start from the same arrangement. They are separate entries so that either can be changed
// on its own later without touching the other.
const defaultRows: Record<LayoutMode, Row[]> = {
    learn: standardRows,
    perform: standardRows,
};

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

export function defaultLayout(mode: LayoutMode = "learn"): LayoutItem[] {
    const items: LayoutItem[] = [];
    let y = 0;
    for (const row of defaultRows[mode]) {
        // The score row is never shorter than a few systems, even on a small window
        const height = row.height > 0 ? row.height : Math.max(14, rowsToFillScreen());
        let x = 0;
        let top = y; // where the next widget in this row starts, so a stacked one goes under the last
        let lastW = 0;
        for (const { id, w, h, below } of row.items) {
            const itemH = h ?? height;
            if (below) {
                items.push({ i: id, x: x - lastW, y: top, w: lastW, h: itemH });
            } else {
                top = y;
                items.push({ i: id, x, y, w, h: itemH });
                x += w;
                lastW = w;
            }
            top += itemH;
        }
        y += height;
    }
    return items;
}

/**
 * Put `item` where it is and move whatever now overlaps it out of the way, downwards, the way the grid itself would.
 * Used to bring a switched-off widget back to its old place: the widgets that moved up to fill the gap are pushed
 * back down below it.
 */
export function placeAndPush(item: LayoutItem, existing: LayoutItem[]): LayoutItem[] {
    const placed: LayoutItem[] = [item];
    const others = [...existing].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const other of others) {
        const moved = { ...other };
        for (let blocker = placed.find((p) => overlaps(p, moved)); blocker; blocker = placed.find((p) => overlaps(p, moved))) {
            moved.y = blocker.y + blocker.h;
        }
        placed.push(moved);
    }
    return placed;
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
export function sanitizeLayout(saved: LayoutItem[], mode: LayoutMode = "learn"): LayoutItem[] {
    const items = saved.filter((item) => getWidgetDef(item.i));
    if (!items.some((item) => item.i === "tab")) {
        return defaultLayout(mode);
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
