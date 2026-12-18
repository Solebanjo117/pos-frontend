<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick, getCurrentInstance } from 'vue'
import { useElementBounding, useEventListener } from '@vueuse/core'

export interface SelectOption {
    value: number | string | null
    label: string
    sublabel?: string
}

const props = withDefaults(defineProps<{
    options: SelectOption[]
    modelValue: number | string | null
    placeholder?: string
    disabled?: boolean
    loading?: boolean
    loadingText?: string
    searchPlaceholder?: string
    emptyResultsText?: string
    clearable?: boolean
    ariaLabel?: string
    /** false = lista corta sin buscador (p. ej. Estado u Orden). */
    searchable?: boolean
}>(), {
    placeholder: '-- Selecciona --',
    disabled: false,
    loading: false,
    loadingText: 'Cargando...',
    searchPlaceholder: 'Buscar...',
    emptyResultsText: '',
    clearable: false,
    ariaLabel: 'Selector con búsqueda',
    searchable: true,
})

const emit = defineEmits<{
    'update:modelValue': [value: number | string | null]
    search: [value: string]
}>()

const isOpen = ref(false)
const searchQuery = ref('')
const highlightedIndex = ref(-1)
const containerRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const dropdownRef = ref<HTMLElement | null>(null)
const instanceUid = getCurrentInstance()?.uid ?? 0
const dropdownId = `searchable-select-listbox-${instanceUid}`
const searchInputId = `searchable-select-search-${instanceUid}`

// Dentro de un diálogo (trampa de foco de reka-ui) la lista se lleva al propio diálogo, no al body,
// para que el buscador reciba el foco. En ambos casos la lista FLOTA: no empuja el contenido ni
// provoca el scroll del modal.
const dialogEl = ref<HTMLElement | null>(null)
const insideDialog = computed(() => dialogEl.value !== null)
onMounted(() => {
    dialogEl.value = containerRef.value?.closest<HTMLElement>('[role="dialog"]') ?? null
})
const teleportTarget = computed<HTMLElement | string>(() => dialogEl.value ?? 'body')

const { top, bottom, left, width, update: updateBounds } = useElementBounding(containerRef)

// La lista nunca es más angosta que 224 px, aunque el botón sí lo sea (p. ej. "Marca" junto a un botón "+").
const MIN_DROPDOWN_WIDTH = 224
const dropdownWidth = computed(() => `${Math.max(width.value, MIN_DROPDOWN_WIDTH)}px`)

// Alto de referencia (buscador + lista) para decidir hacia dónde abrir antes de medir.
const ESTIMATED_DROPDOWN_HEIGHT = 280
const GAP = 4
const VIEWPORT_MARGIN = 8
const dropdownHeight = ref(ESTIMATED_DROPDOWN_HEIGHT)
const viewportHeight = ref(typeof window === 'undefined' ? 800 : window.innerHeight)

const spaceBelow = computed(() => viewportHeight.value - bottom.value - GAP - VIEWPORT_MARGIN)
const spaceAbove = computed(() => top.value - GAP - VIEWPORT_MARGIN)
// Se abre hacia arriba solo si abajo no cabe y arriba hay más espacio.
const opensUpward = computed(
    () => spaceBelow.value < dropdownHeight.value && spaceAbove.value > spaceBelow.value,
)
// Si no cabe completa en ningún lado, la lista se acorta (el buscador mide ~52 px).
const listMaxHeight = computed(() => {
    const available = (opensUpward.value ? spaceAbove.value : spaceBelow.value) - (props.searchable ? 52 : 0)
    return `${Math.max(96, Math.min(224, available))}px`
})

const dropdownStyle = computed(() => {
    const height = Math.min(dropdownHeight.value, opensUpward.value ? spaceAbove.value : spaceBelow.value)
    // Coordenadas en pantalla del borde superior de la lista.
    const viewportTop = opensUpward.value ? top.value - GAP - height : bottom.value + GAP

    if (dialogEl.value) {
        // El diálogo tiene transform, así que es el bloque contenedor: coordenadas relativas a él.
        const rect = dialogEl.value.getBoundingClientRect()
        return {
            top: `${viewportTop - rect.top + dialogEl.value.scrollTop}px`,
            left: `${left.value - rect.left + dialogEl.value.scrollLeft}px`,
            width: dropdownWidth.value,
        }
    }

    return {
        top: `${viewportTop}px`,
        left: `${left.value}px`,
        width: dropdownWidth.value,
    }
})

const refreshPosition = () => {
    updateBounds()
    viewportHeight.value = window.innerHeight
    nextTick(() => {
        if (dropdownRef.value) dropdownHeight.value = dropdownRef.value.offsetHeight || ESTIMATED_DROPDOWN_HEIGHT
    })
}

useEventListener('scroll', () => {
    if (isOpen.value) refreshPosition()
}, { capture: true, passive: true })

useEventListener('resize', () => {
    if (isOpen.value) refreshPosition()
}, { passive: true })

const selectedLabel = computed(() => {
    if (props.modelValue === null || props.modelValue === undefined) return ''
    const opt = props.options.find(o => o.value === props.modelValue)
    return opt?.label ?? ''
})

const hasSelection = computed(() => props.modelValue !== null && props.modelValue !== undefined)
const showClearButton = computed(() => props.clearable && hasSelection.value && !props.disabled && !props.loading)

const emptyMessage = computed(() => {
    if (props.emptyResultsText) return props.emptyResultsText
    const query = searchQuery.value.trim()
    if (!query) return 'Sin opciones disponibles'
    return `Sin resultados para "${query}"`
})

const normalizeSearchText = (value: string) =>
    value
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()

const filteredOptions = computed(() => {
    if (!searchQuery.value.trim()) return props.options
    const tokens = normalizeSearchText(searchQuery.value).split(' ').filter(Boolean)

    return props.options.filter(o => {
        const searchable = normalizeSearchText(`${o.label} ${o.sublabel ?? ''}`)

        return tokens.every(token => searchable.includes(token))
    })
})

const open = () => {
    if (props.disabled || props.loading) return
    isOpen.value = true
    searchQuery.value = ''
    // Sin buscador se resalta la opción elegida y el foco queda en el botón (flechas, Enter, Esc).
    highlightedIndex.value = props.searchable ? -1 : props.options.findIndex(o => o.value === props.modelValue)
    dropdownHeight.value = ESTIMATED_DROPDOWN_HEIGHT
    refreshPosition()
    if (props.searchable) nextTick(() => inputRef.value?.focus())
}

const close = () => {
    isOpen.value = false
    searchQuery.value = ''
}

const select = (opt: SelectOption) => {
    emit('update:modelValue', opt.value)
    close()
}

const clearSelection = () => {
    emit('update:modelValue', null)
    close()
}

const onKeydown = (e: KeyboardEvent) => {
    if (!isOpen.value) return

    if (e.key === 'ArrowDown') {
        e.preventDefault()
        highlightedIndex.value = Math.min(highlightedIndex.value + 1, filteredOptions.value.length - 1)
        scrollToHighlighted()
    } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        highlightedIndex.value = Math.max(highlightedIndex.value - 1, 0)
        scrollToHighlighted()
    } else if (e.key === 'Enter') {
        e.preventDefault()
        if (highlightedIndex.value >= 0 && highlightedIndex.value < filteredOptions.value.length) {
            select(filteredOptions.value[highlightedIndex.value])
        }
    } else if (e.key === 'Escape') {
        close()
    }
}

const scrollToHighlighted = () => {
    nextTick(() => {
        const el = listRef.value?.children[highlightedIndex.value] as HTMLElement | undefined
        if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'nearest' })
        }
    })
}

// Close on outside click
const handleClickOutside = (e: MouseEvent) => {
    const target = e.target as Node
    if (
        (containerRef.value && !containerRef.value.contains(target)) &&
        (!dropdownRef.value || !dropdownRef.value.contains(target))
    ) {
        close()
    }
}

onMounted(() => document.addEventListener('mousedown', handleClickOutside))
onUnmounted(() => document.removeEventListener('mousedown', handleClickOutside))

// Reset highlight when search changes
watch(searchQuery, (value) => {
    if (!props.searchable) return
    highlightedIndex.value = 0
    emit('search', value)
})
</script>

<template>
    <div ref="containerRef" class="relative">
        <!-- Trigger button -->
        <button
            type="button"
            @click="isOpen && !searchable ? close() : open()"
            @keydown="onKeydown"
            :disabled="disabled || loading"
            :aria-label="ariaLabel"
            aria-haspopup="listbox"
            :aria-expanded="isOpen"
            :aria-controls="dropdownId"
            class="w-full h-9 rounded-md border border-gray-300 bg-white px-3 py-1.5 pr-14 text-left text-sm dark:border-border dark:bg-muted dark:text-white disabled:opacity-50 flex items-center justify-between gap-2 transition-colors hover:border-gray-400 dark:hover:border-gray-500"
        >
            <span class="truncate block" :class="selectedLabel ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-500'">
                {{ loading ? loadingText : (selectedLabel || placeholder) }}
            </span>
        </button>

        <button
            v-if="showClearButton"
            type="button"
            class="absolute right-8 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-muted dark:hover:text-gray-200"
            @click.stop="clearSelection"
            aria-label="Limpiar selección"
        >
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
        </button>

        <svg class="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
        </svg>

        <!-- Dropdown -->
        <Teleport :to="teleportTarget">
            <Transition
                enter-active-class="transition duration-100 ease-out"
                enter-from-class="opacity-0 scale-95"
                enter-to-class="opacity-100 scale-100"
                leave-active-class="transition duration-75 ease-in"
                leave-from-class="opacity-100 scale-100"
                leave-to-class="opacity-0 scale-95"
            >
                <div v-if="isOpen"
                    ref="dropdownRef"
                    :id="dropdownId"
                    role="listbox"
                    :aria-label="ariaLabel"
                    :style="dropdownStyle"
                    @pointerdown.stop
                    @mousedown.stop
                    :data-placement="opensUpward ? 'top' : 'bottom'"
                    :class="insideDialog
                        ? 'absolute z-[9999] pointer-events-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-border dark:bg-card overflow-hidden'
                        : 'fixed z-[9999] pointer-events-auto rounded-lg border border-gray-200 bg-white shadow-lg dark:border-border dark:bg-card overflow-hidden'
                    "
                >
                <!-- Search input -->
                <div v-if="searchable" class="p-2 border-b border-gray-100 dark:border-border">
                    <div class="relative">
                        <svg class="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                        </svg>
                        <input
                            ref="inputRef"
                            :id="searchInputId"
                            v-model="searchQuery"
                            @keydown="onKeydown"
                            type="text"
                            class="w-full rounded-md border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-3 text-sm dark:border-border dark:bg-muted dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500 dark:focus:ring-primary"
                            :placeholder="searchPlaceholder"
                            :aria-controls="dropdownId"
                            aria-autocomplete="list"
                            autocomplete="off"
                        />
                    </div>
                </div>

                <!-- Options list -->
                <ul ref="listRef" class="overflow-x-hidden overflow-y-auto py-1" :style="{ maxHeight: listMaxHeight }">
                    <li
                        v-for="(opt, idx) in filteredOptions"
                        :key="String(opt.value)"
                        @click="select(opt)"
                        @mouseenter="highlightedIndex = idx"
                        role="option"
                        :aria-selected="opt.value === modelValue"
                        :title="opt.sublabel ? `${opt.label} — ${opt.sublabel}` : opt.label"
                        class="flex min-w-0 cursor-pointer items-center gap-1 px-3 py-2 text-sm transition-colors"
                        :class="[
                            idx === highlightedIndex ? 'bg-blue-50 text-blue-700 dark:bg-primary/10 dark:text-primary' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-muted',
                            opt.value === modelValue ? 'font-semibold' : ''
                        ]"
                    >
                        <span class="truncate">{{ opt.label }}</span>
                        <span v-if="opt.sublabel" class="ml-1 truncate text-xs text-gray-400">{{ opt.sublabel }}</span>
                        <svg v-if="opt.value === modelValue" class="ml-auto h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                        </svg>
                    </li>
                    <li v-if="filteredOptions.length === 0" class="px-3 py-4 text-center text-sm text-gray-400">
                        {{ emptyMessage }}
                    </li>
                </ul>
            </div>
            </Transition>
        </Teleport>
    </div>
</template>
