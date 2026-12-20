<script setup lang="ts">
import { Head, usePage } from '@inertiajs/vue3';
import { ShoppingCart, Check, Info, Filter, Download } from 'lucide-vue-next';
import { ref, onMounted, onUnmounted, watch, computed } from 'vue';
import ProductCatalogView from '@/components/Products/ProductCatalogView.vue';
import ProductDetailModal from '@/components/Products/ProductDetailModal.vue';
import ProductFiltersComponent from '@/components/Products/ProductFilters.vue';
import type { ProductFilterValues } from '@/components/Products/ProductFilters.vue';
import ProductVariantFormModal from '@/components/Products/ProductVariantFormModal.vue';
import SortIcon from '@/components/Products/SortIcon.vue';
import StackedCellList from '@/components/Products/StackedCellList.vue';
import type { StackedCellItem } from '@/components/Products/StackedCellList.vue';
import AppSelect from '@/components/ui/AppSelect.vue';
import EmptyState from '@/components/ui/EmptyState.vue';
import ErrorMessage from '@/components/ui/ErrorMessage.vue';
import LoadingState from '@/components/ui/LoadingState.vue';
import PriceDisplay from '@/components/ui/PriceDisplay.vue';
import { useBrands } from '@/composables/useBrands';
import { useCategories } from '@/composables/useCategories';
import { usePOS } from '@/composables/usePOS';
import { usePosSettings } from '@/composables/usePosSettings';
import { useProducts } from '@/composables/useProducts';
import { useSuppliers } from '@/composables/useSuppliers';

import AppLayout from '@/layouts/AppLayout.vue';
import { productsApi } from '@/services/api/products';
import { ReportsApiService } from '@/services/reports';
import { type BreadcrumbItem } from '@/types';
import type { Product, ProductFilters } from '@/types/product';
import {
    canManageCatalog,
    canManagePurchasingRecords,
} from '@/utils/catalogPermissions';

const page = usePage();

// Celdas con varios valores (2 visibles + "ver más"): el principal primero y en negrita.
const productCodeItems = (product: Product): StackedCellItem[] => {
    const codes = (product.codes ?? []).map((code) => ({
        label: code.code,
        primary: Boolean(code.is_primary),
    }));
    if (codes.length) return codes;
    const fallback = product.sku_base || product.default_variant?.sku;
    return fallback ? [{ label: fallback, primary: true }] : [];
};
const productCategoryItems = (product: Product): StackedCellItem[] => [
    ...(product.category
        ? [{ label: product.category.name, primary: true }]
        : []),
    ...(product.extra_categories ?? []).map((category) => ({
        label: category.name,
    })),
];
const productVehicleItems = (product: Product): StackedCellItem[] =>
    (product.vehicles ?? []).map((vehicle) => ({
        label: vehicle.label,
        detail: vehicle.detail,
        primary: Boolean(vehicle.primary),
    }));
// Crear: admin, gerente o comprador. Importar: admin o gerente (igual que el backend).
const canManageProducts = computed(() =>
    canManagePurchasingRecords((page.props.auth?.user as any)?.role),
);
const canImportProducts = computed(() =>
    canManageCatalog((page.props.auth?.user as any)?.role),
);
const { currentWarehouseId, initWarehouse } = usePosSettings();

// Filtros de la barra de búsqueda (2026-12-02, como en Lightspeed). Se aplican al cambiarlos.
// Existencia: con las dos casillas marcadas (o ninguna) se ven todos.
const stockWith = ref(false);
const stockWithout = ref(false);
const supplierFilter = ref<number | null>(null);
const inventoryTypeFilter = ref<string | null>(null);
const supplierOptions = ref<Array<{ value: number | null; label: string }>>([
    { value: null, label: 'Todos los proveedores' },
]);
const inventoryTypeOptions = [
    { value: null, label: 'Todos los tipos' },
    { value: 'single', label: 'Inventariable' },
    { value: 'non_inventory', label: 'No inventariable' },
];

const { fetchActiveSuppliers } = useSuppliers();
const loadSupplierOptions = async () => {
    if (!canManageProducts.value) return;
    const list = (await fetchActiveSuppliers()) ?? [];
    supplierOptions.value = [
        { value: null, label: 'Todos los proveedores' },
        ...list.map((supplier: any) => ({
            value: supplier.id,
            label: supplier.name,
        })),
    ];
};
const { categories, fetchCategories } = useCategories();
const brandsComposable = useBrands();
const fetchBrandsList = brandsComposable.fetchBrands;

const showSidebarFilters = ref(true);

const currentSalePriceForVariant = (variant: any, product: Product): number => {
    const activeInventory =
        variant.inventory?.find(
            (item: any) =>
                currentWarehouseId.value &&
                Number(item.warehouse?.id ?? item.warehouse_id) ===
                    Number(currentWarehouseId.value),
        ) ??
        variant.inventory?.find(
            (item: any) =>
                Number(
                    item.current_sale_price ?? item.fifo_sale_price_current,
                ) > 0,
        );

    return Number(
        activeInventory?.current_sale_price ??
            activeInventory?.fifo_sale_price_current ??
            variant.pricing?.base_price ??
            product.pricing?.base_price ??
            0,
    );
};

// Sidebar filter values
const sidebarFilterValues = ref<ProductFilterValues>({
    vehicle_ids: [],
    category_ids: [],
    brand_ids: [],
    min_price: undefined,
    max_price: undefined,
    in_stock: false,
});

// Options available in the sidebar are driven by the current filtered results
// (filters in cascade). We keep the full catalog lists as fallback on first load.
const availableVehicles = ref<
    Array<{ id: number; label: string; detail: string | null }>
>([]);
const availableCategories = ref<Array<{ id: number; name: string }>>([]);
const availableBrands = ref<Array<{ id: number; name: string }>>([]);

const sidebarActiveFilterCount = computed(() => {
    let count = 0;
    if (sidebarFilterValues.value.vehicle_ids.length > 0) count++;
    if (sidebarFilterValues.value.category_ids.length > 0) count++;
    if (sidebarFilterValues.value.brand_ids.length > 0) count++;
    if (sidebarFilterValues.value.min_price != null) count++;
    if (sidebarFilterValues.value.max_price != null) count++;
    if (sidebarFilterValues.value.in_stock) count++;
    return count;
});

/**
 * Update the sidebar option lists from the backend's filter_options and drop
 * any selected value that no longer appears, so the UI never shows a filter that
 * yields zero products. Returns true when a selected value was removed.
 */
const syncSidebarFilterOptions = (): boolean => {
    const opts = filterOptions.value;
    if (!opts) return false;

    availableVehicles.value = opts.vehicles;
    availableCategories.value =
        opts.categories.length > 0 ? opts.categories : categories.value;
    availableBrands.value =
        opts.brands.length > 0 ? opts.brands : brandsComposable.brands.value;

    const validVehicleIds = new Set(opts.vehicles.map((v) => v.id));
    const validCategoryIds = new Set(opts.categories.map((c) => c.id));
    const validBrandIds = new Set(opts.brands.map((b) => b.id));

    const nextVehicleIds = sidebarFilterValues.value.vehicle_ids.filter((id) =>
        validVehicleIds.has(id),
    );
    const nextCategoryIds = sidebarFilterValues.value.category_ids.filter(
        (id) => validCategoryIds.has(id),
    );
    const nextBrandIds = sidebarFilterValues.value.brand_ids.filter((id) =>
        validBrandIds.has(id),
    );

    const changed =
        nextVehicleIds.length !==
            sidebarFilterValues.value.vehicle_ids.length ||
        nextCategoryIds.length !==
            sidebarFilterValues.value.category_ids.length ||
        nextBrandIds.length !== sidebarFilterValues.value.brand_ids.length ||
        nextVehicleIds.some(
            (id, i) => id !== sidebarFilterValues.value.vehicle_ids[i],
        ) ||
        nextCategoryIds.some(
            (id, i) => id !== sidebarFilterValues.value.category_ids[i],
        ) ||
        nextBrandIds.some(
            (id, i) => id !== sidebarFilterValues.value.brand_ids[i],
        );

    if (changed) {
        sidebarFilterValues.value = {
            ...sidebarFilterValues.value,
            vehicle_ids: nextVehicleIds,
            category_ids: nextCategoryIds,
            brand_ids: nextBrandIds,
        };
        filters.value.vehicle_id =
            nextVehicleIds.length > 0 ? nextVehicleIds : undefined;
        filters.value.category_id =
            nextCategoryIds.length > 0 ? nextCategoryIds : undefined;
        filters.value.brand_id =
            nextBrandIds.length > 0 ? nextBrandIds : undefined;
    }

    return changed;
};

const handleSidebarFilterChange = async (newFilters: ProductFilterValues) => {
    sidebarFilterValues.value = newFilters;
    // Map sidebar filter values to the main filters object
    filters.value.vehicle_id =
        newFilters.vehicle_ids.length > 0 ? newFilters.vehicle_ids : undefined;
    filters.value.category_id =
        newFilters.category_ids.length > 0
            ? newFilters.category_ids
            : undefined;
    filters.value.brand_id =
        newFilters.brand_ids.length > 0 ? newFilters.brand_ids : undefined;
    filters.value.min_price = newFilters.min_price;
    filters.value.max_price = newFilters.max_price;
    filters.value.in_stock = newFilters.in_stock || undefined;
    await applyFilters();
};

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Dashboard', href: '/dashboard' },
    { title: 'Inventario', href: '/inventory' },
    { title: 'Productos', href: '/inventory/products' },
];

const {
    products,
    loading,
    error,
    currentPage,
    lastPage,
    total,
    perPage,
    filterOptions,
    fetchProducts,
    restoreProduct,
    nextPage,
    prevPage,
} = useProducts();

const { addToCart } = usePOS();

// Add variant to cart (builds a product-like object from the variant data)
const addVariantToCart = (product: any, variant: any) => {
    const cartProduct = {
        id: product.id,
        name: `${product.name} - ${variant.brand?.name || ''}`,
        sku_base: product.sku_base || variant.sku,
        pricing: product.pricing,
        default_variant: {
            id: variant.id,
            sku: variant.sku,
            brand: variant.brand,
            pricing: variant.pricing,
        },
    };
    addToCart(cartProduct as any, cartProduct.default_variant as any, 1);
    addedFeedback.value = variant.id;
    setTimeout(() => {
        addedFeedback.value = null;
    }, 1200);
};

const addedFeedback = ref<number | null>(null);
const exportingInventory = ref<'backup' | 'template' | null>(null);

// ========== VIEW MODE TOGGLE ==========
const viewMode = ref<'table' | 'catalog'>('table');

// ========== TABLE VIEW STATE ==========
const filters = ref<ProductFilters>({
    search: '',
    status: undefined,
    brand_id: undefined,
    warehouse_id: currentWarehouseId.value || undefined,
    has_stock: false,
});

// ========== ARCHIVE TAB ==========
const archiveTab = ref<'active' | 'archived'>('active');

const buildFetchFilters = (): ProductFilters => ({
    ...filters.value,
    has_stock: undefined,
    in_stock: undefined,
    status: undefined,
    sort: undefined,
    stock:
        stockWith.value === stockWithout.value
            ? undefined
            : stockWith.value
              ? 'with'
              : 'without',
    supplier_id: supplierFilter.value ?? undefined,
    inventory_type: inventoryTypeFilter.value ?? undefined,
    vehicle_id: filters.value.vehicle_id,
    archived: archiveTab.value === 'archived' ? 'true' : 'false',
    sortField: sortField.value,
    sortDirection: sortDirection.value,
});

const setArchived = async (archived: boolean) => {
    archiveTab.value = archived ? 'archived' : 'active';
    currentPage.value = 1;
    await fetchProducts(buildFetchFilters());
};

// ========== SORTING STATE ==========
const sortField = ref<string>('created_at');
const sortDirection = ref<'asc' | 'desc'>('desc');

type ProductsTableColumn =
    | 'expander'
    | 'image'
    | 'sku'
    | 'category'
    | 'vehicle'
    | 'attributes'
    | 'stock'
    | 'actions';

const PRODUCTS_TABLE_WIDTH_STORAGE_KEY =
    'products_index_table_column_widths_v2';
const tableColumns: ProductsTableColumn[] = [
    'expander',
    'image',
    'sku',
    'category',
    'vehicle',
    'attributes',
    'stock',
    'actions',
];
const defaultColumnWidths: Record<ProductsTableColumn, number> = {
    expander: 56,
    image: 72,
    sku: 170,
    category: 170,
    vehicle: 230,
    attributes: 280,
    stock: 92,
    actions: 150,
};
const minColumnWidths: Record<ProductsTableColumn, number> = {
    expander: 44,
    image: 64,
    sku: 130,
    category: 120,
    vehicle: 160,
    attributes: 180,
    stock: 84,
    actions: 120,
};
const tableContainerRef = ref<HTMLElement | null>(null);
const containerWidth = ref(0);
const preferredWidths = ref<Record<ProductsTableColumn, number>>({
    ...defaultColumnWidths,
});

const effectiveColumnWidths = computed(() => {
    const available = containerWidth.value;
    const totalPreferred = tableColumns.reduce(
        (sum, col) => sum + preferredWidths.value[col],
        0,
    );

    if (available <= 0 || available >= totalPreferred) {
        return { ...preferredWidths.value };
    }

    const totalMin = tableColumns.reduce(
        (sum, col) => sum + minColumnWidths[col],
        0,
    );

    if (available <= totalMin) {
        return { ...minColumnWidths };
    }

    const scale = (available - totalMin) / (totalPreferred - totalMin);
    const result = {} as Record<ProductsTableColumn, number>;
    for (const col of tableColumns) {
        result[col] = Math.round(
            minColumnWidths[col] +
                scale * (preferredWidths.value[col] - minColumnWidths[col]),
        );
    }

    return result;
});

const isCompact = computed(() => {
    if (containerWidth.value <= 0) return false;
    const totalPreferred = tableColumns.reduce(
        (sum, col) => sum + preferredWidths.value[col],
        0,
    );
    return containerWidth.value < totalPreferred * 0.85;
});

let resizingColumn: ProductsTableColumn | null = null;
const activeResizeColumn = ref<ProductsTableColumn | null>(null);
let resizeStartX = 0;
let resizeStartWidth = 0;
let suppressSortClickUntil = 0;
let resizeObserver: ResizeObserver | null = null;

const getColumnStyle = (column: ProductsTableColumn) => {
    const width = effectiveColumnWidths.value[column];
    return {
        width: `${width}px`,
    };
};

const getResizeHandleClass = (column: ProductsTableColumn) => [
    'absolute top-0 right-0 h-full w-4 cursor-col-resize select-none transition-colors',
    'after:absolute after:top-2 after:right-1.5 after:bottom-2 after:w-px after:rounded-full after:bg-transparent',
    'hover:bg-emerald-500/10 hover:after:bg-emerald-400',
    activeResizeColumn.value === column
        ? 'bg-emerald-500/15 after:bg-emerald-500'
        : '',
];

const persistColumnWidths = () => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
        PRODUCTS_TABLE_WIDTH_STORAGE_KEY,
        JSON.stringify(preferredWidths.value),
    );
};

const loadColumnWidths = () => {
    if (typeof window === 'undefined') return;

    const raw = window.localStorage.getItem(PRODUCTS_TABLE_WIDTH_STORAGE_KEY);
    if (!raw) return;

    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const loaded: Record<ProductsTableColumn, number> = {
            ...defaultColumnWidths,
        };

        for (const column of tableColumns) {
            const value = parsed[column];
            if (typeof value === 'number' && Number.isFinite(value)) {
                loaded[column] = Math.max(
                    minColumnWidths[column],
                    Math.round(value),
                );
            }
        }

        preferredWidths.value = loaded;
    } catch {
        // Ignore invalid persisted values.
    }
};

const handleColumnResizeMouseMove = (event: MouseEvent) => {
    if (!resizingColumn) return;

    const deltaX = event.clientX - resizeStartX;
    const nextWidth = Math.round(resizeStartWidth + deltaX);
    preferredWidths.value[resizingColumn] = Math.max(
        minColumnWidths[resizingColumn],
        nextWidth,
    );
};

const stopColumnResize = () => {
    if (!resizingColumn) return;

    resizingColumn = null;
    activeResizeColumn.value = null;
    suppressSortClickUntil = Date.now() + 150;
    window.removeEventListener('mousemove', handleColumnResizeMouseMove);
    window.removeEventListener('mouseup', stopColumnResize);
    persistColumnWidths();
};

const startColumnResize = (event: MouseEvent, column: ProductsTableColumn) => {
    event.preventDefault();
    event.stopPropagation();
    suppressSortClickUntil = Date.now() + 400;

    resizingColumn = column;
    activeResizeColumn.value = column;
    resizeStartX = event.clientX;
    resizeStartWidth = preferredWidths.value[column];

    window.addEventListener('mousemove', handleColumnResizeMouseMove);
    window.addEventListener('mouseup', stopColumnResize);
};

const ariaSort = (field: string) =>
    sortField.value === field
        ? sortDirection.value === 'asc'
            ? 'ascending'
            : 'descending'
        : 'none';

const toggleSort = async (field: string) => {
    if (Date.now() < suppressSortClickUntil) return;

    if (sortField.value === field) {
        sortDirection.value = sortDirection.value === 'asc' ? 'desc' : 'asc';
    } else {
        sortField.value = field;
        sortDirection.value = 'asc';
    }
    currentPage.value = 1;
    await fetchProducts(buildFetchFilters());
};

const handlePrevPage = async () => {
    await prevPage(buildFetchFilters());
};

const handleNextPage = async () => {
    await nextPage(buildFetchFilters());
};

// ========== RESTORE ACTIONS ==========
const handleRestore = async (product: Product) => {
    if (
        !confirm(
            `¿Desea restaurar "${product.name}"? Volverá a estar disponible en el sistema.`,
        )
    )
        return;
    try {
        await restoreProduct(product.id);
    } catch (e) {}
};

const expandedRows = ref<Set<number>>(new Set());
// Editar una marca (variante) desde la lista, sin salir de Productos.
const variantEditTarget = ref<{
    productId: number;
    variantId: number;
    productName: string;
    categoryId: number | null;
} | null>(null);
const showVariantEditModal = ref(false);
const openVariantEdit = (product: any, variant: any) => {
    variantEditTarget.value = {
        productId: product.id,
        variantId: variant.id,
        productName: product.name,
        categoryId: product.category_id ?? product.category?.id ?? null,
    };
    showVariantEditModal.value = true;
};
const variantEditCategory = computed<any>(() =>
    variantEditTarget.value?.categoryId
        ? ((categories.value as any[]).find(
              (category) => category.id === variantEditTarget.value?.categoryId,
          ) ?? null)
        : null,
);
const refreshAfterVariantChange = () => fetchProducts(buildFetchFilters());

const selectedProduct = ref<Product | null>(null);

const openDetail = (product: Product) => {
    selectedProduct.value = product;
};
const closeDetail = () => {
    selectedProduct.value = null;
};

const toggleRow = (productId: number) => {
    if (expandedRows.value.has(productId)) {
        expandedRows.value.delete(productId);
    } else {
        expandedRows.value.add(productId);
    }
};

// Fetch products on mount — read any URL query params for deep linking
// Hasta terminar la primera carga se muestra "Cargando productos…" (nunca "No hay productos").
// Las recargas posteriores mantienen la tabla visible y solo la atenúan.
const hasLoadedOnce = ref(false);

onMounted(async () => {
    await initWarehouse();
    loadColumnWidths();
    const params = new URLSearchParams(window.location.search);
    if (params.has('search')) filters.value.search = params.get('search') ?? '';
    if (params.has('brand_id')) {
        const brandId = Number(params.get('brand_id')) || undefined;
        filters.value.brand_id = brandId;
        if (brandId) sidebarFilterValues.value.brand_ids = [brandId];
    }
    if (params.has('category_id')) {
        const categoryId = Number(params.get('category_id')) || undefined;
        filters.value.category_id = categoryId;
        if (categoryId) sidebarFilterValues.value.category_ids = [categoryId];
    }
    if (params.has('vehicle_id')) {
        const vehicleId = Number(params.get('vehicle_id')) || undefined;
        filters.value.vehicle_id = vehicleId;
        if (vehicleId) sidebarFilterValues.value.vehicle_ids = [vehicleId];
    }
    if (params.has('product_line_id'))
        filters.value.product_line_id =
            Number(params.get('product_line_id')) || undefined;
    filters.value.warehouse_id = currentWarehouseId.value || undefined;
    try {
        await Promise.all([
            fetchCategories(),
            fetchBrandsList(),
            fetchProducts(buildFetchFilters()),
            loadSupplierOptions(),
        ]);
        syncSidebarFilterOptions();
    } finally {
        hasLoadedOnce.value = true;
    }
});

onUnmounted(() => {
    stopColumnResize();
    resizeObserver?.disconnect();
});

// Watch warehouse changes
watch(currentWarehouseId, (newId) => {
    if (!hasLoadedOnce.value) return;
    if (filters.value.warehouse_id !== newId) {
        filters.value.warehouse_id = newId || undefined;
        fetchProducts(buildFetchFilters());
    }
});

watch(tableContainerRef, (newEl) => {
    if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
    }
    if (newEl) {
        resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                containerWidth.value = entry.contentRect.width;
            }
        });
        resizeObserver.observe(newEl);
    } else {
        containerWidth.value = 0;
    }
});

const applyFilters = async () => {
    currentPage.value = 1;
    await fetchProducts(buildFetchFilters());
    if (syncSidebarFilterOptions()) {
        // A removed filter may widen the result set, so refresh once more to keep options in sync.
        await fetchProducts(buildFetchFilters());
        syncSidebarFilterOptions();
    }
};

const clearSidebarFilters = () => {
    sidebarFilterValues.value = {
        vehicle_ids: [],
        category_ids: [],
        brand_ids: [],
        min_price: undefined,
        max_price: undefined,
        in_stock: false,
    };
};

const clearFilters = () => {
    clearSidebarFilters();
    filters.value = {
        search: '',
        status: undefined,
        brand_id: undefined,
        category_id: undefined,
        vehicle_id: undefined,
        warehouse_id: currentWarehouseId.value || undefined,
        has_stock: false,
        min_price: undefined,
        max_price: undefined,
        in_stock: undefined,
        sort: undefined,
    };
    stockWith.value = false;
    stockWithout.value = false;
    supplierFilter.value = null;
    inventoryTypeFilter.value = null;
    archiveTab.value = 'active';
    sortField.value = 'created_at';
    sortDirection.value = 'desc';
    applyFilters();
};

const downloadBlob = (blob: Blob, filename: string) => {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
};

const handleInventoryExport = async (template = false) => {
    exportingInventory.value = template ? 'template' : 'backup';
    try {
        const blob = await ReportsApiService.exportInventoryItems('excel', {
            ...buildFetchFilters(),
            template,
        });
        downloadBlob(
            blob,
            template
                ? 'inventory-items-template.xlsx'
                : 'inventory-items-export.xlsx',
        );
    } finally {
        exportingInventory.value = null;
    }
};

const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
    }).format(value);
};

// Helper to get a safe array of variants for a product
const getVariants = (product: any) => {
    if (product.variants?.length) return product.variants;
    if (product.default_variant) return [product.default_variant];
    return [];
};

const collectTechnicalSpecs = (
    product: any,
): Array<{ name: string; value: string; unit?: string }> => {
    const attributeCandidates: any[] = [];

    if (
        Array.isArray(product?.key_attributes) &&
        product.key_attributes.length > 0
    ) {
        attributeCandidates.push(...product.key_attributes);
    }

    if (Array.isArray(product?.attributes) && product.attributes.length > 0) {
        attributeCandidates.push(
            ...product.attributes.filter((attr: any) => attr),
        );
    }

    const seenNames = new Set<string>();
    const normalizedAttributes: Array<{
        name: string;
        value: string;
        unit?: string;
    }> = [];

    attributeCandidates.forEach((attr: any) => {
        const name = String(attr?.name ?? '').trim();
        const value = String(attr?.value ?? '').trim();
        if (!name || !value || seenNames.has(name)) {
            return;
        }

        seenNames.add(name);
        const unit = String(attr?.unit ?? '').trim();
        normalizedAttributes.push({
            name,
            value,
            unit: unit || undefined,
        });
    });

    return normalizedAttributes;
};

const getTechnicalSpecsPreview = (product: any): string => {
    const attributes = collectTechnicalSpecs(product);
    const valuePreview = attributes.map(
        (attr) => `${attr.value}${attr.unit ? attr.unit : ''}`,
    );
    return (
        valuePreview.slice(0, 3).join(' • ') +
        (valuePreview.length > 3 ? '...' : '')
    );
};

const getTechnicalSpecsTooltip = (product: any): string => {
    const attributes = collectTechnicalSpecs(product);
    return attributes.map((attr) => attr.name).join(' • ');
};
</script>

<template>
    <Head title="Productos" />

    <AppLayout :breadcrumbs="breadcrumbs">
        <div>
            <!-- ========== PAGE HEADER with View Toggle ========== -->
            <div class="mb-6 flex items-center justify-between">
                <div>
                    <h1
                        class="text-2xl font-semibold tracking-tight text-foreground"
                    >
                        Productos
                    </h1>
                    <p class="mt-1 text-sm text-muted-foreground">
                        {{
                            viewMode === 'table'
                                ? 'Gestiona el catálogo de productos del sistema'
                                : 'Explora el catálogo de productos'
                        }}
                    </p>
                </div>

                <div class="flex items-center gap-4">
                    <!-- View Toggle Switch -->
                    <div
                        class="flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 p-1 dark:border-border dark:bg-muted"
                    >
                        <button
                            @click="viewMode = 'table'"
                            :class="[
                                viewMode === 'table'
                                    ? 'bg-white text-gray-900 shadow-sm dark:bg-card dark:text-white'
                                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
                            ]"
                            class="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-all duration-200"
                        >
                            <svg
                                class="h-4 w-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    stroke-width="2"
                                    d="M3 10h18M3 14h18M3 18h18M3 6h18"
                                />
                            </svg>
                            Tabla
                        </button>
                        <button
                            @click="viewMode = 'catalog'"
                            :class="[
                                viewMode === 'catalog'
                                    ? 'bg-white text-gray-900 shadow-sm dark:bg-card dark:text-white'
                                    : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200',
                            ]"
                            class="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-all duration-200"
                        >
                            <svg
                                class="h-4 w-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    stroke-width="2"
                                    d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
                                />
                            </svg>
                            Catálogo
                        </button>
                    </div>

                    <a
                        v-if="canImportProducts"
                        href="/inventory/products/import"
                        class="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-700 shadow-sm transition-colors hover:bg-emerald-100 dark:border-emerald-700/40 dark:bg-emerald-900/20 dark:text-emerald-300 dark:hover:bg-emerald-900/30"
                    >
                        <Upload class="h-4 w-4" />
                        Importar
                    </a>
                    <button
                        type="button"
                        class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-card dark:text-slate-200 dark:hover:bg-muted"
                        :disabled="exportingInventory !== null"
                        @click="handleInventoryExport(false)"
                    >
                        <Download class="h-4 w-4" />
                        {{
                            exportingInventory === 'backup'
                                ? 'Exportando...'
                                : 'Exportar'
                        }}
                    </button>
                    <button
                        type="button"
                        class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-card dark:text-slate-200 dark:hover:bg-muted"
                        :disabled="exportingInventory !== null"
                        @click="handleInventoryExport(true)"
                    >
                        <Download class="h-4 w-4" />
                        {{
                            exportingInventory === 'template'
                                ? 'Generando...'
                                : 'Plantilla'
                        }}
                    </button>

                    <!-- New Product Button -->
                    <a
                        v-if="canManageProducts"
                        href="/inventory/products/create"
                        class="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                    >
                        <svg
                            class="h-4 w-4"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                        >
                            <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                stroke-width="2"
                                d="M12 4v16m8-8H4"
                            />
                        </svg>
                        Nuevo Producto
                    </a>
                </div>
            </div>

            <!-- ========== CATALOG VIEW ========== -->
            <ProductCatalogView
                v-if="viewMode === 'catalog'"
                :products="products"
                :loading="loading"
                :categories="availableCategories"
                :brands="availableBrands"
                :current-page="currentPage"
                :last-page="lastPage"
                :total="total"
                :page-size="perPage"
                @prev-page="handlePrevPage"
                @next-page="handleNextPage"
            />

            <!-- ========== TABLE VIEW ========== -->
            <template v-else>
                <!-- Archived Banner -->
                <div
                    v-if="archiveTab === 'archived'"
                    class="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-900/20"
                >
                    <p
                        class="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300"
                    >
                        <svg
                            class="h-4 w-4 flex-shrink-0"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                        >
                            <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                stroke-width="2"
                                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                            />
                        </svg>
                        Estás viendo productos archivados. Estos productos no
                        aparecen en el Punto de Venta pero las facturas
                        históricas los conservan.
                    </p>
                </div>
                <!-- Compact Search & Controls Bar -->
                <div
                    class="mb-4 rounded-lg bg-white p-4 shadow dark:bg-card dark:shadow-gray-900/50"
                >
                    <div class="flex flex-wrap items-end gap-4">
                        <div class="min-w-[200px] flex-1">
                            <label
                                class="mb-1 block text-sm font-medium text-gray-900 dark:text-gray-100"
                            >
                                Buscar
                            </label>
                            <input
                                v-model="filters.search"
                                type="text"
                                placeholder="Nombre, SKU, VIN, OEM, categoría, marca, atributo..."
                                class="h-9 w-full rounded-md border border-gray-300 px-3 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none dark:border-border dark:bg-muted dark:text-white dark:placeholder-gray-400"
                                @keyup.enter="applyFilters"
                            />
                        </div>

                        <div class="flex items-end gap-2">
                            <button
                                @click="applyFilters"
                                class="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-none"
                            >
                                Filtrar
                            </button>
                            <button
                                @click="clearFilters"
                                class="h-9 rounded-lg bg-gray-200 px-4 text-sm text-gray-700 transition-colors hover:bg-gray-300 focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 focus:outline-none dark:bg-muted dark:text-gray-100 dark:hover:bg-muted/80 dark:focus:ring-offset-gray-800"
                            >
                                Limpiar
                            </button>
                            <!-- Mobile sidebar toggle -->
                            <button
                                @click="
                                    showSidebarFilters = !showSidebarFilters
                                "
                                class="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm transition-colors md:hidden"
                                :class="
                                    showSidebarFilters
                                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400'
                                        : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-gray-400 dark:hover:bg-muted'
                                "
                            >
                                <Filter class="h-4 w-4" />
                                <span
                                    v-if="sidebarActiveFilterCount > 0"
                                    class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-100 px-1 text-[10px] font-bold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
                                >
                                    {{ sidebarActiveFilterCount }}
                                </span>
                            </button>
                        </div>
                    </div>

                    <!-- Filtros rápidos (como en Lightspeed): se aplican al cambiarlos. -->
                    <div
                        data-test="products-quick-filters"
                        class="mt-4 flex flex-wrap items-start gap-x-6 gap-y-3 border-t border-gray-100 pt-4 dark:border-border"
                    >
                        <div class="flex flex-col gap-1.5 text-sm">
                            <label
                                class="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-300"
                            >
                                <input
                                    v-model="stockWith"
                                    type="checkbox"
                                    data-test="filter-stock-with"
                                    class="h-4 w-4 cursor-pointer rounded border-gray-300 text-primary focus:ring-primary"
                                    @change="applyFilters"
                                />
                                Artículos con inventario
                            </label>
                            <label
                                class="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-300"
                            >
                                <input
                                    v-model="stockWithout"
                                    type="checkbox"
                                    data-test="filter-stock-without"
                                    class="h-4 w-4 cursor-pointer rounded border-gray-300 text-primary focus:ring-primary"
                                    @change="applyFilters"
                                />
                                Productos sin inventario
                            </label>
                            <label
                                class="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-300"
                            >
                                <input
                                    type="checkbox"
                                    data-test="filter-archived"
                                    class="h-4 w-4 cursor-pointer rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                                    :checked="archiveTab === 'archived'"
                                    @change="
                                        setArchived(
                                            ($event.target as HTMLInputElement)
                                                .checked,
                                        )
                                    "
                                />
                                Archivados
                            </label>
                        </div>

                        <div
                            class="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3"
                        >
                            <div v-if="canManageProducts">
                                <label
                                    class="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400"
                                >
                                    Proveedor predeterminado
                                </label>
                                <AppSelect
                                    v-model="supplierFilter"
                                    data-test="filter-supplier"
                                    aria-label="Proveedor predeterminado"
                                    :options="supplierOptions"
                                    @update:model-value="applyFilters"
                                />
                            </div>
                            <div>
                                <label
                                    class="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400"
                                >
                                    Tipo de artículo
                                </label>
                                <AppSelect
                                    v-model="inventoryTypeFilter"
                                    data-test="filter-inventory-type"
                                    aria-label="Tipo de artículo"
                                    :options="inventoryTypeOptions"
                                    @update:model-value="applyFilters"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Loading State (solo primera carga) -->
                <LoadingState
                    v-if="!hasLoadedOnce"
                    label="Cargando productos..."
                />

                <!-- Error State -->
                <ErrorMessage v-else-if="error">
                    <p>{{ error }}</p>
                </ErrorMessage>

                <!-- ========== SIDEBAR + TABLE LAYOUT ========== -->
                <div v-else class="flex min-h-0 flex-col gap-4 lg:flex-row">
                    <!-- Sidebar Filters -->
                    <Transition
                        enter-active-class="transition-all duration-200 ease-out"
                        enter-from-class="-translate-x-2 opacity-0"
                        enter-to-class="translate-x-0 opacity-100"
                        leave-active-class="transition-all duration-150 ease-in"
                        leave-from-class="translate-x-0 opacity-100"
                        leave-to-class="-translate-x-2 opacity-0"
                        mode="out-in"
                    >
                        <div v-if="showSidebarFilters" class="shrink-0">
                            <ProductFiltersComponent
                                :model-value="sidebarFilterValues"
                                @update:model-value="handleSidebarFilterChange"
                                :vehicles="availableVehicles"
                                :categories="availableCategories"
                                :brands="availableBrands"
                                :collapsible="true"
                                :show-stock="false"
                                @close="showSidebarFilters = false"
                            />
                        </div>
                        <button
                            v-else
                            type="button"
                            class="relative hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-white text-indigo-700 shadow-sm transition-colors hover:bg-indigo-50 md:flex dark:border-indigo-800 dark:bg-card dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                            @click="showSidebarFilters = true"
                            aria-label="Mostrar filtros"
                            title="Mostrar filtros"
                        >
                            <Filter class="h-4 w-4" />
                            <span
                                v-if="sidebarActiveFilterCount > 0"
                                class="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-100 px-1 text-[10px] font-bold text-indigo-700 ring-2 ring-white dark:bg-indigo-900/40 dark:text-indigo-300 dark:ring-card"
                            >
                                {{ sidebarActiveFilterCount }}
                            </span>
                        </button>
                    </Transition>

                    <!-- Products Table -->
                    <div
                        ref="tableContainerRef"
                        class="relative min-w-0 flex-1 overflow-x-auto rounded-lg bg-white shadow transition-opacity dark:bg-card"
                        :class="{ 'opacity-60': loading }"
                        :aria-busy="loading"
                    >
                        <div
                            v-if="loading"
                            class="absolute top-2 right-3 z-10 inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-1 text-xs text-gray-600 shadow dark:bg-card dark:text-gray-300"
                            role="status"
                        >
                            <span
                                class="inline-block h-3 w-3 animate-spin rounded-full border-2 border-solid border-blue-600 border-r-transparent dark:border-primary"
                            ></span>
                            Actualizando…
                        </div>
                        <div
                            v-if="products.length === 0 && !loading"
                            class="py-12 text-center"
                        >
                            <svg
                                class="mx-auto h-12 w-12 text-gray-400"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    stroke-width="2"
                                    d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
                                />
                            </svg>
                            <h3
                                class="mt-2 text-sm font-medium text-gray-900 dark:text-white"
                            >
                                No hay productos
                            </h3>
                            <EmptyState compact class="mt-1"
                                >No hay productos que coincidan con los filtros
                                actuales.</EmptyState
                            >
                        </div>

                        <div v-else>
                            <table
                                class="w-full table-fixed divide-y divide-gray-200 dark:divide-border"
                                :class="{ 'table-compact': isCompact }"
                            >
                                <thead class="bg-gray-50 dark:bg-muted">
                                    <tr>
                                        <th
                                            :style="getColumnStyle('expander')"
                                            class="relative px-6 py-3 text-left text-xs font-medium tracking-wider text-gray-900 uppercase dark:text-white"
                                        >
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'expander',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'expander',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            :style="getColumnStyle('image')"
                                            class="relative px-3 py-3 text-left text-xs font-medium tracking-wider text-gray-900 uppercase dark:text-white"
                                        >
                                            Foto
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'image',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'image',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            @click="toggleSort('sku')"
                                            :style="getColumnStyle('sku')"
                                            :aria-sort="ariaSort('sku')"
                                            class="group relative cursor-pointer px-6 py-3 text-left text-xs font-medium tracking-wider text-gray-900 uppercase transition-colors select-none hover:bg-gray-100 dark:text-white dark:hover:bg-muted/50"
                                        >
                                            <span
                                                class="inline-flex items-center gap-1"
                                            >
                                                SKU
                                                <SortIcon
                                                    :active="
                                                        sortField === 'sku'
                                                    "
                                                    :direction="sortDirection"
                                                />
                                            </span>
                                            <span
                                                :class="
                                                    getResizeHandleClass('sku')
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'sku',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            :style="getColumnStyle('category')"
                                            :aria-sort="ariaSort('category')"
                                            data-test="sort-header-category"
                                            class="group relative cursor-pointer px-6 py-3 text-left text-xs font-medium tracking-wider text-gray-900 uppercase transition-colors select-none hover:bg-gray-100 dark:text-white dark:hover:bg-muted/50"
                                            @click="toggleSort('category')"
                                        >
                                            <span
                                                class="inline-flex items-center gap-1"
                                            >
                                                Categoría
                                                <SortIcon
                                                    :active="
                                                        sortField === 'category'
                                                    "
                                                    :direction="sortDirection"
                                                />
                                            </span>
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'category',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'category',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            :style="getColumnStyle('vehicle')"
                                            :aria-sort="ariaSort('vehicle')"
                                            data-test="sort-header-vehicle"
                                            class="group relative cursor-pointer px-6 py-3 text-left text-xs font-medium tracking-wider text-gray-900 uppercase transition-colors select-none hover:bg-gray-100 dark:text-white dark:hover:bg-muted/50"
                                            @click="toggleSort('vehicle')"
                                        >
                                            <span
                                                class="inline-flex items-center gap-1"
                                            >
                                                Carro
                                                <SortIcon
                                                    :active="
                                                        sortField === 'vehicle'
                                                    "
                                                    :direction="sortDirection"
                                                />
                                            </span>
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'vehicle',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'vehicle',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            :style="
                                                getColumnStyle('attributes')
                                            "
                                            class="relative px-6 py-3 text-left text-xs font-medium tracking-wider text-gray-900 uppercase dark:text-white"
                                        >
                                            Atributos
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'attributes',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'attributes',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            :style="getColumnStyle('stock')"
                                            :aria-sort="ariaSort('stock')"
                                            data-test="sort-header-stock"
                                            class="group relative cursor-pointer px-3 py-3 text-right text-xs font-medium tracking-wider text-gray-900 uppercase transition-colors select-none hover:bg-gray-100 dark:text-white dark:hover:bg-muted/50"
                                            @click="toggleSort('stock')"
                                        >
                                            <span
                                                class="inline-flex items-center justify-end gap-1"
                                            >
                                                Stock
                                                <SortIcon
                                                    :active="
                                                        sortField === 'stock'
                                                    "
                                                    :direction="sortDirection"
                                                />
                                            </span>
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'stock',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'stock',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                        <th
                                            :style="getColumnStyle('actions')"
                                            class="relative px-6 py-3 text-right text-xs font-medium tracking-wider text-gray-900 uppercase dark:text-white"
                                        >
                                            Acciones
                                            <span
                                                :class="
                                                    getResizeHandleClass(
                                                        'actions',
                                                    )
                                                "
                                                @mousedown.stop.prevent="
                                                    startColumnResize(
                                                        $event,
                                                        'actions',
                                                    )
                                                "
                                                @click.stop.prevent
                                            ></span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody
                                    class="divide-y divide-gray-200 bg-white dark:divide-border dark:bg-card"
                                >
                                    <template
                                        v-for="product in products"
                                        :key="product.id"
                                    >
                                        <!-- Parent Row -->
                                        <tr
                                            class="cursor-pointer hover:bg-gray-50 dark:hover:bg-muted/50"
                                            @click="toggleRow(product.id)"
                                        >
                                            <td
                                                :style="
                                                    getColumnStyle('expander')
                                                "
                                                class="px-6 py-4 text-sm"
                                            >
                                                <button
                                                    type="button"
                                                    class="cursor-pointer text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                                                >
                                                    <svg
                                                        v-if="
                                                            !expandedRows.has(
                                                                product.id,
                                                            )
                                                        "
                                                        class="h-5 w-5"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        viewBox="0 0 24 24"
                                                    >
                                                        <path
                                                            stroke-linecap="round"
                                                            stroke-linejoin="round"
                                                            stroke-width="2"
                                                            d="M9 5l7 7-7 7"
                                                        />
                                                    </svg>
                                                    <svg
                                                        v-else
                                                        class="h-5 w-5"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        viewBox="0 0 24 24"
                                                    >
                                                        <path
                                                            stroke-linecap="round"
                                                            stroke-linejoin="round"
                                                            stroke-width="2"
                                                            d="M19 9l-7 7-7-7"
                                                        />
                                                    </svg>
                                                </button>
                                            </td>
                                            <td
                                                :style="getColumnStyle('image')"
                                                class="px-3 py-2"
                                            >
                                                <div
                                                    class="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-md bg-gray-100 dark:bg-muted"
                                                >
                                                    <img
                                                        v-if="product.image_url"
                                                        :src="product.image_url"
                                                        :alt="product.name"
                                                        class="h-full w-full object-cover"
                                                    />
                                                    <svg
                                                        v-else
                                                        class="h-5 w-5 text-gray-300 dark:text-gray-500"
                                                        fill="none"
                                                        stroke="currentColor"
                                                        viewBox="0 0 24 24"
                                                    >
                                                        <path
                                                            stroke-linecap="round"
                                                            stroke-linejoin="round"
                                                            stroke-width="1.5"
                                                            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                                        />
                                                    </svg>
                                                </div>
                                            </td>
                                            <td
                                                :style="getColumnStyle('sku')"
                                                class="overflow-hidden px-6 py-4 text-sm font-medium text-gray-900 dark:text-white"
                                            >
                                                <StackedCellList
                                                    data-test="product-codes-cell"
                                                    :items="
                                                        productCodeItems(
                                                            product,
                                                        )
                                                    "
                                                    mono
                                                />
                                                <div
                                                    v-if="
                                                        product.search_match_type &&
                                                        product.search_match_system_id
                                                    "
                                                    class="mt-1 text-[10px] font-normal text-indigo-600 dark:text-indigo-300"
                                                >
                                                    {{
                                                        product.search_match_type ===
                                                        'product'
                                                            ? 'ID producto'
                                                            : 'ID variante'
                                                    }}:
                                                    {{
                                                        product.search_match_system_id
                                                    }}
                                                </div>
                                            </td>
                                            <td
                                                :style="
                                                    getColumnStyle('category')
                                                "
                                                class="px-6 py-4 text-sm break-words whitespace-normal text-gray-900 dark:text-white"
                                            >
                                                <StackedCellList
                                                    data-test="product-categories-cell"
                                                    :items="
                                                        productCategoryItems(
                                                            product,
                                                        )
                                                    "
                                                />
                                            </td>
                                            <td
                                                :style="
                                                    getColumnStyle('vehicle')
                                                "
                                                class="px-6 py-4 text-sm"
                                            >
                                                <span
                                                    v-if="product.is_universal"
                                                    class="inline-flex items-center gap-0.5 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600 ring-1 ring-blue-500/10 ring-inset dark:bg-blue-900/30 dark:text-blue-400 dark:ring-blue-500/30"
                                                    title="Compatible con todos los vehículos"
                                                >
                                                    🌐 Universal
                                                </span>
                                                <StackedCellList
                                                    v-else
                                                    data-test="product-vehicles-cell"
                                                    :items="
                                                        productVehicleItems(
                                                            product,
                                                        )
                                                    "
                                                />
                                            </td>
                                            <td
                                                :style="
                                                    getColumnStyle('attributes')
                                                "
                                                class="px-6 py-4"
                                            >
                                                <div
                                                    v-if="
                                                        collectTechnicalSpecs(
                                                            product,
                                                        ).length
                                                    "
                                                    class="flex flex-wrap gap-1"
                                                >
                                                    <span
                                                        v-for="attr in collectTechnicalSpecs(
                                                            product,
                                                        ).slice(0, 4)"
                                                        :key="
                                                            attr.name +
                                                            attr.value
                                                        "
                                                        :title="attr.name"
                                                        class="inline-flex rounded-md bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/40 dark:text-green-300"
                                                    >
                                                        {{ attr.value
                                                        }}<span
                                                            v-if="attr.unit"
                                                            class="ml-0.5 text-green-600 dark:text-green-400"
                                                            >{{
                                                                attr.unit
                                                            }}</span
                                                        >
                                                    </span>
                                                </div>
                                                <span
                                                    v-else
                                                    class="text-xs text-gray-400"
                                                    >—</span
                                                >
                                            </td>
                                            <td
                                                :style="getColumnStyle('stock')"
                                                class="px-3 py-4 text-right text-sm whitespace-nowrap text-gray-900 tabular-nums dark:text-white"
                                            >
                                                {{
                                                    product.total_stock ?? 'N/A'
                                                }}
                                            </td>
                                            <td
                                                :style="
                                                    getColumnStyle('actions')
                                                "
                                                class="px-6 py-4 text-right text-sm font-medium"
                                                @click.stop
                                            >
                                                <div
                                                    v-if="
                                                        archiveTab === 'active'
                                                    "
                                                    class="flex flex-col items-end gap-1"
                                                >
                                                    <button
                                                        type="button"
                                                        @click="
                                                            openDetail(product)
                                                        "
                                                        class="cursor-pointer font-medium text-blue-600 hover:text-blue-900 dark:text-blue-400 dark:text-primary dark:hover:text-blue-300"
                                                    >
                                                        Ver Detalle
                                                    </button>
                                                    <a
                                                        v-if="canManageProducts"
                                                        :href="`/inventory/products/${product.id}/edit`"
                                                        class="cursor-pointer text-indigo-600 hover:text-indigo-900 dark:text-indigo-400 dark:text-primary dark:hover:text-indigo-300"
                                                    >
                                                        Editar
                                                    </a>
                                                </div>
                                                <template
                                                    v-else-if="
                                                        canManageProducts
                                                    "
                                                >
                                                    <button
                                                        @click="
                                                            handleRestore(
                                                                product,
                                                            )
                                                        "
                                                        class="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                                                    >
                                                        <svg
                                                            class="h-3.5 w-3.5"
                                                            fill="none"
                                                            stroke="currentColor"
                                                            viewBox="0 0 24 24"
                                                        >
                                                            <path
                                                                stroke-linecap="round"
                                                                stroke-linejoin="round"
                                                                stroke-width="2"
                                                                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                                                            />
                                                        </svg>
                                                        Restaurar
                                                    </button>
                                                </template>
                                            </td>
                                        </tr>

                                        <!-- Expanded Variants Row -->
                                        <tr
                                            v-if="expandedRows.has(product.id)"
                                            class="bg-gray-50 dark:bg-muted"
                                        >
                                            <td colspan="8" class="px-6 py-4">
                                                <div class="ml-12">
                                                    <h4
                                                        class="mb-3 text-sm font-semibold text-gray-700 dark:text-gray-300"
                                                    >
                                                        Variantes por Marca:
                                                    </h4>
                                                    <div
                                                        class="overflow-hidden rounded-lg border border-gray-200 dark:border-border"
                                                    >
                                                        <table
                                                            class="min-w-full divide-y divide-gray-200 dark:divide-border"
                                                        >
                                                            <thead
                                                                class="bg-gray-100 dark:bg-card"
                                                            >
                                                                <tr>
                                                                    <th
                                                                        class="px-4 py-2 text-left text-xs font-medium text-gray-600 uppercase dark:text-gray-400"
                                                                    >
                                                                        Marca
                                                                    </th>
                                                                    <th
                                                                        class="px-4 py-2 text-left text-xs font-medium text-gray-600 uppercase dark:text-gray-400"
                                                                    >
                                                                        Precio
                                                                    </th>
                                                                    <th
                                                                        class="px-4 py-2 text-right text-xs font-medium text-gray-600 uppercase dark:text-gray-400"
                                                                    >
                                                                        Stock
                                                                    </th>
                                                                    <th
                                                                        class="px-4 py-2 text-right text-xs font-medium text-gray-600 uppercase dark:text-gray-400"
                                                                    >
                                                                        Acciones
                                                                    </th>
                                                                </tr>
                                                            </thead>
                                                            <tbody
                                                                class="divide-y divide-gray-200 bg-white dark:divide-border dark:bg-card"
                                                            >
                                                                <tr
                                                                    v-for="variant in getVariants(
                                                                        product,
                                                                    )"
                                                                    :key="
                                                                        variant.id
                                                                    "
                                                                    class="hover:bg-gray-50 dark:hover:bg-muted/50"
                                                                >
                                                                    <td
                                                                        class="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white"
                                                                    >
                                                                        {{
                                                                            variant
                                                                                .brand
                                                                                ?.name ||
                                                                            '—'
                                                                        }}
                                                                    </td>
                                                                    <td
                                                                        class="px-4 py-3 text-sm text-gray-900 dark:text-white"
                                                                    >
                                                                        <PriceDisplay
                                                                            v-if="
                                                                                variant.pricing ||
                                                                                variant.inventory
                                                                            "
                                                                            :base-price="
                                                                                currentSalePriceForVariant(
                                                                                    variant,
                                                                                    product,
                                                                                )
                                                                            "
                                                                            :tax-rate="
                                                                                Number(
                                                                                    variant
                                                                                        .pricing
                                                                                        .sale_tax_rate ??
                                                                                        variant
                                                                                            .pricing
                                                                                            .tax_rate ??
                                                                                        product
                                                                                            .pricing
                                                                                            ?.sale_tax_rate ??
                                                                                        product
                                                                                            .pricing
                                                                                            ?.tax_rate ??
                                                                                        0,
                                                                                )
                                                                            "
                                                                            size="sm"
                                                                        />
                                                                        <PriceDisplay
                                                                            v-else-if="
                                                                                product.pricing
                                                                            "
                                                                            :base-price="
                                                                                Number(
                                                                                    product
                                                                                        .pricing
                                                                                        .base_price,
                                                                                )
                                                                            "
                                                                            :tax-rate="
                                                                                Number(
                                                                                    product
                                                                                        .pricing
                                                                                        .sale_tax_rate ??
                                                                                        product
                                                                                            .pricing
                                                                                            .tax_rate ??
                                                                                        0,
                                                                                )
                                                                            "
                                                                            size="sm"
                                                                        />
                                                                        <div
                                                                            v-else
                                                                            class="text-gray-400"
                                                                        >
                                                                            —
                                                                        </div>
                                                                    </td>
                                                                    <td
                                                                        class="px-4 py-3 text-right text-sm whitespace-nowrap text-gray-900 tabular-nums dark:text-white"
                                                                    >
                                                                        {{
                                                                            variant.total_stock ??
                                                                            'N/A'
                                                                        }}
                                                                    </td>
                                                                    <td
                                                                        class="px-4 py-3 text-right text-sm font-medium"
                                                                    >
                                                                        <button
                                                                            @click="
                                                                                addVariantToCart(
                                                                                    product,
                                                                                    variant,
                                                                                )
                                                                            "
                                                                            class="mr-2 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-all"
                                                                            :class="
                                                                                addedFeedback ===
                                                                                variant.id
                                                                                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                                                                                    : 'bg-green-600 text-white hover:bg-green-700'
                                                                            "
                                                                        >
                                                                            <template
                                                                                v-if="
                                                                                    addedFeedback ===
                                                                                    variant.id
                                                                                "
                                                                            >
                                                                                <Check
                                                                                    class="h-3 w-3"
                                                                                />
                                                                                Agregado
                                                                            </template>
                                                                            <template
                                                                                v-else
                                                                            >
                                                                                <ShoppingCart
                                                                                    class="h-3 w-3"
                                                                                />
                                                                                Agregar
                                                                            </template>
                                                                        </button>
                                                                        <button
                                                                            @click="
                                                                                openDetail(
                                                                                    product,
                                                                                )
                                                                            "
                                                                            class="mr-1 inline-flex h-6 w-6 items-center justify-center rounded text-gray-400 transition-colors hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-muted dark:hover:text-primary"
                                                                            title="Ver detalles del producto"
                                                                        >
                                                                            <Info
                                                                                class="h-3.5 w-3.5"
                                                                            />
                                                                        </button>
                                                                        <button
                                                                            v-if="
                                                                                canManageProducts
                                                                            "
                                                                            type="button"
                                                                            data-test="edit-variant"
                                                                            class="text-indigo-600 hover:text-indigo-900 dark:text-indigo-400 dark:text-primary dark:hover:text-indigo-300"
                                                                            @click="
                                                                                openVariantEdit(
                                                                                    product,
                                                                                    variant,
                                                                                )
                                                                            "
                                                                        >
                                                                            Editar
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    </template>
                                </tbody>
                            </table>
                        </div>

                        <!-- Pagination -->
                        <div
                            v-if="products.length > 0"
                            class="flex items-center justify-between border-t border-gray-200 bg-white px-4 py-3 sm:px-6 dark:border-border dark:bg-card"
                        >
                            <div class="flex flex-1 justify-between sm:hidden">
                                <button
                                    @click="handlePrevPage"
                                    :disabled="currentPage === 1"
                                    class="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-muted dark:text-white dark:hover:bg-muted/80"
                                >
                                    Anterior
                                </button>
                                <button
                                    @click="handleNextPage"
                                    :disabled="currentPage === lastPage"
                                    class="relative ml-3 inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-muted dark:text-white dark:hover:bg-muted/80"
                                >
                                    Siguiente
                                </button>
                            </div>
                            <div
                                class="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between"
                            >
                                <div>
                                    <p
                                        class="text-sm text-gray-900 dark:text-white"
                                    >
                                        Mostrando
                                        <span class="font-medium">{{
                                            (currentPage - 1) * perPage + 1
                                        }}</span>
                                        a
                                        <span class="font-medium">{{
                                            Math.min(
                                                currentPage * perPage,
                                                total,
                                            )
                                        }}</span>
                                        de
                                        <span class="font-medium">{{
                                            total
                                        }}</span>
                                        productos
                                    </p>
                                </div>
                                <div class="flex gap-2">
                                    <button
                                        @click="handlePrevPage"
                                        :disabled="currentPage === 1"
                                        class="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-muted dark:text-white dark:hover:bg-muted/80"
                                    >
                                        Anterior
                                    </button>
                                    <span
                                        class="flex items-center px-4 text-sm text-gray-900 dark:text-white"
                                    >
                                        Página {{ currentPage }} de
                                        {{ lastPage }}
                                    </span>
                                    <button
                                        @click="handleNextPage"
                                        :disabled="currentPage === lastPage"
                                        class="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50 dark:border-border dark:bg-muted dark:text-white dark:hover:bg-muted/80"
                                    >
                                        Siguiente
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </template>

            <!-- Universal Product Detail Modal (accessible from both Table and Catalog views) -->
            <ProductDetailModal
                v-if="selectedProduct"
                :product="selectedProduct"
                @close="closeDetail"
                @view-alternative="(p: any) => (selectedProduct = p)"
            />

            <ProductVariantFormModal
                v-if="variantEditTarget"
                v-model:open="showVariantEditModal"
                :product-id="variantEditTarget.productId"
                :variant-id="variantEditTarget.variantId"
                :product-name="variantEditTarget.productName"
                :category-formula="variantEditCategory?.pricing_formula ?? null"
                :category-margin="
                    variantEditCategory?.default_margin_percent ?? null
                "
                :category-itbm-percent="
                    variantEditCategory?.itbm_percent ?? null
                "
                @saved="refreshAfterVariantChange"
                @stock-adjusted="refreshAfterVariantChange"
            />
        </div>
    </AppLayout>
</template>

<style scoped>
.table-compact > thead > tr > th {
    padding-left: 0.75rem;
    padding-right: 0.75rem;
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
}
.table-compact > tbody > tr > td {
    padding-left: 0.75rem;
    padding-right: 0.75rem;
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
}
</style>
