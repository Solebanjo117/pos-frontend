// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    engineSheet,
    engineSpecsLabel,
    useVehicleCatalog,
} from './useVehicleCatalog';

const { get, post, patch, put, remove } = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
    remove: vi.fn(),
}));

vi.mock('@/services/api/client', () => ({
    default: { get, post, patch, put, delete: remove },
}));

describe('useVehicleCatalog', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        get.mockResolvedValue({ data: { data: [], meta: {} } });
        post.mockResolvedValue({ data: { data: {} } });
        patch.mockResolvedValue({ data: { data: {} } });
        put.mockResolvedValue({ data: { data: {} } });
        remove.mockResolvedValue({ data: {} });
    });

    it('uses the real endpoint and preserves backend filters for every tab', async () => {
        const catalog = useVehicleCatalog();
        const filters = {
            page: 3,
            per_page: 20,
            search: 'toyota',
            sort: 'years',
            direction: 'desc' as const,
        };

        await catalog.fetchRows('vehicles', filters);

        expect(get).toHaveBeenCalledWith('/vehicle-configurations', {
            params: filters,
        });
    });

    it('loads every backend page required by dependent selectors', async () => {
        get.mockResolvedValueOnce({
            data: {
                data: [{ id: 1 }],
                meta: { current_page: 1, last_page: 2 },
            },
        });
        get.mockResolvedValueOnce({
            data: {
                data: [{ id: 2 }],
                meta: { current_page: 2, last_page: 2 },
            },
        });
        const filters = {
            page: 1,
            per_page: 500,
            search: '',
            sort: 'name',
            direction: 'asc' as const,
        };

        const rows = await useVehicleCatalog().fetchAllRows('models', filters);

        expect(rows).toEqual([{ id: 1 }, { id: 2 }]);
        expect(get).toHaveBeenNthCalledWith(1, '/vehicle-models', {
            params: { ...filters, page: 1 },
        });
        expect(get).toHaveBeenNthCalledWith(2, '/vehicle-models', {
            params: { ...filters, page: 2 },
        });
    });

    it.each([
        ['makes', []],
        ['models', ['/vehicle-makes']],
        ['engines', ['/vehicle-makes', '/vehicle-models']],
        // Vehículos también carga marcas (selector marca + modelo, 2026-12-16).
        ['vehicles', ['/vehicle-makes', '/vehicle-models', '/vehicle-engines']],
    ] as const)(
        'loads only the catalogs required by the %s modal',
        async (tab, endpoints) => {
            get.mockResolvedValue({
                data: { data: [], meta: { current_page: 1, last_page: 1 } },
            });
            const filters = {
                page: 1,
                per_page: 500,
                search: '',
                sort: 'name',
                direction: 'asc' as const,
            };

            await useVehicleCatalog().fetchDialogOptions(tab, filters);

            expect(get).toHaveBeenCalledTimes(endpoints.length);
            expect(
                get.mock.calls.map((call) => String(call[0])).sort(),
            ).toEqual([...endpoints].sort());
        },
    );

    it('sends model and engine pairs for atomic bulk deletion', async () => {
        const catalog = useVehicleCatalog();
        await catalog.bulkDelete('vehicles', [
            {
                key: '7:9',
                make: { id: 1, name: 'Toyota' },
                model: {
                    id: 7,
                    name: 'Corolla',
                    year_from: 2020,
                    year_to: 2026,
                },
                engine: { id: 9, engine_code: '2ZR-FE' },
                vins: [],
                vins_count: 0,
                can_edit: true,
                can_delete: true,
            },
        ]);

        expect(post).toHaveBeenCalledWith('/vehicle-catalog/bulk-delete', {
            entity: 'vehicles',
            configurations: [{ model_id: 7, engine_id: 9 }],
        });
    });

    it('uses the composite configuration route for update and delete', async () => {
        const catalog = useVehicleCatalog();
        const row = {
            key: '7:9',
            make: { id: 1, name: 'Toyota' },
            model: {
                id: 7,
                name: 'Corolla',
                year_from: 2020,
                year_to: 2026,
            },
            engine: { id: 9, engine_code: '2ZR-FE' },
            vins: [],
            vins_count: 0,
            can_edit: true,
            can_delete: true,
        };

        await catalog.updateConfiguration(7, 9, {
            model_id: 7,
            engine_id: 10,
        });
        await catalog.deleteRow('vehicles', row);

        expect(patch).toHaveBeenCalledWith('/vehicle-configurations/7/9', {
            model_id: 7,
            engine_id: 10,
        });
        expect(remove).toHaveBeenCalledWith('/vehicle-configurations/7/9');
    });
});

describe('engine sheet labels', () => {
    it('builds the short sheet like the workshop catalog', () => {
        expect(
            engineSheet({
                displacement: '1.8L',
                valves: '16V',
                cam_type: 'DOHC',
            }),
        ).toBe('1.8L 16V DOHC');
    });

    it('adds cylinders fuel in spanish and aspiration to the full label', () => {
        expect(
            engineSpecsLabel({
                displacement: '3.0L',
                valves: '24V',
                cam_type: 'SOHC',
                cylinders: 6,
                fuel_type: 'Diesel',
                aspiration: 'Turbo',
            }),
        ).toBe('3.0L 24V SOHC · 6 cil. · Diésel · Turbo');
    });

    it('falls back when the engine has no data', () => {
        expect(engineSpecsLabel({})).toBe('Sin especificaciones');
    });
});
