/**
 * Widgets a song page can show. The grid itself lives in WidgetGrid.vue; this
 * file only says what exists and where things go by default. To add a widget:
 * add an entry here, then give Tab.vue a slot with the same id.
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
    /** Default size in grid cells. A height of 0 means "fill the screen". */
    w: number;
    h: number;
}

export const widgetDefs: WidgetDef[] = [
    { id: "tab", title: "Tab", removable: false, minW: 4, minH: 8, w: 8, h: 0 },
    { id: "lyrics", title: "Lyrics", removable: true, minW: 2, minH: 6, w: 4, h: 0 },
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

/** Widgets side by side, left to right, in registry order. */
export function defaultLayout(): LayoutItem[] {
    let x = 0;
    return widgetDefs.map((def) => {
        const item = { i: def.id, x, y: 0, w: def.w, h: fullHeight(def) };
        x += def.w;
        return item;
    });
}

/**
 * A new item for a widget being added: beside the top row when there is room
 * for its default width, otherwise under everything else.
 */
export function newLayoutItem(def: WidgetDef, existing: LayoutItem[]): LayoutItem {
    const topRowEnd = existing.filter((item) => item.y === 0).reduce((max, item) => Math.max(max, item.x + item.w), 0);
    if (topRowEnd + def.w <= GRID_COLS) {
        return { i: def.id, x: topRowEnd, y: 0, w: def.w, h: fullHeight(def) };
    }
    const bottom = existing.reduce((max, item) => Math.max(max, item.y + item.h), 0);
    return { i: def.id, x: 0, y: bottom, w: def.w, h: Math.min(fullHeight(def), 16) };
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
