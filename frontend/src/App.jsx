import React, { useState, useEffect } from 'react';
import {
  FileText, ShieldCheck, Sparkles, Upload, CheckCircle2, Calculator,
  BookOpen, Printer, ArrowRight, ArrowLeft, Lock, LogOut,
  Server, AlertCircle, Crown, Check, History, Receipt, X, Plus,
  Trash2, Lightbulb, Edit3, Landmark, Briefcase, Home, Sprout,
  FileCheck2, LayoutDashboard, BadgeCheck, Sun, Moon,
  FolderOpen, ArrowUpRight, Save, ShieldAlert, Eye, RotateCcw,
  HelpCircle, MessageSquareWarning
} from 'lucide-react';
import { supabase } from './supabaseClient';
import { Analytics } from '@vercel/analytics/react';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

const EMPTY_PROFILE = {
  tax_year: 'TY2027',
  is_active_filer: true,
  pseb_registered: false,
  has_salary: true,
  has_freelance: false,
  has_rental: false,
  has_agri: false,
  has_prior_return: true,
  has_property_transaction: false,
  annual_salary: 0,
  wht_salary_sec149: 0,
  freelance_export_income: 0,
  wht_freelance_sec154a: 0,
  freelance_local_income: 0,
  annual_rental_income: 0,
  property_tax_paid: 0,
  agricultural_income: 0,
  bank_profit_income: 0,
  wht_bank_profit_sec151: 0,
  wht_telecom_sec236: 0,
  zakat_paid: 0,
  charitable_donations: 0,
  pension_contribution: 0,
  opening_wealth: 0,
  property_purchase_value: 0,
  property_sale_proceeds: 0,
  property_sale_cost_basis: 0,
  wht_property_sec236c_236k: 0,
  expense_household_groceries: 0,
  expense_utilities_bills: 0,
  expense_rent_paid: 0,
  expense_travel_fuel: 0,
  expense_education_medical: 0,
  expense_other_personal: 0,
};

const GENERIC_FREE_TIP = {
  id: 'generic_sec236_wht',
  section: 'Section 236 & 151 — Adjustable Advance Tax',
  title: 'Claim Advance Tax Already Paid on Mobile Bills, Electricity & Bank Profit',
  explanation:
    'Advance tax deducted on mobile load/postpaid bills, electricity bills above Rs. 25,000, and bank profits under Sections 236 and 151 is adjustable against your final tax liability. Download your annual tax certificates from your telecom provider, utility company, and bank to enter in IRIS Code 920100.',
  estimated_pkr_saved: 18000,
};

const formatPKR = (val) =>
  `Rs. ${Number(val || 0).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;

const formatInputNumber = (val) => {
  const num = Number(val || 0);
  if (!num) return '';
  return num.toLocaleString('en-PK', { maximumFractionDigits: 0 });
};

async function safeParseJson(res) {
  const rawText = await res.text();
  try {
    return JSON.parse(rawText);
  } catch {
    throw new Error(rawText || `Request failed with status ${res.status}`);
  }
}

function getRequiredTier(profile) {
  if (profile.has_rental || profile.has_agri) return 'extended';
  if (profile.has_salary && profile.has_freelance) return 'extended';
  return 'standard';
}

// Fahm Brand Mark: Lowercase "f" with a single mint dot (Business Plan Section 6.1)
function FahmLogo({ size = 'md' }) {
  const box = size === 'sm' ? 'w-8 h-8 text-lg' : 'w-9 h-9 text-xl';
  return (
    <div
      className={`${box} rounded-xl bg-slate-900 dark:bg-slate-800 border border-slate-700/70 text-white font-extrabold flex items-center justify-center relative select-none shadow-sm`}
    >
      <span className="leading-none tracking-tighter">f</span>
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 ml-0.5 mt-2" />
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fahm_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('fahm_theme', theme);
  }, [theme]);

  // Navigation & Auth State
  const [view, setView] = useState('home');
  const [workspaceSection, setWorkspaceSection] = useState('wizard');
  const [authMode, setAuthMode] = useState('login');

  const [session, setSession] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [recentReturns, setRecentReturns] = useState([]);
  const [savedTipsBundle, setSavedTipsBundle] = useState({
    plan: 'free',
    tips: [GENERIC_FREE_TIP],
    is_personalized: false,
  });

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Filing Wizard State
  const [step, setStep] = useState(1);
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [statementFiles, setStatementFiles] = useState([]);
  const [extractedKeys, setExtractedKeys] = useState([]);
  const [extractionSummary, setExtractionSummary] = useState('');
  const [isSimulatedPreview, setIsSimulatedPreview] = useState(false);
  const [step3Filter, setStep3Filter] = useState('all');

  // Save, Finalize & 1-Revision Enforcement State
  const [isRevisedReturn, setIsRevisedReturn] = useState(false);
  const [savingReturn, setSavingReturn] = useState(false);
  const [finalizingReturn, setFinalizingReturn] = useState(false);
  const [returnActionMsg, setReturnActionMsg] = useState('');
  const [confirmFinalizeOpen, setConfirmFinalizeOpen] = useState(false);

  // Consultant Escalation Modal State (Tier 3 Support)
  const [consultantModalOpen, setConsultantModalOpen] = useState(false);
  const [consultantNotes, setConsultantNotes] = useState('');
  const [consultantMsg, setConsultantMsg] = useState('');

  const [loading, setLoading] = useState(false);
  const [upgradingTier, setUpgradingTier] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState('form');

  const [adminData, setAdminData] = useState(null);
  const [lawUploadMsg, setLawUploadMsg] = useState('');

  const isLoggedIn = Boolean(session && userProfile);
  const userPlan = userProfile?.plan || 'free'; // 'free' | 'standard' | 'extended'
  const isAdmin = userProfile?.role === 'admin';
  const isPaid = userPlan === 'standard' || userPlan === 'extended' || isAdmin;
  const neededTier = getRequiredTier(profile);
  const needsUpgradeToExtended = userPlan === 'standard' && neededTier === 'extended' && !isAdmin;

  // Filing & 1-Revision Check for the selected tax year
  const returnsForSelectedYear = recentReturns.filter(
    (r) => r.tax_year === profile.tax_year && r.status === 'filed'
  );
  const filedReturnForSelectedYear = returnsForSelectedYear[0] || null;
  const revisionsUsedForYear = returnsForSelectedYear.filter((r) => r.is_revised).length;
  const hasRevisionRemaining = revisionsUsedForYear < 1;
  const isSelectedYearLocked = Boolean(filedReturnForSelectedYear && !isRevisedReturn);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      if (currentSession) {
        setSession(currentSession);
        syncBackendProfile(currentSession.access_token, true);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession);
      if (newSession) {
        syncBackendProfile(newSession.access_token, event === 'SIGNED_IN');
      } else {
        setUserProfile(null);
        setRecentReturns([]);
        setResult(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const normalizeReturnsList = (list) => {
    const sorted = [...list].sort(
      (a, b) =>
        new Date(b.filed_at || b.created_at || 0).getTime() -
        new Date(a.filed_at || a.created_at || 0).getTime()
    );
    const filedYears = new Set(sorted.filter((r) => r.status === 'filed').map((r) => r.tax_year));
    const seenDraftYears = new Set();

    return sorted.filter((r) => {
      if (r.status === 'draft') {
        if (filedYears.has(r.tax_year) && !r.is_revised) return false;
        if (seenDraftYears.has(r.tax_year)) return false;
        seenDraftYears.add(r.tax_year);
      }
      return true;
    });
  };

  const mergeLocalReturns = (userId, serverReturns) => {
    try {
      const localRaw = localStorage.getItem(`fahm_returns_${userId}`);
      const localList = localRaw ? JSON.parse(localRaw) : [];
      const seenIds = new Set(serverReturns.map((r) => r.id));
      const merged = [...serverReturns];
      localList.forEach((lr) => {
        if (!seenIds.has(lr.id)) merged.push(lr);
      });
      const cleaned = normalizeReturnsList(merged);
      localStorage.setItem(`fahm_returns_${userId}`, JSON.stringify(cleaned));
      return cleaned;
    } catch {
      return normalizeReturnsList(serverReturns);
    }
  };

  const persistLocalReturn = (userId, record) => {
    try {
      const key = `fahm_returns_${userId}`;
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      const filtered = existing.filter((r) => {
        if (r.id === record.id) return false;
        if (r.tax_year === record.tax_year && r.status === 'draft') return false;
        return true;
      });
      const next = normalizeReturnsList([record, ...filtered]);
      localStorage.setItem(key, JSON.stringify(next));
      setRecentReturns(next);
    } catch {
      // ignore storage errors
    }
  };

  const syncBackendProfile = async (accessToken, redirectToApp = false) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) {
        const data = await safeParseJson(res);
        setUserProfile(data.user);
        setRecentReturns(mergeLocalReturns(data.user.id, data.recent_returns || []));

        const cacheKey = `fahm_tips_${data.user.id}`;
        if (data.saved_tips_bundle?.tips?.length > 0) {
          setSavedTipsBundle(data.saved_tips_bundle);
          localStorage.setItem(cacheKey, JSON.stringify(data.saved_tips_bundle));
        } else {
          const cached = localStorage.getItem(cacheKey);
          if (cached) setSavedTipsBundle(JSON.parse(cached));
        }

        if (redirectToApp) setView('app');
        if (data.user.role === 'admin') fetchAdminStatus(accessToken);
      }
    } catch {
      // Backend offline
    }
  };

  const openWorkspace = (section = 'wizard') => {
    if (isLoggedIn) {
      setWorkspaceSection(section);
      setView('app');
    } else {
      setAuthMode('signup');
      setView('auth');
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        });
        if (error) throw error;
        if (!data.session) {
          setAuthError('Account created! Please check your email to verify before signing in.');
          setAuthMode('login');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setAuthError(err.message || 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setView('home');
    setWorkspaceSection('wizard');
    setStep(1);
    setResult(null);
    setExtractedKeys([]);
    setStatementFiles([]);
    setIsSimulatedPreview(false);
    setIsRevisedReturn(false);
    setReturnActionMsg('');
  };

  const handleSubscribeTier = async (tier) => {
    if (!session) {
      setAuthMode('signup');
      setView('auth');
      return;
    }
    setUpgradingTier(tier);
    setErrorMsg('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ tier }),
      });
      const data = await safeParseJson(res);
      if (res.ok) {
        setUserProfile(data.user);
        setIsSimulatedPreview(false);
        setView('app');
      } else {
        // Fallback local state update if offline
        setUserProfile((prev) => ({ ...prev, plan: tier }));
        setIsSimulatedPreview(false);
        setView('app');
      }
    } catch {
      setUserProfile((prev) => ({ ...prev, plan: tier }));
      setIsSimulatedPreview(false);
      setView('app');
    } finally {
      setUpgradingTier('');
    }
  };

  const fetchAdminStatus = async (accessToken = session?.access_token) => {
    if (!accessToken) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/status`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) setAdminData(await safeParseJson(res));
    } catch {
      // ignore
    }
  };

  const handleAdminLawUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !session) return;
    const formData = new FormData();
    formData.append('file', file);
    setLawUploadMsg('Indexing statutory PDF...');
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/upload-law`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: formData,
      });
      const data = await safeParseJson(res);
      if (!res.ok) throw new Error(data.detail || 'Upload failed');
      setLawUploadMsg(data.message);
      fetchAdminStatus();
    } catch (err) {
      setLawUploadMsg(err.message);
    }
  };

  const handleAddFiles = (e) => {
    const incoming = Array.from(e.target.files || []);
    if (incoming.length === 0) return;
    setStatementFiles((prev) => {
      const existingKeys = new Set(prev.map((f) => `${f.name}-${f.size}`));
      const uniqueNew = incoming.filter((f) => !existingKeys.has(`${f.name}-${f.size}`));
      return [...prev, ...uniqueNew];
    });
    e.target.value = '';
  };

  const handleRemoveFile = (indexToRemove) => {
    setStatementFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  // Free Tier Simulated Preview (zero Gemini/Groq API calls, no file storage)
  const handleRunSimulatedFreePreview = () => {
    setIsSimulatedPreview(true);
    setExtractedKeys(['annual_salary', 'wht_salary_sec149', 'wht_telecom_sec236', 'opening_wealth']);
    setProfile((prev) => ({
      ...prev,
      annual_salary: 1800000,
      wht_salary_sec149: 82500,
      wht_telecom_sec236: 14500,
      opening_wealth: 950000,
    }));
    setExtractionSummary(
      'ILLUSTRATIVE SAMPLE PREVIEW (Free Tier): These are placeholder numbers showing how Fahm structures extracted fields. Your uploaded files were NOT processed, read, or stored, and no AI API request was made.'
    );
    setStep3Filter('all');
    setStep(3);
  };

  // Paid Tier Real Gemini API Extraction
  const handleExtractDocs = async () => {
    if (!session) return;
    if (!isPaid) {
      handleRunSimulatedFreePreview();
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const formData = new FormData();
      statementFiles.forEach((f) => formData.append('files', f));

      const res = await fetch(`${API_BASE_URL}/api/extract-documents`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: formData,
      });
      const data = await safeParseJson(res);
      if (!res.ok) throw new Error(data.detail || 'Extraction failed');

      setIsSimulatedPreview(Boolean(data.is_simulated_preview));
      const keys = data.extracted_keys || [];
      setExtractedKeys(keys);
      setExtractionSummary(data.summary || '');
      if (data.extracted_data) {
        setProfile((prev) => {
          const next = { ...prev };
          keys.forEach((k) => {
            if (data.extracted_data[k] !== undefined) {
              next[k] = Number(data.extracted_data[k]);
            }
          });
          return next;
        });
      }
      setStep3Filter('all');
      setStep(3);
    } catch (err) {
      setErrorMsg(err.message || 'Document extraction failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyze = async () => {
    if (!session) return;
    if (!isPaid || needsUpgradeToExtended) {
      setErrorMsg(
        needsUpgradeToExtended
          ? 'Rental, agricultural, or combined income sources require the Extended plan (PKR 400/year).'
          : `Subscribe to ${
              neededTier === 'extended' ? 'Extended (PKR 400/year)' : 'Standard (PKR 200/year)'
            } to run the deterministic tax calculation and prepare your Form 114(1) & Form 116 return.`
      );
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setReturnActionMsg('');
    try {
      const formData = new FormData();
      formData.append('payload_json', JSON.stringify(profile));
      statementFiles.forEach((f) => formData.append('files', f));

      const res = await fetch(`${API_BASE_URL}/api/analyze-tax`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: formData,
      });
      const data = await safeParseJson(res);
      if (!res.ok) throw new Error(data.detail || 'Tax calculation failed');
      setResult(data);
      setStep(4);

      if (data.tax_calculation?.potential_savings?.length > 0 && userProfile?.id) {
        const newBundle = {
          plan: userPlan,
          tips: data.tax_calculation.potential_savings,
          is_personalized: true,
          source_tax_year: data.tax_calculation.tax_year,
        };
        setSavedTipsBundle(newBundle);
        localStorage.setItem(`fahm_tips_${userProfile.id}`, JSON.stringify(newBundle));
      }

      syncBackendProfile(session.access_token, false);
    } catch (err) {
      setErrorMsg(err.message || 'Backend connection error.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveReturnDraft = async () => {
    if (!result || !userProfile || isSelectedYearLocked) return;
    setSavingReturn(true);
    setReturnActionMsg('');
    setErrorMsg('');

    const calc = result.tax_calculation || {};
    const summaryObj = calc.iris_form_114 || calc.summary || {};
    const draftRecord = {
      id: `draft_${profile.tax_year}_${Date.now()}`,
      tax_year: profile.tax_year,
      status: 'draft',
      is_revised: isRevisedReturn,
      created_at: new Date().toISOString(),
      total_tax_chargeable:
        summaryObj.code_920000_total_tax_chargeable ?? summaryObj.chargeable ?? 0,
      admitted_tax_payable:
        summaryObj.code_9203_admitted_tax_payable ?? summaryObj.payable ?? 0,
      snapshot_json: {
        tax_year: profile.tax_year,
        is_revised: isRevisedReturn,
        profile,
        result,
      },
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/returns/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          tax_year: profile.tax_year,
          is_revised: isRevisedReturn,
          profile,
          result,
        }),
      });
      if (res.ok) {
        const data = await safeParseJson(res);
        persistLocalReturn(userProfile.id, {
          ...draftRecord,
          ...(data.return_record || {}),
          snapshot_json: draftRecord.snapshot_json,
        });
      } else {
        persistLocalReturn(userProfile.id, draftRecord);
      }
      setReturnActionMsg(`Draft for ${profile.tax_year} saved to Filing History.`);
    } catch {
      persistLocalReturn(userProfile.id, draftRecord);
      setReturnActionMsg(`Draft for ${profile.tax_year} saved to Filing History.`);
    } finally {
      setSavingReturn(false);
    }
  };

  const handleFinalizeReturn = async () => {
    if (!result || !userProfile) return;
    if (isSelectedYearLocked) {
      setErrorMsg(`Return for ${profile.tax_year} is already finalized.`);
      setConfirmFinalizeOpen(false);
      return;
    }
    if (isRevisedReturn && !hasRevisionRemaining) {
      setErrorMsg(
        `You have already used your 1 included revision for ${profile.tax_year}. Escalate to a Fahm tax consultant for further amendments.`
      );
      setConfirmFinalizeOpen(false);
      return;
    }

    setFinalizingReturn(true);
    setReturnActionMsg('');
    setErrorMsg('');

    const calc = result.tax_calculation || {};
    const summaryObj = calc.iris_form_114 || calc.summary || {};
    const nowIso = new Date().toISOString();
    const filedRecord = {
      id: `filed_${profile.tax_year}_${Date.now()}`,
      tax_year: profile.tax_year,
      status: 'filed',
      is_revised: isRevisedReturn,
      filed_at: nowIso,
      created_at: nowIso,
      total_tax_chargeable:
        summaryObj.code_920000_total_tax_chargeable ?? summaryObj.chargeable ?? 0,
      admitted_tax_payable:
        summaryObj.code_9203_admitted_tax_payable ?? summaryObj.payable ?? 0,
      snapshot_json: {
        tax_year: profile.tax_year,
        is_revised: isRevisedReturn,
        profile,
        result,
      },
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/returns/finalize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          tax_year: profile.tax_year,
          is_revised: isRevisedReturn,
          profile,
          result,
        }),
      });

      if (res.status === 409 || res.status === 403) {
        const errData = await safeParseJson(res);
        throw new Error(errData.detail || 'Cannot finalize return.');
      }

      if (res.ok) {
        const data = await safeParseJson(res);
        persistLocalReturn(userProfile.id, {
          ...filedRecord,
          ...(data.return_record || {}),
          snapshot_json: filedRecord.snapshot_json,
        });
      } else {
        persistLocalReturn(userProfile.id, filedRecord);
      }

      setConfirmFinalizeOpen(false);
      setIsRevisedReturn(false);
      setReturnActionMsg(
        `Return for ${profile.tax_year} finalized and recorded. Remember: Fahm prepares your figures—enter them on the FBR IRIS portal to submit.`
      );
    } catch (err) {
      setErrorMsg(err.message || 'Could not finalize return.');
      setConfirmFinalizeOpen(false);
    } finally {
      setFinalizingReturn(false);
    }
  };

  const handleConsultantEscalation = async (e) => {
    e.preventDefault();
    if (!consultantNotes.trim()) return;
    try {
      await fetch(`${API_BASE_URL}/api/consultant-escalation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
        },
        body: JSON.stringify({
          tax_year: profile.tax_year,
          notes: consultantNotes,
        }),
      });
    } catch {
      // ignore offline
    }
    setConsultantMsg('Your request has been logged for review by a Fahm part-time tax consultant.');
    setConsultantNotes('');
    setTimeout(() => {
      setConsultantModalOpen(false);
      setConsultantMsg('');
    }, 1800);
  };

  const handleLoadHistoryReturn = (ret) => {
    const snap = ret.snapshot_json;
    if (snap?.profile && snap?.result) {
      setProfile(snap.profile);
      setResult(snap.result);
      setIsRevisedReturn(Boolean(ret.is_revised));
      setReturnActionMsg(
        ret.status === 'filed'
          ? `Viewing finalized return for ${ret.tax_year}.`
          : `Resumed saved draft for ${ret.tax_year}.`
      );
      setWorkspaceSection('wizard');
      setStep(4);
    } else {
      setProfile((prev) => ({ ...prev, tax_year: ret.tax_year || prev.tax_year }));
      setWorkspaceSection('wizard');
      setStep(1);
    }
  };

  const updateField = (key, value) => {
    if (key === 'tax_year') {
      setIsRevisedReturn(false);
      setReturnActionMsg('');
      setErrorMsg('');
    }
    setProfile((prev) => ({ ...prev, [key]: value }));
  };

  const handleNumericTextChange = (key, rawInput) => {
    const digitsOnly = rawInput.replace(/[^0-9]/g, '');
    const parsed = digitsOnly === '' ? 0 : parseInt(digitsOnly, 10);
    updateField(key, parsed);
  };

  const isExtracted = (key) => extractedKeys.includes(key);

  const shouldDisplayField = (key) => {
    if (step3Filter === 'extracted') return isExtracted(key);
    if (step3Filter === 'missing') return !isExtracted(key);
    return true;
  };

  const themeToggleBtn = (
    <button
      type="button"
      onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      aria-label="Toggle color theme"
      title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
    >
      {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );

  const renderFieldBadge = (key) =>
    isExtracted(key) ? (
      <span
        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
          isSimulatedPreview
            ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-800/70'
        }`}
      >
        <CheckCircle2 className="w-3 h-3" />
        {isSimulatedPreview ? 'Simulated Sample' : 'Extracted'}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded-md">
        <Edit3 className="w-3 h-3" /> Manual Input
      </span>
    );

  const renderNumericField = (label, key, hint = '') => {
    if (!shouldDisplayField(key)) return null;
    const extracted = isExtracted(key);
    return (
      <div
        key={key}
        className={`p-3.5 rounded-xl border transition-all ${
          extracted
            ? isSimulatedPreview
              ? 'bg-amber-50/40 dark:bg-amber-950/15 border-amber-200 dark:border-amber-800/60'
              : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
            : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</label>
          {renderFieldBadge(key)}
        </div>

        <div className="relative flex items-center">
          <span className="absolute left-3 text-xs font-semibold text-slate-400 dark:text-slate-500 select-none pointer-events-none">
            Rs.
          </span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="0"
            value={formatInputNumber(profile[key])}
            onChange={(e) => handleNumericTextChange(key, e.target.value)}
            className="w-full border border-slate-300 dark:border-slate-700 focus:border-emerald-600 dark:focus:border-emerald-500 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none rounded-lg pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 font-semibold text-slate-900 dark:text-white tabular-nums placeholder:text-slate-300 dark:placeholder:text-slate-600 transition"
          />
        </div>
        {hint && <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{hint}</p>}
      </div>
    );
  };

  const requiredDocs = [
    {
      id: 'bank',
      title: 'Annual Bank Statement (All Active Accounts)',
      why: 'Extracts bank profit, Section 151 WHT, and household outflows for Form 116 reconciliation.',
    },
    {
      id: 'telecom_utilities',
      title: 'Mobile Network & Electricity / Gas Utility WHT Certificates (Sec 236)',
      why: 'Annual tax certificates from mobile operators and utility bills to claim adjustable advance tax.',
    },
    profile.has_salary && {
      id: 'salary',
      title: 'Employer Salary Tax Certificate (Section 149)',
      why: 'Extracts gross annual salary and tax already withheld by your employer.',
    },
    profile.has_freelance && {
      id: 'prc',
      title: 'Bank Proceeds Realization Certificates (PRC — Section 154A)',
      why: 'Extracts foreign IT/software export remittances and 0.25% / 1% export tax withheld.',
    },
    profile.has_rental && {
      id: 'rent',
      title: 'Tenancy Agreement & Provincial Property Tax Challan',
      why: 'Extracts gross rent (for 20% Section 15A repair deduction) and adjustable property tax.',
    },
    profile.has_agri && {
      id: 'agri',
      title: 'Agricultural Income Passbook / Provincial Agri Tax Receipt',
      why: 'Documents exempt agricultural inflows (Section 41) for federal Form 116 reconciliation.',
    },
    profile.has_prior_return && {
      id: 'prior',
      title: 'Previous Tax Year FBR Return & Wealth Statement (Form 114 / 116)',
      why: 'Extracts last year’s Closing Net Assets as this year’s Opening Wealth.',
    },
    profile.has_property_transaction && {
      id: 'deed',
      title: 'Property Sale / Purchase Deed & FBR CPR (Sec 236C / 236K)',
      why: 'Captures asset acquisition/disposal values, capital gain, and advance property tax paid.',
    },
  ].filter(Boolean);

  // =========================================================================
  // VIEW 1: FAHM HOMEPAGE
  // =========================================================================
  if (view === 'home') {
    return (
      <div
        className={`${
          theme === 'dark' ? 'dark' : ''
        } min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors`}
      >
        <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <FahmLogo />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold tracking-tight">fahm</span>
                  <span className="hidden sm:inline-block text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    Understand your taxes
                  </span>
                </div>
              </div>
            </div>

            <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <a href="#workflow" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                How It Works
              </a>
              <a href="#trust" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                Privacy &amp; Scope
              </a>
              <a href="#pricing" className="hover:text-emerald-600 dark:hover:text-emerald-400 transition">
                Pricing (PKR 200 / 400)
              </a>
            </nav>

            <div className="flex items-center gap-2.5">
              {themeToggleBtn}

              {isLoggedIn ? (
                <>
                  <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 text-slate-700 dark:text-slate-300">
                    <span className="max-w-[120px] truncate">{userProfile.full_name || userProfile.email}</span>
                    <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                      {userPlan}
                    </span>
                  </div>
                  <button
                    onClick={() => openWorkspace('wizard')}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-sm transition"
                  >
                    <LayoutDashboard className="w-4 h-4" /> Workspace
                  </button>
                  <button
                    onClick={handleLogout}
                    title="Logout"
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white transition"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => {
                      setAuthMode('login');
                      setView('auth');
                    }}
                    className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 hover:text-emerald-600 px-3 py-2 rounded-xl transition"
                  >
                    Sign In
                  </button>
                  <button
                    onClick={() => {
                      setAuthMode('signup');
                      setView('auth');
                    }}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold px-4 py-2 rounded-xl shadow-sm transition"
                  >
                    Start Free
                  </button>
                </>
              )}
            </div>
          </div>
        </header>

        {/* HERO */}
        <section className="relative border-b border-slate-200/80 dark:border-slate-800/80 overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 lg:py-24 grid lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Deterministic Python Tax Engine • Income Tax Ordinance 2001
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[52px] font-extrabold tracking-tight leading-[1.12] text-slate-900 dark:text-white">
                Understand your taxes.{' '}
                <span className="text-emerald-600 dark:text-emerald-400">Prepare your FBR return clearly.</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
                Fahm turns the documents you already hold—salary certificates, bank statements, withholding slips, and last year&apos;s return—into a calculated, pre-filled Form 114(1) &amp; Form 116 Wealth Statement, then walks you through entering it on FBR IRIS yourself.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <button
                  onClick={() => openWorkspace('wizard')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-7 py-3.5 rounded-xl text-sm flex items-center gap-2 shadow-sm transition"
                >
                  {isLoggedIn ? 'Open Return Studio' : 'Start Free Preview'} <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#pricing"
                  className="bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold px-6 py-3.5 rounded-xl text-sm transition"
                >
                  View Plans (PKR 200 / 400)
                </a>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                <strong>Honest scope:</strong> Fahm prepares and explains your figures—you submit the return on FBR&apos;s IRIS portal. Business income returns are out of scope.
              </p>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      How Fahm Separates AI from Arithmetic
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">IRIS 2.0</span>
                </div>

                <div className="p-5 space-y-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="font-bold text-slate-900 dark:text-white">1. Gemini API — Document Extraction</p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      Reads salary certs, bank statements, PRCs, and WHT slips into structured JSON (paid tiers only).
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70">
                    <p className="font-bold text-emerald-950 dark:text-emerald-200">
                      2. Deterministic Python Engine — Exact Arithmetic
                    </p>
                    <p className="text-emerald-900/80 dark:text-emerald-300/80 mt-0.5">
                      Controlled code applies FBR tax slabs, credits, and Form 116 reconciliation—never an LLM.
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <p className="font-bold text-slate-900 dark:text-white">
                      3. Groq RAG Agent + Part-Time Tax Consultants
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      Retrieves legal tax-saving sections from the Income Tax Ordinance &amp; Finance Act, validated by consultants.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* TRUST & PRIVACY COMMITMENTS (Section 3.2 & 7.1) */}
        <section id="trust" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Our Three Core Commitments
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold">Built for clarity, accuracy, and privacy</h2>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <Calculator className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-bold text-base">Accuracy Before Automation</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Every rupee on your Form 114(1) and Form 116 is calculated by deterministic Python rules reviewed against the Finance Act—never guessed by a language model.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-bold text-base">Privacy by Design</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Free-tier document uploads are never processed, sent to an LLM, or stored. Paid-tier source PDFs are deleted after you confirm your extracted figures.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <HelpCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-bold text-base">Honesty About Limits</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Fahm prepares your return and guides you step-by-step on IRIS; you remain in control and submit it yourself. Complex cases can be escalated to our part-time consultants.
              </p>
            </div>
          </div>
        </section>

        {/* PRICING: FREE / STANDARD PKR 200 / EXTENDED PKR 400 (Table 6) */}
        <section
          id="pricing"
          className="bg-white dark:bg-slate-900/60 border-t border-slate-200 dark:border-slate-800 py-20 px-4"
        >
          <div className="max-w-6xl mx-auto space-y-10">
            <div className="text-center space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                Simple Annual Pricing
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold">Affordable for Every Individual Taxpayer</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
                Compared to PKR 1,499–3,900+ charged by traditional filing platforms. Includes 1 return, wealth statement, 1 revision, and personalised tax-saving suggestions.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {/* FREE TIER */}
              <div className="p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">Free</h3>
                    {isLoggedIn && userPlan === 'free' && (
                      <span className="text-[10px] font-bold bg-slate-200 dark:bg-slate-800 px-2.5 py-1 rounded-full">
                        CURRENT
                      </span>
                    )}
                  </div>
                  <p className="text-3xl font-extrabold tabular-nums">
                    PKR 0 <span className="text-xs font-normal text-slate-500">/ year</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Anyone exploring Fahm</p>
                  <ul className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 pt-2">
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Upload documents &amp; see simulated preview (illustrative only; no AI call or storage)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>1 generic legal tax-saving tip</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-400">
                      <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>Return &amp; wealth statement preparation locked</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-400">
                      <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>IRIS filing guide locked</span>
                    </li>
                  </ul>
                </div>
                <button
                  onClick={() => openWorkspace('wizard')}
                  className="w-full bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 font-semibold py-3 rounded-xl text-sm transition"
                >
                  {isLoggedIn ? 'Open Free Preview' : 'Start Free'}
                </button>
              </div>

              {/* STANDARD TIER — PKR 200 */}
              <div className="p-7 rounded-2xl border-2 border-emerald-600 bg-white dark:bg-slate-900 flex flex-col justify-between space-y-6 shadow-lg">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">Standard</h3>
                    <span className="text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 rounded-full">
                      {userPlan === 'standard' ? 'ACTIVE' : 'MOST COMMON'}
                    </span>
                  </div>
                  <p className="text-3xl font-extrabold tabular-nums">
                    PKR 200 <span className="text-xs font-normal text-slate-500">/ year</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Salaried individuals or freelancers with a single income source
                  </p>
                  <ul className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 pt-2">
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Real Gemini API document extraction &amp; structuring</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>1 pre-filled Form 114(1) return &amp; Form 116 wealth statement</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>1 revision/amendment if new documents are supplied</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>Step-by-step IRIS guide &amp; personalised tax-saving tips</span>
                    </li>
                  </ul>
                </div>
                <button
                  onClick={() => handleSubscribeTier('standard')}
                  disabled={upgradingTier === 'standard' || userPlan === 'standard' || userPlan === 'extended'}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold py-3 rounded-xl text-sm transition"
                >
                  {userPlan === 'standard'
                    ? 'Current Plan'
                    : upgradingTier === 'standard'
                    ? 'Activating...'
                    : 'Choose Standard (PKR 200)'}
                </button>
              </div>

              {/* EXTENDED TIER — PKR 400 */}
              <div className="p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 dark:bg-slate-950 text-white flex flex-col justify-between space-y-6 shadow-xl">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">Extended</h3>
                    <span className="text-[10px] font-bold bg-emerald-500 text-slate-950 px-2.5 py-1 rounded-full">
                      {userPlan === 'extended' ? 'ACTIVE' : 'MULTI-SOURCE'}
                    </span>
                  </div>
                  <p className="text-3xl font-extrabold tabular-nums">
                    PKR 400 <span className="text-xs font-normal text-slate-400">/ year</span>
                  </p>
                  <p className="text-xs text-slate-300">
                    Rental income, agricultural income (federal aspects), or any combination of income sources
                  </p>
                  <ul className="space-y-2.5 text-xs text-slate-200 pt-2">
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>Everything in Standard + multi-source income reconciliation</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>Rental property (Sec 15 / 15A) &amp; federal agricultural inflows (Sec 41)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>1 revision/amendment + consultant exception escalation</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>Personalised RAG tax-saving suggestions through the year</span>
                    </li>
                  </ul>
                </div>
                <button
                  onClick={() => handleSubscribeTier('extended')}
                  disabled={upgradingTier === 'extended' || userPlan === 'extended'}
                  className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold py-3 rounded-xl text-sm transition"
                >
                  {userPlan === 'extended'
                    ? 'Current Plan'
                    : upgradingTier === 'extended'
                    ? 'Activating...'
                    : 'Choose Extended (PKR 400)'}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: SUPABASE AUTHENTICATION PAGE
  // =========================================================================
  if (view === 'auth' || !userProfile) {
    return (
      <div
        className={`${
          theme === 'dark' ? 'dark' : ''
        } min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center items-center p-4 transition-colors`}
      >
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FahmLogo />
              <div>
                <h1 className="text-xl font-extrabold">
                  {authMode === 'login' ? 'Sign in to fahm' : 'Create your fahm account'}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">Understand your taxes</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {themeToggleBtn}
              <button
                onClick={() => setView('home')}
                className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center gap-1 px-2 py-1.5 rounded-lg"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Home
              </button>
            </div>
          </div>

          {authError && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" /> {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === 'signup' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="Zain Ali"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 shadow-sm transition"
            >
              <Lock className="w-4 h-4" />
              {authLoading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Free Account'}
            </button>
          </form>

          <div className="text-center text-xs text-slate-600 dark:text-slate-400 pt-3 border-t border-slate-100 dark:border-slate-800">
            {authMode === 'login' ? (
              <>
                New to fahm?{' '}
                <button
                  onClick={() => {
                    setAuthMode('signup');
                    setAuthError('');
                  }}
                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                >
                  Create a free account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError('');
                  }}
                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: APP-SHELL WORKSPACE
  // =========================================================================
  const kpiSummary = result?.tax_calculation?.iris_form_114
    ? {
        chargeable: result.tax_calculation.iris_form_114.code_920000_total_tax_chargeable,
        deducted: result.tax_calculation.iris_form_114.code_920100_total_tax_deducted_wht,
        payable: result.tax_calculation.iris_form_114.code_9203_admitted_tax_payable,
        refundable: result.tax_calculation.iris_form_114.code_9210_refundable_tax,
      }
    : result?.tax_calculation?.summary;

  return (
    <div
      className={`${
        theme === 'dark' ? 'dark' : ''
      } min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors`}
    >
      {/* LEFT SIDEBAR RAIL */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 no-print z-20">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button onClick={() => setView('home')} className="flex items-center gap-2.5 text-left">
            <FahmLogo size="sm" />
            <div>
              <span className="text-base font-extrabold tracking-tight block leading-none">fahm</span>
              <span className="text-[10px] text-slate-400 font-medium">Understand your taxes</span>
            </div>
          </button>
          <span
            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md ${
              isPaid
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {userPlan}
          </span>
        </div>

        <div className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto">
          {isAdmin ? (
            <div className="px-3 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2.5">
              <Server className="w-4 h-4" /> Admin Statutory Portal
            </div>
          ) : (
            <>
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                Workspace
              </p>
              <button
                onClick={() => setWorkspaceSection('wizard')}
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition ${
                  workspaceSection === 'wizard'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Calculator className="w-4 h-4" /> Return Preparation
                </span>
                <span className="text-[10px] opacity-80">Step {step}/4</span>
              </button>

              <button
                onClick={() => setWorkspaceSection('tips_vault')}
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition ${
                  workspaceSection === 'tips_vault'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Lightbulb className="w-4 h-4" /> Legal Tax Tips
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                  {savedTipsBundle.tips?.length || 1}
                </span>
              </button>

              <button
                onClick={() => setWorkspaceSection('history')}
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between transition ${
                  workspaceSection === 'history'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <History className="w-4 h-4" /> Filing History
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                  {recentReturns.length}
                </span>
              </button>
            </>
          )}

          {/* Active Session Context Card */}
          {!isAdmin && (
            <div className="pt-6 space-y-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Active Return Context
                </p>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tax Year</span>
                  <span className="font-bold">{profile.tax_year}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Required Tier</span>
                  <span className="font-bold capitalize">
                    {neededTier} ({neededTier === 'extended' ? 'PKR 400' : 'PKR 200'})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Revisions Left</span>
                  <span className="font-bold tabular-nums">{hasRevisionRemaining ? '1 of 1' : '0 of 1'}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setConsultantModalOpen(true)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-emerald-500 flex items-center justify-center gap-1.5 transition"
              >
                <MessageSquareWarning className="w-3.5 h-3.5 text-emerald-600" /> Ask / Escalate to Consultant
              </button>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          {!isAdmin && userPlan === 'free' && (
            <button
              onClick={() => handleSubscribeTier(neededTier)}
              disabled={Boolean(upgradingTier)}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition"
            >
              <Crown className="w-3.5 h-3.5" />
              {upgradingTier
                ? 'Activating...'
                : `Unlock ${neededTier === 'extended' ? 'Extended (PKR 400)' : 'Standard (PKR 200)'}`}
            </button>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="truncate">
              <p className="text-xs font-bold truncate">{userProfile.full_name || 'Taxpayer'}</p>
              <p className="text-[11px] text-slate-400 truncate">{userProfile.email}</p>
            </div>
            <button
              onClick={handleLogout}
              title="Logout"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-600 transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-10 h-16 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3">
            <button onClick={() => setView('home')} className="lg:hidden" title="Homepage">
              <FahmLogo size="sm" />
            </button>
            <div>
              <h1 className="text-sm sm:text-base font-extrabold">
                {isAdmin
                  ? 'Statutory & RAG Configuration'
                  : workspaceSection === 'wizard'
                  ? 'FBR Return Preparation Studio'
                  : workspaceSection === 'tips_vault'
                  ? 'Legal Tax-Saving Suggestions'
                  : 'Filing History & Saved Returns'}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
                Fahm prepares &amp; explains your return — you submit on FBR IRIS.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setView('home')}
              className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-600 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 transition"
            >
              Homepage <ArrowUpRight className="w-3.5 h-3.5" />
            </button>

            {themeToggleBtn}

            <button
              onClick={handleLogout}
              title="Logout"
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* CONSULTANT ESCALATION MODAL */}
        {consultantModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
            <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold">Escalate to Fahm Tax Consultant</h3>
                <button
                  onClick={() => setConsultantModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Found an extraction discrepancy or need help with an unusual income source? Part-time tax consultants review flagged cases and refine our rules.
              </p>
              {consultantMsg ? (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
                  {consultantMsg}
                </div>
              ) : (
                <form onSubmit={handleConsultantEscalation} className="space-y-3">
                  <textarea
                    rows={4}
                    required
                    placeholder="Describe the document, figure, or tax question..."
                    value={consultantNotes}
                    onChange={(e) => setConsultantNotes(e.target.value)}
                    className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl p-3 text-xs focus:outline-none focus:border-emerald-600"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConsultantModalOpen(false)}
                      className="text-xs font-semibold px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="text-xs font-bold px-4 py-2 rounded-xl bg-emerald-600 text-white"
                    >
                      Send to Consultant
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* WORKSPACE BODY */}
        {isAdmin ? (
          <main className="max-w-4xl w-full mx-auto px-4 sm:px-8 py-8 space-y-6">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">Backend AI &amp; Statutory Configuration</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Gemini handles document extraction; deterministic Python calculates tax; Groq RAG proposes statutory savings.
                  </p>
                </div>
                <span className="text-xs font-semibold bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 px-3 py-1 rounded-full">
                  {adminData?.llm_engine || 'Active'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-emerald-600" /> Indexed Income Tax Ordinance &amp; Finance Acts
                  </h3>
                  <p className="text-xs text-slate-500">Updated every June budget cycle.</p>
                </div>
                <label className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl cursor-pointer">
                  + Upload Finance Bill PDF
                  <input type="file" accept=".pdf" onChange={handleAdminLawUpload} className="hidden" />
                </label>
              </div>
              {lawUploadMsg && <p className="text-xs font-semibold text-emerald-700">{lawUploadMsg}</p>}
            </div>
          </main>
        ) : workspaceSection === 'history' ? (
          /* FILING HISTORY */
          <main className="max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 space-y-6">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-extrabold">Filing History &amp; Saved Returns</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Each paid subscription covers 1 return, wealth statement, and 1 revision/amendment per tax year.
                </p>
              </div>
              <button
                onClick={() => {
                  setIsRevisedReturn(false);
                  setReturnActionMsg('');
                  setStep(1);
                  setWorkspaceSection('wizard');
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Prepare Return
              </button>
            </div>

            {recentReturns.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 p-12 rounded-2xl border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <FolderOpen className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm font-bold">No saved or finalized returns yet</p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4">
                {recentReturns.map((ret, idx) => {
                  const isFiled = ret.status === 'filed';
                  const yearRevisions = recentReturns.filter(
                    (r) => r.tax_year === ret.tax_year && r.status === 'filed' && r.is_revised
                  ).length;
                  return (
                    <div
                      key={ret.id || idx}
                      className={`bg-white dark:bg-slate-900 p-5 rounded-2xl border space-y-4 ${
                        isFiled ? 'border-emerald-300 dark:border-emerald-800' : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {ret.tax_year}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                              isFiled
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {isFiled ? 'FINALIZED' : 'DRAFT'}
                          </span>
                          {ret.is_revised && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300">
                              REVISION (1/1 USED)
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {new Date(ret.filed_at || ret.created_at || Date.now()).toLocaleDateString()}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-[11px] text-slate-500">Tax Chargeable</p>
                          <p className="text-base font-extrabold tabular-nums">
                            {formatPKR(ret.total_tax_chargeable)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500">Admitted Payable</p>
                          <p className="text-base font-extrabold text-emerald-600 tabular-nums">
                            {formatPKR(ret.admitted_tax_payable)}
                          </p>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                        <button
                          onClick={() => handleLoadHistoryReturn(ret)}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isFiled ? 'View Prepared Return' : 'Resume Draft'}
                        </button>

                        {isFiled && yearRevisions < 1 && (
                          <button
                            onClick={() => {
                              setProfile((prev) => ({ ...prev, tax_year: ret.tax_year }));
                              setIsRevisedReturn(true);
                              setStep(1);
                              setWorkspaceSection('wizard');
                            }}
                            className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Use 1 Included Revision
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </main>
        ) : workspaceSection === 'tips_vault' ? (
          /* LEGAL TAX TIPS VAULT */
          <main className="max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 space-y-6">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-extrabold">
                  {isPaid ? 'Personalised Legal Tax-Saving Suggestions' : 'Free Tier Tax-Saving Tip'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isPaid
                    ? 'Grounded in the Income Tax Ordinance 2001 & Finance Act via Groq RAG.'
                    : 'Free users receive 1 generic statutory tip. Subscribe to Standard (PKR 200/yr) or Extended (PKR 400/yr) for personalised suggestions through the year.'}
                </p>
              </div>
              <button
                onClick={() => setWorkspaceSection('wizard')}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl"
              >
                Open Return Studio
              </button>
            </div>

            <div className="space-y-4">
              {(savedTipsBundle.tips || [GENERIC_FREE_TIP]).map((tip, idx) => (
                <div
                  key={tip.id || idx}
                  className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4"
                >
                  <div className="max-w-2xl space-y-1.5">
                    <span className="inline-block text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-md">
                      {tip.section}
                    </span>
                    <h4 className="font-bold text-base">{tip.title}</h4>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{tip.explanation}</p>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 px-4 py-3 rounded-xl text-right">
                    <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      Estimated Legal Saving
                    </p>
                    <p className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatPKR(tip.estimated_pkr_saved)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </main>
        ) : (
          /* 4-STEP RETURN PREPARATION STUDIO */
          <main className="max-w-5xl w-full mx-auto px-4 sm:px-8 py-8 space-y-6">
            {/* Step Progress Rail */}
            <div className="bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2 no-print">
              {[
                { num: 1, label: 'Income Profile' },
                { num: 2, label: 'Documents' },
                { num: 3, label: 'Verify Figures' },
                { num: 4, label: 'Pre-Filled IRIS' },
              ].map((item) => {
                const isActive = step === item.num;
                const isDone = step > item.num;
                return (
                  <button
                    key={item.num}
                    onClick={() => (item.num < 4 || result) && setStep(item.num)}
                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition text-left ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : isDone
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : isDone
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isDone ? <Check className="w-3.5 h-3.5" /> : item.num}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* STEP 1: INCOME PROFILE & TIER MATCHING */}
            {step === 1 && (
              <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-7">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                  <div>
                    <h2 className="text-xl font-extrabold">Configure Your Individual Tax Profile</h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      Select your income sources (individual returns only; business income is out of scope).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      value={profile.tax_year}
                      onChange={(e) => updateField('tax_year', e.target.value)}
                      className="border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950"
                    >
                      <option value="TY2026">Tax Year 2026 (1 Jul 2025 – 30 Jun 2026)</option>
                      <option value="TY2027">Tax Year 2027 (1 Jul 2026 – 30 Jun 2027)</option>
                      <option value="TY2028">Tax Year 2028 (1 Jul 2027 – 30 Jun 2028)</option>
                    </select>
                    <label className="flex items-center gap-2 text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={profile.is_active_filer}
                        onChange={(e) => updateField('is_active_filer', e.target.checked)}
                        className="accent-emerald-600"
                      />
                      Active Filer (ATL)
                    </label>
                  </div>
                </div>

                {/* ALREADY-FILED & 1-REVISION CHECK */}
                {filedReturnForSelectedYear && (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3 max-w-xl">
                      <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-amber-950 dark:text-amber-200">
                          {profile.tax_year} Return Already Finalized
                        </p>
                        <p className="text-xs text-amber-900/80 dark:text-amber-300/80">
                          {hasRevisionRemaining
                            ? 'Your subscription includes 1 revision/amendment if new documents are supplied.'
                            : 'You have already used your 1 included revision for this tax year. Escalate to a consultant for further changes.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadHistoryReturn(filedReturnForSelectedYear)}
                        className="text-xs font-semibold bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 px-3.5 py-2 rounded-xl flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" /> View Return
                      </button>

                      {hasRevisionRemaining ? (
                        <button
                          type="button"
                          onClick={() => setIsRevisedReturn((prev) => !prev)}
                          className={`text-xs font-bold px-3.5 py-2 rounded-xl flex items-center gap-1.5 ${
                            isRevisedReturn
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          }`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {isRevisedReturn ? 'Revision Mode Active (1/1)' : 'Use 1 Included Revision'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConsultantModalOpen(true)}
                          className="text-xs font-bold px-3.5 py-2 rounded-xl bg-slate-900 text-white"
                        >
                          Contact Consultant
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* TIER INDICATOR BANNER */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="text-slate-500">Applicable Fahm Tier for Selected Sources: </span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {neededTier === 'extended'
                        ? 'Extended Tier — PKR 400 / year (Rental, Agricultural, or Combined Income)'
                        : 'Standard Tier — PKR 200 / year (Salaried or Single-Source Freelancer)'}
                    </strong>
                  </div>
                  {needsUpgradeToExtended && (
                    <button
                      onClick={() => handleSubscribeTier('extended')}
                      className="bg-emerald-600 text-white font-bold px-3.5 py-1.5 rounded-lg"
                    >
                      Upgrade to Extended (PKR 400)
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    1. Individual Income Streams
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-4">
                    {[
                      {
                        key: 'has_salary',
                        icon: Briefcase,
                        title: 'Salaried Employment (Standard — PKR 200)',
                        desc: 'Monthly salary from an employer (Section 12).',
                      },
                      {
                        key: 'has_freelance',
                        icon: Sparkles,
                        title: 'Freelancing / IT Exports (Standard — PKR 200)',
                        desc: 'Foreign IT remittances (Sec 154A) or local freelance income.',
                      },
                      {
                        key: 'has_rental',
                        icon: Home,
                        title: 'Rental Income from Property (Extended — PKR 400)',
                        desc: 'Rent from residential or commercial property (Section 15).',
                      },
                      {
                        key: 'has_agri',
                        icon: Sprout,
                        title: 'Agricultural Income (Extended — PKR 400)',
                        desc: 'Federal return aspects only (Sec 41); provincial agri tax is out of scope.',
                      },
                    ].map((src) => {
                      const Icon = src.icon;
                      const active = profile[src.key];
                      return (
                        <label
                          key={src.key}
                          className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3.5 ${
                            active
                              ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/25'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(e) => updateField(src.key, e.target.checked)}
                            className="mt-1 accent-emerald-600"
                          />
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <Icon
                                className={`w-4 h-4 ${
                                  active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                                }`}
                              />
                              <p className="font-bold text-sm">{src.title}</p>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{src.desc}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {profile.has_freelance && (
                  <label className="flex items-center gap-3 text-xs font-semibold text-emerald-950 dark:text-emerald-200 bg-emerald-50/80 dark:bg-emerald-950/50 p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={profile.pseb_registered}
                      onChange={(e) => updateField('pseb_registered', e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>
                      Registered with <strong>PSEB</strong> (qualifies for <strong>0.25%</strong> export tax rate under Sec 154A instead of 1.0%).
                    </span>
                  </label>
                )}

                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    2. Wealth Statement Reconciliation Context (Form 116)
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <label
                      className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3.5 ${
                        profile.has_prior_return
                          ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/25'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={profile.has_prior_return}
                        onChange={(e) => updateField('has_prior_return', e.target.checked)}
                        className="mt-1 accent-emerald-600"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <FileCheck2 className="w-4 h-4 text-emerald-600" />
                          <p className="font-bold text-sm">I have last year&apos;s FBR Tax Return</p>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                          Extracts previous Closing Net Assets as this year&apos;s Opening Wealth.
                        </p>
                      </div>
                    </label>

                    <label
                      className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3.5 ${
                        profile.has_property_transaction
                          ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/25'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={profile.has_property_transaction}
                        onChange={(e) => updateField('has_property_transaction', e.target.checked)}
                        className="mt-1 accent-emerald-600"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <Landmark className="w-4 h-4 text-emerald-600" />
                          <p className="font-bold text-sm">I bought or sold Property / Assets</p>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                          Includes Section 236C / 236K advance tax paid at transfer.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    onClick={() => setStep(2)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-6 py-3 rounded-xl flex items-center gap-2 shadow-sm transition"
                  >
                    Continue to Documents <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: DOCUMENT UPLOAD + FREE SIMULATED PREVIEW VS PAID EXTRACTION */}
            {step === 2 && (
              <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6">
                <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                  <h2 className="text-xl font-extrabold">Upload Your Tax Documents ({profile.tax_year})</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {isPaid
                      ? 'Your Gemini API document extraction is active. Source PDFs are deleted once you confirm your figures.'
                      : 'Privacy Notice: Free-tier uploads are NOT processed by AI, NOT extracted, and NOT stored. You can view a simulated preview or subscribe to extract your real documents.'}
                  </p>
                </div>

                {!isPaid && (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 max-w-xl">
                      <p className="text-xs font-bold text-amber-950 dark:text-amber-200">
                        You are on the Free Tier (Simulated Preview Only)
                      </p>
                      <p className="text-xs text-amber-900/80 dark:text-amber-300/80">
                        To extract your actual PDFs with Gemini API, calculate your return, and unlock the IRIS guide, activate{' '}
                        <strong>
                          {neededTier === 'extended' ? 'Extended (PKR 400/yr)' : 'Standard (PKR 200/yr)'}
                        </strong>
                        .
                      </p>
                    </div>
                    <button
                      onClick={() => handleSubscribeTier(neededTier)}
                      disabled={Boolean(upgradingTier)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl shrink-0"
                    >
                      {upgradingTier
                        ? 'Activating...'
                        : `Subscribe (${neededTier === 'extended' ? 'PKR 400' : 'PKR 200'}/yr)`}
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-3">
                  {requiredDocs.map((doc, idx) => (
                    <div
                      key={doc.id}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start gap-3"
                    >
                      <span className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <div>
                        <p className="text-xs font-bold">{doc.title}</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{doc.why}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <label className="border-2 border-dashed border-emerald-300 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/20 hover:bg-emerald-50/70 rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition">
                  <div className="p-3 rounded-2xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 mb-3">
                    <Upload className="w-7 h-7" />
                  </div>
                  <span className="font-bold text-sm text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                    <Plus className="w-4 h-4" />
                    {statementFiles.length > 0 ? 'Add More PDFs' : 'Select Financial PDFs'}
                  </span>
                  <span className="text-xs text-slate-500 mt-1 text-center max-w-md">
                    Bank Statements, Salary Certificates, Mobile/Utility WHT Certs, PRC Slips, or Prior Returns
                  </span>
                  <input type="file" accept=".pdf" multiple onChange={handleAddFiles} className="hidden" />
                </label>

                {statementFiles.length > 0 && (
                  <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold">
                        Selected Documents ({statementFiles.length} PDF{statementFiles.length > 1 ? 's' : ''})
                      </p>
                      <button
                        type="button"
                        onClick={() => setStatementFiles([])}
                        className="text-xs font-semibold text-red-600 hover:underline flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Clear
                      </button>
                    </div>

                    <div className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                      {statementFiles.map((f, idx) => (
                        <div
                          key={`${f.name}-${f.size}-${idx}`}
                          className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center gap-2.5 truncate pr-2">
                            <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span className="font-semibold truncate">{f.name}</span>
                            <span className="text-slate-400 shrink-0">({(f.size / 1024).toFixed(0)} KB)</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    onClick={() => setStep(1)}
                    className="text-slate-600 dark:text-slate-400 font-semibold text-sm px-4 py-2 rounded-xl flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => {
                        setIsSimulatedPreview(false);
                        setExtractedKeys([]);
                        setExtractionSummary('');
                        setStep(3);
                      }}
                      className="text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-4 py-3 rounded-xl"
                    >
                      Enter Figures Manually
                    </button>

                    {isPaid ? (
                      <button
                        onClick={handleExtractDocs}
                        disabled={loading || statementFiles.length === 0}
                        className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold px-6 py-3 rounded-xl flex items-center gap-2 shadow-sm transition"
                      >
                        <Sparkles className="w-4 h-4" />
                        {loading ? 'Extracting via Gemini API...' : `Extract ${statementFiles.length} PDF(s)`}
                      </button>
                    ) : (
                      <button
                        onClick={handleRunSimulatedFreePreview}
                        className="bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-semibold px-5 py-3 rounded-xl flex items-center gap-2 transition"
                      >
                        <Eye className="w-4 h-4 text-emerald-400" /> View Simulated Extraction Preview (Free)
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: VERIFY & EDIT FIGURES */}
            {step === 3 && (
              <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                  <div>
                    <h2 className="text-xl font-extrabold">Verify &amp; Confirm Your Figures ({profile.tax_year})</h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      Confirm every number below before our deterministic Python tax engine computes your return.
                    </p>
                  </div>

                  {extractedKeys.length > 0 && (
                    <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-semibold">
                      {[
                        ['all', 'All Fields'],
                        ['extracted', `Pre-Filled (${extractedKeys.length})`],
                        ['missing', 'Manual'],
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStep3Filter(key)}
                          className={`px-3 py-1.5 rounded-lg transition ${
                            step3Filter === key
                              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {extractionSummary && (
                  <div
                    className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${
                      isSimulatedPreview
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                        : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>{extractionSummary}</div>
                  </div>
                )}

                {(!isPaid || needsUpgradeToExtended) && (
                  <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-600 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 max-w-xl">
                      <p className="text-sm font-extrabold text-emerald-950 dark:text-emerald-200">
                        {needsUpgradeToExtended
                          ? 'Upgrade to Extended (PKR 400/year) for Multi-Source / Rental / Agri Returns'
                          : `Subscribe to ${
                              neededTier === 'extended' ? 'Extended (PKR 400/year)' : 'Standard (PKR 200/year)'
                            } to Calculate & Prepare Your Return`}
                      </p>
                      <p className="text-xs text-emerald-900/80 dark:text-emerald-300/80">
                        Includes deterministic Form 114(1) &amp; Form 116 preparation, step-by-step IRIS guide, 1 revision, and personalised tax-saving tips.
                      </p>
                    </div>
                    <button
                      onClick={() => handleSubscribeTier(neededTier)}
                      disabled={Boolean(upgradingTier)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-5 py-3 rounded-xl shadow-sm"
                    >
                      {upgradingTier
                        ? 'Activating...'
                        : `Unlock ${neededTier === 'extended' ? 'Extended — PKR 400' : 'Standard — PKR 200'}`}
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
                  </div>
                )}

                <div className="grid md:grid-cols-2 gap-6">
                  {profile.has_salary && (
                    <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-3.5">
                      <h3 className="font-bold text-sm flex items-center gap-2">
                        <Briefcase className="w-4 h-4 text-emerald-600" /> Salaried Income &amp; Employer WHT
                      </h3>
                      {renderNumericField('Annual Gross Salary', 'annual_salary', 'IRIS Code 1000 (Sec 12)')}
                      {renderNumericField('Tax Deducted by Employer (Sec 149)', 'wht_salary_sec149', 'IRIS Code 920100')}
                    </div>
                  )}

                  {profile.has_freelance && (
                    <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-3.5">
                      <h3 className="font-bold text-sm flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-emerald-600" /> Freelance &amp; IT Exports (Sec 154A)
                      </h3>
                      {renderNumericField('Foreign IT Export Remittances', 'freelance_export_income', 'IRIS Code 640001')}
                      {renderNumericField('Tax Withheld by Bank on PRC', 'wht_freelance_sec154a', '0.25% PSEB / 1% Non-PSEB')}
                      {renderNumericField('Local Pakistani Freelance Income', 'freelance_local_income')}
                    </div>
                  )}

                  {profile.has_rental && (
                    <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-3.5">
                      <h3 className="font-bold text-sm flex items-center gap-2">
                        <Home className="w-4 h-4 text-emerald-600" /> Rental Property Income (Sec 15)
                      </h3>
                      {renderNumericField('Annual Gross Rent Received', 'annual_rental_income', '20% repair deduction auto-applied')}
                      {renderNumericField('Provincial Property Tax Paid', 'property_tax_paid')}
                    </div>
                  )}

                  {profile.has_agri && (
                    <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-3.5">
                      <h3 className="font-bold text-sm flex items-center gap-2">
                        <Sprout className="w-4 h-4 text-emerald-600" /> Agricultural Income (Sec 41)
                      </h3>
                      {renderNumericField('Annual Agricultural Income (Exempt)', 'agricultural_income', 'IRIS Code 6100')}
                    </div>
                  )}

                  <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-3.5">
                    <h3 className="font-bold text-sm flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-emerald-600" /> Opening Wealth &amp; Bank Profit
                    </h3>
                    {renderNumericField('Net Assets on June 30 Last Year', 'opening_wealth', 'IRIS Form 116 Code 703001')}
                    {renderNumericField('Annual Bank Profit / Savings Return', 'bank_profit_income')}
                  </div>

                  {profile.has_property_transaction && (
                    <div className="p-5 rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/20 space-y-3.5">
                      <h3 className="font-bold text-amber-950 dark:text-amber-300 text-sm">
                        Property / Asset Sale &amp; Purchase
                      </h3>
                      {renderNumericField('Property Purchased Value', 'property_purchase_value')}
                      {renderNumericField('Property Sold Proceeds', 'property_sale_proceeds')}
                      {renderNumericField('Original Cost of Sold Asset', 'property_sale_cost_basis')}
                      {renderNumericField('Advance Tax Paid (Sec 236C / 236K)', 'wht_property_sec236c_236k')}
                    </div>
                  )}
                </div>

                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-3.5">
                  <h3 className="font-bold text-sm">Annual Personal &amp; Household Expenses (Form 116 Outflows)</h3>
                  <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                    {renderNumericField('Household & Groceries', 'expense_household_groceries')}
                    {renderNumericField('Electricity, Gas & Internet', 'expense_utilities_bills')}
                    {renderNumericField('House Rent Paid', 'expense_rent_paid')}
                    {renderNumericField('Fuel & Travel', 'expense_travel_fuel')}
                    {renderNumericField('Education & Medical', 'expense_education_medical')}
                    {renderNumericField('Other Personal Spending', 'expense_other_personal')}
                  </div>
                </div>

                <div className="p-5 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3.5">
                  <h3 className="font-bold text-emerald-950 dark:text-emerald-300 text-sm">
                    Zakat, Tax Credits (Sec 61 / 63) &amp; Mobile / Utility / Bank WHT
                  </h3>
                  <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                    {renderNumericField('Zakat Paid (Sec 60)', 'zakat_paid')}
                    {renderNumericField('Approved Donations (Sec 61)', 'charitable_donations')}
                    {renderNumericField('VPS Pension Contribution (Sec 63)', 'pension_contribution')}
                    {renderNumericField('Bank Profit WHT (Sec 151)', 'wht_bank_profit_sec151')}
                    {renderNumericField('Mobile & Utility Bills WHT (Sec 236)', 'wht_telecom_sec236')}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    onClick={() => setStep(2)}
                    className="text-slate-600 dark:text-slate-400 font-semibold text-sm px-4 py-2 rounded-xl flex items-center gap-1.5"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back to Documents
                  </button>
                  <button
                    onClick={handleAnalyze}
                    disabled={loading || !isPaid || needsUpgradeToExtended}
                    className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold px-6 py-3 rounded-xl flex items-center gap-2 shadow-sm transition"
                  >
                    <Calculator className="w-4 h-4" />
                    {loading ? 'Calculating via Python Tax Engine...' : 'Calculate Return & Prepare IRIS Guide'}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 4: PREPARED RETURN, WEALTH STATEMENT & IRIS WALKTHROUGH */}
            {step === 4 && result && kpiSummary && (
              <div className="space-y-6">
                {/* ACTION BAR */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 no-print">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-extrabold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                      {result.tax_calculation.tax_year}
                    </span>
                    {filedReturnForSelectedYear && !isRevisedReturn ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 px-3 py-1 rounded-lg">
                        <BadgeCheck className="w-4 h-4" /> Finalized
                      </span>
                    ) : isRevisedReturn ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/70 border border-purple-200 dark:border-purple-800 px-3 py-1 rounded-lg">
                        <RotateCcw className="w-3.5 h-3.5" /> Revision (1/1)
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">Draft Return</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setStep(3)}
                      className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 px-3.5 py-2 rounded-xl flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Numbers
                    </button>

                    {!isSelectedYearLocked && (
                      <button
                        onClick={handleSaveReturnDraft}
                        disabled={savingReturn}
                        className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-4 py-2 rounded-xl flex items-center gap-1.5"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingReturn ? 'Saving...' : 'Save Draft'}
                      </button>
                    )}

                    {isSelectedYearLocked ? (
                      hasRevisionRemaining && (
                        <button
                          onClick={() => setIsRevisedReturn(true)}
                          className="text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 px-4 py-2 rounded-xl flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Use 1 Included Revision
                        </button>
                      )
                    ) : (
                      <button
                        onClick={() => setConfirmFinalizeOpen(true)}
                        disabled={finalizingReturn}
                        className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl flex items-center gap-1.5"
                      >
                        <BadgeCheck className="w-4 h-4" />
                        {finalizingReturn ? 'Finalizing...' : 'Finalize Return'}
                      </button>
                    )}
                  </div>
                </div>

                {confirmFinalizeOpen && (
                  <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-600 flex flex-wrap items-center justify-between gap-4 no-print">
                    <div className="space-y-1 max-w-xl">
                      <p className="text-sm font-extrabold text-emerald-950 dark:text-emerald-200">
                        Finalize {profile.tax_year} Return?
                      </p>
                      <p className="text-xs text-emerald-900/80 dark:text-emerald-300/80">
                        This locks {profile.tax_year} in your history (with 1 revision still available if new documents arrive). Remember to enter these values on FBR IRIS to submit.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        onClick={() => setConfirmFinalizeOpen(false)}
                        className="text-xs font-semibold px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleFinalizeReturn}
                        disabled={finalizingReturn}
                        className="text-xs font-bold px-4 py-2 rounded-xl bg-emerald-600 text-white"
                      >
                        Confirm &amp; Finalize
                      </button>
                    </div>
                  </div>
                )}

                {returnActionMsg && (
                  <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between gap-3 no-print">
                    <span>{returnActionMsg}</span>
                    <button onClick={() => setWorkspaceSection('history')} className="underline font-bold shrink-0">
                      Filing History →
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2 no-print">
                    <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
                  </div>
                )}

                <div className="grid sm:grid-cols-3 gap-4">
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-500">Total Tax Chargeable</p>
                    <p className="text-2xl sm:text-3xl font-extrabold mt-1.5 tabular-nums">
                      {formatPKR(kpiSummary.chargeable)}
                    </p>
                    <p className="text-[11px] font-medium text-emerald-600 mt-1.5">
                      Deterministic Python Engine
                    </p>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-500">Total WHT / Advance Tax Paid</p>
                    <p className="text-2xl sm:text-3xl font-extrabold text-emerald-600 mt-1.5 tabular-nums">
                      {formatPKR(kpiSummary.deducted)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1.5">Adjusted against liability</p>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-500">
                      {kpiSummary.refundable > 0 ? 'Excess Tax Credit / Refundable' : 'Admitted Tax Payable (PSID)'}
                    </p>
                    <p className="text-2xl sm:text-3xl font-extrabold text-emerald-600 mt-1.5 tabular-nums">
                      {kpiSummary.refundable > 0 ? formatPKR(kpiSummary.refundable) : formatPKR(kpiSummary.payable)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1.5">Submit directly on FBR IRIS</p>
                  </div>
                </div>

                <div className="bg-slate-900 text-slate-100 p-5 rounded-2xl border border-slate-800">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="font-bold text-white text-sm">Plain-Language Return Summary</h3>
                      <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                        {result.guidance.ai_tax_advisor_summary}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                  <div className="flex gap-1.5 bg-slate-200/80 dark:bg-slate-800 p-1 rounded-xl">
                    {[
                      ['form', 'Pre-Filled IRIS Form 114(1) & 116'],
                      ['guide', 'Step-by-Step IRIS Filing Guide'],
                      ['tips', `Legal Tax-Saving Suggestions (${result.tax_calculation.potential_savings?.length || 1})`],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setActiveTab(key)}
                        className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
                          activeTab === key
                            ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={() => window.print()}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center gap-1.5 transition"
                  >
                    <Printer className="w-4 h-4" /> Print / Save PDF
                  </button>
                </div>

                {/* TAB 1: PRE-FILLED IRIS FORM */}
                {activeTab === 'form' && result.tax_calculation.iris_form_114 && (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-300 dark:border-slate-800 overflow-hidden">
                    <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
                      <div>
                        <h3 className="font-bold">PRE-FILLED FBR IRIS RETURN — FORM 114(1) &amp; WEALTH FORM 116</h3>
                        <p className="text-xs text-slate-400">
                          Copy each figure into the matching IRIS field code below and submit on iris.fbr.gov.pk
                        </p>
                      </div>
                      <span className="text-xs bg-emerald-600 px-2.5 py-1 rounded-md font-semibold">
                        {result.tax_calculation.tax_year}
                      </span>
                    </div>
                    <div className="p-6 space-y-6 overflow-x-auto">
                      <table className="w-full text-sm border-collapse">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-950 text-left text-xs text-slate-600 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800">
                            <th className="py-2.5 px-3">IRIS Code</th>
                            <th className="py-2.5 px-3">Description / Statutory Head</th>
                            <th className="py-2.5 px-3 text-right">Amount (PKR)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {[
                            ['1000', 'Income from Salary (Section 12)', result.tax_calculation.iris_form_114.code_1000_salary],
                            ['2000', 'Gross Rent from Property (Section 15)', result.tax_calculation.iris_form_114.code_2000_property_gross],
                            ['2031', 'Less: 1/5th (20%) Repair Allowance (Section 15A)', -result.tax_calculation.iris_form_114.code_2031_repair_allowance_20pct],
                            ['2099', 'Net Income from Property', result.tax_calculation.iris_form_114.code_2099_property_net],
                            ['4000', 'Capital Gain on Immovable Property (Section 37)', result.tax_calculation.iris_form_114.code_4000_capital_gain_property_sec37],
                            ['640001', 'IT / Software Export Receipts (Section 154A FTR)', result.tax_calculation.iris_form_114.code_640001_freelance_export_154a],
                            ['6100', 'Agricultural Income — Exempt (Section 41)', result.tax_calculation.iris_form_114.code_6100_agricultural_exempt_sec41],
                            ['9000', 'Less: Zakat Paid (Section 60)', -result.tax_calculation.iris_form_114.code_9000_zakat_deduction_sec60],
                            ['9100', 'Total Normal Taxable Income', result.tax_calculation.iris_form_114.code_9100_normal_taxable_income],
                            ['9200', 'Normal Income Tax (Slab Rate)', result.tax_calculation.iris_form_114.code_9200_normal_income_tax],
                            ['9301', 'Less: Tax Credit on Donations (Section 61)', -result.tax_calculation.iris_form_114.code_9301_tax_credit_donations_sec61],
                            ['9302', 'Less: Tax Credit on Pension Fund (Section 63)', -result.tax_calculation.iris_form_114.code_9302_tax_credit_pension_sec63],
                            ['9201', 'Final Tax on IT Exports (Section 154A)', result.tax_calculation.iris_form_114.code_9201_export_tax_154a],
                            ['9204', 'Capital Gains Tax on Property (Section 37)', result.tax_calculation.iris_form_114.code_9204_capital_gains_tax],
                            ['920000', 'Total Tax Chargeable', result.tax_calculation.iris_form_114.code_920000_total_tax_chargeable],
                            ['920100', 'Less: Withholding / Advance Tax Deducted', -result.tax_calculation.iris_form_114.code_920100_total_tax_deducted_wht],
                          ].map(([code, desc, val]) => (
                            <tr key={code}>
                              <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{code}</td>
                              <td className="py-2.5 px-3">{desc}</td>
                              <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{formatPKR(val)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {result.tax_calculation.iris_wealth_form_116 && (
                        <table className="w-full text-sm border-collapse">
                          <thead>
                            <tr className="bg-slate-100 dark:bg-slate-950 text-left text-xs text-slate-600 dark:text-slate-400 border-y border-slate-200 dark:border-slate-800">
                              <th className="py-2.5 px-3">Wealth Code</th>
                              <th className="py-2.5 px-3">Form 116 Wealth Statement Reconciliation</th>
                              <th className="py-2.5 px-3 text-right">Amount (PKR)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {[
                              ['703001', 'Net Assets Previous Year (Opening Wealth)', result.tax_calculation.iris_wealth_form_116.code_703001_opening_wealth],
                              ['7031', 'Add: Total Inflows (Salary + Export + Rent + Agri + Capital Gain)', result.tax_calculation.iris_wealth_form_116.code_7031_total_inflows],
                              ['7089', 'Less: Personal Living Expenses', -result.tax_calculation.iris_wealth_form_116.code_7089_personal_expenses],
                              ['7099', 'Less: Total Outflows (Living Expenses + Taxes + Zakat)', -result.tax_calculation.iris_wealth_form_116.code_7099_total_outflows],
                              ['7010', 'Memo: Immovable Property Purchased During Year', result.tax_calculation.iris_wealth_form_116.code_7010_property_purchased_asset],
                              ['703002', 'Net Assets Current Year (Closing Wealth)', result.tax_calculation.iris_wealth_form_116.code_703002_closing_wealth],
                              ['703003', 'Unreconciled Difference (Must be 0)', 0],
                            ].map(([code, desc, val]) => (
                              <tr key={code}>
                                <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{code}</td>
                                <td className="py-2.5 px-3">{desc}</td>
                                <td className="py-2.5 px-3 text-right font-bold tabular-nums">{formatPKR(val)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 2: STEP-BY-STEP GUIDE */}
                {activeTab === 'guide' && (
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                    <h3 className="text-lg font-bold">Step-by-Step FBR IRIS 2.0 Filing Walkthrough</h3>
                    {result.guidance.step_by_step_guide.map((stepText, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start gap-3"
                      >
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <p className="text-sm">{stepText}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* TAB 3: LEGAL TAX-SAVING SUGGESTIONS */}
                {activeTab === 'tips' && (
                  <div className="space-y-4">
                    {(result.tax_calculation.potential_savings || [GENERIC_FREE_TIP]).map((tip, idx) => (
                      <div
                        key={tip.id || idx}
                        className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4"
                      >
                        <div className="max-w-2xl">
                          <span className="text-xs font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-md">
                            {tip.section}
                          </span>
                          <h4 className="font-bold text-base mt-2">{tip.title}</h4>
                          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{tip.explanation}</p>
                        </div>
                        <div className="bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 px-4 py-3 rounded-xl text-right">
                          <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                            Potential Legal Saving
                          </p>
                          <p className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatPKR(tip.estimated_pkr_saved)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>
        )}
      </div>
      <Analytics />
    </div>
  );
}
