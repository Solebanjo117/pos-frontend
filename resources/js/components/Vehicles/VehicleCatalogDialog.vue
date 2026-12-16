<script setup lang="ts">
import { Plus, Trash2 } from 'lucide-vue-next';
import { computed, reactive, watch, useId } from 'vue';
import AppModal from '@/components/ui/AppModal.vue';
import AppSelect from '@/components/ui/AppSelect.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SearchableSelect, {
    type SelectOption,
} from '@/components/ui/SearchableSelect.vue';
import type {
    VehicleCatalogRow,
    VehicleCatalogTab,
    VehicleConfigurationRow,
    VehicleEngineRow,
    VehicleMakeRow,
    VehicleModelRow,
} from '@/composables/useVehicleCatalog';
import { engineSheet } from '@/composables/useVehicleCatalog';

interface ChassisOption {
    id: number;
    code: string;
    name?: string | null;
    model?: { make?: { id: number } | null } | null;
    models?: Array<{ make?: { id: number } | null }>;
}

const props = defineProps<{
    open: boolean;
    tab: VehicleCatalogTab;
    row: VehicleCatalogRow | null;
    makes: VehicleMakeRow[];
    models: VehicleModelRow[];
    engines: VehicleEngineRow[];
    chassis: ChassisOption[];
    processing: boolean;
    error?: string | null;
}>();

const emit = defineEmits<{
    close: [];
    save: [payload: Record<string, unknown>];
}>();

const currentYear = new Date().getFullYear();
const form = reactive({
    name: '',
    make_id: null as number | null,
    model_id: null as number | null,
    engine_id: null as number | null,
    model_ids: [] as number[],
    year_from: currentYear,
    year_to: currentYear as number | null,
    generation: '',
    chassis_id: null as number | null,
    new_chassis: false,
    engine_code: '',
    nickname: '',
    displacement: '',
    valves: '',
    cam_type: '',
    cylinders: '' as string | number,
    fuel_type: 'Gasoline',
    aspiration: '',
    vins: [] as Array<{
        id?: number;
        vin: string;
        notes: string;
        linked: boolean;
    }>,
});

const isEditing = computed(() => props.row !== null);
const hasOpenYearRange = computed(
    () =>
        props.tab === 'models' &&
        props.row !== null &&
        (props.row as VehicleModelRow).year_to === null,
);
const title = computed(() => {
    const noun = {
        makes: 'marca',
        engines: 'motor',
        models: 'modelo',
        vehicles: 'vehículo',
    }[props.tab];
    return `${isEditing.value ? 'Editar' : 'Nuevo'} ${noun}`;
});

const description = computed(() => {
    if (props.tab === 'vehicles') {
        return 'Relaciona un modelo con un motor y administra sus VIN.';
    }
    return 'Los cambios se aplicarán al catálogo automotriz de HermeX.';
});

const makeOptions = computed<SelectOption[]>(() =>
    props.makes.map((make) => ({ value: make.id, label: make.name })),
);
const modelOptions = computed<SelectOption[]>(() =>
    props.models
        .filter(
            (model) => !form.make_id || model.make_id === Number(form.make_id),
        )
        .map((model) => ({
            value: model.id,
            label: form.make_id
                ? model.name
                : `${model.make?.name ?? ''} ${model.name}`.trim(),
            sublabel: `${model.year_from}-${model.year_to ?? 'Presente'}${model.generation ? ` • ${model.generation}` : ''}`,
        })),
);

/**
 * Motores del modelo elegido (2026-12-16, pedido de Luis): los vinculados a ese modelo. Si el
 * modelo todavía no tiene motores vinculados, se muestran los de su marca para no quedar sin opción.
 */
const engineBelongsToModel = (engine: VehicleEngineRow, modelId: number) =>
    Number(engine.model_id) === modelId ||
    (engine.model_ids ?? []).map(Number).includes(modelId) ||
    (engine.models ?? []).some((model) => Number(model.id) === modelId);

const modelEngines = computed(() => {
    const modelId = Number(form.model_id);
    if (!modelId) return [];
    return props.engines.filter((engine) =>
        engineBelongsToModel(engine, modelId),
    );
});
const enginesFromMake = computed(
    () => Boolean(form.model_id) && modelEngines.value.length === 0,
);

const engineOptions = computed<SelectOption[]>(() => {
    const selectedModel = props.models.find(
        (model) => model.id === Number(form.model_id),
    );
    const makeId = selectedModel?.make_id ?? form.make_id;
    const candidates = modelEngines.value.length
        ? modelEngines.value
        : props.engines.filter(
              (engine) => !makeId || engine.make_id === Number(makeId),
          );
    // El motor ya elegido siempre aparece, aunque no esté vinculado al modelo.
    const current = props.engines.find(
        (engine) => engine.id === Number(form.engine_id),
    );
    if (current && !candidates.includes(current)) candidates.push(current);
    return candidates.map((engine) => ({
        value: engine.id,
        label: engine.nickname
            ? `${engine.engine_code} (${engine.nickname})`
            : engine.engine_code,
        sublabel: [
            engine.make?.name,
            engineSheet(engine),
            engine.fuel_type,
            engine.aspiration,
        ]
            .filter(Boolean)
            .join(' • '),
    }));
});
const chassisBelongsToMake = (chassis: ChassisOption, makeId: number) =>
    chassis.model?.make?.id === makeId ||
    (chassis.models ?? []).some((model) => model.make?.id === makeId);

// Solo los chasis de la marca elegida (P15 de Nissan no es P15 de otra marca).
const chassisOptions = computed<SelectOption[]>(() => {
    const makeId = Number(form.make_id);
    if (!makeId) return [];
    const seen = new Set<string>();
    return props.chassis
        .filter(
            (chassis) =>
                chassis.id === form.chassis_id ||
                chassisBelongsToMake(chassis, makeId),
        )
        .filter((chassis) => {
            const code = chassis.code.toUpperCase();
            if (seen.has(code) && chassis.id !== form.chassis_id) return false;
            seen.add(code);
            return true;
        })
        .sort((left, right) => left.code.localeCompare(right.code))
        .map((chassis) => ({
            value: chassis.id,
            label: chassis.code,
            sublabel: chassis.name ?? undefined,
        }));
});

const toggleNewChassis = () => {
    form.new_chassis = !form.new_chassis;
    form.chassis_id = null;
    form.generation = '';
};
const modelsForEngine = computed(() =>
    props.models.filter(
        (model) => !form.make_id || model.make_id === Number(form.make_id),
    ),
);
const pairLocked = computed(
    () => props.tab === 'vehicles' && Boolean(props.row?.delete_block_reason),
);
const canSubmit = computed(() => {
    if (props.tab === 'makes') return form.name.trim().length > 0;
    if (props.tab === 'models') {
        return (
            form.make_id !== null &&
            form.name.trim().length > 0 &&
            Number.isInteger(Number(form.year_from)) &&
            (form.year_to === null
                ? hasOpenYearRange.value
                : Number.isInteger(Number(form.year_to)) &&
                  Number(form.year_to) >= Number(form.year_from) &&
                  Number(form.year_to) <= currentYear + 2) &&
            Number(form.year_from) >= 1900 &&
            Number(form.year_from) <= currentYear + 2
        );
    }
    if (props.tab === 'engines') {
        return (
            form.make_id !== null &&
            form.engine_code.trim().length > 0 &&
            form.fuel_type.length > 0
        );
    }

    const model = props.models.find((item) => item.id === form.model_id);
    const engine = props.engines.find((item) => item.id === form.engine_id);
    return Boolean(model && engine && model.make_id === engine.make_id);
});

const normalizeSelectId = (value: string | number | null): number | null => {
    if (value === null || value === '') return null;
    const normalized = Number(value);
    return Number.isInteger(normalized) && normalized > 0 ? normalized : null;
};

const handleMakeChange = (value: string | number | null) => {
    const makeId = normalizeSelectId(value);
    if (makeId === form.make_id) return;
    form.make_id = makeId;
    form.model_id = null;
    form.engine_id = null;
    form.model_ids = [];
    form.chassis_id = null;
};

const handleModelChange = (value: string | number | null) => {
    const modelId = normalizeSelectId(value);
    if (modelId === form.model_id) return;
    form.model_id = modelId;
    form.engine_id = null;
    const model = props.models.find((item) => item.id === modelId);
    form.make_id = model?.make_id ?? null;
};

const handleEngineChange = (value: string | number | null) => {
    form.engine_id = normalizeSelectId(value);
};

const resetForm = () => {
    Object.assign(form, {
        name: '',
        make_id: null,
        model_id: null,
        engine_id: null,
        model_ids: [],
        year_from: currentYear,
        year_to: currentYear,
        generation: '',
        chassis_id: null,
        new_chassis: false,
        engine_code: '',
        nickname: '',
        displacement: '',
        valves: '',
        cam_type: '',
        cylinders: '',
        fuel_type: 'Gasoline',
        aspiration: '',
        vins: [],
    });

    if (!props.row) return;
    if (props.tab === 'makes') {
        form.name = (props.row as VehicleMakeRow).name;
    } else if (props.tab === 'models') {
        const row = props.row as VehicleModelRow;
        form.name = row.name;
        form.make_id = row.make_id;
        form.year_from = row.year_from;
        form.year_to = row.year_to;
        // El chasis actual del modelo es su código (generation); se busca entre los chasis de la marca.
        const code = (row.generation ?? '').toUpperCase();
        const current =
            row.chassis?.find(
                (chassis) => chassis.code.toUpperCase() === code,
            ) ??
            props.chassis.find(
                (chassis) =>
                    chassis.code.toUpperCase() === code &&
                    chassisBelongsToMake(chassis, row.make_id),
            );
        form.chassis_id = code ? (current?.id ?? null) : null;
        form.new_chassis = Boolean(code) && !current;
        form.generation = form.new_chassis ? code : '';
    } else if (props.tab === 'engines') {
        const row = props.row as VehicleEngineRow;
        form.make_id = row.make_id;
        form.model_ids =
            row.model_ids ?? row.models?.map((model) => model.id) ?? [];
        form.engine_code = row.engine_code;
        form.nickname = row.nickname ?? '';
        form.displacement = row.displacement ?? '';
        form.valves = row.valves ?? '';
        form.cam_type = row.cam_type ?? '';
        form.cylinders = row.cylinders ?? '';
        form.fuel_type = row.fuel_type ?? 'Gasoline';
        form.aspiration = row.aspiration ?? '';
    } else {
        const row = props.row as VehicleConfigurationRow;
        form.make_id = row.make.id;
        form.model_id = row.model.id;
        form.engine_id = row.engine.id;
        form.vins = row.vins.map((vin) => ({
            id: vin.id,
            vin: vin.vin,
            notes: vin.notes ?? '',
            linked: Boolean(vin.is_customer_linked),
        }));
    }
};

watch(
    () => [props.open, props.row, props.tab],
    () => {
        if (props.open) resetForm();
    },
    { immediate: true },
);

const toggleModel = (modelId: number) => {
    form.model_ids = form.model_ids.includes(modelId)
        ? form.model_ids.filter((id) => id !== modelId)
        : [...form.model_ids, modelId];
};

const addVin = () => {
    form.vins.push({ vin: '', notes: '', linked: false });
};

const removeVin = (index: number) => {
    if (form.vins[index]?.linked) return;
    form.vins.splice(index, 1);
};

const submit = () => {
    if (!canSubmit.value) return;
    if (props.tab === 'makes') {
        emit('save', { name: form.name.trim() });
        return;
    }
    if (props.tab === 'models') {
        emit('save', {
            make_id: form.make_id,
            name: form.name.trim(),
            year_from: Number(form.year_from),
            ...(form.year_to === null ? {} : { year_to: Number(form.year_to) }),
            // Un solo dato: chasis existente (chassis_id) o código nuevo (generation).
            generation: form.new_chassis
                ? form.generation.trim().toUpperCase() || null
                : null,
            chassis_id: form.new_chassis ? null : form.chassis_id,
        });
        return;
    }
    if (props.tab === 'engines') {
        emit('save', {
            make_id: form.make_id,
            model_ids: form.model_ids,
            engine_code: form.engine_code.trim(),
            nickname: form.nickname.trim() || null,
            displacement: form.displacement.trim() || null,
            valves: form.valves.trim() || null,
            cam_type: form.cam_type || null,
            cylinders:
                String(form.cylinders).trim() === ''
                    ? null
                    : Number(form.cylinders),
            fuel_type: form.fuel_type,
            aspiration: form.aspiration.trim() || null,
        });
        return;
    }
    emit('save', {
        model_id: form.model_id,
        engine_id: form.engine_id,
        vins: form.vins
            .filter((vin) => vin.vin.trim())
            .map((vin) => ({
                vin: vin.vin.trim().toUpperCase(),
                notes: vin.notes.trim() || null,
            })),
    });
};

// Id único por instancia: los botones del pie envían el formulario con form="...".
const formId = useId();
</script>

<template>
    <AppModal
        :open="open"
        :title="title"
        :description="description"
        size="md"
        @close="emit('close')"
    >
        <form :id="formId" class="space-y-5" @submit.prevent="submit">
            <div v-if="tab === 'makes'" class="space-y-2">
                <Label for="vehicle-make-name">Nombre de la marca</Label>
                <Input
                    id="vehicle-make-name"
                    v-model="form.name"
                    required
                    autocomplete="off"
                    placeholder="Ej: Toyota"
                />
            </div>

            <template v-else-if="tab === 'models'">
                <div class="space-y-2">
                    <Label>Marca</Label>
                    <SearchableSelect
                        :model-value="form.make_id"
                        :options="makeOptions"
                        placeholder="Selecciona una marca"
                        @update:model-value="handleMakeChange"
                    />
                </div>
                <div class="space-y-2">
                    <Label for="vehicle-model-name">Modelo</Label>
                    <Input
                        id="vehicle-model-name"
                        v-model="form.name"
                        required
                        placeholder="Ej: COROLLA"
                        class="uppercase"
                    />
                </div>
                <div class="grid gap-4 sm:grid-cols-2">
                    <div class="space-y-2">
                        <Label for="vehicle-year-from">Año desde</Label>
                        <Input
                            id="vehicle-year-from"
                            v-model.number="form.year_from"
                            type="number"
                            min="1900"
                            :max="currentYear + 2"
                            required
                        />
                    </div>
                    <div class="space-y-2">
                        <Label for="vehicle-year-to">Año hasta</Label>
                        <Input
                            id="vehicle-year-to"
                            :model-value="form.year_to ?? ''"
                            @update:model-value="
                                form.year_to =
                                    $event === '' ? null : Number($event)
                            "
                            type="number"
                            min="1900"
                            :max="currentYear + 2"
                            :required="!hasOpenYearRange"
                        />
                    </div>
                </div>
                <div class="space-y-2">
                    <div class="flex items-center justify-between">
                        <Label for="vehicle-chassis-code">Chasis</Label>
                        <button
                            type="button"
                            class="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300"
                            @click="toggleNewChassis"
                        >
                            {{
                                form.new_chassis
                                    ? 'Elegir uno existente'
                                    : '+ Nuevo código'
                            }}
                        </button>
                    </div>
                    <Input
                        v-if="form.new_chassis"
                        id="vehicle-chassis-code"
                        v-model="form.generation"
                        maxlength="20"
                        placeholder="Código de chasis (ej: E110)"
                        class="uppercase"
                    />
                    <SearchableSelect
                        v-else
                        v-model="form.chassis_id"
                        :options="chassisOptions"
                        :clearable="true"
                        :disabled="!form.make_id"
                        :placeholder="
                            form.make_id
                                ? 'Sin chasis'
                                : 'Primero elige la marca'
                        "
                        aria-label="Chasis"
                    />
                </div>
            </template>

            <template v-else-if="tab === 'engines'">
                <div class="space-y-2">
                    <Label>Marca</Label>
                    <SearchableSelect
                        :model-value="form.make_id"
                        :options="makeOptions"
                        placeholder="Selecciona una marca"
                        @update:model-value="handleMakeChange"
                    />
                </div>
                <div class="grid gap-4 sm:grid-cols-2">
                    <div class="space-y-2">
                        <Label for="vehicle-engine-code">Código</Label>
                        <Input
                            id="vehicle-engine-code"
                            v-model="form.engine_code"
                            required
                            placeholder="Ej: 2ZR-FE"
                        />
                    </div>
                    <div class="space-y-2">
                        <Label for="vehicle-engine-nickname"
                            >Apodo (opcional)</Label
                        >
                        <Input
                            id="vehicle-engine-nickname"
                            v-model="form.nickname"
                            placeholder="Ej: CABALLITO"
                        />
                    </div>
                </div>
                <div class="grid gap-4 sm:grid-cols-4">
                    <div class="space-y-2">
                        <Label for="vehicle-engine-displacement"
                            >Cilindrada</Label
                        >
                        <Input
                            id="vehicle-engine-displacement"
                            v-model="form.displacement"
                            placeholder="Ej: 1.8L"
                        />
                    </div>
                    <div class="space-y-2">
                        <Label for="vehicle-engine-valves">Válvulas</Label>
                        <Input
                            id="vehicle-engine-valves"
                            v-model="form.valves"
                            placeholder="Ej: 16V"
                        />
                    </div>
                    <div class="space-y-2">
                        <Label for="vehicle-engine-cam">Árbol de levas</Label>
                        <AppSelect
                            id="vehicle-engine-cam"
                            v-model="form.cam_type"
                            class="w-full"
                            :options="[
                                { value: '', label: '—' },
                                { value: 'SOHC', label: 'SOHC' },
                                { value: 'DOHC', label: 'DOHC' },
                                { value: 'OHV', label: 'OHV' },
                            ]"
                        />
                    </div>
                    <div class="space-y-2">
                        <Label for="vehicle-engine-cylinders">Cilindros</Label>
                        <Input
                            id="vehicle-engine-cylinders"
                            v-model="form.cylinders"
                            type="number"
                            min="1"
                            max="16"
                            placeholder="Ej: 4"
                        />
                    </div>
                </div>
                <div class="grid gap-4 sm:grid-cols-2">
                    <div class="space-y-2">
                        <Label for="vehicle-engine-fuel">Combustible</Label>
                        <AppSelect
                            id="vehicle-engine-fuel"
                            v-model="form.fuel_type"
                            class="w-full"
                            :options="[
                                { value: 'Gasoline', label: 'Gasolina' },
                                { value: 'Diesel', label: 'Diésel' },
                                { value: 'Hybrid', label: 'Híbrido' },
                                { value: 'Electric', label: 'Eléctrico' },
                            ]"
                        />
                    </div>
                    <div class="space-y-2">
                        <Label for="vehicle-engine-aspiration"
                            >Aspiración</Label
                        >
                        <Input
                            id="vehicle-engine-aspiration"
                            v-model="form.aspiration"
                            placeholder="Ej: Turbo"
                        />
                    </div>
                </div>
                <fieldset class="space-y-2">
                    <legend class="text-sm font-medium">
                        Modelos relacionados
                    </legend>
                    <div
                        class="max-h-44 space-y-1 overflow-y-auto rounded-lg border p-2"
                    >
                        <label
                            v-for="model in modelsForEngine"
                            :key="model.id"
                            class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                        >
                            <input
                                type="checkbox"
                                :checked="form.model_ids.includes(model.id)"
                                @change="toggleModel(model.id)"
                            />
                            <span>{{ model.name }}</span>
                            <span class="text-muted-foreground"
                                >{{ model.year_from }}-{{
                                    model.year_to ?? 'Presente'
                                }}</span
                            >
                        </label>
                        <p
                            v-if="modelsForEngine.length === 0"
                            class="p-2 text-sm text-muted-foreground"
                        >
                            Selecciona una marca para ver sus modelos.
                        </p>
                    </div>
                </fieldset>
            </template>

            <template v-else>
                <div
                    v-if="pairLocked"
                    class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                >
                    {{ row?.delete_block_reason }} El modelo y el motor no
                    pueden trasladarse desde esta configuración.
                </div>
                <div class="space-y-2" data-test="vehicle-model-field">
                    <Label>
                        Modelo
                        <span class="font-normal text-muted-foreground"
                            >(Selecciona marca + modelo)</span
                        >
                    </Label>
                    <div
                        class="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
                    >
                        <SearchableSelect
                            data-test="vehicle-make-select"
                            :model-value="form.make_id"
                            :options="makeOptions"
                            :disabled="pairLocked"
                            placeholder="Marca"
                            @update:model-value="handleMakeChange"
                        />
                        <SearchableSelect
                            data-test="vehicle-model-select"
                            :model-value="form.model_id"
                            :options="modelOptions"
                            :disabled="pairLocked || !form.make_id"
                            :placeholder="
                                form.make_id
                                    ? 'Selecciona un modelo'
                                    : 'Primero elige la marca'
                            "
                            @update:model-value="handleModelChange"
                        />
                    </div>
                </div>
                <div class="space-y-2" data-test="vehicle-engine-field">
                    <Label>
                        Motor
                        <span class="font-normal text-muted-foreground"
                            >(Selecciona motor)</span
                        >
                    </Label>
                    <SearchableSelect
                        data-test="vehicle-engine-select"
                        :model-value="form.engine_id"
                        :options="engineOptions"
                        :disabled="pairLocked || !form.model_id"
                        :placeholder="
                            form.model_id
                                ? 'Selecciona un motor'
                                : 'Primero elige el modelo'
                        "
                        @update:model-value="handleEngineChange"
                    />
                    <p
                        v-if="enginesFromMake"
                        data-test="engines-from-make"
                        class="text-xs text-muted-foreground"
                    >
                        Este modelo aún no tiene motores vinculados; se muestran
                        los motores de la marca.
                    </p>
                </div>
                <div class="space-y-3">
                    <div class="flex items-center justify-between">
                        <Label>VIN registrados</Label>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            @click="addVin"
                        >
                            <Plus class="mr-2 h-4 w-4" />Agregar VIN
                        </Button>
                    </div>
                    <div
                        v-for="(vin, index) in form.vins"
                        :key="vin.id ?? `new-${index}`"
                        class="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_auto]"
                    >
                        <Input
                            v-model="vin.vin"
                            :disabled="vin.linked"
                            maxlength="40"
                            placeholder="VIN"
                            class="font-mono uppercase"
                        />
                        <Input
                            v-model="vin.notes"
                            maxlength="255"
                            placeholder="Notas opcionales"
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="vin.linked"
                            :title="
                                vin.linked
                                    ? 'Este VIN está vinculado a un cliente'
                                    : 'Eliminar VIN'
                            "
                            @click="removeVin(index)"
                        >
                            <Trash2 class="h-4 w-4 text-destructive" />
                        </Button>
                    </div>
                    <p
                        v-if="form.vins.length === 0"
                        class="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground"
                    >
                        La configuración puede guardarse sin VIN.
                    </p>
                </div>
            </template>

            <p v-if="error" class="text-sm text-destructive" role="alert">
                {{ error }}
            </p>
        </form>

        <template #footer>
            <Button type="button" variant="outline" @click="emit('close')">
                Cancelar
            </Button>
            <Button
                type="submit"
                :form="formId"
                :disabled="processing || !canSubmit"
            >
                {{ processing ? 'Guardando…' : 'Guardar' }}
            </Button>
        </template>
    </AppModal>
</template>
