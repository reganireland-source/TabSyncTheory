<script setup>
import SymbolIcon from "./SymbolIcon.vue";

// A small icon that switches something on and off: vivid when on, grey and faded when off
defineProps({
    name: { type: String, required: true },
    on: { type: Boolean, default: false },
    // What it does, shown as the tooltip
    title: { type: String, default: "" },
    size: { type: Number, default: 20 },
});
</script>

<template>
    <button class="icon-toggle" :class="{ on }" role="switch" :aria-checked="on" :title="title" :aria-label="title">
        <SymbolIcon :name="name" :size="size" />
    </button>
</template>

<style scoped lang="scss">
.icon-toggle {
    padding: 3px 5px;
    border: 0;
    border-radius: 6px;
    background: none;
    cursor: pointer;
    transition: background-color 0.15s;

    :deep(.symbol) {
        display: block;
        filter: grayscale(1);
        opacity: 0.4;
        transition: filter 0.18s, opacity 0.18s;
    }

    &.on {
        background: rgba(80, 160, 255, 0.16);

        :deep(.symbol) {
            filter: none;
            opacity: 1;
        }
    }

    &:hover {
        background: rgba(128, 128, 128, 0.18);

        &:not(.on) :deep(.symbol) {
            filter: grayscale(0.3);
            opacity: 0.8;
        }
    }

    &:focus-visible {
        outline: 2px solid rgb(80, 160, 255);
    }
}
</style>
