"use client";

import { useEffect, useState } from "react";
import type { PortalProfile } from "@/lib/supabase-browser";
import { hasStoredSupabaseSession, SUPABASE_AUTH_STORAGE_KEY } from "@/lib/has-browser-session";
import { effectivePrice, effectiveTierPrice } from "@/lib/format";

/**
 * Member price hint on product pages. For a logged-in customer linked to a
 * CRM customer row with a tier discount (Silver/Gold/VIP), shows the price
 * after their member discount. Hidden for guests / general tier — the public
 * static price stays untouched (pages remain fully static/ISR).
 */
export default function TierPrice({
  price,
  product,
}: {
  price?: number;
  product?: {
    price: number;
    discount_value?: number | null;
    discount_type?: string | null;
  };
}) {
  const [p, setP] = useState<PortalProfile | null>(null);
  const [identityVersion, setIdentityVersion] = useState(0);
  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | undefined;
    const initAuth = () => {
      if (unsubscribe || !hasStoredSupabaseSession()) return;
      void import("@/lib/supabase-browser").then(({ supabaseBrowser }) => {
        if (!mounted || unsubscribe) return;
        const { data } = supabaseBrowser().auth.onAuthStateChange((event) => {
          if (!mounted) return;
          if (["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) {
            setP(null);
            setIdentityVersion((version) => version + 1);
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();
        setIdentityVersion((version) => version + 1);
      });
    };
    initAuth();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SUPABASE_AUTH_STORAGE_KEY) initAuth();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", initAuth);
    return () => {
      mounted = false;
      unsubscribe?.();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", initAuth);
    };
  }, []);

  useEffect(() => {
    if (!hasStoredSupabaseSession()) return;
    let mounted = true;
    void import("@/lib/supabase-browser")
      .then(({ getPortalProfile }) => getPortalProfile())
      .then(
        (prof) => { if (mounted) setP(prof); },
        () => { if (mounted) setP(null); },
      );
    return () => { mounted = false; };
  }, [identityVersion]);

  const salePrice = product ? effectivePrice(product) : Number(price || 0);
  if (!p || Number(p.discount_percent) <= 0 || salePrice <= 0) return null;

  const pct = Number(p.discount_percent);
  const member = product
    ? effectiveTierPrice(product, pct)
    : Math.max(0, salePrice * (1 - pct / 100));
  if (member >= salePrice) return null;

  const fmt = (n: number) =>
    "฿" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="mt-3 inline-flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
      <span className="text-xs font-bold text-emerald-800">
        ราคาสมาชิก {p.tier_label} (−{pct}%)
      </span>
      <span className="text-lg font-extrabold text-emerald-700 tabular-nums">{fmt(member)}</span>
      <span className="text-[11px] text-emerald-600">ประหยัด {fmt(salePrice - member)} · คำนวณในใบเสนอราคา</span>
    </div>
  );
}
