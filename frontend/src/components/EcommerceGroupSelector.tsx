import { useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { CheckCircle2, ExternalLink, Minus, Package, Plus, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ProductWithInventory } from '../lib/api';
import type { HolePatternId } from '../lib/storefrontOptions';
import {
  formatCartProductName,
  parseEcommerceGroupVariants,
  resolveEcommerceOptionPicker,
} from '../lib/ecommerceCatalogSelector';
import ProductListImage from './ProductListImage';

const HOLE_POSITIONS: Record<Exclude<HolePatternId, 'none'>, ReadonlyArray<[number, number]>> = {
  '5': [
    [16, 7.5],
    [24.1, 13.4],
    [21, 22.9],
    [11, 22.9],
    [7.9, 13.4],
  ],
  '6': [
    [16, 7],
    [23.8, 11.5],
    [23.8, 20.5],
    [16, 25],
    [8.2, 20.5],
    [8.2, 11.5],
  ],
  '8': [
    [16, 6.8],
    [22.5, 9.5],
    [25.2, 16],
    [22.5, 22.5],
    [16, 25.2],
    [9.5, 22.5],
    [6.8, 16],
    [9.5, 9.5],
  ],
  multi: [
    [16, 16],
    [16, 9],
    [22.1, 12.5],
    [22.1, 19.5],
    [16, 23],
    [9.9, 19.5],
    [9.9, 12.5],
    [11.5, 6.5],
    [20.5, 6.5],
    [25.5, 16],
    [20.5, 25.5],
    [11.5, 25.5],
    [6.5, 16],
  ],
};

export function HolePatternIcon({
  holeKind,
  selected = false,
  size = 26,
}: {
  holeKind?: HolePatternId | 'custom';
  selected?: boolean;
  size?: number;
}) {
  if (holeKind === 'custom') {
    return (
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full border shrink-0',
          selected
            ? 'border-indigo-300 bg-indigo-100 text-indigo-700'
            : 'border-slate-200 bg-slate-50 text-slate-600',
        )}
        style={{ width: size, height: size }}
      >
        <SlidersHorizontal size={Math.max(12, Math.round(size * 0.5))} />
      </span>
    );
  }

  const holes = holeKind && holeKind !== 'none' ? HOLE_POSITIONS[holeKind] : [];
  const rHole = holeKind === 'multi' ? 1.15 : 1.7;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle
        cx="16"
        cy="16"
        r="13.5"
        fill={selected ? '#FEF3C7' : '#F8FAFC'}
        stroke={selected ? '#4F46E5' : '#94A3B8'}
        strokeWidth="1.6"
      />
      {holes.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r={rHole}
          fill={selected ? '#312E81' : '#334155'}
        />
      ))}
    </svg>
  );
}

interface EcommerceGroupSelectorProps {
  group: { id: string; name: string; cover_image: string | null; description: string | null };
  members: ProductWithInventory[];
  getEffectivePrice: (p: ProductWithInventory) => number;
  discountBadge: (p: ProductWithInventory) => string | null;
  getHeroImage: (p: ProductWithInventory) => string | null;
  storefrontShowcaseUrl: (p: ProductWithInventory) => string;
  formatCurrency: (value: number) => string;
  formatNumber: (value: number) => string;
  onAdd: (
    evt: ReactMouseEvent<HTMLButtonElement>,
    product: ProductWithInventory,
    opts: { madeToOrder: boolean; qty: number; optionNote?: string },
  ) => void;
}

export default function EcommerceGroupSelector({
  group,
  members,
  getEffectivePrice,
  discountBadge,
  getHeroImage,
  storefrontShowcaseUrl,
  formatCurrency,
  formatNumber,
  onAdd,
}: EcommerceGroupSelectorProps) {
  const model = useMemo(
    () => parseEcommerceGroupVariants(members, group.name, getEffectivePrice),
    [members, group.name, getEffectivePrice],
  );

  const [selectedSize, setSelectedSize] = useState<string>(() => model.sizes[0]?.size ?? '');
  const effectiveSize = useMemo(() => {
    if (selectedSize && model.variantsBySize[selectedSize]?.length) {
      return selectedSize;
    }
    return model.sizes[0]?.size ?? '';
  }, [selectedSize, model]);

  const sizeVariants = useMemo(
    () => model.variantsBySize[effectiveSize] ?? model.variants,
    [model, effectiveSize],
  );

  const [selectedRowKey, setSelectedRowKey] = useState<string>(
    () => sizeVariants[0]?.rowKey ?? '',
  );
  const activeVariant = useMemo(() => {
    return (
      sizeVariants.find((v) => v.rowKey === selectedRowKey) ??
      sizeVariants[0] ??
      model.variants[0]
    );
  }, [sizeVariants, selectedRowKey, model.variants]);

  const activeProduct = activeVariant?.product;

  const optionPicker = useMemo(
    () => (activeProduct ? resolveEcommerceOptionPicker(activeProduct, group.name) : null),
    [activeProduct, group.name],
  );

  const [selectedOption, setSelectedOption] = useState<string>('');
  const effectiveOption = useMemo(() => {
    if (!optionPicker || optionPicker.options.length === 0) return '';
    const match = optionPicker.options.find((opt) => opt.label === selectedOption);
    return match ? match.label : optionPicker.options[0].label;
  }, [optionPicker, selectedOption]);

  const [qtyInput, setQtyInput] = useState<number>(1);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  if (!activeProduct) {
    return null;
  }

  const hero = getHeroImage(activeProduct);
  const listPrice = Number(activeProduct.price) || 0;
  const effectivePrice = getEffectivePrice(activeProduct);
  const hasDiscount = effectivePrice < listPrice;
  const badge = discountBadge(activeProduct);
  const stock = activeProduct.total_quantity;
  const safeQty = Math.max(1, Math.min(999999, Math.floor(qtyInput) || 1));
  const isMto = stock <= 0 || safeQty > stock;
  const moq = Number(activeProduct.min_order_qty ?? 1);
  const unitLabel = activeProduct.unit || 'ชิ้น';

  const formattedQuoteLine = formatCartProductName(activeProduct.name_th, {
    madeToOrder: isMto,
    optionNote: effectiveOption || undefined,
  });

  const handleSizePick = (nextSize: string) => {
    setSelectedSize(nextSize);
    setAddedFeedback(null);
    const nextList = model.variantsBySize[nextSize] ?? [];
    if (nextList.length > 0 && !nextList.some((v) => v.rowKey === selectedRowKey)) {
      setSelectedRowKey(nextList[0].rowKey);
    }
  };

  const handleRowPick = (nextRowKey: string) => {
    setSelectedRowKey(nextRowKey);
    setAddedFeedback(null);
  };

  const handleOptionPick = (nextLabel: string) => {
    setSelectedOption(nextLabel);
    setAddedFeedback(null);
  };

  const handleSubmit = (evt: ReactMouseEvent<HTMLButtonElement>) => {
    onAdd(evt, activeProduct, {
      madeToOrder: stock <= 0,
      qty: safeQty,
      optionNote: effectiveOption || undefined,
    });
    setAddedFeedback(`เพิ่ม ${activeProduct.sku}${effectiveOption ? ` (${effectiveOption})` : ''} × ${formatNumber(safeQty)} ${unitLabel} แล้ว`);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm space-y-4">
      {/* Selected SKU Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-16 h-16 rounded-lg border border-slate-200 bg-white p-1 shrink-0 grid place-items-center overflow-hidden">
            {hero ? (
              <ProductListImage
                src={hero}
                alt={activeProduct.name_th}
                className="w-full h-full object-contain"
              />
            ) : (
              <Package size={24} className="text-slate-300" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                {activeProduct.sku}
              </span>
              {activeProduct.brand && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {activeProduct.brand}
                </span>
              )}
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border',
                  stock <= 0
                    ? 'bg-orange-50 text-orange-700 border-orange-200'
                    : stock < 20
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200',
                )}
              >
                <CheckCircle2 size={11} />
                {stock <= 0
                  ? 'สั่งผลิต (0 ในคลัง)'
                  : `พร้อมส่ง ${formatNumber(stock)} ${unitLabel}`}
              </span>
              {moq > 1 && (
                <button
                  type="button"
                  onClick={() => setQtyInput(moq)}
                  className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-800 border border-slate-200 transition"
                  title={`คลิกเพื่อตั้งจำนวนเป็น MOQ (${formatNumber(moq)} ${unitLabel})`}
                >
                  MOQ: {formatNumber(moq)} {unitLabel}
                </button>
              )}
            </div>
            <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
              {activeProduct.name_th}
            </h4>
            {activeProduct.name_en && (
              <p className="text-xs italic text-slate-500 truncate">{activeProduct.name_en}</p>
            )}
          </div>
        </div>

        <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 shrink-0">
          <div className="flex items-baseline gap-1.5">
            {hasDiscount && (
              <span className="text-xs line-through text-slate-400 tabular-nums">
                {formatCurrency(listPrice)}
              </span>
            )}
            <span className={cn('text-xl font-extrabold tabular-nums', hasDiscount ? 'text-rose-600' : 'text-slate-900')}>
              {formatCurrency(effectivePrice)}
            </span>
            <span className="text-xs text-slate-500">/ {unitLabel}</span>
            {badge && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold">
                {badge}
              </span>
            )}
          </div>
          <a
            href={storefrontShowcaseUrl(activeProduct)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-semibold text-sky-700 hover:text-sky-800 hover:underline inline-flex items-center gap-1"
          >
            ดูหน้าเว็บ jnac.online <ExternalLink size={11} />
          </a>
        </div>
      </div>

      {/* Step 1: Size Selector */}
      {(model.sizes.length > 1 || (model.sizes.length === 1 && model.sizes[0].size !== 'มาตรฐาน')) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">
              1. เลือกขนาด
            </span>
            <span className="text-slate-500">มีทั้งหมด {model.sizes.length} ขนาด</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            {model.sizes.map((sz) => {
              const isSelected = sz.size === effectiveSize;
              return (
                <button
                  key={sz.size}
                  type="button"
                  onClick={() => handleSizePick(sz.size)}
                  className={cn(
                    'text-left rounded-lg border px-3 py-2 transition',
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600 text-indigo-950'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs sm:text-sm truncate">{sz.sizeLabel}</span>
                    <span className="text-xs font-bold tabular-nums text-indigo-700">
                      {formatCurrency(sz.minEffectivePrice)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                    {sz.count} รุ่นย่อย
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 2: Grit / Variant Selector */}
      {sizeVariants.length > 1 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">
              {model.sizes.length > 1 || model.sizes[0]?.size !== 'มาตรฐาน' ? '2.' : '1.'} {model.rowDimensionLabel}
            </span>
            <span className="text-slate-500 tabular-nums">{sizeVariants.length} ตัวเลือก</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sizeVariants.map((variant) => {
              const isSelected = variant.rowKey === activeVariant.rowKey;
              const inStock = variant.product.total_quantity > 0;
              return (
                <button
                  key={variant.product.id}
                  type="button"
                  onClick={() => handleRowPick(variant.rowKey)}
                  className={cn(
                    'min-w-[68px] rounded-lg border px-2.5 py-1.5 text-center transition flex flex-col items-center justify-center',
                    isSelected
                      ? 'border-indigo-700 bg-indigo-700 text-white shadow-sm'
                      : 'border-slate-200 bg-white hover:border-indigo-300 text-slate-800',
                  )}
                  title={`${variant.product.name_th} — คงเหลือ ${formatNumber(variant.product.total_quantity)} ${variant.product.unit}`}
                >
                  <span className="inline-flex items-center gap-1 text-xs font-bold tabular-nums">
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full shrink-0',
                        inStock
                          ? isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
                          : isSelected ? 'bg-orange-300' : 'bg-orange-400',
                      )}
                    />
                    {variant.rowLabel}
                  </span>
                  {variant.rowSubLabel && (
                    <span
                      className={cn(
                        'text-[10px] leading-tight mt-0.5',
                        isSelected ? 'text-indigo-100' : 'text-slate-500',
                      )}
                    >
                      {variant.rowSubLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 3: Hole Pattern / Configurable Special Options */}
      {optionPicker && optionPicker.options.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">
              {sizeVariants.length > 1 || model.sizes.length > 1 ? '3.' : '2.'} {optionPicker.label}
              <span className="font-normal text-slate-500 ml-1">(แสดงในวงเล็บต่อท้ายใบเสนอราคา)</span>
            </span>
            <span className="text-indigo-700 font-semibold">ที่เลือก: {effectiveOption}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {optionPicker.options.map((opt) => {
              const isSelected = opt.label === effectiveOption;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleOptionPick(opt.label)}
                  className={cn(
                    'flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition',
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/80 ring-1 ring-indigo-600 text-indigo-950'
                      : 'border-slate-200 bg-white hover:border-slate-300 text-slate-800',
                  )}
                >
                  <HolePatternIcon holeKind={opt.holeKind} selected={isSelected} size={24} />
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{opt.label}</div>
                    {opt.shortNote && (
                      <div className="text-[10px] text-slate-500 truncate">{opt.shortNote}</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Preview line + Qty + Add Button */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="text-xs text-slate-600 min-w-0 space-y-0.5">
          <div className="truncate">
            รายการในใบเสนอราคา:{' '}
            <strong className="text-slate-900 font-semibold">{formattedQuoteLine}</strong>
          </div>
          {addedFeedback && (
            <div className="text-[11px] font-semibold text-emerald-700">✓ {addedFeedback}</div>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 h-9">
            <button
              type="button"
              onClick={() => setQtyInput((q) => Math.max(1, q - 1))}
              className="w-8 h-full grid place-items-center text-slate-600 hover:text-slate-900"
              title="ลดจำนวน"
            >
              <Minus size={14} />
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={999999}
              value={safeQty}
              onChange={(e) => {
                const raw = e.target.value.replace(/\D/g, '').slice(0, 6);
                setQtyInput(raw === '' ? 1 : Math.max(1, Math.min(999999, parseInt(raw, 10))));
              }}
              className="w-16 h-full bg-white border-x border-slate-200 text-center text-sm font-bold text-slate-900 tabular-nums focus:outline-none"
              aria-label="จำนวน"
            />
            <button
              type="button"
              onClick={() => setQtyInput((q) => Math.min(999999, q + 1))}
              className="w-8 h-full grid place-items-center text-slate-600 hover:text-slate-900"
              title="เพิ่มจำนวน"
            >
              <Plus size={14} />
            </button>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            className={cn(
              'h-9 px-4 rounded-lg text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition whitespace-nowrap',
              stock <= 0
                ? 'bg-orange-500 hover:bg-orange-600'
                : 'bg-indigo-600 hover:bg-indigo-700',
            )}
          >
            <Plus size={15} />
            {stock <= 0 ? 'สั่งผลิตลงตะกร้า' : 'เพิ่มลงตะกร้า'}
            <span className="font-normal opacity-90 tabular-nums">
              ({formatCurrency(effectivePrice * safeQty)})
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
