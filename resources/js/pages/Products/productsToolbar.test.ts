// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import SortIcon from '@/components/Products/SortIcon.vue';

/*
 * Pedido de Luis (2026-12-02): en Productos se quitan el filtro de Estado y las pestañas
 * Catálogo/Archivados. Dentro de la barra de búsqueda van casillas (con inventario, sin
 * inventario, archivados) y selectores (proveedor predeterminado, tipo de artículo).
 * Cada columna se ordena al hacer clic en su cabecera, con flecha arriba/abajo.
 */
const page = readFileSync(resolve(__dirname, 'Index.vue'), 'utf8');

describe('Productos: barra de búsqueda', () => {
    it('no tiene filtro de Estado ni pestañas Catálogo/Archivados', () => {
        expect(page).not.toContain('status-filter');
        expect(page).not.toContain('switchArchiveTab');
        expect(page).not.toContain('<!-- Archive Tabs -->');
    });

    it('tiene las casillas y selectores nuevos dentro de la misma tarjeta', () => {
        for (const test of [
            'filter-stock-with',
            'filter-stock-without',
            'filter-archived',
            'filter-supplier',
            'filter-inventory-type',
        ]) {
            expect(page).toContain(`data-test="${test}"`);
        }
        expect(page).not.toContain('data-test="filter-vehicle"');
        const card = page.slice(
            page.indexOf('<!-- Compact Search & Controls Bar -->'),
            page.indexOf('<!-- Loading State (solo primera carga) -->'),
        );
        expect(card).toContain('data-test="products-quick-filters"');
        expect(card).not.toContain('Ordenar');
    });

    it('envía los filtros al servidor (con las dos casillas de inventario se ven todos)', () => {
        expect(page).toMatch(/stockWith\.value === stockWithout\.value/);
        expect(page).toMatch(/supplier_id: supplierFilter\.value/);
        expect(page).toMatch(/inventory_type: inventoryTypeFilter\.value/);
        expect(page).toMatch(/vehicle_id: filters\.value\.vehicle_id/);
    });
});

describe('Productos: orden por columna', () => {
    it('SKU, Categoría, Carro y Stock se ordenan con clic en la cabecera', () => {
        expect(page).toContain('@click="toggleSort(\'sku\')"');
        for (const column of ['category', 'vehicle', 'stock']) {
            expect(page).toContain(`data-test="sort-header-${column}"`);
            expect(page).toContain(`@click="toggleSort('${column}')"`);
        }
        expect(page.match(/<SortIcon/g)?.length).toBe(4);
    });

    it('el ícono muestra la dirección', () => {
        expect(
            mount(SortIcon, { props: { active: true, direction: 'asc' } })
                .find('[data-test="sort-asc"]')
                .exists(),
        ).toBe(true);
        expect(
            mount(SortIcon, { props: { active: true, direction: 'desc' } })
                .find('[data-test="sort-desc"]')
                .exists(),
        ).toBe(true);
        const idle = mount(SortIcon, {
            props: { active: false, direction: 'asc' },
        });
        expect(idle.find('[data-test="sort-asc"]').exists()).toBe(false);
        expect(idle.find('[data-test="sort-desc"]').exists()).toBe(false);
    });
});
