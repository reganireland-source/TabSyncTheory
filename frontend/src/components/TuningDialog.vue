<script setup>
import TuningChordBox from "./TuningChordBox.vue";

/**
 * Explains the Sounding / Played / Standard setting with small worked examples: a guitar tuned down, a capo, and a
 * custom tuning. The last panel reads this song's own tuning, so the abstract idea lands on something concrete.
 */
const props = defineProps({
    modelValue: { type: Boolean, default: false },
    // This song: { name, sounding: ["C", "G", ...], played: [...], capo, shift, views: ["sounding", ...], view } or null
    facts: { type: Object, default: null },
});
const emit = defineEmits(["update:modelValue"]);

const close = () => emit("update:modelValue", false);

const VIEW_NAMES = { sounding: "Sounding", played: "Played", standard: "Standard" };

// The open G shape, lowest string first
const G_SHAPE = [3, 2, 0, 0, 0, 3];
</script>

<template>
    <Teleport to="body">
        <div v-if="modelValue" class="tuning-backdrop" @click.self="close()" @keydown.esc="close()">
            <div class="tuning-dialog" role="dialog" aria-modal="true" aria-label="Tuning, capo and names" tabindex="-1">
                <header>
                    <h3>Tuning, capo and names</h3>
                    <button class="close" title="Close" @click="close()">×</button>
                </header>

                <p class="lede">
                    A tab tells you what to <em>play</em>. The recording is what you <em>hear</em>. When the guitar is tuned down, has a capo, or is in an odd tuning, those two
                    differ, and the chords and keys can be named either way. The <strong>Tuning</strong> switch in the top bar chooses, for every widget at once.
                </p>

                <!-- the three views -->
                <section class="views">
                    <div class="card sounding">
                        <h4>Sounding</h4>
                        <p>What you <strong>hear</strong>. Real pitches, real key. The strings are the ones the file declares.</p>
                    </div>
                    <div class="card played">
                        <h4>Played</h4>
                        <p>What your <strong>hands do</strong>. A tune-down or a capo is taken out, so the shapes look like the ones you know. <span class="tag">default</span></p>
                    </div>
                    <div class="card standard">
                        <h4>Standard</h4>
                        <p>Chord Shapes on an ordinary <strong>standard-tuned neck</strong>, wherever the song is tuned: shell chords you can play anywhere.</p>
                    </div>
                </section>

                <!-- Example 1 -->
                <section class="example">
                    <h4><span class="n">1</span> Tuned down a tone</h4>
                    <p class="what">Every string is two semitones lower (D standard). The shapes do not change, only the sound.</p>
                    <div class="row">
                        <figure>
                            <TuningChordBox :frets="G_SHAPE" />
                            <figcaption>The shape in the tab</figcaption>
                        </figure>
                        <div class="result">
                            <div class="line"><span class="label played">Played</span> a <strong>G</strong> chord</div>
                            <div class="line"><span class="label sounding">Sounding</span> an <strong>F</strong> chord</div>
                            <div class="line dim"><span class="label standard">Standard</span> same as Played: it already looks standard</div>
                        </div>
                    </div>
                    <p class="takeaway">A whole song moves together: a song you hear in <strong>E♭</strong> is <strong>F</strong> as played, with the same shapes.</p>
                </section>

                <!-- Example 2 -->
                <section class="example">
                    <h4><span class="n">2</span> A capo</h4>
                    <p class="what">A capo on the 2nd fret raises every string two semitones, so the same shapes sound higher. The guitar itself is in standard tuning.</p>
                    <div class="row">
                        <figure>
                            <TuningChordBox :frets="G_SHAPE" :capo="2" />
                            <figcaption>Capo on 2, G shape</figcaption>
                        </figure>
                        <div class="result">
                            <div class="line"><span class="label played">Played</span> a <strong>G</strong> chord (the shape you finger)</div>
                            <div class="line"><span class="label sounding">Sounding</span> an <strong>A</strong> chord (what you hear)</div>
                            <div class="line dim"><span class="label standard">Standard</span> same as Played</div>
                        </div>
                    </div>
                    <p class="takeaway">
                        Heard <strong>A</strong>, played <strong>G</strong>. As played, the Fretboard is drawn <strong>from the capo</strong>, as you see it under your hand: the capo is the nut.
                        Sounding draws the real neck.
                    </p>
                </section>

                <!-- Example 3 -->
                <section class="example">
                    <h4><span class="n">3</span> A custom tuning (Drop C)</h4>
                    <p class="what">Drop C is standard tuned down two tones, with the low string tuned down a further two. That is two ideas at once: a <em>tune-down</em> and a <em>dropped string</em>.</p>
                    <div class="tunings">
                        <div class="tuning-row">
                            <span class="label sounding">Sounding</span>
                            <span class="strings"><b v-for="n in ['C', 'G', 'C', 'F', 'A', 'D']" :key="n + 's'" class="s">{{ n }}</b></span>
                            <span class="why">as recorded; the key is A♭</span>
                        </div>
                        <div class="tuning-row">
                            <span class="label played">Played</span>
                            <span class="strings"><b v-for="n in ['D', 'A', 'D', 'G', 'B', 'E']" :key="n + 'p'" class="s">{{ n }}</b></span>
                            <span class="why">the tune-down is taken out: it reads as drop D, and the key is B♭</span>
                        </div>
                        <div class="tuning-row">
                            <span class="label standard">Standard</span>
                            <span class="strings"><b v-for="n in ['E', 'A', 'D', 'G', 'B', 'E']" :key="n + 'd'" class="s">{{ n }}</b></span>
                            <span class="why">the dropped string is taken out as well: ordinary shapes, same B♭ names</span>
                        </div>
                    </div>
                    <p class="takeaway">
                        The CAGED shapes only fit a standard neck, so they switch off whenever the strings are not standard.
                        The Fretboard lights the notes the tab plays at the tab's own frets, so in <strong>Standard</strong> it keeps showing <strong>Played</strong>; only Chord Shapes use the standard neck.
                    </p>
                </section>

                <!-- This song -->
                <section class="song">
                    <h4>This song</h4>
                    <template v-if="facts">
                        <div class="tuning-row">
                            <span class="label">{{ facts.name || "Tuning" }}</span>
                            <span class="strings"><b v-for="(n, i) in facts.sounding" :key="'f' + i" class="s">{{ n }}</b></span>
                            <span class="why">
                                as it sounds, lowest string first<template v-if="facts.capo"> · capo on {{ facts.capo }}</template>
                            </span>
                        </div>
                        <p class="choices">
                            You can choose
                            <template v-for="(v, i) in facts.views" :key="v">
                                <span class="pick" :class="[v, { on: v === facts.view }]">{{ VIEW_NAMES[v] }}</span><template v-if="i < facts.views.length - 1"> or </template>
                            </template>
                            here<template v-if="facts.views.length < 3">; any other view would look the same as one of these</template>.
                        </p>
                    </template>
                    <p v-else class="choices">Open a tab with a guitar track to see its tuning here.</p>
                </section>

                <p class="foot">The setting is remembered for each song. In standard tuning with no capo there is nothing to choose, and the switch is hidden.</p>
            </div>
        </div>
    </Teleport>
</template>

<style scoped lang="scss">
$sounding: #e8a33d;
$played: #4c8dff;
$standard: #3fb97a;

.tuning-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(0, 0, 0, 0.55);
}

.tuning-dialog {
    width: min(680px, 100%);
    max-height: 90vh;
    overflow: auto;
    padding: 14px 20px 14px;
    border: 1px solid rgba(128, 128, 128, 0.35);
    border-radius: 12px;
    background: var(--bs-body-bg, #212529);
    color: var(--bs-body-color, #dee2e6);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    font-size: 0.9rem;

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;

        h3 {
            margin: 0;
            font-size: 1.15rem;
        }

        .close {
            border: 0;
            background: none;
            color: inherit;
            font-size: 1.6rem;
            line-height: 1;
            cursor: pointer;
            opacity: 0.7;

            &:hover {
                opacity: 1;
            }
        }
    }

    p {
        margin: 0;
    }

    h4 {
        margin: 0 0 4px;
        font-size: 0.98rem;
        font-weight: 700;
    }
}

.lede {
    margin: 6px 0 12px;
    opacity: 0.85;
}

.views {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-bottom: 14px;

    .card {
        padding: 8px 10px;
        border: 1px solid rgba(128, 128, 128, 0.3);
        border-top-width: 3px;
        border-radius: 8px;
        background: rgba(128, 128, 128, 0.07);
        font-size: 0.82rem;

        &.sounding {
            border-top-color: $sounding;
        }

        &.played {
            border-top-color: $played;
        }

        &.standard {
            border-top-color: $standard;
        }
    }

    .tag {
        padding: 0 6px;
        border-radius: 999px;
        background: rgba(76, 141, 255, 0.25);
        font-size: 0.68rem;
        font-weight: 700;
    }
}

.example,
.song {
    margin-top: 10px;
    padding: 10px 12px;
    border: 1px solid rgba(128, 128, 128, 0.25);
    border-radius: 10px;

    .n {
        display: inline-block;
        width: 20px;
        height: 20px;
        margin-right: 6px;
        border-radius: 50%;
        background: rgba(128, 128, 128, 0.3);
        font-size: 0.78rem;
        line-height: 20px;
        text-align: center;
    }

    .what {
        margin-bottom: 8px;
        opacity: 0.85;
    }

    .takeaway {
        margin-top: 8px;
        padding-top: 7px;
        border-top: 1px dashed rgba(128, 128, 128, 0.3);
        font-size: 0.84rem;
    }
}

.row {
    display: flex;
    align-items: center;
    gap: 18px;

    figure {
        margin: 0;
        text-align: center;
        flex: none;

        figcaption {
            font-size: 0.72rem;
            opacity: 0.6;
        }
    }

    .result {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
}

.line.dim {
    opacity: 0.6;
}

.label {
    display: inline-block;
    min-width: 68px;
    margin-right: 6px;
    padding: 0 8px;
    border-radius: 999px;
    font-size: 0.74rem;
    font-weight: 700;
    text-align: center;
    background: rgba(128, 128, 128, 0.25);

    &.sounding {
        background: rgba(232, 163, 61, 0.28);
    }

    &.played {
        background: rgba(76, 141, 255, 0.28);
    }

    &.standard {
        background: rgba(63, 185, 122, 0.28);
    }
}

.tunings {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.tuning-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 10px;

    .label {
        margin-right: 0;
    }

    .strings {
        display: inline-flex;
        gap: 3px;
    }

    .s {
        width: 26px;
        padding: 1px 0;
        border: 1px solid rgba(128, 128, 128, 0.45);
        border-radius: 6px;
        font-size: 0.82rem;
        text-align: center;
    }

    .why {
        font-size: 0.78rem;
        opacity: 0.7;
    }
}

.choices {
    margin-top: 6px;

    .pick {
        padding: 0 8px;
        border-radius: 999px;
        font-weight: 700;
        background: rgba(128, 128, 128, 0.25);

        &.sounding {
            background: rgba(232, 163, 61, 0.28);
        }

        &.played {
            background: rgba(76, 141, 255, 0.28);
        }

        &.standard {
            background: rgba(63, 185, 122, 0.28);
        }

        &.on {
            outline: 2px solid currentColor;
        }
    }
}

.foot {
    margin-top: 10px;
    font-size: 0.76rem;
    opacity: 0.6;
}

@media (max-width: 560px) {
    .views {
        grid-template-columns: 1fr;
    }

    .row {
        flex-direction: column;
        align-items: flex-start;
    }
}
</style>
