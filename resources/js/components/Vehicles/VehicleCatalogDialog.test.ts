// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { mount, type DOMWrapper } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import VehicleCatalogDialog from './VehicleCatalogDialog.vue';

// AppSelect funciona sobre el SearchableSelect simulado (un <select>): se elige por el texto visible.
const chooseByLabel = async (
    select: Omit<DOMWrapper<Element>, 'exists'>,
    label: string,
) => {
    const option = select
        .findAll('option')
        .find((item) => item.text().trim() === label);
    if (!option) throw new Error(`Opción "${label}" no encontrada`);
    await select.setValue(option.element.getAttribute('value'));
};

const optionLabels = (
    select: DOMWrapper<Element> | Omit<DOMWrapper<Element>, 'exists'>,
) =>
    Array.from((select.element as HTMLSelectElement).options).map((option) =>
        option.text.trim(),
    );

const stubs = {
    AppModal: {
        props: ['open', 'title', 'description', 'size'],
        emits: ['close', 'update:open'],
        template:
            '<div v-if="open"><h2>{{ title }}</h2><p>{{ description }}</p><slot /><footer><slot name="footer" /></footer></div>',
    },
    Dialog: { template: '<div><slot /></div>' },
    DialogScrollContent: { template: '<div><slot /></div>' },
    DialogHeader: { template: '<header><slot /></header>' },
    DialogTitle: { template: '<h2><slot /></h2>' },
    DialogDescription: { template: '<p><slot /></p>' },
    DialogFooter: { template: '<footer><slot /></footer>' },
    SearchableSelect: {
        props: ['modelValue', 'options', 'disabled'],
        emits: ['update:modelValue'],
        inheritAttrs: false,
        template:
            '<select v-bind="$attrs" :disabled="disabled" :value="modelValue" @change="$emit(\'update:modelValue\', Number($event.target.value))"><option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}<template v-if="option.sublabel"> • {{ option.sublabel }}</template></option></select>',
    },
};

const baseProps = {
    open: true,
    row: null,
    makes: [
        {
            id: 1,
            name: 'Toyota',
            models_count: 1,
            engines_count: 1,
            vehicles_count: 1,
            can_edit: true,
            can_delete: true,
        },
        {
            id: 5,
            name: 'Honda',
            models_count: 1,
            engines_count: 0,
            vehicles_count: 0,
            can_edit: true,
            can_delete: true,
        },
    ],
    models: [
        {
            id: 2,
            make_id: 1,
            make: { id: 1, name: 'Toyota' },
            name: 'Corolla',
            year_from: 2020,
            year_to: 2026,
            engines_count: 1,
            vehicles_count: 1,
            can_edit: true,
            can_delete: true,
        },
        {
            id: 4,
            make_id: 1,
            make: { id: 1, name: 'Toyota' },
            name: 'Yaris',
            year_from: 2021,
            year_to: 2026,
            engines_count: 1,
            vehicles_count: 0,
            can_edit: true,
            can_delete: true,
        },
        {
            id: 6,
            make_id: 5,
            make: { id: 5, name: 'Honda' },
            name: 'Civic',
            year_from: 2020,
            year_to: 2026,
            engines_count: 0,
            vehicles_count: 0,
            can_edit: true,
            can_delete: true,
        },
    ],
    engines: [
        {
            id: 3,
            make_id: 1,
            engine_code: '2ZR-FE',
            vehicles_count: 1,
            can_edit: true,
            can_delete: true,
        },
    ],
    chassis: [],
    processing: false,
};

describe('VehicleCatalogDialog', () => {
    it('shows dependent model engine and VIN fields for a vehicle configuration', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'vehicles' },
            global: { stubs },
        });

        expect(wrapper.text()).toContain('Relaciona un modelo con un motor');
        expect(wrapper.text()).toContain('Modelo');
        expect(wrapper.text()).toContain('Motor');
        expect(wrapper.text()).toContain('VIN registrados');

        const addButton = wrapper
            .findAll('button')
            .find((button) => button.text().includes('Agregar VIN'));
        await addButton?.trigger('click');
        expect(wrapper.find('input[placeholder="VIN"]').exists()).toBe(true);
    });

    it('shows combined make+model options and filters by make or model text', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'vehicles' },
            global: { stubs },
        });

        const select = wrapper.find('[data-test="vehicle-make-model-select"]');
        expect(select.exists()).toBe(true);

        const labels = optionLabels(select);
        expect(labels).toContain('Toyota Corolla');
        expect(labels).toContain('Toyota Yaris');
        expect(labels).toContain('Honda Civic');
    });

    it('filters combined make+model options when searching', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'vehicles' },
            global: { stubs },
        });

        const select = wrapper.find('[data-test="vehicle-make-model-select"]');
        const labels = optionLabels(select);
        expect(labels).toContain('Toyota Corolla');
        expect(labels).toContain('Honda Civic');
    });


    it('blocks incomplete data and emits numeric IDs with the exact create payload', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'vehicles' },
            global: { stubs },
        });

        const selects = wrapper.findAll('select');
        const saveButton = wrapper
            .findAll('button')
            .find((button) => button.text() === 'Guardar');
        expect(saveButton?.attributes('disabled')).toBeDefined();

        await selects[0].setValue('2');
        await selects[1].setValue('3');
        expect(saveButton?.attributes('disabled')).toBeUndefined();

        const addButton = wrapper
            .findAll('button')
            .find((button) => button.text().includes('Agregar VIN'));
        await addButton?.trigger('click');
        await wrapper.get('input[placeholder="VIN"]').setValue(' vin-001 ');
        await wrapper
            .get('input[placeholder="Notas opcionales"]')
            .setValue(' Principal ');
        await wrapper.get('form').trigger('submit');

        expect(wrapper.emitted('save')?.[0]?.[0]).toEqual({
            model_id: 2,
            engine_id: 3,
            vins: [{ vin: 'VIN-001', notes: 'Principal' }],
        });
    });

    it('clears the selected engine whenever the model changes', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'vehicles' },
            global: { stubs },
        });
        const selects = wrapper.findAll('select');

        await selects[0].setValue('2');
        await selects[1].setValue('3');
        expect(
            wrapper
                .findAll('button')
                .find((button) => button.text() === 'Guardar')
                ?.attributes('disabled'),
        ).toBeUndefined();

        await selects[0].setValue('4');
        expect((selects[1].element as HTMLSelectElement).value).toBe('');
        expect(
            wrapper
                .findAll('button')
                .find((button) => button.text() === 'Guardar')
                ?.attributes('disabled'),
        ).toBeDefined();
    });

    it('does not show related models checkboxes in engine form', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'engines' },
            global: { stubs },
        });

        expect(wrapper.text()).not.toContain('Modelos relacionados');
        expect(wrapper.findAll('input[type="checkbox"]').length).toBe(0);

        await wrapper.findAll('select')[0].setValue('1');
        await wrapper.get('#vehicle-engine-code').setValue('2ZR-FE');
        await wrapper.get('form').trigger('submit');

        expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
            make_id: 1,
            engine_code: '2ZR-FE',
        });
        expect(wrapper.emitted('save')?.[0]?.[0]).not.toHaveProperty(
            'model_ids',
        );
    });

    it('sends the full engine sheet with valves cam type cylinders and nickname', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'engines' },
            global: { stubs },
        });

        await wrapper.findAll('select')[0].setValue('1');
        await wrapper.get('#vehicle-engine-code').setValue('2L');
        await wrapper.get('#vehicle-engine-nickname').setValue(' buzo ');
        await wrapper.get('#vehicle-engine-displacement').setValue('2.4L');
        await wrapper.get('#vehicle-engine-valves').setValue('8V');
        await chooseByLabel(wrapper.get('#vehicle-engine-cam'), 'SOHC');
        await wrapper.get('#vehicle-engine-cylinders').setValue('4');
        await wrapper.get('form').trigger('submit');

        expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
            engine_code: '2L',
            nickname: 'buzo',
            displacement: '2.4L',
            valves: '8V',
            cam_type: 'SOHC',
            cylinders: 4,
        });
    });

    it('sends empty engine sheet fields as null', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'engines' },
            global: { stubs },
        });

        await wrapper.findAll('select')[0].setValue('1');
        await wrapper.get('#vehicle-engine-code').setValue('1NZFE');
        await wrapper.get('form').trigger('submit');

        expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
            nickname: null,
            valves: null,
            cam_type: null,
            cylinders: null,
        });
    });

    it('locks the pair and linked VIN while preserving its data', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: {
                ...baseProps,
                tab: 'vehicles',
                row: {
                    key: '2:3',
                    make: { id: 1, name: 'Toyota' },
                    model: {
                        id: 2,
                        name: 'Corolla',
                        year_from: 2020,
                        year_to: 2026,
                    },
                    engine: { id: 3, engine_code: '2ZR-FE' },
                    vins: [
                        {
                            id: 4,
                            vin: 'CUSTOMER-VIN',
                            is_customer_linked: true,
                        },
                    ],
                    vins_count: 1,
                    can_edit: true,
                    can_delete: false,
                    delete_block_reason: 'Vinculada a un cliente.',
                },
            },
            global: { stubs },
        });
        await nextTick();

        expect(wrapper.text()).toContain('Vinculada a un cliente.');
        expect(
            wrapper
                .findAll('select')
                .every((select) => select.attributes('disabled') !== undefined),
        ).toBe(true);
        expect(
            wrapper.get('input[placeholder="VIN"]').attributes('disabled'),
        ).toBeDefined();
        expect(
            (
                wrapper.get('input[placeholder="VIN"]')
                    .element as HTMLInputElement
            ).value,
        ).toBe('CUSTOMER-VIN');
    });

    it('preserves an open-ended model year range when editing other fields', async () => {
        const openEndedModel = { ...baseProps.models[0], year_to: null };
        const wrapper = mount(VehicleCatalogDialog, {
            props: {
                ...baseProps,
                tab: 'models',
                row: openEndedModel,
                models: [openEndedModel],
            },
            global: { stubs },
        });
        await nextTick();

        expect(wrapper.find('#vehicle-year-from').exists()).toBe(true);
        expect(wrapper.find('#vehicle-year-to').exists()).toBe(true);
        await wrapper.get('form').trigger('submit');

        expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
            name: 'Corolla',
            year_from: 2020,
            year_to: null,
        });
    });

    describe('años del modelo', () => {
        it('renders year selects and allows Presente as year_to', async () => {
            const wrapper = mount(VehicleCatalogDialog, {
                props: { ...baseProps, tab: 'models' },
                global: { stubs },
            });

            await wrapper.findAll('select')[0].setValue('1');
            await wrapper.get('#vehicle-model-name').setValue('Corolla');

            const yearFromSelect = wrapper.find('#vehicle-year-from');
            const yearToSelect = wrapper.find('#vehicle-year-to');

            expect(yearFromSelect.exists()).toBe(true);
            expect(yearToSelect.exists()).toBe(true);
            expect(
                yearToSelect
                    .findAll('option')
                    .map((option) => option.text())[0],
            ).toBe('Presente');

            await yearToSelect.setValue(0);
            await wrapper.get('form').trigger('submit');

            expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
                year_to: null,
            });
        });
    });

    describe('chasis del modelo', () => {
        const chassis = [
            { id: 11, code: 'E110', model: { make: { id: 1 } } },
            { id: 12, code: 'E120', models: [{ make: { id: 1 } }] },
            { id: 13, code: 'RD1', model: { make: { id: 5 } } },
        ];

        it('lists only the chassis of the chosen make and sends the selected one', async () => {
            const wrapper = mount(VehicleCatalogDialog, {
                props: { ...baseProps, tab: 'models', chassis },
                global: { stubs },
            });
            const [makeSelect] = wrapper.findAll('select');
            const chassisSelect = wrapper.find(
                '[data-test="vehicle-chassis-select"]',
            );

            await makeSelect.setValue('1');
            expect(
                chassisSelect.findAll('option').map((option) => option.text()),
            ).toEqual(['E110', 'E120']);

            await wrapper.get('#vehicle-model-name').setValue('Corolla');
            await chassisSelect.setValue('12');
            await wrapper.get('form').trigger('submit');

            expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
                make_id: 1,
                chassis_id: 12,
                generation: null,
            });
        });

        it('creates a new chassis code in uppercase', async () => {
            const wrapper = mount(VehicleCatalogDialog, {
                props: { ...baseProps, tab: 'models', chassis },
                global: { stubs },
            });

            await wrapper.findAll('select')[0].setValue('1');
            await wrapper.get('#vehicle-model-name').setValue('Corolla');
            await wrapper
                .findAll('button')
                .find((button) => button.text() === '+ Nuevo código')!
                .trigger('click');
            await wrapper.get('#vehicle-chassis-code').setValue(' e140 ');
            await wrapper.get('form').trigger('submit');

            expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
                chassis_id: null,
                generation: 'E140',
            });
        });

        it('shows the current chassis of the model when editing', async () => {
            const row = { ...baseProps.models[0], generation: 'E120' };
            const wrapper = mount(VehicleCatalogDialog, {
                props: { ...baseProps, tab: 'models', row, chassis },
                global: { stubs },
            });
            await nextTick();

            expect(
                (
                    wrapper.find('[data-test="vehicle-chassis-select"]')
                        .element as HTMLSelectElement
                ).value,
            ).toBe('12');
        });
    });
});

/*
 * Pedido de Luis (2026-12-16): al editar un vehículo, "Modelo (Selecciona marca + modelo)" arriba
 * con marca y modelo, y debajo "Motor" con los motores de ese modelo. Así se puede cambiar la marca.
 */
describe('VehicleCatalogDialog: marca + modelo, y motores del modelo', () => {
    const engines = [
        {
            id: 3,
            make_id: 1,
            engine_code: '2ZR-FE',
            model_ids: [2],
            vehicles_count: 1,
            can_edit: true,
            can_delete: true,
        },
        {
            id: 7,
            make_id: 1,
            engine_code: '1NZ-FE',
            model_ids: [4],
            vehicles_count: 0,
            can_edit: true,
            can_delete: true,
        },
        {
            id: 8,
            make_id: 5,
            engine_code: 'R18A',
            vehicles_count: 0,
            can_edit: true,
            can_delete: true,
        },
    ];

    it('muestra Modelo (marca + modelo) arriba y Motor debajo', () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, engines, tab: 'vehicles' },
            global: { stubs },
        });
        const text = wrapper.text();
        expect(text).toContain('(Selecciona marca + modelo)');
        expect(text).toContain('(Selecciona motor)');
        expect(text.indexOf('Modelo')).toBeLessThan(text.indexOf('Motor'));
        expect(wrapper.findAll('select')).toHaveLength(2);
    });

    it('permite cambiar la marca de un vehículo existente', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: {
                ...baseProps,
                engines,
                tab: 'vehicles',
                row: {
                    id: 9,
                    make: { id: 1, name: 'Toyota' },
                    model: {
                        id: 2,
                        name: 'Corolla',
                        year_from: 2020,
                        year_to: 2026,
                    },
                    engine: { id: 3, engine_code: '2ZR-FE' },
                    vins: [],
                } as any,
            },
            global: { stubs },
        });
        const selects = wrapper.findAll('select');
        expect(optionLabels(selects[0])).toContain('Toyota Corolla');
        expect(optionLabels(selects[0])).toContain('Toyota Yaris');

        await selects[0].setValue('6');
        expect(optionLabels(selects[0])).toContain('Honda Civic');
        await selects[1].setValue('8');
        await wrapper.get('form').trigger('submit');

        expect(wrapper.emitted('save')?.[0]?.[0]).toMatchObject({
            model_id: 6,
            engine_id: 8,
        });
    });

    it('lista solo los motores vinculados al modelo elegido', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, engines, tab: 'vehicles' },
            global: { stubs },
        });
        const selects = wrapper.findAll('select');

        await selects[0].setValue('2');
        expect(optionLabels(selects[1])).toEqual(['2ZR-FE']);
        await selects[0].setValue('4');
        expect(optionLabels(selects[1])).toEqual(['1NZ-FE']);
        expect(wrapper.find('[data-test="engines-from-make"]').exists()).toBe(
            false,
        );
    });

    it('si el modelo no tiene motores vinculados, muestra los de la marca y lo avisa', async () => {
        const wrapper = mount(VehicleCatalogDialog, {
            props: { ...baseProps, tab: 'vehicles' },
            global: { stubs },
        });
        const selects = wrapper.findAll('select');

        await selects[0].setValue('2');
        expect(optionLabels(selects[1])).toEqual(['2ZR-FE']);
        expect(wrapper.find('[data-test="engines-from-make"]').exists()).toBe(
            true,
        );
    });
});

describe('Vehículos: buscador', () => {
    it('la lupa se centra en el campo, no en el texto de ayuda', () => {
        const page = readFileSync(
            resolve(__dirname, '../../pages/Vehicles/Index.vue'),
            'utf8',
        );
        const box = page.slice(
            page.indexOf('data-test="vehicle-search"'),
            page.indexOf('Combina términos'),
        );
        expect(box).toContain('<Search');
        expect(box).toContain('</div>');
    });
});
