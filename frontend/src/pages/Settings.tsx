import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    Settings as SettingsIcon,
    User,
    Bell,
    Shield,
    Globe,
    Building2,
    Save,
    Mail,
    Phone,
    CheckCircle,
    AlertTriangle,
    Loader2,
    Key,
    Trash2,
    Eye,
    EyeOff,
    ExternalLink,
    Bot,
    Lock,
    RotateCcw,
    Sparkles,
    Upload,
    Image as ImageIcon,
    Repeat,
    BookOpen,
    MessageSquare,
} from 'lucide-react';
import { uploadOrgLogo, validateImage } from '../lib/storage';
import { useAuth } from '../lib/AuthProvider';
import { supabase, DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from '../lib/supabase';
import {
    orgSettingsApi,
    apiSecretsApi,
    lineChannelsApi,
    aiPersonaApi,
    botLearningApi,
    kpiApi,
    PERSONA_DEFAULTS,
    type AIMetrics,
    type LineChannel,
    type AiPersona,
    type PersonaChannel,
} from '../lib/api';
import {
    flowAccountMcpApi,
    type FlowAccountMcpStatus,
} from '../lib/flowaccount-api';
import type { BotLearningCandidate, BotLearningSettings, OrgSettings } from '../lib/database.types';
import { useLanguage, type Language } from '../i18n';
import PageHeader from '../components/PageHeader';
import CriticalCompanyBinding from '../components/CriticalCompanyBinding';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

export default function Settings() {
    const { profile, refresh } = useAuth();
    const { language, setLanguage, t } = useLanguage();
    const [tab, setTab] = useState<
        'profile' | 'notifications' | 'security' | 'workspace' | 'integrations'
    >('profile');

    // ── Profile form state ────────────────────────────────────────────
    const [fullName, setFullName] = useState(profile?.full_name ?? '');
    const [phone, setPhone] = useState(profile?.phone ?? '');
    const [savingProfile, setSavingProfile] = useState(false);
    const [profileErr, setProfileErr] = useState<string | null>(null);
    const [profileSavedAt, setProfileSavedAt] = useState<number | null>(null);

    // Keep form in sync when AuthProvider's profile becomes available
    // (first load) or refreshes after a save in another tab.
    useEffect(() => {
        setFullName(profile?.full_name ?? '');
        setPhone(profile?.phone ?? '');
    }, [profile?.id, profile?.full_name, profile?.phone]);

    async function handleSaveProfile() {
        if (!profile?.id) return;
        setSavingProfile(true);
        setProfileErr(null);
        setProfileSavedAt(null);
        try {
            const { error } = await supabase
                .from('profiles')
                .update({
                    full_name: fullName.trim() || null,
                    phone: phone.trim() || null,
                })
                .eq('id', profile.id);
            if (error) throw error;
            await refresh();
            setProfileSavedAt(Date.now());
        } catch (e) {
            setProfileErr((e as Error).message);
        } finally {
            setSavingProfile(false);
        }
    }

    const profileDirty =
        (fullName.trim() || null) !== (profile?.full_name ?? null) ||
        (phone.trim() || null) !== (profile?.phone ?? null);

    // ── Notification prefs ────────────────────────────────────────────
    const [prefs, setPrefs] = useState<NotificationPrefs>(
        profile?.notification_prefs ?? DEFAULT_NOTIFICATION_PREFS,
    );
    const [savingPrefs, setSavingPrefs] = useState(false);
    const [prefsErr, setPrefsErr] = useState<string | null>(null);

    useEffect(() => {
        if (profile?.notification_prefs) setPrefs(profile.notification_prefs);
    }, [profile?.notification_prefs]);

    async function togglePref(key: keyof NotificationPrefs) {
        if (!profile?.id) return;
        const previous = prefs;
        const next: NotificationPrefs = { ...prefs, [key]: !prefs[key] };
        setPrefs(next); // optimistic
        setSavingPrefs(true);
        setPrefsErr(null);
        try {
            const { error } = await supabase
                .from('profiles')
                .update({ notification_prefs: next as unknown as Record<string, boolean> })
                .eq('id', profile.id);
            if (error) throw error;
            await refresh();
        } catch (e) {
            setPrefs(previous); // rollback
            setPrefsErr((e as Error).message);
        } finally {
            setSavingPrefs(false);
        }
    }

    // ── Change password ───────────────────────────────────────────────
    const [curPwd, setCurPwd] = useState('');
    const [newPwd, setNewPwd] = useState('');
    const [confirmPwd, setConfirmPwd] = useState('');
    const [savingPwd, setSavingPwd] = useState(false);
    const [pwdErr, setPwdErr] = useState<string | null>(null);
    const [pwdSavedAt, setPwdSavedAt] = useState<number | null>(null);

    const isEmailProvider = profile?.provider === 'email';

    async function handleChangePassword() {
        setPwdErr(null);
        setPwdSavedAt(null);
        if (!isEmailProvider) {
            setPwdErr(
                `บัญชีนี้เข้าระบบด้วย ${profile?.provider ?? 'OAuth'} — เปลี่ยนรหัสจากผู้ให้บริการนั้นได้เลย`,
            );
            return;
        }
        if (newPwd.length < 6) {
            setPwdErr('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
            return;
        }
        if (newPwd !== confirmPwd) {
            setPwdErr('รหัสผ่านใหม่และยืนยันไม่ตรงกัน');
            return;
        }
        if (!profile?.email) {
            setPwdErr('ไม่พบ email — ลองรีโหลดหน้า');
            return;
        }
        setSavingPwd(true);
        try {
            // 1. Verify current password by re-authing
            const { error: verifyErr } = await supabase.auth.signInWithPassword({
                email: profile.email,
                password: curPwd,
            });
            if (verifyErr) {
                throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
            }
            // 2. Update to new password
            const { error: updateErr } = await supabase.auth.updateUser({
                password: newPwd,
            });
            if (updateErr) throw updateErr;
            setCurPwd('');
            setNewPwd('');
            setConfirmPwd('');
            setPwdSavedAt(Date.now());
        } catch (e) {
            setPwdErr((e as Error).message);
        } finally {
            setSavingPwd(false);
        }
    }

    // ── Workspace / org_settings ──────────────────────────────────────
    const [orgSettings, setOrgSettings] = useState<OrgSettings | null>(null);
    const [orgForm, setOrgForm] = useState({
        business_name: '',
        tax_id: '',
        address: '',
        phone: '',
        email: '',
        website: '',
        monthly_revenue_target: '2000000',
    });
    const [orgLoading, setOrgLoading] = useState(true);
    const [savingOrg, setSavingOrg] = useState(false);
    const [orgErr, setOrgErr] = useState<string | null>(null);
    const [orgSavedAt, setOrgSavedAt] = useState<number | null>(null);
    const [logoUploading, setLogoUploading] = useState(false);

    async function handleLogoUpload(file: File) {
        setLogoUploading(true);
        setOrgErr(null);
        try {
            validateImage(file);
            const url = await uploadOrgLogo(file);
            const updated = await orgSettingsApi.update({ logo_url: url });
            setOrgSettings(updated);
        } catch (e) {
            setOrgErr((e as Error).message);
        } finally {
            setLogoUploading(false);
        }
    }

    async function handleLogoRemove() {
        setLogoUploading(true);
        setOrgErr(null);
        try {
            const updated = await orgSettingsApi.update({ logo_url: null });
            setOrgSettings(updated);
        } catch (e) {
            setOrgErr((e as Error).message);
        } finally {
            setLogoUploading(false);
        }
    }

    useEffect(() => {
        let cancelled = false;
        orgSettingsApi
            .get()
            .then((s) => {
                if (cancelled) return;
                setOrgSettings(s);
                if (s) {
                    setOrgForm({
                        business_name: s.business_name ?? '',
                        tax_id: s.tax_id ?? '',
                        address: s.address ?? '',
                        phone: s.phone ?? '',
                        email: s.email ?? '',
                        website: s.website ?? '',
                        monthly_revenue_target: String(s.monthly_revenue_target ?? 2000000),
                    });
                }
            })
            .catch((e) => {
                if (!cancelled) setOrgErr((e as Error).message);
            })
            .finally(() => {
                if (!cancelled) setOrgLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const orgDirty =
        orgSettings != null &&
        (orgForm.business_name.trim() !== (orgSettings.business_name ?? '') ||
            orgForm.tax_id.trim() !== (orgSettings.tax_id ?? '') ||
            orgForm.address.trim() !== (orgSettings.address ?? '') ||
            orgForm.phone.trim() !== (orgSettings.phone ?? '') ||
            orgForm.email.trim() !== (orgSettings.email ?? '') ||
            orgForm.website.trim() !== (orgSettings.website ?? '') ||
            Number(orgForm.monthly_revenue_target) !== (orgSettings.monthly_revenue_target ?? 2000000));

    async function handleSaveOrg() {
        setSavingOrg(true);
        setOrgErr(null);
        setOrgSavedAt(null);
        try {
            const updated = await orgSettingsApi.update({
                business_name: orgForm.business_name.trim() || null,
                tax_id: orgForm.tax_id.trim() || null,
                address: orgForm.address.trim() || null,
                phone: orgForm.phone.trim() || null,
                email: orgForm.email.trim() || null,
                website: orgForm.website.trim() || null,
                monthly_revenue_target: Number(orgForm.monthly_revenue_target) || 2000000,
            });
            setOrgSettings(updated);
            setOrgSavedAt(Date.now());
        } catch (e) {
            setOrgErr((e as Error).message);
        } finally {
            setSavingOrg(false);
        }
    }

    return (
        <div className="animate-fade-in space-y-6">
            <PageHeader
                title={t.layout.systemSettings}
                subtitle="จัดการบัญชี การแจ้งเตือน ความปลอดภัย และการตั้งค่า workspace"
                icon={<SettingsIcon size={20} />}
            />

            <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="space-y-5">
                <TabsList className="bg-neutral-100">
                    <TabsTrigger value="profile" className="gap-2">
                        <User size={14} /> โปรไฟล์
                    </TabsTrigger>
                    <TabsTrigger value="notifications" className="gap-2">
                        <Bell size={14} /> การแจ้งเตือน
                    </TabsTrigger>
                    <TabsTrigger value="security" className="gap-2">
                        <Shield size={14} /> ความปลอดภัย
                    </TabsTrigger>
                    <TabsTrigger value="workspace" className="gap-2">
                        <Building2 size={14} /> Workspace
                    </TabsTrigger>
                    <TabsTrigger value="integrations" className="gap-2">
                        <Key size={14} /> Integrations
                    </TabsTrigger>
                </TabsList>

                {/* ── Profile tab ─────────────────────────────────────── */}
                <TabsContent value="profile" className="space-y-4 mt-0">
                    <Card className="gap-5 py-6">
                        <CardHeader className="px-6">
                            <CardTitle className="text-base font-semibold text-neutral-900">
                                ข้อมูลโปรไฟล์
                            </CardTitle>
                            <p className="text-xs text-neutral-500 mt-1">
                                ข้อมูลที่แสดงในระบบและในรายงาน
                            </p>
                        </CardHeader>
                        <CardContent className="px-6 space-y-5">
                            {/* Avatar */}
                            <div className="flex items-center gap-4">
                                {profile?.avatar_url ? (
                                    <img
                                        src={profile.avatar_url}
                                        alt={profile.full_name ?? 'avatar'}
                                        className="w-16 h-16 rounded-full object-cover border border-neutral-200"
                                    />
                                ) : (
                                    <div className="w-16 h-16 rounded-full bg-neutral-900 text-white text-lg font-bold grid place-items-center">
                                        {(profile?.full_name ?? profile?.email ?? '?')
                                            .charAt(0)
                                            .toUpperCase()}
                                    </div>
                                )}
                                <div>
                                    <div className="text-sm font-semibold text-neutral-900">
                                        {profile?.full_name ?? '—'}
                                    </div>
                                    <div className="text-xs text-neutral-500">
                                        {profile?.email}
                                    </div>
                                    {profile?.provider && (
                                        <div className="text-[10px] uppercase tracking-wider text-neutral-400 mt-1">
                                            via {profile.provider}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <Separator />

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label htmlFor="full-name">ชื่อ-นามสกุล</Label>
                                    <Input
                                        id="full-name"
                                        value={fullName}
                                        onChange={(e) => setFullName(e.target.value)}
                                        placeholder="กรอกชื่อ"
                                        disabled={savingProfile}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="role">บทบาท</Label>
                                    <Input
                                        id="role"
                                        defaultValue={profile?.role ?? 'admin'}
                                        disabled
                                        className="bg-neutral-50"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="email" className="flex items-center gap-1.5">
                                        <Mail size={12} /> Email
                                    </Label>
                                    <Input
                                        id="email"
                                        type="email"
                                        defaultValue={profile?.email ?? ''}
                                        disabled
                                        className="bg-neutral-50"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="phone" className="flex items-center gap-1.5">
                                        <Phone size={12} /> โทรศัพท์
                                    </Label>
                                    <Input
                                        id="phone"
                                        type="tel"
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="08x-xxx-xxxx"
                                        disabled={savingProfile}
                                    />
                                </div>
                            </div>

                            {profileErr && (
                                <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                                    <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                                    <span>{profileErr}</span>
                                </div>
                            )}

                            <div className="flex items-center justify-end gap-3 pt-2">
                                {profileSavedAt && !profileDirty && (
                                    <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                                        <CheckCircle size={12} />
                                        บันทึกเรียบร้อย
                                    </span>
                                )}
                                <Button
                                    type="button"
                                    onClick={() => void handleSaveProfile()}
                                    disabled={savingProfile || !profileDirty || !profile}
                                    className="gap-2 bg-indigo-500 hover:bg-indigo-600"
                                >
                                    {savingProfile ? (
                                        <Loader2 size={14} className="animate-spin" />
                                    ) : (
                                        <Save size={14} />
                                    )}
                                    {savingProfile ? 'กำลังบันทึก...' : 'บันทึก'}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    <Card className="gap-5 py-6">
                        <CardHeader className="px-6">
                            <CardTitle className="text-base font-semibold text-neutral-900 flex items-center gap-2">
                                <Globe size={14} className="text-indigo-600" />
                                ภาษา
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="px-6">
                            <div className="flex gap-2">
                                {(
                                    [
                                        { value: 'th' as Language, label: 'ภาษาไทย' },
                                        { value: 'en' as Language, label: 'English' },
                                    ]
                                ).map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => setLanguage(opt.value)}
                                        className={cn(
                                            'px-4 py-2 rounded-lg border text-sm font-medium transition',
                                            language === opt.value
                                                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                                : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50',
                                        )}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* ── Notifications tab ───────────────────────────────── */}
                <TabsContent value="notifications" className="space-y-4 mt-0">
                    <Card className="gap-5 py-6">
                        <CardHeader className="px-6">
                            <CardTitle className="text-base font-semibold text-neutral-900">
                                การแจ้งเตือน
                            </CardTitle>
                            <p className="text-xs text-neutral-500 mt-1">
                                เลือกประเภทการแจ้งเตือนที่ต้องการรับใน Notification panel
                                (รูประฆังมุมขวาบน) — ปิดแล้วจะไม่แสดงในรายการ
                            </p>
                        </CardHeader>
                        <CardContent className="px-6 space-y-1">
                            {([
                                {
                                    key: 'new_order' as const,
                                    title: 'คำสั่งซื้อใหม่',
                                    desc: 'แจ้งเตือนเมื่อมีออเดอร์เข้ามา',
                                },
                                {
                                    key: 'low_stock' as const,
                                    title: 'สต็อกต่ำ',
                                    desc: 'แจ้งเตือนเมื่อสินค้าใกล้หมดหรือหมดสต๊อก',
                                },
                                {
                                    key: 'new_customer' as const,
                                    title: 'ลูกค้าใหม่',
                                    desc: 'แจ้งเตือนเมื่อมีลูกค้าลงทะเบียน',
                                },
                                {
                                    key: 'weekly_report' as const,
                                    title: 'รายงานประจำสัปดาห์',
                                    desc: 'สรุปผลการดำเนินงาน และ system notifications',
                                },
                            ]).map((row) => (
                                <BoundToggleRow
                                    key={row.key}
                                    title={row.title}
                                    desc={row.desc}
                                    enabled={prefs[row.key]}
                                    onChange={() => void togglePref(row.key)}
                                    disabled={savingPrefs}
                                />
                            ))}
                            {prefsErr && (
                                <div className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                                    <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                                    <span>{prefsErr}</span>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* ── Security tab ────────────────────────────────────── */}
                <TabsContent value="security" className="space-y-4 mt-0">
                    <Card className="gap-5 py-6">
                        <CardHeader className="px-6">
                            <CardTitle className="text-base font-semibold text-neutral-900">
                                เปลี่ยนรหัสผ่าน
                            </CardTitle>
                            <p className="text-xs text-neutral-500 mt-1">
                                {isEmailProvider
                                    ? 'ระบบจะตรวจสอบรหัสผ่านปัจจุบันก่อนเปลี่ยน'
                                    : `บัญชีนี้เข้าระบบด้วย ${profile?.provider ?? 'OAuth'} — ไม่มีรหัสผ่านในระบบ เปลี่ยนผ่านผู้ให้บริการแทน`}
                            </p>
                        </CardHeader>
                        <CardContent className="px-6 space-y-4 max-w-md">
                            <div className="space-y-2">
                                <Label htmlFor="cur-pwd">รหัสผ่านปัจจุบัน</Label>
                                <Input
                                    id="cur-pwd"
                                    type="password"
                                    value={curPwd}
                                    onChange={(e) => setCurPwd(e.target.value)}
                                    disabled={!isEmailProvider || savingPwd}
                                    autoComplete="current-password"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="new-pwd">รหัสผ่านใหม่</Label>
                                <Input
                                    id="new-pwd"
                                    type="password"
                                    value={newPwd}
                                    onChange={(e) => setNewPwd(e.target.value)}
                                    disabled={!isEmailProvider || savingPwd}
                                    autoComplete="new-password"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="confirm-pwd">ยืนยันรหัสผ่านใหม่</Label>
                                <Input
                                    id="confirm-pwd"
                                    type="password"
                                    value={confirmPwd}
                                    onChange={(e) => setConfirmPwd(e.target.value)}
                                    disabled={!isEmailProvider || savingPwd}
                                    autoComplete="new-password"
                                />
                            </div>

                            {pwdErr && (
                                <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                                    <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                                    <span>{pwdErr}</span>
                                </div>
                            )}
                            {pwdSavedAt && (
                                <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                                    <CheckCircle size={14} className="mt-0.5 flex-shrink-0" />
                                    <span>เปลี่ยนรหัสผ่านเรียบร้อย</span>
                                </div>
                            )}

                            <Button
                                type="button"
                                onClick={() => void handleChangePassword()}
                                disabled={
                                    savingPwd ||
                                    !isEmailProvider ||
                                    !curPwd ||
                                    !newPwd ||
                                    !confirmPwd
                                }
                                className="gap-2 bg-indigo-500 hover:bg-indigo-600"
                            >
                                {savingPwd ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : (
                                    <Save size={14} />
                                )}
                                {savingPwd ? 'กำลังอัปเดต...' : 'อัปเดตรหัสผ่าน'}
                            </Button>
                        </CardContent>
                    </Card>

                    <Card className="gap-5 py-6">
                        <CardHeader className="px-6">
                            <CardTitle className="text-base font-semibold text-neutral-900">
                                Two-Factor Authentication
                            </CardTitle>
                            <p className="text-xs text-neutral-500 mt-1">
                                เพิ่มความปลอดภัยอีกขั้นด้วย authenticator app (Google Authenticator, Authy)
                            </p>
                        </CardHeader>
                        <CardContent className="px-6 flex items-center justify-between">
                            <div>
                                <div className="text-sm font-medium text-neutral-900">
                                    ยังไม่ได้เปิดใช้งาน
                                </div>
                                <div className="text-xs text-neutral-500 mt-0.5">
                                    Coming soon — ต้องใช้ Supabase MFA TOTP flow
                                </div>
                            </div>
                            <Button variant="outline" disabled>
                                เปิดใช้งาน 2FA
                            </Button>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* ── Workspace tab ───────────────────────────────────── */}
                <TabsContent value="workspace" className="space-y-4 mt-0">
                    {profile?.role === 'owner' && <CriticalCompanyBinding />}
                    <Card className="gap-5 py-6">
                        <CardHeader className="px-6">
                            <CardTitle className="text-base font-semibold text-neutral-900">
                                ข้อมูลธุรกิจ
                            </CardTitle>
                            <p className="text-xs text-neutral-500 mt-1">
                                ใช้ในใบเสนอราคา / ใบกำกับภาษี / footer
                            </p>
                        </CardHeader>
                        <CardContent className="px-6 space-y-4">
                            {orgLoading ? (
                                <div className="text-sm text-neutral-500 py-4 flex items-center gap-2">
                                    <Loader2 size={14} className="animate-spin" /> กำลังโหลด...
                                </div>
                            ) : (
                                <>
                                    {/* Company logo (shown on quotation/bill headers) */}
                                    <div className="space-y-2">
                                        <Label>โลโก้บริษัท (แสดงบนหัวใบเสนอราคา)</Label>
                                        <div className="flex items-center gap-3">
                                            <div className="w-16 h-16 rounded-lg border border-neutral-200 bg-neutral-50 grid place-items-center overflow-hidden flex-shrink-0">
                                                {orgSettings?.logo_url ? (
                                                    <img src={orgSettings.logo_url} alt="โลโก้" className="w-full h-full object-contain" />
                                                ) : (
                                                    <ImageIcon size={20} className="text-neutral-300" />
                                                )}
                                            </div>
                                            <label className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md border text-sm font-medium cursor-pointer ${logoUploading ? 'opacity-60 pointer-events-none border-neutral-200 text-neutral-400' : 'border-indigo-200 text-indigo-700 hover:bg-indigo-50'}`}>
                                                {logoUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                                                อัปโหลดโลโก้
                                                <input
                                                    type="file"
                                                    accept="image/png,image/jpeg,image/webp"
                                                    className="hidden"
                                                    disabled={logoUploading}
                                                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleLogoUpload(f); e.target.value = ''; }}
                                                />
                                            </label>
                                            {orgSettings?.logo_url && !logoUploading && (
                                                <button type="button" onClick={() => void handleLogoRemove()} className="text-xs text-red-600 hover:underline">
                                                    ลบโลโก้
                                                </button>
                                            )}
                                        </div>
                                        <p className="text-[11px] text-neutral-400">แนะนำ PNG พื้นหลังโปร่งใส รูปสี่เหลี่ยมจัตุรัส · สูงสุด 5MB</p>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="space-y-2">
                                            <Label htmlFor="biz-name">ชื่อธุรกิจ</Label>
                                            <Input
                                                id="biz-name"
                                                value={orgForm.business_name}
                                                onChange={(e) =>
                                                    setOrgForm({
                                                        ...orgForm,
                                                        business_name: e.target.value,
                                                    })
                                                }
                                                disabled={savingOrg}
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="biz-tax">เลขประจำตัวผู้เสียภาษี</Label>
                                            <Input
                                                id="biz-tax"
                                                value={orgForm.tax_id}
                                                onChange={(e) =>
                                                    setOrgForm({ ...orgForm, tax_id: e.target.value })
                                                }
                                                placeholder="0-0000-00000-00-0"
                                                disabled={savingOrg}
                                            />
                                        </div>
                                        <div className="space-y-2 md:col-span-2">
                                            <Label htmlFor="biz-address">ที่อยู่</Label>
                                            <textarea
                                                id="biz-address"
                                                rows={2}
                                                value={orgForm.address}
                                                onChange={(e) =>
                                                    setOrgForm({ ...orgForm, address: e.target.value })
                                                }
                                                disabled={savingOrg}
                                                className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 resize-y"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="biz-phone">เบอร์โทรธุรกิจ</Label>
                                            <Input
                                                id="biz-phone"
                                                type="tel"
                                                value={orgForm.phone}
                                                onChange={(e) =>
                                                    setOrgForm({ ...orgForm, phone: e.target.value })
                                                }
                                                disabled={savingOrg}
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="biz-email">Email ติดต่อ</Label>
                                            <Input
                                                id="biz-email"
                                                type="email"
                                                value={orgForm.email}
                                                onChange={(e) =>
                                                    setOrgForm({ ...orgForm, email: e.target.value })
                                                }
                                                disabled={savingOrg}
                                            />
                                        </div>
                                        <div className="space-y-2 md:col-span-2">
                                            <Label htmlFor="biz-website">เว็บไซต์</Label>
                                            <Input
                                                id="biz-website"
                                                type="url"
                                                value={orgForm.website}
                                                onChange={(e) =>
                                                    setOrgForm({ ...orgForm, website: e.target.value })
                                                }
                                                placeholder="https://www.jnac.online"
                                                disabled={savingOrg}
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="biz-tz">Timezone</Label>
                                            <Input
                                                id="biz-tz"
                                                value={`${orgSettings?.timezone ?? 'Asia/Bangkok'} (GMT+7)`}
                                                disabled
                                                className="bg-neutral-50"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="biz-currency">สกุลเงิน</Label>
                                            <Input
                                                id="biz-currency"
                                                value={`${orgSettings?.currency ?? 'THB'} (฿)`}
                                                disabled
                                                className="bg-neutral-50"
                                            />
                                        </div>
                                        <div className="space-y-2 md:col-span-2">
                                            <Label htmlFor="biz-revenue-target">🎯 เป้ายอดขาย / เดือน (บาท)</Label>
                                            <Input
                                                id="biz-revenue-target"
                                                type="number"
                                                min={0}
                                                step={100000}
                                                value={orgForm.monthly_revenue_target}
                                                onChange={(e) =>
                                                    setOrgForm({ ...orgForm, monthly_revenue_target: e.target.value })
                                                }
                                                disabled={savingOrg}
                                                placeholder="2000000"
                                            />
                                            <p className="text-[11px] text-neutral-400">ใช้แสดง Progress Bar บน KPI Dashboard (Blueprint เป้าหมาย 2,000,000 บาท/เดือน)</p>
                                        </div>
                                    </div>

                                    {orgErr && (
                                        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                                            <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                                            <span>{orgErr}</span>
                                        </div>
                                    )}

                                    <div className="flex items-center justify-end gap-3 pt-2">
                                        {orgSavedAt && !orgDirty && (
                                            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                                                <CheckCircle size={12} />
                                                บันทึกเรียบร้อย
                                            </span>
                                        )}
                                        <Button
                                            type="button"
                                            onClick={() => void handleSaveOrg()}
                                            disabled={savingOrg || !orgDirty}
                                            className="gap-2 bg-indigo-500 hover:bg-indigo-600"
                                        >
                                            {savingOrg ? (
                                                <Loader2 size={14} className="animate-spin" />
                                            ) : (
                                                <Save size={14} />
                                            )}
                                            {savingOrg ? 'กำลังบันทึก...' : 'บันทึก'}
                                        </Button>
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* ── Integrations tab — API keys ─────────────────────── */}
                <TabsContent value="integrations" className="space-y-4 mt-0">
                    <IntegrationsTab />
                </TabsContent>
            </Tabs>
        </div>
    );
}

// ─── Integrations tab ─────────────────────────────────────────────────────────
// API keys live in vault.secrets, written through the `set_api_secret` RPC.
// Values never come back to the browser in plain text — `previewSecret`
// returns a masked "AIza••••••••XYZW" string that's safe to display.

interface SecretSpec {
    /** Name as stored in vault.secrets — must match what the Edge Function reads. */
    name: string;
    /** Thai label shown in the UI. */
    label: string;
    /** One-line description of what the key is for. */
    desc: string;
    /** Where to get the key (link shown next to the field). */
    docs?: { url: string; label: string };
    /** Placeholder text inside the input. */
    placeholder?: string;
}

const SECRETS: SecretSpec[] = [
    {
        name: 'GEMINI_API_KEY',
        label: 'Google Gemini API Key (LLM & Embedding หลัก)',
        desc: 'ใช้ทั้งตอบแชทลูกค้า (Gemini Flash-Lite) และสร้าง Embedding หลัก (gemini-embedding-001)',
        docs: { url: 'https://aistudio.google.com/app/apikey', label: 'รับ Gemini key' },
        placeholder: 'AIza...',
    },
    {
        name: 'OPENAI_API_KEY',
        label: 'OpenAI API Key (Embedding fallback)',
        desc: 'ใช้สำรองอัตโนมัติเมื่อ Gemini Embedding ขัดข้องหรือติด rate limit (text-embedding-3-small)',
        docs: { url: 'https://platform.openai.com/api-keys', label: 'รับ OpenAI key' },
        placeholder: 'sk-...',
    },
];

function IntegrationsTab() {
    return (
        <div className="space-y-4">
            <FlowAccountMcpCard />

            <Card className="gap-5 py-6">
                <CardHeader className="px-6">
                    <CardTitle className="text-base font-semibold text-neutral-900">
                        API Keys
                    </CardTitle>
                    <p className="text-xs text-neutral-500 mt-1">
                        Key ทั้งหมดเก็บใน Supabase Vault (เข้ารหัส) — แสดงเป็นรูป
                        <code className="mx-1 px-1.5 py-0.5 bg-neutral-100 rounded text-[10px]">AIza••••••••XYZW</code>
                        เพื่อความปลอดภัย ไม่ส่งค่าเต็มกลับมาให้ฝั่ง browser
                    </p>
                </CardHeader>
                <CardContent className="px-6 space-y-4">
                    {SECRETS.map((s) => (
                        <SecretRow key={s.name} spec={s} />
                    ))}
                </CardContent>
            </Card>

            <BotMasterKillSwitchCard />
            <AiPersonaCard />
            <BotLearningCard />
            <LineChannelsCard />
        </div>
    );
}

// ─── FlowAccount MCP connection ──────────────────────────────────────────────
// OAuth and history sync run entirely in Supabase Edge Functions. The browser
// receives status and row counts only; credentials remain in Supabase Vault.

function flowAccountErrorMessage(error: unknown): string {
    const code = error instanceof Error ? error.message : String(error ?? '');
    const messages: Record<string, string> = {
        forbidden: 'บัญชีนี้ไม่มีสิทธิ์จัดการการเชื่อมต่อ FlowAccount',
        connection_required: 'ยังไม่ได้เชื่อม FlowAccount กรุณากดเชื่อมต่อก่อน',
        oauth_state_invalid: 'การยืนยันหมดอายุ กรุณาเริ่มเชื่อมต่อใหม่',
        provider_rate_limited: 'FlowAccount จำกัดการเรียกชั่วคราว กรุณารอสักครู่แล้วลองใหม่',
        provider_unavailable: 'FlowAccount ยังไม่พร้อมตอบ กรุณาลองใหม่อีกครั้ง',
        sync_in_progress: 'มีการ Sync อยู่แล้ว กรุณารอให้รายการเดิมเสร็จก่อน',
        no_eligible_rows: 'ไม่พบประวัติราคาที่เข้าเงื่อนไขในช่วง 6 เดือน',
        flowaccount_disconnect_failed: 'ยกเลิกการเชื่อมต่อไม่สำเร็จ',
    };
    return messages[code] ?? 'เชื่อมต่อ FlowAccount ไม่สำเร็จ กรุณาลองใหม่หรือตรวจสถานะระบบ';
}

function FlowAccountMcpCard() {
    const [status, setStatus] = useState<FlowAccountMcpStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [action, setAction] = useState<'connect' | 'sync' | 'disconnect' | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    async function load() {
        setLoading(true);
        setErr(null);
        try {
            setStatus(await flowAccountMcpApi.getStatus());
        } catch (e) {
            setErr(flowAccountErrorMessage(e));
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        const result = new URLSearchParams(window.location.search).get('flowaccount');
        void load().finally(() => {
            if (result === 'connected') setNotice('เชื่อมต่อ FlowAccount สำเร็จแล้ว');
            if (result === 'error') setErr('FlowAccount ไม่อนุญาตการเชื่อมต่อ กรุณาลองใหม่');
        });
    }, []);

    async function connect() {
        setAction('connect');
        setErr(null);
        setNotice(null);
        try {
            const url = await flowAccountMcpApi.startConnection(
                `${window.location.origin}/center/settings?flowaccount=connected`,
            );
            window.location.assign(url);
        } catch (e) {
            setErr(flowAccountErrorMessage(e));
            setAction(null);
        }
    }

    async function sync() {
        setAction('sync');
        setErr(null);
        setNotice(null);
        try {
            const result = await flowAccountMcpApi.syncNow();
            setNotice(
                `Sync สำเร็จ ${result.imported_rows.toLocaleString()} รายการ · ใช้ได้ ${result.eligible_rows.toLocaleString()} รายการ`,
            );
            await load();
        } catch (e) {
            setErr(flowAccountErrorMessage(e));
        } finally {
            setAction(null);
        }
    }

    async function disconnect() {
        if (!confirm('ยืนยันยกเลิกการเชื่อมต่อ FlowAccount? ประวัติราคาที่เคย Sync จะหยุดใช้ทันที')) return;
        setAction('disconnect');
        setErr(null);
        setNotice(null);
        try {
            await flowAccountMcpApi.disconnect();
            setNotice('ยกเลิกการเชื่อมต่อ FlowAccount แล้ว');
            await load();
        } catch (e) {
            setErr(flowAccountErrorMessage(e));
        } finally {
            setAction(null);
        }
    }

    const connected = status?.connected === true;
    const lastSync = status?.last_success_at
        ? new Date(status.last_success_at).toLocaleString('th-TH')
        : 'ยังไม่เคย Sync';

    return (
        <Card className={cn('border-2', connected ? 'border-emerald-200' : 'border-sky-200')}>
            <CardHeader className="px-6">
                <CardTitle className="flex items-center gap-2 text-lg">
                    <Building2 size={19} className="text-sky-700" />
                    FlowAccount — ประวัติราคาลูกค้า 6 เดือน
                </CardTitle>
                <p className="text-xs text-neutral-600 mt-1 leading-relaxed">
                    อ่านเฉพาะประวัติราคาที่ตรงกับลูกค้า รหัสสินค้า หน่วย และจำนวน แล้วเก็บเป็น cache สำหรับตอบแชท
                    ระบบนี้ไม่สร้าง แก้ไข หรือลบเอกสารใน FlowAccount
                </p>
            </CardHeader>
            <CardContent className="px-6 space-y-4">
                {loading ? (
                    <div className="flex items-center gap-2 py-3 text-sm text-neutral-500">
                        <Loader2 size={16} className="animate-spin" /> กำลังตรวจสถานะ...
                    </div>
                ) : (
                    <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3">
                            <div className="text-[11px] text-neutral-500">สถานะ</div>
                            <div className={cn('mt-1 text-sm font-semibold', connected ? 'text-emerald-700' : 'text-neutral-700')}>
                                {connected ? 'เชื่อมต่อแล้ว' : 'ยังไม่ได้เชื่อมต่อ'}
                            </div>
                        </div>
                        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-3 sm:col-span-2">
                            <div className="text-[11px] text-neutral-500">บริษัท / Sync ล่าสุด</div>
                            <div className="mt-1 text-sm font-medium text-neutral-900">
                                {status?.provider_company_name ?? '—'}
                            </div>
                            <div className="mt-0.5 text-xs text-neutral-500">{lastSync}</div>
                        </div>
                    </div>
                )}

                {status?.last_success_at && (
                    <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-md bg-sky-50 px-2 py-2">
                            <div className="text-lg font-bold tabular-nums text-sky-800">{status.last_sync_imported_rows.toLocaleString()}</div>
                            <div className="text-[10px] text-sky-700">อ่านทั้งหมด</div>
                        </div>
                        <div className="rounded-md bg-emerald-50 px-2 py-2">
                            <div className="text-lg font-bold tabular-nums text-emerald-800">{status.last_sync_eligible_rows.toLocaleString()}</div>
                            <div className="text-[10px] text-emerald-700">ใช้คำนวณได้</div>
                        </div>
                        <div className="rounded-md bg-neutral-100 px-2 py-2">
                            <div className="text-lg font-bold tabular-nums text-neutral-800">{status.last_sync_excluded_rows.toLocaleString()}</div>
                            <div className="text-[10px] text-neutral-600">ตัดออก</div>
                        </div>
                    </div>
                )}

                {notice && (
                    <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                        <CheckCircle size={14} className="mt-0.5 flex-shrink-0" /> <span>{notice}</span>
                    </div>
                )}
                {err && (
                    <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                        <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" /> <span>{err}</span>
                    </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 pt-4">
                    {connected && (
                        <Button type="button" variant="outline" onClick={() => void disconnect()} disabled={action !== null}>
                            {action === 'disconnect' ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : null}
                            ยกเลิกการเชื่อมต่อ
                        </Button>
                    )}
                    {connected ? (
                        <Button type="button" onClick={() => void sync()} disabled={action !== null} className="bg-sky-700 hover:bg-sky-800">
                            {action === 'sync' ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <RotateCcw size={14} className="mr-1.5" />}
                            Sync ตอนนี้
                        </Button>
                    ) : (
                        <Button type="button" onClick={() => void connect()} disabled={action !== null || loading} className="bg-sky-700 hover:bg-sky-800">
                            {action === 'connect' ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <ExternalLink size={14} className="mr-1.5" />}
                            เชื่อมต่อ FlowAccount
                        </Button>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}

// ─── Bot Master Kill-Switch ──────────────────────────────────────────────────
// Single toggle that disables the AI auto-reply across every channel. Used
// when the team wants to take over all conversations manually — e.g. during
// a campaign, an outage, or a brand-safety incident. Overrides per-channel
// and per-conversation toggles.

function BotMasterKillSwitchCard() {
    const [enabled, setEnabled] = useState<boolean | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    async function load() {
        setLoading(true);
        setErr(null);
        try {
            setEnabled(await orgSettingsApi.getBotEnabled());
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { void load(); }, []);

    async function handleToggle() {
        if (enabled === null) return;
        const next = !enabled;
        if (!next && !confirm(
            'ยืนยันปิดบอททุกช่องทาง?\n\nลูกค้าจะไม่ได้รับการตอบกลับจาก AI เลย จนกว่าจะกดเปิดอีกครั้ง',
        )) return;
        setSaving(true);
        setErr(null);
        try {
            await orgSettingsApi.setBotEnabled(next);
            setEnabled(next);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    return (
        <Card className={cn(
            'border-2',
            enabled === false ? 'border-red-300 bg-red-50/30' : 'border-neutral-200',
        )}>
            <CardHeader className="px-6">
                <CardTitle className="flex items-center gap-2 text-lg">
                    <span className="text-2xl">{enabled === false ? '🛑' : '🤖'}</span>
                    Master Kill-Switch — เปิด/ปิดบอททุกช่องทาง
                </CardTitle>
                <p className="text-xs text-neutral-500 mt-1">
                    Override ทุก toggle ด้านล่าง — ปิดเมื่อทีมต้องการรับมือลูกค้าเองทุก channel
                    (LINE OA, web widget, ฯลฯ)
                </p>
            </CardHeader>
            <CardContent className="px-6">
                {loading ? (
                    <div className="flex items-center gap-2 text-sm text-neutral-500 py-4">
                        <Loader2 size={16} className="animate-spin" /> กำลังโหลด...
                    </div>
                ) : (
                    <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <div className={cn(
                                'text-sm font-bold',
                                enabled ? 'text-emerald-800' : 'text-red-800',
                            )}>
                                {enabled
                                    ? 'บอทเปิดอยู่ — ตอบลูกค้าอัตโนมัติทุกช่องทาง'
                                    : 'บอทถูกปิดทั้งหมด — ลูกค้าจะไม่ได้รับการตอบจาก AI'}
                            </div>
                            <div className="text-xs text-neutral-600 mt-0.5">
                                {enabled
                                    ? 'กด toggle เพื่อปิด bot ทุกช่องทาง'
                                    : 'แอดมินตอบเองทุก chat — กด toggle เพื่อเปิดบอทกลับ'}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => void handleToggle()}
                            disabled={saving || enabled === null}
                            className={cn(
                                'relative w-14 h-7 rounded-full transition flex-shrink-0 disabled:opacity-50',
                                enabled ? 'bg-emerald-500' : 'bg-red-500',
                            )}
                            aria-label="Toggle global bot"
                        >
                            <div
                                className={cn(
                                    'absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all',
                                    enabled ? 'left-[30px]' : 'left-0.5',
                                )}
                            />
                        </button>
                    </div>
                )}
                {err && (
                    <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2 mt-3">
                        <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                        <span>{err}</span>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}

// ─── AI Persona card ─────────────────────────────────────────────────────────
// Per-channel editable system prompts. Safety rules (no cost, no fabrication,
// language matching) are hardcoded in rag-chat Edge Function and CANNOT be
// overridden from here — only the persona/flow/tone is editable.

const PERSONA_CHANNELS: Array<{ key: PersonaChannel; label: string; icon: string }> = [
    { key: 'default', label: 'ค่าเริ่มต้น (Default)', icon: '⭐' },
    { key: 'line', label: 'LINE OA', icon: '💬' },
    { key: 'web', label: 'เว็บไซต์ (jnac.co.th)', icon: '🌐' },
];

function AiPersonaCard() {
    const [activeChannel, setActiveChannel] = useState<PersonaChannel>('default');
    const [personas, setPersonas] = useState<Record<PersonaChannel, AiPersona | null>>({
        default: null, line: null, web: null,
    });
    const [displayName, setDisplayName] = useState('');
    const [prompt, setPrompt] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const [savedAt, setSavedAt] = useState<number | null>(null);

    async function load() {
        setLoading(true);
        setErr(null);
        try {
            const all = await aiPersonaApi.list();
            const map: Record<PersonaChannel, AiPersona | null> = { default: null, line: null, web: null };
            for (const p of all) {
                if (p.channel === 'default' || p.channel === 'line' || p.channel === 'web') {
                    map[p.channel] = p;
                }
            }
            setPersonas(map);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { void load(); }, []);

    // Sync form fields when channel changes or personas reload
    useEffect(() => {
        const p = personas[activeChannel];
        if (p) {
            setDisplayName(p.display_name);
            setPrompt(p.prompt);
        } else {
            // No row yet for this channel — pre-fill with default template
            const def = PERSONA_DEFAULTS[activeChannel];
            setDisplayName(def.display_name);
            setPrompt(def.prompt);
        }
    }, [activeChannel, personas]);

    async function handleSave() {
        if (!displayName.trim() || !prompt.trim()) {
            setErr('กรุณากรอกชื่อและ Prompt ให้ครบ');
            return;
        }
        setSaving(true);
        setErr(null);
        try {
            await aiPersonaApi.upsert({
                channel: activeChannel,
                display_name: displayName.trim(),
                prompt: prompt.trim(),
            });
            setSavedAt(Date.now());
            await load();
            // Auto-hide "saved" badge after 3s
            setTimeout(() => setSavedAt(null), 3000);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    async function handleReset() {
        if (!confirm(`ยืนยันการรีเซ็ต persona "${activeChannel}" กลับเป็นค่าเริ่มต้น?`)) return;
        setSaving(true);
        setErr(null);
        try {
            await aiPersonaApi.resetToDefault(activeChannel);
            await load();
            setSavedAt(Date.now());
            setTimeout(() => setSavedAt(null), 3000);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    const charCount = prompt.length;
    const lastUpdated = personas[activeChannel]?.updated_at;
    const isDirty = personas[activeChannel]
        ? (displayName !== personas[activeChannel]!.display_name || prompt !== personas[activeChannel]!.prompt)
        : true;

    return (
        <Card>
            <CardHeader className="px-6">
                <CardTitle className="flex items-center gap-2 text-lg">
                    <Bot size={18} className="text-violet-600" />
                    AI Persona — ตั้งค่าบุคลิก Bot แยกตามช่องทาง
                </CardTitle>
                <p className="text-xs text-neutral-500 mt-1">
                    แก้ persona prompt ของ Bot เอย (Aoei) ได้แบบ live — บันทึกแล้วมีผลภายใน 60 วินาที (cache)
                    <br />
                    🔒 <strong>กฎความปลอดภัย</strong> (cost / fabrication / language) ถูก hardcoded ไว้ — ไม่สามารถแก้จากที่นี่ได้
                </p>
            </CardHeader>
            <CardContent className="px-6 space-y-4">
                {/* Channel tabs */}
                <div className="flex gap-2 flex-wrap">
                    {PERSONA_CHANNELS.map((ch) => (
                        <button
                            key={ch.key}
                            type="button"
                            onClick={() => setActiveChannel(ch.key)}
                            className={cn(
                                'px-3 py-1.5 rounded-md text-sm border transition-colors',
                                activeChannel === ch.key
                                    ? 'bg-violet-600 text-white border-violet-600'
                                    : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50',
                            )}
                        >
                            <span className="mr-1">{ch.icon}</span>
                            {ch.label}
                        </button>
                    ))}
                </div>

                {loading ? (
                    <div className="flex items-center gap-2 text-sm text-neutral-500 py-8 justify-center">
                        <Loader2 size={16} className="animate-spin" />
                        กำลังโหลด...
                    </div>
                ) : (
                    <>
                        {/* Per-channel bot enable toggle */}
                        <PerChannelBotToggle
                            channel={activeChannel}
                            initialEnabled={personas[activeChannel]?.bot_enabled !== false}
                            onChanged={() => void load()}
                        />

                        {/* Display Name */}
                        <div>
                            <Label htmlFor="persona-name" className="text-sm font-medium">
                                ชื่อ Persona
                            </Label>
                            <Input
                                id="persona-name"
                                value={displayName}
                                onChange={(e) => setDisplayName(e.target.value)}
                                placeholder="เช่น เอย (Aoei)"
                                className="mt-1"
                                maxLength={80}
                            />
                        </div>

                        {/* Prompt textarea */}
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <Label htmlFor="persona-prompt" className="text-sm font-medium">
                                    System Prompt (Persona)
                                </Label>
                                <span className={cn('text-[11px] font-mono', charCount > 4500 ? 'text-orange-600' : 'text-neutral-400')}>
                                    {charCount.toLocaleString()} chars
                                </span>
                            </div>
                            <textarea
                                id="persona-prompt"
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                rows={20}
                                className="w-full px-3 py-2 border border-neutral-300 rounded-md font-mono text-[13px] leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                                placeholder={PERSONA_DEFAULTS[activeChannel].prompt}
                                spellCheck={false}
                            />
                        </div>

                        {/* Locked safety rules display */}
                        <div className="border border-amber-200 bg-amber-50 rounded-md px-4 py-3">
                            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 mb-2">
                                <Lock size={14} />
                                Safety Rules (Hardcoded — ไม่สามารถแก้ได้)
                            </div>
                            <ul className="text-xs text-amber-800 space-y-1 ml-5 list-disc">
                                <li>ห้ามเปิดเผยข้อมูล cost / ราคาทุน / margin โดยเด็ดขาด</li>
                                <li>ห้าม fabricate ข้อมูล (ที่อยู่ / เบอร์โทร / email / เลขบัญชี / แผนที่ / ราคา)</li>
                                <li>ต้องตอบในภาษาเดียวกับที่ลูกค้าพิมพ์ (ไทย ↔ ไทย, English ↔ English)</li>
                                <li>ถ้าไม่พบข้อมูล → ส่งให้คุณเชอร์รี่ตรวจสอบ ห้ามตอบ "ไม่มีข้อมูล" ลอยๆ</li>
                            </ul>
                        </div>

                        {err && (
                            <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                                <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                                <span>{err}</span>
                            </div>
                        )}

                        {/* Actions */}
                        <div className="flex items-center justify-between pt-2 border-t border-neutral-200">
                            <div className="text-xs text-neutral-500">
                                {lastUpdated ? (
                                    <>อัปเดตล่าสุด: {new Date(lastUpdated).toLocaleString('th-TH')}</>
                                ) : (
                                    <>ยังไม่เคยบันทึก channel นี้ — จะใช้ค่าเริ่มต้น</>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                                {savedAt && (
                                    <span className="flex items-center gap-1 text-xs text-green-700">
                                        <CheckCircle size={14} /> บันทึกแล้ว
                                    </span>
                                )}
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={handleReset}
                                    disabled={saving}
                                    className="gap-1.5"
                                >
                                    <RotateCcw size={14} />
                                    Reset to Default
                                </Button>
                                <Button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={saving || !isDirty}
                                    className="gap-1.5 bg-violet-600 hover:bg-violet-700"
                                >
                                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                    {saving ? 'กำลังบันทึก...' : 'บันทึก Persona'}
                                </Button>
                            </div>
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    );
}

// ─── LINE Channels card ──────────────────────────────────────────────────────
// Lets the admin add multiple LINE OA credentials (test + production) and
// toggle which one is active. The line-webhook Edge Function reads the
// active channel; admins can swap accounts without redeploying code.

type LearningCandidateDraft = {
    terms: string;
    guidance: string;
    note: string;
};

type PromoteDraft =
    | { mode: 'synonym'; id: string; canonical: string; aliases: string }
    | { mode: 'faq'; id: string; title: string; content: string; tags: string };

const LEARNING_STATUS_TABS: Array<{ value: 'pending' | 'approved' | 'dismissed'; label: string }> = [
    { value: 'pending', label: 'Pending' },
    { value: 'approved', label: 'Approved' },
    { value: 'dismissed', label: 'Dismissed' },
];

function BotLearningCard() {
    const [settings, setSettings] = useState<BotLearningSettings | null>(null);
    const [statusTab, setStatusTab] = useState<'pending' | 'approved' | 'dismissed'>('pending');
    const [candidates, setCandidates] = useState<BotLearningCandidate[]>([]);
    const [obsMetrics, setObsMetrics] = useState<AIMetrics | null>(null);
    const [drafts, setDrafts] = useState<Record<string, LearningCandidateDraft>>({});
    const [promoteDraft, setPromoteDraft] = useState<PromoteDraft | null>(null);
    const [loading, setLoading] = useState(true);
    const [savingSettings, setSavingSettings] = useState(false);
    const [reembedding, setReembedding] = useState(false);
    const [actingId, setActingId] = useState<string | null>(null);
    const [err, setErr] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [savedAt, setSavedAt] = useState<number | null>(null);

    async function load(targetStatus: 'pending' | 'approved' | 'dismissed' = statusTab) {
        setLoading(true);
        setErr(null);
        try {
            const [nextSettings, rows, metrics] = await Promise.all([
                botLearningApi.getSettings(),
                botLearningApi.listCandidates(targetStatus),
                kpiApi.getAIMetrics().catch(() => null),
            ]);
            setSettings(nextSettings);
            setCandidates(rows);
            if (metrics) setObsMetrics(metrics);
            setDrafts((current) => {
                const next = { ...current };
                for (const candidate of rows) {
                    next[candidate.id] = next[candidate.id] ?? {
                        terms: candidate.trigger_terms.join(', '),
                        guidance: candidate.approved_guidance ?? '',
                        note: candidate.review_note ?? '',
                    };
                }
                return next;
            });
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { void load(statusTab); }, [statusTab]);

    function changeSetting<K extends keyof BotLearningSettings>(key: K, value: BotLearningSettings[K]) {
        setSettings((current) => current ? { ...current, [key]: value } : current);
    }

    function changeDraft(id: string, key: keyof LearningCandidateDraft, value: string) {
        setDrafts((current) => {
            const existing: LearningCandidateDraft = current[id] ?? { terms: '', guidance: '', note: '' };
            return { ...current, [id]: { ...existing, [key]: value } };
        });
    }

    async function saveSettings() {
        if (!settings) return;
        setSavingSettings(true);
        setErr(null);
        try {
            const saved = await botLearningApi.updateSettings({
                enabled: settings.enabled,
                context_memory_enabled: settings.context_memory_enabled,
                structured_memory_enabled: settings.structured_memory_enabled,
                candidate_capture_enabled: settings.candidate_capture_enabled,
                memory_ttl_days: Math.min(365, Math.max(7, settings.memory_ttl_days)),
                max_context_chars: Math.min(1200, Math.max(160, settings.max_context_chars)),
            });
            setSettings(saved);
            setSavedAt(Date.now());
            setTimeout(() => setSavedAt(null), 3000);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSavingSettings(false);
        }
    }

    async function approve(candidate: BotLearningCandidate) {
        const draft = drafts[candidate.id] ?? { terms: '', guidance: '', note: '' };
        setActingId(candidate.id);
        setErr(null);
        setNotice(null);
        try {
            if (statusTab === 'approved') {
                await botLearningApi.updateApprovedCandidate(candidate.id, {
                    trigger_terms: draft.terms.split(','),
                    approved_guidance: draft.guidance,
                    review_note: draft.note,
                });
                setNotice('บันทึกการแก้ไขกฎที่อนุมัติแล้ว');
            } else {
                await botLearningApi.approveCandidate(candidate.id, {
                    trigger_terms: draft.terms.split(','),
                    approved_guidance: draft.guidance,
                    review_note: draft.note,
                });
                setNotice('อนุมัติแนวทางแล้ว');
            }
            await load(statusTab);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setActingId(null);
        }
    }

    async function revokeOrDismiss(candidate: BotLearningCandidate) {
        const isApproved = statusTab === 'approved';
        const promptText = isApproved
            ? 'เพิกถอนกฎที่อนุมัติแล้วใช่ไหม? บอทจะหยุดใช้แนวทางนี้ทันที'
            : 'ไม่ใช้ข้อเสนอนี้ใช่ไหม? ระบบจะไม่ใช้เป็นแนวทางตอบลูกค้า';
        if (!confirm(promptText)) return;
        const draft = drafts[candidate.id];
        setActingId(candidate.id);
        setErr(null);
        setNotice(null);
        try {
            if (isApproved) {
                await botLearningApi.revokeCandidate(candidate.id, draft?.note);
                setNotice('เพิกถอนแนวทางแล้ว');
            } else {
                await botLearningApi.dismissCandidate(candidate.id, draft?.note);
                setNotice('ย้ายข้อเสนอไป Dismissed แล้ว');
            }
            await load(statusTab);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setActingId(null);
        }
    }

    function openPromoteSynonym(candidate: BotLearningCandidate) {
        const draft = drafts[candidate.id];
        const terms = (draft?.terms || candidate.trigger_terms.join(', '))
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
        setPromoteDraft({
            mode: 'synonym',
            id: candidate.id,
            canonical: terms[0] ?? '',
            aliases: (terms.length > 1 ? terms.slice(1) : terms).join(', ') || candidate.sample_text.slice(0, 60),
        });
        setErr(null);
    }

    function openPromoteFaq(candidate: BotLearningCandidate) {
        const draft = drafts[candidate.id];
        const terms = (draft?.terms || candidate.trigger_terms.join(', '))
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
        setPromoteDraft({
            mode: 'faq',
            id: candidate.id,
            title: terms[0] ?? candidate.sample_text.slice(0, 60),
            content: draft?.guidance || candidate.approved_guidance || candidate.sample_text,
            tags: terms.join(', '),
        });
        setErr(null);
    }

    async function submitPromote() {
        if (!promoteDraft) return;
        setActingId(promoteDraft.id);
        setErr(null);
        setNotice(null);
        try {
            if (promoteDraft.mode === 'synonym') {
                await botLearningApi.promoteToSynonym(promoteDraft.id, {
                    canonical: promoteDraft.canonical,
                    aliases: promoteDraft.aliases.split(','),
                });
                setNotice(`เพิ่ม Synonym "${promoteDraft.canonical}" เรียบร้อย`);
            } else {
                const res = await botLearningApi.promoteToKb(promoteDraft.id, {
                    title: promoteDraft.title,
                    content: promoteDraft.content,
                    category: 'faq',
                    tags: promoteDraft.tags.split(','),
                    language: 'th',
                    visibility: 'public',
                });
                setNotice(`บันทึกเข้า Knowledge Base เรียบร้อย${res.chunks_count ? ` (${res.chunks_count} chunks)` : ''}`);
            }
            setPromoteDraft(null);
            await load(statusTab);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setActingId(null);
        }
    }

    async function handleReembedKnowledge() {
        if (reembedding) return;
        setReembedding(true);
        setErr(null);
        setNotice(null);
        try {
            const res = await botLearningApi.reembedAllKnowledge(20);
            setNotice(`Re-embed เอกสารด้วย ${res.model ?? 'gemini-embedding-001'} สำเร็จ ${res.updated}/${res.total} chunks`);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setReembedding(false);
        }
    }

    return (
        <Card className="border-violet-200">
            <CardHeader className="px-6">
                <CardTitle className="flex items-center gap-2 text-lg">
                    <Bot size={18} className="text-violet-600" />
                    Safe Learning — ความจำและข้อเสนอพัฒนาบอท
                </CardTitle>
                <p className="text-xs text-neutral-600 mt-1 leading-relaxed">
                    บอทจดจำเฉพาะสรุปบริบทของแชทเดียวกันแบบมีอายุ และสร้าง “ข้อเสนอพัฒนา” ที่ทีมต้องอนุมัติก่อนใช้จริง
                    ไม่สร้าง Knowledge Base, ไม่แก้ Persona และไม่เรียนรู้ราคา สต็อก PO การชำระเงิน หรือข้อมูลส่วนบุคคลเอง
                </p>
            </CardHeader>
            <CardContent className="px-6 space-y-5">
                {loading || !settings ? (
                    <div className="flex items-center gap-2 text-sm text-neutral-500 py-4">
                        <Loader2 size={16} className="animate-spin" /> กำลังโหลดการตั้งค่า...
                    </div>
                ) : (
                    <>
                        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                            <label className="rounded-md border border-neutral-200 p-3 cursor-pointer">
                                <div className="flex items-start gap-2">
                                    <input
                                        type="checkbox"
                                        checked={settings.enabled}
                                        onChange={(e) => changeSetting('enabled', e.target.checked)}
                                        className="mt-0.5"
                                    />
                                    <span>
                                        <span className="block text-sm font-medium">เปิด Safe Learning</span>
                                        <span className="block text-xs text-neutral-500 mt-1">ปิดแล้วจะไม่เขียนความจำและไม่เก็บข้อเสนอใหม่</span>
                                    </span>
                                </div>
                            </label>
                            <label className="rounded-md border border-neutral-200 p-3 cursor-pointer">
                                <div className="flex items-start gap-2">
                                    <input
                                        type="checkbox"
                                        checked={settings.structured_memory_enabled}
                                        disabled={!settings.enabled || !settings.context_memory_enabled}
                                        onChange={(e) => changeSetting('structured_memory_enabled', e.target.checked)}
                                        className="mt-0.5"
                                    />
                                    <span>
                                        <span className="block text-sm font-medium">จำความต้องการแบบมีโครงสร้าง</span>
                                        <span className="block text-xs text-neutral-500 mt-1">จำสินค้า ขนาด เบอร์ และงานที่ใช้ แยกแต่ละห้อง</span>
                                    </span>
                                </div>
                            </label>
                            <label className="rounded-md border border-neutral-200 p-3 cursor-pointer">
                                <div className="flex items-start gap-2">
                                    <input
                                        type="checkbox"
                                        checked={settings.context_memory_enabled}
                                        disabled={!settings.enabled}
                                        onChange={(e) => changeSetting('context_memory_enabled', e.target.checked)}
                                        className="mt-0.5"
                                    />
                                    <span>
                                        <span className="block text-sm font-medium">จำบริบทในแชทเดียวกัน</span>
                                        <span className="block text-xs text-neutral-500 mt-1">เป็นข้อความสรุปที่ปกปิดข้อมูล ไม่ใช่ transcript</span>
                                    </span>
                                </div>
                            </label>
                            <label className="rounded-md border border-neutral-200 p-3 cursor-pointer">
                                <div className="flex items-start gap-2">
                                    <input
                                        type="checkbox"
                                        checked={settings.candidate_capture_enabled}
                                        disabled={!settings.enabled}
                                        onChange={(e) => changeSetting('candidate_capture_enabled', e.target.checked)}
                                        className="mt-0.5"
                                    />
                                    <span>
                                        <span className="block text-sm font-medium">เก็บข้อเสนอพัฒนา</span>
                                        <span className="block text-xs text-neutral-500 mt-1">ให้ทีมตรวจช่องว่างความรู้ก่อนอนุมัติ</span>
                                    </span>
                                </div>
                            </label>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <Label htmlFor="learning-memory-days" className="text-sm font-medium">อายุความจำ (7–365 วัน)</Label>
                                <Input
                                    id="learning-memory-days"
                                    type="number"
                                    min={7}
                                    max={365}
                                    value={settings.memory_ttl_days}
                                    onChange={(e) => changeSetting('memory_ttl_days', Number(e.target.value) || 7)}
                                    className="mt-1"
                                />
                            </div>
                            <div>
                                <Label htmlFor="learning-memory-chars" className="text-sm font-medium">ขนาดสรุปสูงสุด (160–1,200 ตัวอักษร)</Label>
                                <Input
                                    id="learning-memory-chars"
                                    type="number"
                                    min={160}
                                    max={1200}
                                    value={settings.max_context_chars}
                                    onChange={(e) => changeSetting('max_context_chars', Number(e.target.value) || 160)}
                                    className="mt-1"
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 border-t border-neutral-200 pt-4">
                            <div className="text-xs text-neutral-500">
                                {savedAt ? <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle size={14} /> บันทึกแล้ว</span> : 'การตั้งค่านี้มีผลกับข้อความใหม่เท่านั้น'}
                            </div>
                            <Button type="button" onClick={() => void saveSettings()} disabled={savingSettings} className="gap-1.5 bg-violet-600 hover:bg-violet-700">
                                {savingSettings ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                บันทึก Safe Learning
                            </Button>
                        </div>
                    </>
                )}

                <div className="border-t border-neutral-200 pt-5">
                    {obsMetrics && (
                        <div className="mb-4 grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3 text-xs">
                            <div>
                                <div className="text-[11px] text-neutral-500">AI Success Rate (30d)</div>
                                <div className="font-bold text-neutral-900 tabular-nums">{(obsMetrics.success_rate_pct ?? 0).toFixed(1)}% ({obsMetrics.ok_count ?? 0}/{obsMetrics.runs_total ?? 0})</div>
                            </div>
                            <div>
                                <div className="text-[11px] text-neutral-500">Latency p50 / p95</div>
                                <div className="font-bold text-neutral-900 tabular-nums">
                                    {obsMetrics.p50_ms != null ? `${Math.round(obsMetrics.p50_ms)}ms` : '—'} / {obsMetrics.p95_ms != null ? `${Math.round(obsMetrics.p95_ms)}ms` : '—'}
                                </div>
                            </div>
                            <div>
                                <div className="text-[11px] text-neutral-500">Feedback (👍 / 👎)</div>
                                <div className="font-bold text-neutral-900 tabular-nums">{obsMetrics.feedback_up ?? 0} / {obsMetrics.feedback_down ?? 0}</div>
                            </div>
                            <div>
                                <div className="text-[11px] text-neutral-500">คิวรอตรวจ / อนุมัติแล้ว</div>
                                <div className="font-bold text-violet-700 tabular-nums">{obsMetrics.learning_pending ?? 0} / {obsMetrics.learning_approved ?? 0}</div>
                            </div>
                        </div>
                    )}

                    <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                        <div>
                            <h3 className="text-sm font-semibold text-neutral-900">คิวข้อเสนอพัฒนา ({candidates.length})</h3>
                            <p className="text-xs text-neutral-500 mt-1">อนุมัติ แก้ไข หรือ Promote เป็น Synonym / FAQ ได้ทันที (ห้ามใส่ตัวเลขราคา สต็อก หรือข้อมูลส่วนบุคคล)</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex rounded-md border border-neutral-200 bg-neutral-50 p-0.5">
                                {LEARNING_STATUS_TABS.map((t) => (
                                    <button
                                        key={t.value}
                                        type="button"
                                        onClick={() => { setPromoteDraft(null); setStatusTab(t.value); }}
                                        className={cn(
                                            'px-2.5 py-1 rounded text-xs font-medium transition',
                                            statusTab === t.value
                                                ? 'bg-violet-600 text-white shadow-sm'
                                                : 'text-neutral-600 hover:text-neutral-900',
                                        )}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                            </div>
                            <Button type="button" variant="outline" size="sm" onClick={() => void handleReembedKnowledge()} disabled={reembedding || actingId !== null}>
                                {reembedding ? <Loader2 size={13} className="animate-spin mr-1" /> : <RotateCcw size={13} className="mr-1" />}
                                Re-embed KB (Gemini)
                            </Button>
                            <Button type="button" variant="outline" size="sm" onClick={() => void load(statusTab)} disabled={loading || actingId !== null}>
                                รีเฟรช
                            </Button>
                        </div>
                    </div>

                    {notice && (
                        <div className="mb-3 flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-3 py-2">
                            <CheckCircle size={14} className="flex-shrink-0" />
                            <span>{notice}</span>
                        </div>
                    )}

                    {candidates.length === 0 ? (
                        <div className="rounded-md border border-dashed border-neutral-300 px-4 py-5 text-sm text-neutral-500">
                            {statusTab === 'pending'
                                ? 'ยังไม่มีข้อเสนอที่รอตรวจสอบ'
                                : statusTab === 'approved'
                                    ? 'ยังไม่มีแนวทางที่อนุมัติแล้ว'
                                    : 'ยังไม่มีข้อเสนอที่ถูกปฏิเสธ'}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {candidates.map((candidate) => {
                                const draft = drafts[candidate.id] ?? { terms: '', guidance: '', note: '' };
                                const busy = actingId === candidate.id;
                                const isPromotingThis = promoteDraft?.id === candidate.id;
                                return (
                                    <div key={candidate.id} className="rounded-md border border-neutral-200 p-4 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs font-medium rounded bg-violet-50 text-violet-700 px-2 py-1">{candidate.candidate_kind}</span>
                                                {candidate.conversation_id && (
                                                    <Link
                                                        to={`/chat?id=${candidate.conversation_id}`}
                                                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 hover:underline"
                                                    >
                                                        <MessageSquare size={12} />
                                                        ดูแชทต้นทาง
                                                    </Link>
                                                )}
                                            </div>
                                            <span className="text-xs text-neutral-500">พบ {candidate.occurrence_count} ครั้ง · ล่าสุด {new Date(candidate.last_seen_at).toLocaleString('th-TH')}</span>
                                        </div>
                                        <p className="text-sm text-neutral-800 break-words">{candidate.sample_text}</p>
                                        <div>
                                            <Label className="text-xs">คำกระตุ้น (คั่นด้วย comma, ไม่เกิน 8 คำ)</Label>
                                            <Input value={draft.terms} onChange={(e) => changeDraft(candidate.id, 'terms', e.target.value)} className="mt-1" maxLength={400} />
                                        </div>
                                        <div>
                                            <Label className="text-xs">คำแนะนำที่อนุมัติแล้ว</Label>
                                            <textarea
                                                value={draft.guidance}
                                                onChange={(e) => changeDraft(candidate.id, 'guidance', e.target.value)}
                                                rows={3}
                                                maxLength={1200}
                                                placeholder="ระบุวิธีตอบหรือคำถามที่ควรถามต่อ โดยห้ามสร้างข้อเท็จจริงใหม่ (เช่น ถ้าลูกค้าถามสต็อก ให้ถามขนาดและเบอร์ก่อน)"
                                                className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-violet-500"
                                            />
                                        </div>
                                        <div>
                                            <Label className="text-xs">บันทึกทีม (ไม่บังคับ)</Label>
                                            <Input value={draft.note} onChange={(e) => changeDraft(candidate.id, 'note', e.target.value)} className="mt-1" maxLength={1000} />
                                        </div>

                                        {isPromotingThis && promoteDraft && (
                                            <div className="rounded-md border border-indigo-200 bg-indigo-50/50 p-3 space-y-2.5">
                                                <div className="flex items-center justify-between text-xs font-semibold text-indigo-900">
                                                    <span>
                                                        {promoteDraft.mode === 'synonym'
                                                            ? 'Promote เป็น Synonym (คำพ้องค้นสินค้า)'
                                                            : 'Promote เป็น FAQ (Knowledge Base)'}
                                                    </span>
                                                    <button type="button" onClick={() => setPromoteDraft(null)} className="text-neutral-400 hover:text-neutral-700 text-xs">
                                                        ปิด
                                                    </button>
                                                </div>
                                                {promoteDraft.mode === 'synonym' ? (
                                                    <div className="grid gap-2 sm:grid-cols-2">
                                                        <div>
                                                            <Label className="text-[11px]">คำหลัก (Canonical)</Label>
                                                            <Input
                                                                value={promoteDraft.canonical}
                                                                onChange={(e) => setPromoteDraft({ ...promoteDraft, canonical: e.target.value })}
                                                                placeholder="เช่น ผ้าทรายสายพาน"
                                                                className="mt-1 h-8 text-xs bg-white"
                                                            />
                                                        </div>
                                                        <div>
                                                            <Label className="text-[11px]">คำพ้อง / คำเรียกอื่น (คั่นด้วย comma)</Label>
                                                            <Input
                                                                value={promoteDraft.aliases}
                                                                onChange={(e) => setPromoteDraft({ ...promoteDraft, aliases: e.target.value })}
                                                                placeholder="เช่น สายพานขัด, sanding belt"
                                                                className="mt-1 h-8 text-xs bg-white"
                                                            />
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="space-y-2">
                                                        <div className="grid gap-2 sm:grid-cols-2">
                                                            <div>
                                                                <Label className="text-[11px]">หัวข้อ FAQ</Label>
                                                                <Input
                                                                    value={promoteDraft.title}
                                                                    onChange={(e) => setPromoteDraft({ ...promoteDraft, title: e.target.value })}
                                                                    className="mt-1 h-8 text-xs bg-white"
                                                                />
                                                            </div>
                                                            <div>
                                                                <Label className="text-[11px]">แท็ก (คั่นด้วย comma)</Label>
                                                                <Input
                                                                    value={promoteDraft.tags}
                                                                    onChange={(e) => setPromoteDraft({ ...promoteDraft, tags: e.target.value })}
                                                                    className="mt-1 h-8 text-xs bg-white"
                                                                />
                                                            </div>
                                                        </div>
                                                        <div>
                                                            <Label className="text-[11px]">เนื้อหา FAQ (ระบบจะฝัง Vector + FTS ให้อัตโนมัติ)</Label>
                                                            <textarea
                                                                value={promoteDraft.content}
                                                                onChange={(e) => setPromoteDraft({ ...promoteDraft, content: e.target.value })}
                                                                rows={3}
                                                                className="mt-1 w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs resize-y"
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="flex justify-end gap-2">
                                                    <Button type="button" variant="outline" size="sm" onClick={() => setPromoteDraft(null)} disabled={busy}>
                                                        ยกเลิก
                                                    </Button>
                                                    <Button type="button" size="sm" onClick={() => void submitPromote()} disabled={busy} className="bg-indigo-600 hover:bg-indigo-700 gap-1">
                                                        {busy && <Loader2 size={13} className="animate-spin" />}
                                                        ยืนยัน Promote
                                                    </Button>
                                                </div>
                                            </div>
                                        )}

                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap gap-2">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => openPromoteSynonym(candidate)}
                                                    disabled={busy || actingId !== null}
                                                    className="gap-1 text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                                                >
                                                    <Repeat size={13} />
                                                    Promote เป็น Synonym
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => openPromoteFaq(candidate)}
                                                    disabled={busy || actingId !== null}
                                                    className="gap-1 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                                                >
                                                    <BookOpen size={13} />
                                                    Promote เป็น FAQ
                                                </Button>
                                            </div>
                                            <div className="flex flex-wrap gap-2">
                                                {statusTab !== 'dismissed' && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => void revokeOrDismiss(candidate)}
                                                        disabled={busy || actingId !== null}
                                                        className={statusTab === 'approved' ? 'text-rose-700 border-rose-200 hover:bg-rose-50' : ''}
                                                    >
                                                        {statusTab === 'approved' ? 'เพิกถอน' : 'ไม่ใช้'}
                                                    </Button>
                                                )}
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    onClick={() => void approve(candidate)}
                                                    disabled={busy || actingId !== null}
                                                    className="gap-1 bg-violet-600 hover:bg-violet-700"
                                                >
                                                    {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                                                    {statusTab === 'approved' ? 'บันทึกการแก้ไข' : 'อนุมัติเป็นแนวทาง'}
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {err && (
                    <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                        <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
                        <span>{err}</span>
                    </div>
                )}
                <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <Lock size={14} className="flex-shrink-0 mt-0.5" />
                    <span>แม้อนุมัติแล้ว แนวทางนี้ยังถูกจำกัดด้วย RAG, กฎสินค้าชนิดเดียวกัน, ความปลอดภัย และกฎห้ามสร้างข้อมูลของระบบเสมอ</span>
                </div>
            </CardContent>
        </Card>
    );
}

function LineChannelsCard() {
    const [channels, setChannels] = useState<LineChannel[]>([]);
    const [loading, setLoading] = useState(true);
    const [err, setErr] = useState<string | null>(null);
    const [showForm, setShowForm] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);

    const webhookUrl = `${(import.meta.env.VITE_SUPABASE_URL as string) ?? ''}/functions/v1/line-webhook`;

    async function load() {
        setLoading(true);
        setErr(null);
        try {
            setChannels(await lineChannelsApi.list());
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { void load(); }, []);

    async function handleActivate(id: string) {
        try { await lineChannelsApi.activate(id); await load(); }
        catch (e) { alert((e as Error).message); }
    }
    async function handleDeactivateAll() {
        if (!confirm('ปิดทุกช่อง LINE? Webhook จะหยุดทำงาน')) return;
        try { await lineChannelsApi.deactivateAll(); await load(); }
        catch (e) { alert((e as Error).message); }
    }
    async function handleDelete(id: string) {
        if (!confirm('ลบช่อง LINE นี้?')) return;
        try { await lineChannelsApi.remove(id); await load(); }
        catch (e) { alert((e as Error).message); }
    }

    return (
        <Card className="gap-5 py-6">
            <CardHeader className="px-6">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                        <CardTitle className="text-base font-semibold text-neutral-900">
                            LINE Channels
                        </CardTitle>
                        <p className="text-xs text-neutral-500 mt-1">
                            ตั้งค่า LINE Official Account สำหรับรับ-ส่งข้อความผ่าน Inbox
                            (เปิดได้ทีละ 1 ช่อง — สลับระหว่าง test และ production ได้ทันที)
                        </p>
                    </div>
                    <Button
                        size="sm"
                        onClick={() => { setEditingId(null); setShowForm(true); }}
                        className="gap-2 bg-indigo-600 hover:bg-indigo-700"
                    >
                        <Key size={13} /> เพิ่ม Channel
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="px-6 space-y-4">
                {/* Webhook URL — paste into LINE Developers Console */}
                <WebhookUrlBox url={webhookUrl} />
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
                    ขั้นตอน: LINE Developers Console → Channel → Messaging API → Webhook URL → paste แล้วเปิด <b>Use webhook</b>
                </div>

                {err && (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                        <AlertTriangle size={12} className="inline mr-1" /> {err}
                    </div>
                )}
                {loading && (
                    <div className="text-xs text-neutral-500 text-center py-4">
                        <Loader2 size={14} className="inline animate-spin mr-1" /> โหลด...
                    </div>
                )}
                {!loading && channels.length === 0 && !showForm && (
                    <div className="text-xs text-neutral-400 text-center py-8 border border-dashed border-neutral-200 rounded-lg">
                        ยังไม่มี LINE Channel — คลิก "เพิ่ม Channel" ด้านบนเพื่อเริ่มต้น
                    </div>
                )}

                {channels.map((c) => (
                    <LineChannelRow
                        key={c.id}
                        channel={c}
                        editing={editingId === c.id}
                        onStartEdit={() => { setEditingId(c.id); setShowForm(false); }}
                        onCancelEdit={() => setEditingId(null)}
                        onSaved={async () => { setEditingId(null); await load(); }}
                        onActivate={() => handleActivate(c.id)}
                        onDelete={() => handleDelete(c.id)}
                    />
                ))}

                {showForm && (
                    <LineChannelForm
                        onSaved={async () => { setShowForm(false); await load(); }}
                        onCancel={() => setShowForm(false)}
                    />
                )}

                {channels.some((c) => c.is_active) && (
                    <div className="pt-2 text-right">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleDeactivateAll}
                            className="text-xs h-7 text-neutral-500"
                        >
                            ปิดทุกช่อง (หยุด webhook ทั้งหมด)
                        </Button>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}

/**
 * Webhook URL display with a reliable copy button:
 *   - Read-only input so a tap selects all text (mobile-friendly)
 *   - Copy button uses navigator.clipboard with a document.execCommand
 *     fallback for browsers/contexts where the async API is blocked
 *     (older iOS Safari, http-only embeds, etc.)
 *   - Visual feedback: button label flips to "คัดลอกแล้ว ✓" for 1.5s
 */
function WebhookUrlBox({ url }: { url: string }) {
    const [copied, setCopied] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    async function handleCopy() {
        let ok = false;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(url);
                ok = true;
            }
        } catch {
            // fall through to legacy fallback
        }
        if (!ok && inputRef.current) {
            // Fallback for older browsers / non-secure contexts
            inputRef.current.focus();
            inputRef.current.select();
            try { ok = document.execCommand('copy'); } catch { ok = false; }
        }
        if (ok) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } else {
            alert('คัดลอกอัตโนมัติไม่สำเร็จ — กรุณาเลือก URL ในช่องแล้วกด Ctrl+C');
        }
    }

    return (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs space-y-2">
            <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                <ExternalLink size={12} /> Webhook URL — ใส่ใน LINE Developers Console
            </div>
            <div className="flex gap-2 items-center">
                <input
                    ref={inputRef}
                    readOnly
                    value={url}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    className="flex-1 text-[11px] font-mono bg-white border border-amber-200 rounded px-2 py-1.5 break-all outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-200 cursor-text"
                />
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleCopy}
                    className={cn(
                        'text-xs h-7 min-w-[90px] transition',
                        copied && 'bg-emerald-50 border-emerald-300 text-emerald-700',
                    )}
                >
                    {copied ? '✓ คัดลอกแล้ว' : 'คัดลอก'}
                </Button>
            </div>
        </div>
    );
}

function LineChannelRow({
    channel, editing, onStartEdit, onCancelEdit, onSaved, onActivate, onDelete,
}: {
    channel: LineChannel;
    editing: boolean;
    onStartEdit: () => void;
    onCancelEdit: () => void;
    onSaved: () => Promise<void> | void;
    onActivate: () => void;
    onDelete: () => void;
}) {
    if (editing) {
        return (
            <LineChannelForm
                channel={channel}
                onSaved={onSaved}
                onCancel={onCancelEdit}
            />
        );
    }
    return (
        <div className={cn(
            'rounded-lg border p-4 flex items-start gap-3',
            channel.is_active
                ? 'border-emerald-300 bg-emerald-50/50'
                : 'border-neutral-200 bg-white',
        )}>
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <div className="font-semibold text-neutral-900 text-sm">{channel.name}</div>
                    {channel.is_active && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500 text-white">
                            <CheckCircle size={9} /> ACTIVE
                        </span>
                    )}
                    {channel.channel_id && (
                        <span className="text-[10px] font-mono text-neutral-500">
                            ID: {channel.channel_id}
                        </span>
                    )}
                </div>
                <div className="text-[11px] text-neutral-500 font-mono">
                    Token: {channel.token_configured ? 'ตั้งค่าแล้ว (ไม่แสดงค่า)' : 'ยังไม่ได้ตั้งค่า'}
                </div>
                {channel.notes && (
                    <div className="text-xs text-neutral-600 mt-1">{channel.notes}</div>
                )}
            </div>
            <div className="flex gap-1 flex-shrink-0">
                {!channel.is_active && (
                    <Button size="sm" onClick={onActivate} className="bg-emerald-600 hover:bg-emerald-700 h-8 text-xs">
                        ใช้ channel นี้
                    </Button>
                )}
                <Button size="sm" variant="outline" onClick={onStartEdit} className="h-8 text-xs">แก้</Button>
                <Button size="sm" variant="outline" onClick={onDelete} className="h-8 text-xs text-red-600 hover:bg-red-50">
                    <Trash2 size={12} />
                </Button>
            </div>
        </div>
    );
}

function LineChannelForm({
    channel, onSaved, onCancel,
}: {
    channel?: LineChannel;
    onSaved: () => Promise<void> | void;
    onCancel: () => void;
}) {
    const isEdit = !!channel;
    const [name, setName] = useState(channel?.name ?? '');
    const [channelId, setChannelId] = useState(channel?.channel_id ?? '');
    const [accessToken, setAccessToken] = useState(channel?.channel_access_token ?? '');
    const [secret, setSecret] = useState(channel?.channel_secret ?? '');
    const [notes, setNotes] = useState(channel?.notes ?? '');
    const [showSecrets, setShowSecrets] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    async function handleTest() {
        if (!accessToken.trim()) {
            setTestResult({ ok: false, msg: 'กรุณาใส่ Channel Access Token ก่อน' });
            return;
        }
        setTesting(true);
        setTestResult(null);
        try {
            const r = await lineChannelsApi.testConnection(accessToken.trim());
            if (r.ok) {
                const info = r.info ?? {};
                setTestResult({
                    ok: true,
                    msg: `เชื่อมต่อสำเร็จ — ${(info.displayName as string) ?? '?'}${info.userId ? ` (${(info.userId as string).slice(0, 12)}...)` : ''}`,
                });
            } else {
                setTestResult({ ok: false, msg: r.error ?? 'ไม่ทราบสาเหตุ' });
            }
        } finally {
            setTesting(false);
        }
    }

    async function handleSave() {
        if (!name.trim() || (!isEdit && (!accessToken.trim() || !secret.trim()))) {
            setErr('กรุณากรอกชื่อ + Channel Access Token + Channel Secret');
            return;
        }
        setSaving(true);
        setErr(null);
        try {
            if (isEdit && channel) {
                await lineChannelsApi.update(channel.id, {
                    name: name.trim(),
                    channel_id: channelId.trim() || null,
                    ...(accessToken.trim() ? { channel_access_token: accessToken.trim() } : {}),
                    ...(secret.trim() ? { channel_secret: secret.trim() } : {}),
                    notes: notes.trim() || null,
                });
            } else {
                await lineChannelsApi.create({
                    name: name.trim(),
                    channel_id: channelId.trim() || undefined,
                    channel_access_token: accessToken.trim(),
                    channel_secret: secret.trim(),
                    notes: notes.trim() || undefined,
                });
            }
            await onSaved();
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="rounded-lg border-2 border-indigo-300 bg-indigo-50/30 p-4 space-y-3">
            <div className="text-xs font-semibold text-indigo-900">
                {isEdit ? 'แก้ไข Channel' : 'เพิ่ม LINE Channel ใหม่'}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                    <Label className="text-[10px] font-semibold uppercase text-neutral-700">ชื่อ Channel *</Label>
                    <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="เช่น JNAC Test, JNAC Official"
                        className="h-8 text-sm"
                    />
                </div>
                <div>
                    <Label className="text-[10px] font-semibold uppercase text-neutral-700">Channel ID (ไม่บังคับ)</Label>
                    <Input
                        value={channelId}
                        onChange={(e) => setChannelId(e.target.value)}
                        placeholder="2007xxxxx"
                        className="h-8 text-sm font-mono"
                    />
                </div>
            </div>
            <div>
                <div className="flex items-center justify-between mb-1">
                    <Label className="text-[10px] font-semibold uppercase text-neutral-700">Channel Access Token (long-lived) *</Label>
                    <button
                        type="button"
                        onClick={() => setShowSecrets(!showSecrets)}
                        className="text-[10px] text-neutral-500 hover:text-neutral-900 flex items-center gap-1"
                    >
                        {showSecrets ? <EyeOff size={11} /> : <Eye size={11} />}
                        {showSecrets ? 'ซ่อน' : 'แสดง'}
                    </button>
                </div>
                <Input
                    type={showSecrets ? 'text' : 'password'}
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder={isEdit ? "เว้นว่างเพื่อใช้ Token เดิม" : "เริ่มต้นด้วย Bearer token ยาว ๆ"}
                    className="h-8 text-sm font-mono"
                />
            </div>
            <div>
                <Label className="text-[10px] font-semibold uppercase text-neutral-700">Channel Secret *</Label>
                <Input
                    type={showSecrets ? 'text' : 'password'}
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder={isEdit ? "เว้นว่างเพื่อใช้ Secret เดิม" : "32 ตัวอักษร hex"}
                    className="h-8 text-sm font-mono"
                />
            </div>
            <div>
                <Label className="text-[10px] font-semibold uppercase text-neutral-700">โน้ต (ไม่บังคับ)</Label>
                <Input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="เช่น สำหรับทดสอบ — ลบหลังเปลี่ยนเป็น production"
                    className="h-8 text-sm"
                />
            </div>

            {testResult && (
                <div className={cn(
                    'text-xs rounded p-2 border flex items-start gap-2',
                    testResult.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700',
                )}>
                    {testResult.ok
                        ? <CheckCircle size={12} className="mt-0.5 flex-shrink-0" />
                        : <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />
                    }
                    {testResult.msg}
                </div>
            )}
            {err && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                    <AlertTriangle size={12} className="inline mr-1" /> {err}
                </div>
            )}

            <div className="flex gap-2 pt-1">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleTest}
                    disabled={testing}
                    className="h-8 text-xs gap-1.5"
                >
                    {testing ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle size={12} />}
                    ทดสอบเชื่อมต่อ
                </Button>
                <div className="flex-1" />
                <Button type="button" variant="outline" size="sm" onClick={onCancel} className="h-8 text-xs">
                    ยกเลิก
                </Button>
                <Button
                    type="button"
                    size="sm"
                    onClick={handleSave}
                    disabled={saving}
                    className="h-8 text-xs gap-1.5 bg-indigo-600 hover:bg-indigo-700"
                >
                    {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                    {isEdit ? 'บันทึก' : 'เพิ่ม'}
                </Button>
            </div>
        </div>
    );
}

function SecretRow({ spec }: { spec: SecretSpec }) {
    const [preview, setPreview] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const [showDraft, setShowDraft] = useState(false);
    const [saving, setSaving] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const [savedAt, setSavedAt] = useState<number | null>(null);

    async function load() {
        setLoading(true);
        setErr(null);
        try {
            setPreview(await apiSecretsApi.previewSecret(spec.name));
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function handleSave() {
        if (!draft.trim()) {
            setErr('ต้องใส่ค่า key');
            return;
        }
        setSaving(true);
        setErr(null);
        try {
            await apiSecretsApi.setSecret(spec.name, draft.trim());
            setDraft('');
            setShowDraft(false);
            setEditing(false);
            setSavedAt(Date.now());
            await load();
            // Hide the saved indicator after a few seconds
            window.setTimeout(() => setSavedAt(null), 3000);
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    async function handleRemove() {
        if (!window.confirm(`ลบ ${spec.label} ออกจาก vault ใช่ไหม?`)) return;
        setRemoving(true);
        setErr(null);
        try {
            await apiSecretsApi.removeSecret(spec.name);
            await load();
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setRemoving(false);
        }
    }

    const hasValue = preview !== null;

    return (
        <div className="rounded-lg border border-neutral-200 bg-white p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <Label className="text-sm font-semibold text-neutral-900">
                            {spec.label}
                        </Label>
                        {hasValue ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                <CheckCircle size={9} /> Active
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-neutral-100 text-neutral-600 border border-neutral-200">
                                Not set
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-neutral-500 mt-1">{spec.desc}</p>
                </div>
                {spec.docs && (
                    <a
                        href={spec.docs.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1 flex-shrink-0 mt-0.5"
                    >
                        {spec.docs.label}
                        <ExternalLink size={11} />
                    </a>
                )}
            </div>

            {/* Display */}
            {!editing && (
                <div className="flex items-center gap-2">
                    <code className="flex-1 bg-neutral-50 border border-neutral-200 rounded px-3 py-2 text-sm font-mono text-neutral-700 tabular-nums">
                        {loading ? '...' : (preview ?? '— ยังไม่ได้ตั้งค่า —')}
                    </code>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            setEditing(true);
                            setDraft('');
                            setShowDraft(false);
                        }}
                    >
                        {hasValue ? 'แก้ไข' : 'ตั้งค่า'}
                    </Button>
                    {hasValue && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleRemove()}
                            disabled={removing}
                            className="border-red-200 text-red-700 hover:bg-red-50"
                            title="ลบ key ออกจาก vault"
                        >
                            {removing ? (
                                <Loader2 size={13} className="animate-spin" />
                            ) : (
                                <Trash2 size={13} />
                            )}
                        </Button>
                    )}
                </div>
            )}

            {/* Edit */}
            {editing && (
                <div className="space-y-2">
                    <div className="relative">
                        <Input
                            type={showDraft ? 'text' : 'password'}
                            placeholder={spec.placeholder ?? 'paste API key ที่นี่...'}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            autoFocus
                            className="pr-10 font-mono"
                        />
                        <button
                            type="button"
                            onClick={() => setShowDraft((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600"
                            title={showDraft ? 'ซ่อน key' : 'แสดง key'}
                        >
                            {showDraft ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            onClick={() => void handleSave()}
                            disabled={saving || !draft.trim()}
                            className="gap-1.5 bg-indigo-500 hover:bg-indigo-600"
                        >
                            {saving ? (
                                <Loader2 size={13} className="animate-spin" />
                            ) : (
                                <Save size={13} />
                            )}
                            บันทึก
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                setEditing(false);
                                setDraft('');
                                setErr(null);
                            }}
                            disabled={saving}
                        >
                            ยกเลิก
                        </Button>
                    </div>
                </div>
            )}

            {err && (
                <p className="text-xs text-red-700 flex items-center gap-1">
                    <AlertTriangle size={11} /> {err}
                </p>
            )}
            {savedAt && (
                <p className="text-xs text-emerald-700 flex items-center gap-1">
                    <CheckCircle size={11} /> บันทึกแล้ว
                </p>
            )}
        </div>
    );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

/**
 * Controlled toggle row — parent owns the state. Used by the Notifications
 * tab so the toggle reflects the saved DB value and persists on flip.
 */
function BoundToggleRow({
    title,
    desc,
    enabled,
    onChange,
    disabled = false,
}: {
    title: string;
    desc: string;
    enabled: boolean;
    onChange: () => void;
    disabled?: boolean;
}) {
    return (
        <div className="flex items-center justify-between py-3 border-b border-neutral-100 last:border-0">
            <div className="min-w-0 pr-4">
                <div className="text-sm font-medium text-neutral-900">{title}</div>
                <div className="text-xs text-neutral-500 mt-0.5">{desc}</div>
            </div>
            <button
                type="button"
                onClick={onChange}
                disabled={disabled}
                className={cn(
                    'relative inline-flex h-5 w-9 items-center rounded-full transition-colors flex-shrink-0 disabled:opacity-60 disabled:cursor-not-allowed',
                    enabled ? 'bg-indigo-500' : 'bg-neutral-300',
                )}
                role="switch"
                aria-checked={enabled}
            >
                <span
                    className={cn(
                        'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform',
                        enabled ? 'translate-x-4' : 'translate-x-0.5',
                    )}
                />
            </button>
        </div>
    );
}

// ─── Per-channel bot enable toggle (lives inside AiPersonaCard tabs) ─────────
// Lets the admin pause the bot for one channel (e.g. all of LINE OA) while
// the others keep running. Independent of the global kill-switch and of the
// per-conversation toggle in ContactPanel.

function PerChannelBotToggle({
    channel,
    initialEnabled,
    onChanged,
}: {
    channel: PersonaChannel;
    initialEnabled: boolean;
    onChanged: () => void;
}) {
    const [enabled, setEnabled] = useState(initialEnabled);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    useEffect(() => { setEnabled(initialEnabled); }, [initialEnabled, channel]);

    async function handleToggle() {
        const next = !enabled;
        setSaving(true);
        setErr(null);
        try {
            await aiPersonaApi.setBotEnabled(channel, next);
            setEnabled(next);
            onChanged();
        } catch (e) {
            setErr((e as Error).message);
        } finally {
            setSaving(false);
        }
    }

    const label = PERSONA_CHANNELS.find((c) => c.key === channel)?.label ?? channel;

    return (
        <div
            className={cn(
                'rounded-lg border-2 p-4',
                enabled
                    ? 'border-emerald-200 bg-emerald-50/40'
                    : 'border-amber-300 bg-amber-50',
            )}
        >
            <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className={cn(
                        'text-sm font-bold',
                        enabled ? 'text-emerald-800' : 'text-amber-900',
                    )}>
                        🤖 บอทช่อง {label}: {enabled ? 'เปิด' : 'ปิด'}
                    </div>
                    <div className="text-[11px] text-neutral-600 mt-0.5">
                        {enabled
                            ? 'บอทตอบลูกค้าในช่องทางนี้อัตโนมัติ'
                            : 'บอทถูกปิด — แก้ persona ด้านล่างได้ แต่จะไม่มีผลจนกว่าจะเปิดสวิตช์นี้'}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => void handleToggle()}
                    disabled={saving}
                    className={cn(
                        'relative w-12 h-6 rounded-full transition flex-shrink-0 disabled:opacity-50',
                        enabled ? 'bg-emerald-500' : 'bg-amber-500',
                    )}
                    aria-label={`Toggle bot for ${channel}`}
                >
                    <div
                        className={cn(
                            'absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all',
                            enabled ? 'left-[26px]' : 'left-0.5',
                        )}
                    />
                </button>
            </div>
            {err && (
                <div className="text-xs text-red-700 mt-2">{err}</div>
            )}
        </div>
    );
}
