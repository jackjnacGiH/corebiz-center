export type HolePatternId = 'none' | '5' | '6' | '8' | 'multi';

export interface StorefrontOptionsSpec {
    enabled: boolean;
    label?: string;
    hole_patterns?: HolePatternId[];
    custom_choices?: string[];
}

export interface StorefrontOptionsDraft {
    mode: 'auto' | 'custom' | 'hidden';
    label: string;
    hole_patterns: HolePatternId[];
    custom_choices: string[];
}

export const DEFAULT_STOREFRONT_OPTIONS_LABEL = 'เลือกรูปแบบรูดูดฝุ่น';

export const STANDARD_HOLE_PATTERN_OPTIONS: ReadonlyArray<{
    id: HolePatternId;
    label: string;
}> = [
    { id: 'none', label: 'ไม่มีรู' },
    { id: '5', label: '5 รู' },
    { id: '6', label: '6 รู' },
    { id: '8', label: '8 รู' },
    { id: 'multi', label: 'Multi-hole' },
];

const STANDARD_HOLE_ORDER: HolePatternId[] = ['none', '5', '6', '8', 'multi'];
const VALID_HOLE_SET = new Set<string>(STANDARD_HOLE_ORDER);

function isPlainObject(val: unknown): val is Record<string, unknown> {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function normalizeHolePatterns(raw: unknown): HolePatternId[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>(
        raw.filter((item): item is string => typeof item === 'string' && VALID_HOLE_SET.has(item)),
    );
    return STANDARD_HOLE_ORDER.filter((id) => seen.has(id));
}

function normalizeCustomChoices(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        if (typeof item !== 'string') continue;
        const trimmed = item.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
    }
    return out;
}

export function createDefaultStorefrontOptionsDraft(): StorefrontOptionsDraft {
    return {
        mode: 'auto',
        label: '',
        hole_patterns: [],
        custom_choices: [],
    };
}

export function parseStorefrontOptionsFromSpec(spec: unknown): StorefrontOptionsDraft {
    if (!isPlainObject(spec)) return createDefaultStorefrontOptionsDraft();
    const raw = spec.storefront_options;
    if (!isPlainObject(raw) || typeof raw.enabled !== 'boolean') {
        return createDefaultStorefrontOptionsDraft();
    }
    if (raw.enabled === false) {
        return {
            mode: 'hidden',
            label: '',
            hole_patterns: [],
            custom_choices: [],
        };
    }
    return {
        mode: 'custom',
        label: typeof raw.label === 'string' ? raw.label.trim() : '',
        hole_patterns: normalizeHolePatterns(raw.hole_patterns),
        custom_choices: normalizeCustomChoices(raw.custom_choices),
    };
}

/**
 * Merges the Step 3 storefront options draft into `existingSpec` WITHOUT
 * clobbering `image_studio` or any other existing keys in `products.spec`.
 */
export function mergeStorefrontOptionsIntoSpec(
    existingSpec: unknown,
    draft: StorefrontOptionsDraft,
): Record<string, unknown> {
    const next: Record<string, unknown> = isPlainObject(existingSpec) ? { ...existingSpec } : {};

    if (draft.mode === 'auto') {
        delete next.storefront_options;
        return next;
    }

    if (draft.mode === 'hidden') {
        next.storefront_options = { enabled: false } satisfies StorefrontOptionsSpec;
        return next;
    }

    const holePatterns = normalizeHolePatterns(draft.hole_patterns);
    const customChoices = normalizeCustomChoices(draft.custom_choices);
    const trimmedLabel = draft.label.trim();

    const entry: StorefrontOptionsSpec = { enabled: true };
    if (trimmedLabel) {
        entry.label = trimmedLabel;
    }
    if (holePatterns.length > 0) {
        entry.hole_patterns = holePatterns;
    }
    if (customChoices.length > 0) {
        entry.custom_choices = customChoices;
    }

    next.storefront_options = entry;
    return next;
}

export function getStorefrontOptionLabels(draft: StorefrontOptionsDraft): string[] {
    if (draft.mode !== 'custom') return [];
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const id of normalizeHolePatterns(draft.hole_patterns)) {
        const found = STANDARD_HOLE_PATTERN_OPTIONS.find((opt) => opt.id === id);
        if (found && !seen.has(found.label)) {
            seen.add(found.label);
            labels.push(found.label);
        }
    }
    for (const choice of normalizeCustomChoices(draft.custom_choices)) {
        if (!seen.has(choice)) {
            seen.add(choice);
            labels.push(choice);
        }
    }
    return labels;
}

export function summarizeStorefrontOptions(spec: unknown): {
    kind: 'auto' | 'custom' | 'hidden';
    count: number;
    badgeText: string | null;
    labels: string[];
    heading: string;
} {
    const draft = parseStorefrontOptionsFromSpec(spec);
    if (draft.mode === 'hidden') {
        return {
            kind: 'hidden',
            count: 0,
            badgeText: 'ปิดตัวเลือกเว็บ',
            labels: [],
            heading: '',
        };
    }
    if (draft.mode === 'custom') {
        const labels = getStorefrontOptionLabels(draft);
        return {
            kind: 'custom',
            count: labels.length,
            badgeText: `ตัวเลือกเว็บ: ${labels.length} แบบ`,
            labels,
            heading: draft.label || DEFAULT_STOREFRONT_OPTIONS_LABEL,
        };
    }
    return {
        kind: 'auto',
        count: 0,
        badgeText: null,
        labels: [],
        heading: '',
    };
}
