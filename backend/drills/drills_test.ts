import { assert, assertEquals } from "jsr:@std/assert@^1.0.17";
import { nextBpm, pickWeight } from "./drills.ts";
import { DRILLS } from "./catalogue.ts";
import { TabInfoSchema } from "../zod.ts";

Deno.test("nextBpm: drop back, stay or progress in steps of 3", () => {
    assertEquals(nextBpm(90, "drop"), 87);
    assertEquals(nextBpm(90, "stay"), 90);
    assertEquals(nextBpm(90, "progress"), 93);
    assertEquals(nextBpm(21, "drop"), 20);
    assertEquals(nextBpm(299, "progress"), 300);
});

Deno.test("the catalogue has unique slugs", () => {
    assertEquals(new Set(DRILLS.map((d) => d.slug)).size, DRILLS.length);
});

Deno.test("pickWeight: new, stale and struggling drills are likelier than fresh comfortable ones", () => {
    const now = Date.now();
    const tab = (drill: Record<string, unknown>) => TabInfoSchema.parse({ id: "1", drill: { slug: "x", category: "picking", ...drill } });
    const fresh = pickWeight(tab({ lastPlayedAt: new Date(now).toISOString(), lastVerdict: "progress" }), now);
    const stale = pickWeight(tab({ lastPlayedAt: new Date(now - 10 * 86400000).toISOString(), lastVerdict: "progress" }), now);
    const dropped = pickWeight(tab({ lastPlayedAt: new Date(now).toISOString(), lastVerdict: "drop" }), now);
    const never = pickWeight(tab({}), now);
    assert(stale > fresh && dropped > fresh && never > fresh);
});
