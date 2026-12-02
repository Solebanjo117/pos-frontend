<script setup lang="ts">
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-vue-next';

/** Ícono de orden de una cabecera: flecha arriba (ascendente), abajo (descendente) o tenue si no se ordena por ella. */
defineProps<{ active: boolean; direction: 'asc' | 'desc' }>();
</script>

<template>
    <ArrowUp
        v-if="active && direction === 'asc'"
        data-test="sort-asc"
        class="h-3.5 w-3.5 text-primary"
        aria-hidden="true"
    />
    <ArrowDown
        v-else-if="active"
        data-test="sort-desc"
        class="h-3.5 w-3.5 text-primary"
        aria-hidden="true"
    />
    <ArrowUpDown
        v-else
        class="h-3.5 w-3.5 opacity-30 transition-opacity group-hover:opacity-70"
        aria-hidden="true"
    />
</template>
