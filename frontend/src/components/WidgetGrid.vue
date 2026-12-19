<script setup>
import { computed } from "vue";
import { GridItem, GridLayout } from "grid-layout-plus";
import { getWidgetDef, GRID_COLS, GRID_MARGIN, ROW_HEIGHT } from "../widgets/registry.ts";

const props = defineProps({
    layout: { type: Array, required: true },
    light: { type: Boolean, default: false },
});
const emit = defineEmits(["update:layout", "remove", "changed"]);

const items = computed({
    get: () => props.layout,
    set: (value) => emit("update:layout", value),
});
</script>

<template>
    <GridLayout
        v-model:layout="items"
        :col-num="GRID_COLS"
        :row-height="ROW_HEIGHT"
        :margin="[GRID_MARGIN, GRID_MARGIN]"
        :use-css-transforms="false"
        vertical-compact
    >
        <GridItem
            v-for="item in items"
            :key="item.i"
            :i="item.i"
            :x="item.x"
            :y="item.y"
            :w="item.w"
            :h="item.h"
            :min-w="getWidgetDef(item.i)?.minW"
            :min-h="getWidgetDef(item.i)?.minH"
            drag-allow-from=".widget-handle"
            drag-ignore-from=".widget-close"
            @moved="emit('changed')"
            @resized="emit('changed')"
        >
            <section class="widget" :class="{ light }">
                <header class="widget-handle">
                    <span>{{ getWidgetDef(item.i)?.title }}</span>
                    <button
                        v-if="getWidgetDef(item.i)?.removable"
                        class="widget-close"
                        title="Remove widget"
                        @click="emit('remove', item.i)"
                    >
                        ×
                    </button>
                </header>
                <div class="widget-body">
                    <slot :name="item.i" />
                </div>
            </section>
        </GridItem>
    </GridLayout>
</template>

<style scoped lang="scss">
.widget {
    display: flex;
    flex-direction: column;
    height: 100%;
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 8px;
    overflow: hidden;
    color: #d6d6d6;

    &.light {
        color: #333;
    }
}

.widget-handle {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 3px 10px;
    font-size: 0.8rem;
    opacity: 0.7;
    background: rgba(128, 128, 128, 0.12);
    cursor: grab;
    user-select: none;

    &:active {
        cursor: grabbing;
    }
}

.widget-close {
    background: none;
    border: 0;
    color: inherit;
    font-size: 1.1rem;
    line-height: 1;
    cursor: pointer;
}

.widget-body {
    flex: 1;
    min-height: 0; // lets the widget's own content scroll instead of growing
    overflow: auto;
}

// The grid library's corner handle is invisible by default.
:deep(.vgl-item__resizer) {
    --vgl-resizer-size: 14px;
    opacity: 0.5;
    background:
        linear-gradient(135deg, transparent 50%, currentColor 50%, currentColor 60%, transparent 60%, transparent 75%, currentColor 75%, currentColor 85%, transparent 85%);
}

:deep(.vgl-item--placeholder) {
    background: rgba(80, 160, 255, 0.35);
    border-radius: 8px;
}
</style>
