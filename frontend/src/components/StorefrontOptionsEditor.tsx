import { useState, type KeyboardEvent } from 'react';
import { SlidersHorizontal, Plus, X, AlertTriangle, Eye } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
    DEFAULT_STOREFRONT_OPTIONS_LABEL,
    STANDARD_HOLE_PATTERN_OPTIONS,
    getStorefrontOptionLabels,
    type HolePatternId,
    type StorefrontOptionsDraft,
} from '../lib/storefrontOptions';

export {
    createDefaultStorefrontOptionsDraft,
    DEFAULT_STOREFRONT_OPTIONS_LABEL,
    getStorefrontOptionLabels,
    mergeStorefrontOptionsIntoSpec,
    parseStorefrontOptionsFromSpec,
    STANDARD_HOLE_PATTERN_OPTIONS,
    summarizeStorefrontOptions,
    type HolePatternId,
    type StorefrontOptionsDraft,
    type StorefrontOptionsSpec,
} from '../lib/storefrontOptions';

interface StorefrontOptionsEditorProps {
    value: StorefrontOptionsDraft;
    onChange: (next: StorefrontOptionsDraft) => void;
    productName?: string;
    disabled?: boolean;
    compact?: boolean;
}

const MODE_OPTIONS: ReadonlyArray<{
    id: StorefrontOptionsDraft['mode'];
    label: string;
    hint: string;
}> = [
    {
        id: 'auto',
        label: 'อัตโนมัติ (ตามตระกูลสินค้า)',
        hint: 'แสดง 5 แบบรูดูดฝุ่นเฉพาะกระดาษทรายกลมสักหลาด 4" ขึ้นไป',
    },
    {
        id: 'custom',
        label: 'เปิดแสดง (กำหนดเอง)',
        hint: 'เลือกเฉพาะรูดูดฝุ่นที่มีขายจริง หรือเพิ่มตัวเลือกพิเศษเองได้',
    },
    {
        id: 'hidden',
        label: 'ปิดไม่แสดงบนหน้าเว็บ',
        hint: 'ซ่อนข้อ 3 บนเว็บ jnac.online และไม่ต่อท้ายวงเล็บในใบเสนอราคา',
    },
];

export default function StorefrontOptionsEditor({
    value,
    onChange,
    productName,
    disabled = false,
    compact = false,
}: StorefrontOptionsEditorProps) {
    const [customInput, setCustomInput] = useState('');

    const selectedLabels = getStorefrontOptionLabels(value);
    const previewProduct = (productName || '').trim() || 'ชื่อสินค้า';

    function handleModeChange(mode: StorefrontOptionsDraft['mode']) {
        if (disabled) return;
        if (mode === 'custom') {
            const hasExisting = value.hole_patterns.length > 0 || value.custom_choices.length > 0;
            onChange({
                ...value,
                mode: 'custom',
                hole_patterns: hasExisting ? value.hole_patterns : ['none', '5'],
            });
            return;
        }
        onChange({ ...value, mode });
    }

    function toggleHolePattern(patternId: HolePatternId) {
        if (disabled) return;
        const exists = value.hole_patterns.includes(patternId);
        const nextPatterns = exists
            ? value.hole_patterns.filter((id) => id !== patternId)
            : [...value.hole_patterns, patternId];
        onChange({ ...value, hole_patterns: nextPatterns });
    }

    function handleAddCustomChoice() {
        if (disabled) return;
        const trimmed = customInput.trim();
        if (!trimmed) return;
        if (value.custom_choices.includes(trimmed)) {
            setCustomInput('');
            return;
        }
        onChange({
            ...value,
            custom_choices: [...value.custom_choices, trimmed],
        });
        setCustomInput('');
    }

    function handleCustomKeyDown(e: KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleAddCustomChoice();
        }
    }

    function removeCustomChoice(choice: string) {
        if (disabled) return;
        onChange({
            ...value,
            custom_choices: value.custom_choices.filter((c) => c !== choice),
        });
    }

    return (
        <div
            className={cn(
                'space-y-3',
                !compact && 'rounded-lg border border-neutral-200 bg-neutral-50/70 p-3.5',
                disabled && 'opacity-50 pointer-events-none',
            )}
        >
            {!compact && (
                <div className="space-y-0.5">
                    <Label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
                        <SlidersHorizontal size={12} className="text-indigo-600" />
                        ตัวเลือกพิเศษบนหน้าเว็บ jnac.online (ข้อ 3 — แสดงในวงเล็บใบเสนอราคา)
                    </Label>
                    <p className="text-[11px] text-neutral-500">
                        ปรับตัวเลือกที่ลูกค้ากดเลือกได้ก่อนหยิบใส่ตะกร้า เช่น รูปแบบรูดูดฝุ่น หรือตัวเลือกพิเศษเฉพาะรุ่น (ไม่สร้าง SKU ใหม่)
                    </p>
                </div>
            )}

            {/* 3 crisp mode buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {MODE_OPTIONS.map((opt) => {
                    const active = value.mode === opt.id;
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => handleModeChange(opt.id)}
                            aria-pressed={active}
                            className={cn(
                                'rounded-md border px-3 py-2 text-left transition text-xs',
                                active
                                    ? opt.id === 'hidden'
                                        ? 'border-amber-400 bg-amber-50 text-amber-900 ring-1 ring-amber-200 font-semibold'
                                        : 'border-indigo-400 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-200 font-semibold'
                                    : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300 hover:bg-neutral-50',
                            )}
                        >
                            <div>{opt.label}</div>
                            <div className="text-[10px] font-normal text-neutral-500 mt-0.5 leading-snug">
                                {opt.hint}
                            </div>
                        </button>
                    );
                })}
            </div>

            {value.mode === 'custom' && (
                <div className="space-y-3 rounded-md border border-indigo-200/80 bg-white p-3">
                    {/* Editable heading */}
                    <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold text-neutral-600">
                            หัวข้อที่แสดงหน้าเว็บ (เว้นว่างใช้ค่าเริ่มต้น)
                        </Label>
                        <Input
                            type="text"
                            value={value.label}
                            disabled={disabled}
                            onChange={(e) => onChange({ ...value, label: e.target.value })}
                            placeholder={DEFAULT_STOREFRONT_OPTIONS_LABEL}
                            className="h-8 text-xs"
                        />
                    </div>

                    {/* 5 standard hole pattern toggles */}
                    <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold text-neutral-600">
                            รูปแบบรูดูดฝุ่นมาตรฐาน (คลิกเปิด/ปิดทีละแบบ)
                        </Label>
                        <div className="flex flex-wrap gap-1.5">
                            {STANDARD_HOLE_PATTERN_OPTIONS.map((opt) => {
                                const checked = value.hole_patterns.includes(opt.id);
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => toggleHolePattern(opt.id)}
                                        aria-pressed={checked}
                                        className={cn(
                                            'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition',
                                            checked
                                                ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs'
                                                : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-indigo-300 hover:bg-indigo-50/40',
                                        )}
                                    >
                                        <span>{checked ? '✓' : '+'}</span>
                                        <span>{opt.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Custom choices input + removable tag chips */}
                    <div className="space-y-1.5">
                        <Label className="text-[11px] font-semibold text-neutral-600">
                            ตัวเลือกพิเศษเพิ่มเติม (พิมพ์แล้วกด + เพิ่ม)
                        </Label>
                        <div className="flex gap-2">
                            <Input
                                type="text"
                                value={customInput}
                                disabled={disabled}
                                onChange={(e) => setCustomInput(e.target.value)}
                                onKeyDown={handleCustomKeyDown}
                                placeholder="เช่น 9 รู, 15 รู, รูกลาง 16mm"
                                className="h-8 text-xs flex-1"
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={disabled || !customInput.trim()}
                                onClick={handleAddCustomChoice}
                                className="h-8 px-2.5 text-xs gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                            >
                                <Plus size={12} />
                                เพิ่ม
                            </Button>
                        </div>

                        {value.custom_choices.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                                {value.custom_choices.map((choice) => (
                                    <span
                                        key={choice}
                                        className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800"
                                    >
                                        <span>{choice}</span>
                                        <button
                                            type="button"
                                            disabled={disabled}
                                            onClick={() => removeCustomChoice(choice)}
                                            aria-label={`ลบตัวเลือก ${choice}`}
                                            className="rounded-full p-0.5 hover:bg-sky-200/70 text-sky-700 transition"
                                        >
                                            <X size={11} />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Live quotation preview badge OR empty warning */}
                    {selectedLabels.length > 0 ? (
                        <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                            <Eye size={13} className="mt-0.5 shrink-0 text-emerald-600" />
                            <div className="min-w-0">
                                <span className="font-semibold">ตัวอย่างในใบเสนอราคา: </span>
                                <span className="font-medium">
                                    {previewProduct} ({selectedLabels[0]})
                                </span>
                                {selectedLabels.length > 1 && (
                                    <span className="text-emerald-700 ml-1">
                                        · มีทั้งหมด {selectedLabels.length} ตัวเลือก
                                    </span>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-600" />
                            <span>
                                ยังไม่ได้เลือกตัวเลือกอย่างน้อย 1 รายการ — กรุณาเลือกรูดูดฝุ่นหรือเพิ่มตัวเลือกพิเศษ หรือสลับเป็นโหมด &ldquo;ปิดไม่แสดงบนหน้าเว็บ&rdquo;
                            </span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
