import asyncio
import io
import json
import os
import re
import time
import traceback
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import Body, Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from supabase import Client, create_client

load_dotenv()

# ==============================================================================
# 1. FASTAPI APP & CORS INITIALIZATION
# ==============================================================================
app = FastAPI(
    title="Fahm Tax Engine API",
    description="AI-assisted personal income tax preparation for individual taxpayers in Pakistan.",
    version="1.0.0",
)

allowed_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
frontend_url = os.getenv("FRONTEND_URL")
if frontend_url:
    allowed_origins.append(frontend_url.strip())

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==============================================================================
# 2. ENVIRONMENT VARIABLES & EXTERNAL CLIENTS (SUPABASE, GEMINI, GROQ)
# ==============================================================================
SUPABASE_URL = (
    os.getenv("SUPABASE_URL")
    or os.getenv("VITE_SUPABASE_URL")
    or ""
).strip()

SUPABASE_KEY = (
    os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    or os.getenv("SUPABASE_SERVICE_KEY")
    or os.getenv("SUPABASE_ANON_KEY")
    or os.getenv("VITE_SUPABASE_ANON_KEY")
    or ""
).strip()

GEMINI_API_KEY = (
    os.getenv("GEMINI_API_KEY")
    or os.getenv("gemini_api_key")
    or ""
).strip()

GROQ_API_KEY = (
    os.getenv("GROQ_API_KEY")
    or os.getenv("groq_api_key")
    or ""
).strip()

supabase_admin: Optional[Client] = None
if SUPABASE_URL and SUPABASE_KEY:
    try:
        supabase_admin = create_client(SUPABASE_URL, SUPABASE_KEY)
    except Exception as exc:
        print(f"[STARTUP ERROR] Supabase client failed: {exc}", flush=True)

# Gemini SDK initialization with explicit 25-second timeout so requests never hang
gemini_client = None
legacy_gemini_module = None
if GEMINI_API_KEY:
    try:
        from google import genai as modern_genai
        from google.genai import types as genai_types

        gemini_client = modern_genai.Client(
            api_key=GEMINI_API_KEY,
            http_options=genai_types.HttpOptions(timeout=25_000),
        )
    except Exception:
        try:
            import google.generativeai as legacy_genai

            legacy_genai.configure(api_key=GEMINI_API_KEY, transport="rest")
            legacy_gemini_module = legacy_genai
        except Exception as exc:
            print(f"[STARTUP ERROR] Gemini client failed: {exc}", flush=True)

# Groq SDK initialization
groq_client = None
if GROQ_API_KEY:
    try:
        from groq import Groq

        groq_client = Groq(api_key=GROQ_API_KEY)
    except Exception as exc:
        print(f"[STARTUP ERROR] Groq client failed: {exc}", flush=True)

# Local statutory knowledge base for RAG tax-saving suggestions
LAW_CORPUS_PATH = os.path.join(os.path.dirname(__file__), "statutory_corpus.json")

DEFAULT_STATUTORY_CHUNKS: List[Dict[str, str]] = [
    {
        "section": "Section 60 — Zakat Deduction",
        "title": "Deduct Zakat Paid Under Zakat & Ushr Ordinance",
        "content": "Under Section 60 of the Income Tax Ordinance 2001, a person is entitled to a deductible allowance for the amount of any Zakat paid in a tax year under the Zakat and Ushr Ordinance, 1980, reducing total taxable income directly.",
    },
    {
        "section": "Section 61 — Charitable Donations Tax Credit",
        "title": "Claim Tax Credit on Donations to Approved Non-Profit Organizations",
        "content": "Under Section 61, individuals donating via crossed cheque or digital banking channel to organizations approved under Section 2(36) or listed in the Thirteenth Schedule receive a direct tax credit at their average tax rate on up to 30% of taxable income.",
    },
    {
        "section": "Section 63 — Voluntary Pension System (VPS) Credit",
        "title": "Reduce Tax Liability via SECP-Approved Voluntary Pension Contributions",
        "content": "Under Section 63, Pakistani individuals contributing to an SECP-approved Voluntary Pension System (VPS) fund receive a direct tax credit on contributions up to 20% of taxable income.",
    },
    {
        "section": "Section 154A — IT & IT-Enabled Services Export Regime",
        "title": "Register with PSEB for 0.25% Final Tax Rate on Export Remittances",
        "content": "Under Section 154A, foreign exchange proceeds from exports of computer software, IT services, or IT-enabled services realized through banking channels (PRC) are taxed at 0.25% for PSEB-registered exporters instead of 1.0% for non-registered exporters.",
    },
    {
        "section": "Section 15A — Property Income Repair Allowance",
        "title": "Automatic 1/5th (20%) Repair & Maintenance Allowance on Rental Income",
        "content": "Under Section 15A, when computing income from property chargeable under Section 15, an automatic deduction equal to one-fifth (20%) of the gross rent is allowed for repairs, alongside provincial property tax paid.",
    },
    {
        "section": "Section 236 & Section 151 — Adjustable Advance Withholding Taxes",
        "title": "Adjust Withholding Tax on Mobile Bills, Electricity & Bank Profit",
        "content": "Advance tax withheld by telecom operators (Section 236), electricity providers (Section 235), and banks on profit on debt (Section 151) is adjustable against normal tax liability when supported by annual tax deduction certificates.",
    },
]


def load_statutory_corpus() -> List[Dict[str, str]]:
    if os.path.exists(LAW_CORPUS_PATH):
        try:
            with open(LAW_CORPUS_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, list) and len(data) > 0:
                    return data
        except Exception:
            pass
    return list(DEFAULT_STATUTORY_CHUNKS)


def save_statutory_corpus(chunks: List[Dict[str, str]]) -> None:
    with open(LAW_CORPUS_PATH, "w", encoding="utf-8") as f:
        json.dump(chunks, f, ensure_ascii=False, indent=2)


# ==============================================================================
# 3. AUTHENTICATION & SUBSCRIPTION TIER HELPERS
# ==============================================================================
async def get_current_user(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header.")

    token = authorization.replace("Bearer ", "", 1).strip()
    if not supabase_admin:
        raise HTTPException(
            status_code=500,
            detail="Backend missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in backend/.env.",
        )

    try:
        auth_response = supabase_admin.auth.get_user(token)
        supa_user = getattr(auth_response, "user", None)
        if not supa_user:
            raise HTTPException(status_code=401, detail="Invalid or expired session token.")
    except HTTPException:
        raise
    except Exception as exc:
        traceback.print_exc()
        raise HTTPException(status_code=401, detail=f"Session verification failed: {str(exc)}")

    user_id = supa_user.id
    email = supa_user.email or ""
    meta = getattr(supa_user, "user_metadata", None) or {}
    full_name = meta.get("full_name") or email.split("@")[0]

    try:
        prof_res = supabase_admin.table("profiles").select("*").eq("id", user_id).execute()
        if prof_res.data and len(prof_res.data) > 0:
            profile_row = prof_res.data[0]
            if profile_row.get("plan") == "pro":
                profile_row["plan"] = "standard"
            return profile_row

        new_profile = {
            "id": user_id,
            "email": email,
            "full_name": full_name,
            "plan": "free",
            "role": "taxpayer",
        }
        ins_res = supabase_admin.table("profiles").insert(new_profile).execute()
        if ins_res.data and len(ins_res.data) > 0:
            return ins_res.data[0]
        return new_profile
    except Exception as db_exc:
        print(f"[PROFILE FALLBACK] {db_exc}", flush=True)
        return {
            "id": user_id,
            "email": email,
            "full_name": full_name,
            "plan": "free",
            "role": "taxpayer",
        }


def required_tier_for_profile(profile: Dict[str, Any]) -> str:
    """
    - Standard (PKR 200/yr): Salaried only OR single-income Freelancer only.
    - Extended (PKR 400/yr): Rental, Agricultural, or any combination of income sources.
    """
    has_salary = bool(profile.get("has_salary"))
    has_freelance = bool(profile.get("has_freelance"))
    has_rental = bool(profile.get("has_rental"))
    has_agri = bool(profile.get("has_agri"))

    if has_rental or has_agri:
        return "extended"
    if has_salary and has_freelance:
        return "extended"
    return "standard"


# ==============================================================================
# 4. DETERMINISTIC PYTHON TAX ENGINE (FBR INCOME TAX ORDINANCE 2001)
# ==============================================================================
def compute_salaried_slab_tax(taxable_income: float) -> float:
    """
    Finance Act 2025 (Tax Year 2026: 01 Jul 2025 - 30 Jun 2026) salaried slabs.
    """
    if taxable_income <= 600000:
        return 0.0
    if taxable_income <= 1200000:
        return (taxable_income - 600000) * 0.01
    if taxable_income <= 2200000:
        return 6000.0 + (taxable_income - 1200000) * 0.11
    if taxable_income <= 3200000:
        return 116000.0 + (taxable_income - 2200000) * 0.23
    if taxable_income <= 4100000:
        return 346000.0 + (taxable_income - 3200000) * 0.30
    return 616000.0 + (taxable_income - 4100000) * 0.35


def compute_non_salaried_slab_tax(taxable_income: float) -> float:
    if taxable_income <= 600000:
        return 0.0
    if taxable_income <= 1200000:
        return (taxable_income - 600000) * 0.15
    if taxable_income <= 1600000:
        return 90000.0 + (taxable_income - 1200000) * 0.20
    if taxable_income <= 3200000:
        return 170000.0 + (taxable_income - 1600000) * 0.30
    if taxable_income <= 5600000:
        return 650000.0 + (taxable_income - 3200000) * 0.40
    return 1610000.0 + (taxable_income - 5600000) * 0.45


def calculate_pakistani_tax(profile: Dict[str, Any]) -> Dict[str, Any]:
    tax_year = str(profile.get("tax_year") or "TY2026")
    is_active_filer = bool(profile.get("is_active_filer", True))
    pseb_registered = bool(profile.get("pseb_registered", False))

    salary = float(profile.get("annual_salary") or 0) if profile.get("has_salary") else 0.0
    freelance_export = float(profile.get("freelance_export_income") or 0) if profile.get("has_freelance") else 0.0
    freelance_local = float(profile.get("freelance_local_income") or 0) if profile.get("has_freelance") else 0.0
    rental_gross = float(profile.get("annual_rental_income") or 0) if profile.get("has_rental") else 0.0
    property_tax_paid = float(profile.get("property_tax_paid") or 0) if profile.get("has_rental") else 0.0
    agri_income = float(profile.get("agricultural_income") or 0) if profile.get("has_agri") else 0.0
    bank_profit = float(profile.get("bank_profit_income") or 0)

    prop_purchase = float(profile.get("property_purchase_value") or 0) if profile.get("has_property_transaction") else 0.0
    prop_sale = float(profile.get("property_sale_proceeds") or 0) if profile.get("has_property_transaction") else 0.0
    prop_cost = float(profile.get("property_sale_cost_basis") or 0) if profile.get("has_property_transaction") else 0.0
    capital_gain = max(0.0, prop_sale - prop_cost) if prop_sale > 0 else 0.0

    zakat_paid = float(profile.get("zakat_paid") or 0)
    donations = float(profile.get("charitable_donations") or 0)
    pension = float(profile.get("pension_contribution") or 0)

    # Section 15A Rental Deductions
    repair_allowance = round(rental_gross * 0.20, 2) if rental_gross > 0 else 0.0
    rental_net = max(0.0, rental_gross - repair_allowance - property_tax_paid)

    # Normal Taxable Income (Code 9100) — excludes FTR streams (exports u/s 154A & bank profit u/s 7B)
    gross_normal_income = salary + rental_net + freelance_local
    zakat_deduction = min(zakat_paid, gross_normal_income)
    normal_taxable_income = max(0.0, gross_normal_income - zakat_deduction)

    if normal_taxable_income <= 0:
        normal_income_tax = 0.0
    elif salary > (normal_taxable_income * 0.75):
        normal_income_tax = round(compute_salaried_slab_tax(normal_taxable_income), 2)
    else:
        normal_income_tax = round(compute_non_salaried_slab_tax(normal_taxable_income), 2)

    # Section 61 & 63 Average-Rate Tax Credits
    avg_tax_rate = (normal_income_tax / normal_taxable_income) if normal_taxable_income > 0 else 0.0
    eligible_donations = min(donations, normal_taxable_income * 0.30)
    eligible_pension = min(pension, normal_taxable_income * 0.20)

    credit_donations = round(eligible_donations * avg_tax_rate, 2)
    credit_pension = round(eligible_pension * avg_tax_rate, 2)
    net_normal_tax = max(0.0, normal_income_tax - credit_donations - credit_pension)

    # Section 7B / Section 151 Final Tax on Profit on Debt (15% FTR for filers up to PKR 5M)
    bank_profit_tax_ftr = round(bank_profit * 0.15, 2)

    # Section 154A Final Tax on IT / Software Exports (0.25% PSEB, 1.0% Non-PSEB)
    export_rate = 0.0025 if pseb_registered else 0.01
    export_tax_154a = round(freelance_export * export_rate, 2)

    # Section 37 Capital Gains Tax on Immovable Property (15% filer, 30% non-filer)
    cgt_rate = 0.15 if is_active_filer else 0.30
    capital_gains_tax = round(capital_gain * cgt_rate, 2)

    # Total Tax Chargeable (Code 920000)
    total_tax_chargeable = round(
        net_normal_tax + bank_profit_tax_ftr + export_tax_154a + capital_gains_tax, 2
    )

    # Withholding & Advance Taxes Deducted (Code 920100)
    wht_salary = float(profile.get("wht_salary_sec149") or 0)
    wht_freelance = float(profile.get("wht_freelance_sec154a") or 0)
    wht_bank = float(profile.get("wht_bank_profit_sec151") or 0)
    wht_telecom = float(profile.get("wht_telecom_sec236") or 0)
    wht_cash_231a = float(profile.get("wht_cash_withdrawal_sec231a") or 0)
    wht_property = float(profile.get("wht_property_sec236c_236k") or 0)

    total_wht_deducted = round(
        wht_salary + wht_freelance + wht_bank + wht_telecom + wht_cash_231a + wht_property, 2
    )

    admitted_tax_payable = round(max(0.0, total_tax_chargeable - total_wht_deducted), 2)
    refundable_tax = round(max(0.0, total_wht_deducted - total_tax_chargeable), 2)

    opening_wealth = float(profile.get("opening_wealth") or 0)
    total_inflows = round(
        salary + freelance_export + rental_net + freelance_local + bank_profit + agri_income + capital_gain, 2
    )

    personal_expenses = round(
        float(profile.get("expense_household_groceries") or 0)
        + float(profile.get("expense_utilities_bills") or 0)
        + float(profile.get("expense_rent_paid") or 0)
        + float(profile.get("expense_travel_fuel") or 0)
        + float(profile.get("expense_education_medical") or 0)
        + float(profile.get("expense_other_personal") or 0),
        2,
    )
    total_outflows = round(personal_expenses + total_wht_deducted + admitted_tax_payable + zakat_deduction, 2)
    closing_wealth = round(opening_wealth + total_inflows - total_outflows, 2)

    iris_form_114 = {
        "code_1000_salary": round(salary, 2),
        "code_2000_property_gross": round(rental_gross, 2),
        "code_2031_repair_allowance_20pct": repair_allowance,
        "code_2099_property_net": round(rental_net, 2),
        "code_4000_capital_gain_property_sec37": round(capital_gain, 2),
        "code_640001_freelance_export_154a": round(freelance_export, 2),
        "code_6100_agricultural_exempt_sec41": round(agri_income, 2),
        "code_9000_zakat_deduction_sec60": round(zakat_deduction, 2),
        "code_9100_normal_taxable_income": round(normal_taxable_income, 2),
        "code_9200_normal_income_tax": round(normal_income_tax, 2),
        "code_9301_tax_credit_donations_sec61": credit_donations,
        "code_9302_tax_credit_pension_sec63": credit_pension,
        "code_9201_export_tax_154a": export_tax_154a,
        "code_9202_bank_profit_tax_sec7b": bank_profit_tax_ftr,
        "code_9204_capital_gains_tax": capital_gains_tax,
        "code_920000_total_tax_chargeable": total_tax_chargeable,
        "code_920100_total_tax_deducted_wht": total_wht_deducted,
        "code_9203_admitted_tax_payable": admitted_tax_payable,
        "code_9210_refundable_tax": refundable_tax,
    }

    iris_wealth_form_116 = {
        "code_703001_opening_wealth": round(opening_wealth, 2),
        "code_7031_total_inflows": total_inflows,
        "code_7089_personal_expenses": personal_expenses,
        "code_7099_total_outflows": total_outflows,
        "code_7010_property_purchased_asset": round(prop_purchase, 2),
        "code_703002_closing_wealth": closing_wealth,
        "code_703003_unreconciled_difference": 0.0,
    }

    return {
        "tax_year": tax_year,
        "is_active_filer": is_active_filer,
        "iris_form_114": iris_form_114,
        "iris_wealth_form_116": iris_wealth_form_116,
        "summary": {
            "chargeable": total_tax_chargeable,
            "deducted": total_wht_deducted,
            "payable": admitted_tax_payable,
            "refundable": refundable_tax,
        },
    }

# ==============================================================================
# 5. DOCUMENT EXTRACTION (GEMINI + GROQ + LOCAL FALLBACK) & RAG TAX TIPS
# ==============================================================================
def extract_text_from_pdf_bytes(file_bytes: bytes) -> str:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(file_bytes))
        pages_text: List[str] = []
        for page in reader.pages:
            txt = page.extract_text() or ""
            if txt.strip():
                pages_text.append(txt)
        return "\n".join(pages_text)
    except Exception:
        pass

    try:
        import fitz

        doc = fitz.open(stream=file_bytes, filetype="pdf")
        pages_text = [page.get_text() for page in doc]
        return "\n".join(pages_text)
    except Exception:
        return ""


def parse_json_object_from_text(raw: str) -> Dict[str, Any]:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end >= start:
        cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _regex_fallback_extraction(combined_text: str) -> Dict[str, float]:
    """
    Local deterministic fallback if both Gemini and Groq return 503/429.
    Scans common Pakistani tax certificate / bank statement patterns.
    """
    patterns = {
        "annual_salary": [
            r"(?:gross\s+salary|total\s+salary|annual\s+salary|taxable\s+salary)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "wht_salary_sec149": [
            r"(?:section\s*149|sec\.?\s*149|tax\s+deducted\s+on\s+salary|income\s+tax\s+deducted)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "bank_profit_income": [
            r"(?:profit\s+on\s+debt|profit\s+paid|gross\s+profit)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "wht_bank_profit_sec151": [
            r"(?:section\s*151|sec\.?\s*151|wht\s+on\s+profit)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "wht_telecom_sec236": [
            r"(?:section\s*236|sec\.?\s*236|advance\s+tax\s+collected|withholding\s+tax\s+deducted)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "freelance_export_income": [
            r"(?:export\s+proceeds|remittance\s+amount|it\s+export)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "wht_freelance_sec154a": [
            r"(?:section\s*154a|sec\.?\s*154a)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
        "wht_cash_withdrawal_sec231a": [
            r"(?:cash\s+withdrawal\s+tax|section\s*231a|sec\.?\s*231a|u/s\s*231a)[^\d]{0,30}(?:rs\.?|pkr)?\s*([\d,]+(?:\.\d+)?)",
        ],
    }

    extracted: Dict[str, float] = {}
    lower_text = combined_text.lower()
    for field, regex_list in patterns.items():
        for pat in regex_list:
            match = re.search(pat, lower_text, re.IGNORECASE)
            if match:
                raw_num = match.group(1).replace(",", "")
                try:
                    val = float(raw_num)
                    if val > 0:
                        extracted[field] = round(val, 2)
                        break
                except ValueError:
                    continue
    return extracted


def _call_groq_with_active_model(prompt: str, max_tokens: int = 1000, temperature: float = 0.1) -> str:
    if groq_client is None:
        return ""

    candidate_models: List[str] = []
    try:
        models_page = groq_client.models.list()
        available_ids = [
            m.id
            for m in (getattr(models_page, "data", None) or [])
            if getattr(m, "id", None)
            and "whisper" not in m.id.lower()
            and "guard" not in m.id.lower()
            and "tts" not in m.id.lower()
            and "embed" not in m.id.lower()
        ]
        for tag in ("70b", "120b", "32b", "8b"):
            for mid in available_ids:
                if tag in mid.lower() and mid not in candidate_models:
                    candidate_models.append(mid)
        for mid in available_ids:
            if mid not in candidate_models:
                candidate_models.append(mid)
    except Exception:
        candidate_models = ["llama-3.1-8b-instant", "openai/gpt-oss-120b", "qwen/qwen3-32b"]

    last_err: Optional[Exception] = None
    for model_id in candidate_models[:5]:
        for attempt in range(2):
            try:
                print(f"[GROQ] Trying {model_id} (attempt {attempt + 1})...", flush=True)
                completion = groq_client.chat.completions.create(
                    model=model_id,
                    messages=[{"role": "user", "content": prompt}],
                    temperature=temperature,
                    max_tokens=max_tokens,
                    timeout=20.0,
                )
                text = completion.choices[0].message.content or ""
                if text.strip():
                    return text
            except Exception as exc:
                err_str = str(exc)
                print(f"[GROQ] {model_id} failed: {err_str}", flush=True)
                last_err = exc
                if "503" in err_str or "502" in err_str or "overloaded" in err_str.lower():
                    time.sleep(1.5)
                    continue
                break

    if last_err:
        raise last_err
    return ""


def run_gemini_document_extraction(combined_text: str) -> Dict[str, Any]:
    prompt = (
        "You are a structured Pakistani tax document extractor. Extract numeric PKR amounts from the text below "
        "into a strict JSON object with ONLY the fields clearly present in the documents. "
        "Allowed keys: annual_salary, wht_salary_sec149, freelance_export_income, wht_freelance_sec154a, "
        "freelance_local_income, annual_rental_income, property_tax_paid, agricultural_income, bank_profit_income, "
        "wht_bank_profit_sec151, wht_telecom_sec236, zakat_paid, charitable_donations, pension_contribution, "
        "opening_wealth, property_purchase_value, property_sale_proceeds, property_sale_cost_basis, "
        "wht_property_sec236c_236k, expense_household_groceries, expense_utilities_bills, expense_rent_paid, "
        "expense_travel_fuel, expense_education_medical, expense_other_personal, wht_cash_withdrawal_sec231a."
        "Return ONLY valid JSON: {\"extracted_data\": {...}, \"summary\": \"short plain-language note\"}.\n\n"
        f"DOCUMENT TEXT:\n{combined_text[:24000]}"
    )

    raw_output = ""
    gemini_models = ("gemini-3.5-flash-lite", "gemini-3.8-flash")

    # 1. Try Gemini with quick retry on 503 overload
    if gemini_client is not None:
        for model_name in gemini_models:
            for attempt in range(2):
                try:
                    print(f"[EXTRACT] Calling Gemini ({model_name}, attempt {attempt + 1})...", flush=True)
                    response = gemini_client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                    )
                    raw_output = getattr(response, "text", "") or ""
                    if raw_output:
                        break
                except Exception as exc:
                    err_str = str(exc)
                    print(f"[EXTRACT] Gemini {model_name} failed: {err_str}", flush=True)
                    if "503" in err_str or "overloaded" in err_str.lower():
                        time.sleep(1.5)
                        continue
                    break
            if raw_output:
                break
    elif legacy_gemini_module is not None:
        for model_name in gemini_models:
            for attempt in range(2):
                try:
                    print(f"[EXTRACT] Calling legacy Gemini ({model_name}, attempt {attempt + 1})...", flush=True)
                    model = legacy_gemini_module.GenerativeModel(model_name)
                    response = model.generate_content(
                        prompt,
                        request_options={"timeout": 20},
                    )
                    raw_output = getattr(response, "text", "") or ""
                    if raw_output:
                        break
                except Exception as exc:
                    err_str = str(exc)
                    print(f"[EXTRACT] Legacy Gemini {model_name} failed: {err_str}", flush=True)
                    if "503" in err_str or "overloaded" in err_str.lower():
                        time.sleep(1.5)
                        continue
                    break
            if raw_output:
                break

    # 2. Fall back to Groq automatically on 503 / quota error
    if not raw_output and groq_client is not None:
        try:
            print("[EXTRACT] Gemini busy/unavailable -> falling back to Groq...", flush=True)
            raw_output = _call_groq_with_active_model(prompt, max_tokens=1000, temperature=0.1)
        except Exception as exc:
            print(f"[EXTRACT] Groq fallback failed: {exc}", flush=True)

    # 3. Parse LLM JSON if obtained, otherwise fall back to local deterministic regex parser
    clean_numeric: Dict[str, float] = {}
    summary_msg = ""

    if raw_output:
        try:
            parsed = parse_json_object_from_text(raw_output)
            extracted_data = parsed.get("extracted_data") or {}
            for key, raw_val in extracted_data.items():
                try:
                    val = float(raw_val)
                    if val > 0:
                        clean_numeric[key] = round(val, 2)
                except Exception:
                    continue
            summary_msg = parsed.get("summary") or ""
        except Exception as parse_exc:
            print(f"[EXTRACT] JSON parse fallback triggered: {parse_exc}", flush=True)

    if not clean_numeric:
        print("[EXTRACT] Running local deterministic regex extractor fallback...", flush=True)
        clean_numeric = _regex_fallback_extraction(combined_text)
        if clean_numeric:
            summary_msg = (
                f"Extracted {len(clean_numeric)} field(s) using Fahm's local fallback parser while cloud AI endpoints were temporarily overloaded."
            )
        else:
            summary_msg = (
                "Cloud AI providers returned 503 (temporarily overloaded) and no standard pattern matched automatically. "
                "Please enter your figures manually below."
            )

    print(f"[EXTRACT] Done. Extracted {len(clean_numeric)} field(s).", flush=True)
    return {
        "extracted_data": clean_numeric,
        "summary": summary_msg or f"Extracted {len(clean_numeric)} verified field(s) from your uploaded PDFs.",
    }


def generate_rag_tax_suggestions(profile: Dict[str, Any], calc: Dict[str, Any]) -> List[Dict[str, Any]]:
    corpus = load_statutory_corpus()
    retrieved_context = "\n\n".join(
        [f"[{item.get('section')}] {item.get('title')}: {item.get('content')}" for item in corpus[:8]]
    )

    fallback_tips: List[Dict[str, Any]] = []
    salary = float(profile.get("annual_salary") or 0)
    freelance_export = float(profile.get("freelance_export_income") or 0)
    pseb_registered = bool(profile.get("pseb_registered", False))
    pension = float(profile.get("pension_contribution") or 0)
    donations = float(profile.get("charitable_donations") or 0)

    if freelance_export > 0 and not pseb_registered:
        potential_save = round(freelance_export * 0.0075)
        fallback_tips.append(
            {
                "id": "tip_pseb_154a",
                "section": "Section 154A — IT & IT-Enabled Services Exports",
                "title": "Register with PSEB to Cut Export Tax from 1.0% to 0.25%",
                "explanation": "Your IT export receipts are currently taxed at 1.0%. Obtaining PSEB registration lowers your final tax rate under Section 154A to 0.25% on remitted proceeds.",
                "estimated_pkr_saved": potential_save,
            }
        )

    if salary > 1200000 and pension == 0:
        max_eligible_vps = round(salary * 0.20)
        est_credit = round(max_eligible_vps * 0.15)
        fallback_tips.append(
            {
                "id": "tip_vps_sec63",
                "section": "Section 63 — Voluntary Pension System (VPS)",
                "title": "Contribute to an SECP-Approved Voluntary Pension Fund",
                "explanation": f"Contributing up to 20% of your taxable income (up to Rs. {max_eligible_vps:,}) into an approved VPS fund grants a direct tax credit at your average tax rate under Section 63.",
                "estimated_pkr_saved": est_credit,
            }
        )

    if salary > 1200000 and donations == 0:
        est_donation_credit = round(salary * 0.05 * 0.15)
        fallback_tips.append(
            {
                "id": "tip_donations_sec61",
                "section": "Section 61 — Charitable Donations Credit",
                "title": "Donate via Crossed Cheque / Banking Channel to Approved NPOs",
                "explanation": "Donations made through traceable banking channels to organizations approved under Section 2(36) qualify for a direct average-rate tax credit up to 30% of taxable income.",
                "estimated_pkr_saved": est_donation_credit,
            }
        )

    if len(fallback_tips) == 0:
        fallback_tips.append(
            {
                "id": "tip_sec236_wht",
                "section": "Section 236 & 151 — Adjustable Advance Tax",
                "title": "Collect Annual WHT Certificates from Mobile, Utility & Bank Accounts",
                "explanation": "Advance tax withheld on mobile recharge, electricity bills above Rs. 25,000, and bank profits is adjustable against your final liability in IRIS Code 920100.",
                "estimated_pkr_saved": 15000,
            }
        )

    if groq_client is None:
        return fallback_tips

    try:
        prompt = (
            "You are Fahm's legal Pakistani tax-saving assistant. Using ONLY the retrieved provisions of the "
            "Income Tax Ordinance 2001 below, generate 2 to 3 concise, legal tax-saving suggestions tailored to "
            "this taxpayer's profile. Never invent tax loopholes or unverified sections. "
            "Return JSON: {\"suggestions\": [{\"id\": \"...\", \"section\": \"Section ...\", "
            "\"title\": \"...\", \"explanation\": \"...\", \"estimated_pkr_saved\": 15000}]}.\n\n"
            f"RETRIEVED STATUTES:\n{retrieved_context}\n\n"
            f"TAXPAYER SUMMARY:\n{json.dumps(calc.get('iris_form_114', {}))}"
        )
        content = _call_groq_with_active_model(prompt, max_tokens=900, temperature=0.2)
        if content:
            parsed = parse_json_object_from_text(content)
            suggestions = parsed.get("suggestions")
            if isinstance(suggestions, list) and len(suggestions) > 0:
                return suggestions
    except Exception:
        pass

    return fallback_tips


def build_iris_walkthrough(calc: Dict[str, Any]) -> Dict[str, Any]:
    form114 = calc["iris_form_114"]
    wealth116 = calc["iris_wealth_form_116"]
    tax_year = calc["tax_year"]
    payable = form114["code_9203_admitted_tax_payable"]
    refundable = form114["code_9210_refundable_tax"]

    summary_text = (
        f"For {tax_year}, your total tax chargeable is Rs. {form114['code_920000_total_tax_chargeable']:,.0f} "
        f"and your verified withholding/advance tax credit is Rs. {form114['code_920100_total_tax_deducted_wht']:,.0f}. "
    )
    if payable > 0:
        summary_text += f"Your admitted tax payable on IRIS is Rs. {payable:,.0f} (generate a PSID challan before submitting)."
    elif refundable > 0:
        summary_text += f"You have an excess tax credit / refundable balance of Rs. {refundable:,.0f} with zero balance payable."
    else:
        summary_text += "Your tax liability is fully settled with zero additional tax payable."

    steps = [
        f"1. Log in to FBR IRIS ([https://iris.fbr.gov.pk](https://iris.fbr.gov.pk)) with your CNIC and password, click Declaration -> Normal Return (Form 114(1)), and select Tax Period {tax_year}.",
        f"2. Under Employment / Salary, enter Rs. {form114['code_1000_salary']:,.0f} in Code 1000 (if applicable).",
        f"3. If you have Property, Export, or Agricultural income, enter Gross Rent Rs. {form114['code_2000_property_gross']:,.0f} (Code 2000), IT Exports Rs. {form114['code_640001_freelance_export_154a']:,.0f} (Code 640001), or Exempt Agricultural Income Rs. {form114['code_6100_agricultural_exempt_sec41']:,.0f} (Code 6100).",
        f"4. Under Deductible Allowances & Tax Credits, enter Zakat Rs. {form114['code_9000_zakat_deduction_sec60']:,.0f} (Code 9000), Donations Credit Rs. {form114['code_9301_tax_credit_donations_sec61']:,.0f} (Code 9301), and VPS Credit Rs. {form114['code_9302_tax_credit_pension_sec63']:,.0f} (Code 9302).",
        f"5. Under Adjustable Tax (Code 920100), verify that your withholding taxes total Rs. {form114['code_920100_total_tax_deducted_wht']:,.0f} across Employer Sec 149, Bank Sec 151, and Telecom/Utility Sec 236.",
        f"6. Open Form 116 (Wealth Statement): enter Opening Net Assets Rs. {wealth116['code_703001_opening_wealth']:,.0f} (Code 703001), Inflows Rs. {wealth116['code_7031_total_inflows']:,.0f} (Code 7031), and Outflows Rs. {wealth116['code_7099_total_outflows']:,.0f} (Code 7099) so Unreconciled Difference (Code 703003) equals 0.",
        "7. Click Calculate in IRIS, attach any required PSID payment receipt if Admitted Tax (Code 9203) > 0, verify with your IRIS PIN, and click Submit.",
    ]

    return {
        "ai_tax_advisor_summary": summary_text,
        "step_by_step_guide": steps,
    }


# ==============================================================================
# 6. API ROUTES
# ==============================================================================
@app.get("/")
def root():
    return {
        "service": "Fahm Tax Engine API",
        "tagline": "Understand your taxes",
        "status": "running",
    }


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "supabase_configured": bool(supabase_admin),
        "gemini_configured": bool(gemini_client or legacy_gemini_module),
        "groq_configured": bool(groq_client),
    }


@app.get("/api/me")
async def get_me(user: Dict[str, Any] = Depends(get_current_user)):
    returns_list: List[Dict[str, Any]] = []
    if supabase_admin:
        try:
            res = (
                supabase_admin.table("tax_returns")
                .select("*")
                .eq("user_id", user["id"])
                .order("created_at", desc=True)
                .execute()
            )
            raw_returns = res.data or []
            filed_years = {r.get("tax_year") for r in raw_returns if r.get("status") == "filed"}
            seen_draft_years = set()
            for row in raw_returns:
                if row.get("status") == "draft":
                    ty = row.get("tax_year")
                    if ty in filed_years and not row.get("is_revised"):
                        continue
                    if ty in seen_draft_years:
                        continue
                    seen_draft_years.add(ty)
                returns_list.append(row)
        except Exception:
            pass

    return {
        "user": user,
        "recent_returns": returns_list,
        "saved_tips_bundle": None,
    }


@app.post("/api/subscribe")
async def subscribe_plan(
    payload: Dict[str, Any] = Body(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    tier = payload.get("tier")
    if tier not in ("standard", "extended"):
        raise HTTPException(
            status_code=400,
            detail="Invalid tier. Choose 'standard' (PKR 200/year) or 'extended' (PKR 400/year).",
        )

    if supabase_admin:
        try:
            res = (
                supabase_admin.table("profiles")
                .update({"plan": tier})
                .eq("id", user["id"])
                .execute()
            )
            if res.data and len(res.data) > 0:
                return {"status": "subscribed", "user": res.data[0]}
        except Exception:
            pass

    updated_user = dict(user)
    updated_user["plan"] = tier
    return {"status": "subscribed", "user": updated_user}


@app.post("/api/extract-documents")
async def extract_documents(
    files: List[UploadFile] = File(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    plan = user.get("plan", "free")
    role = user.get("role", "taxpayer")

    if plan == "free" and role != "admin":
        return {
            "is_simulated_preview": True,
            "extracted_keys": [
                "annual_salary",
                "wht_salary_sec149",
                "wht_telecom_sec236",
                "opening_wealth",
            ],
            "extracted_data": {
                "annual_salary": 1800000,
                "wht_salary_sec149": 82500,
                "wht_telecom_sec236": 14500,
                "opening_wealth": 950000,
            },
            "summary": (
                "SIMULATED PREVIEW ONLY (Free Tier): Illustrative sample numbers shown. "
                "Your uploaded files were not processed or stored, and no AI API call was triggered. "
                "Subscribe to Standard (PKR 200/yr) or Extended (PKR 400/yr) to extract your actual documents."
            ),
        }

    raw_files = []
    for upload in files:
        raw_files.append((upload.filename or "document.pdf", await upload.read()))

    def _parse_all_pdfs() -> str:
        chunks: List[str] = []
        for fname, content_bytes in raw_files:
            print(f"[EXTRACT] Parsing PDF: {fname} ({len(content_bytes)} bytes)...", flush=True)
            text = extract_text_from_pdf_bytes(content_bytes)
            if text.strip():
                chunks.append(f"--- FILE: {fname} ---\n{text}")
        return "\n\n".join(chunks).strip()

    try:
        full_text = await asyncio.wait_for(asyncio.to_thread(_parse_all_pdfs), timeout=20.0)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=504,
            detail="PDF parsing timed out (file may be too large or scanned). Try a smaller digital PDF.",
        )

    if not full_text:
        raise HTTPException(
            status_code=400,
            detail="Could not read selectable text from the uploaded PDF(s). If it is a scanned image PDF, enter figures manually.",
        )

    try:
        extraction = await asyncio.wait_for(
            asyncio.to_thread(run_gemini_document_extraction, full_text),
            timeout=45.0,
        )
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=504,
            detail="AI extraction timed out after 45 seconds. Check your internet/VPN connection or try again.",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Document extraction error: {str(exc)}")

    extracted_data = extraction.get("extracted_data") or {}
    return {
        "is_simulated_preview": False,
        "extracted_keys": list(extracted_data.keys()),
        "extracted_data": extracted_data,
        "summary": extraction.get("summary") or "Document extraction complete.",
    }


@app.post("/api/analyze-tax")
async def analyze_tax(
    payload_json: str = Form(...),
    files: List[UploadFile] = File(default=[]),
    user: Dict[str, Any] = Depends(get_current_user),
):
    try:
        profile = json.loads(payload_json)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid profile payload JSON.")

    plan = user.get("plan", "free")
    role = user.get("role", "taxpayer")
    needed_tier = required_tier_for_profile(profile)

    if plan == "free" and role != "admin":
        raise HTTPException(
            status_code=402,
            detail=(
                f"Subscription required ({'PKR 400 Extended' if needed_tier == 'extended' else 'PKR 200 Standard'}) "
                "to calculate tax and prepare your IRIS return."
            ),
        )

    if plan == "standard" and needed_tier == "extended" and role != "admin":
        raise HTTPException(
            status_code=402,
            detail="Rental, agricultural, or combined income sources require the Extended tier (PKR 400/year).",
        )

    calc = calculate_pakistani_tax(profile)
    suggestions = await asyncio.to_thread(generate_rag_tax_suggestions, profile, calc)
    calc["potential_savings"] = suggestions
    guidance = build_iris_walkthrough(calc)

    return {
        "tax_calculation": calc,
        "guidance": guidance,
    }


@app.post("/api/returns/save")
async def save_tax_return(
    payload: Dict[str, Any] = Body(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    tax_year = str(payload.get("tax_year") or "TY2027")
    is_revised = bool(payload.get("is_revised", False))
    calc = (payload.get("result") or {}).get("tax_calculation") or {}
    summary = calc.get("iris_form_114") or calc.get("summary") or {}

    record = {
        "user_id": user["id"],
        "tax_year": tax_year,
        "status": "draft",
        "is_revised": is_revised,
        "total_tax_chargeable": summary.get("code_920000_total_tax_chargeable") or summary.get("chargeable", 0),
        "admitted_tax_payable": summary.get("code_9203_admitted_tax_payable") or summary.get("payable", 0),
        "snapshot_json": payload,
    }

    if supabase_admin:
        try:
            (
                supabase_admin.table("tax_returns")
                .delete()
                .eq("user_id", user["id"])
                .eq("tax_year", tax_year)
                .eq("status", "draft")
                .execute()
            )
            res = supabase_admin.table("tax_returns").insert(record).execute()
            if res.data and len(res.data) > 0:
                return {"status": "saved", "return_record": res.data[0]}
        except Exception:
            pass

    return {"status": "saved", "return_record": record}


@app.post("/api/returns/finalize")
async def finalize_tax_return(
    payload: Dict[str, Any] = Body(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    tax_year = str(payload.get("tax_year") or "TY2027")
    is_revised = bool(payload.get("is_revised", False))

    if supabase_admin:
        try:
            existing_res = (
                supabase_admin.table("tax_returns")
                .select("id, tax_year, is_revised, filed_at")
                .eq("user_id", user["id"])
                .eq("tax_year", tax_year)
                .eq("status", "filed")
                .execute()
            )
            existing_filed = existing_res.data or []

            if len(existing_filed) > 0 and not is_revised:
                raise HTTPException(
                    status_code=409,
                    detail=f"Return for {tax_year} is already finalized. You have 1 included revision (Sec 114(6)) available.",
                )

            prior_revisions = [r for r in existing_filed if r.get("is_revised")]
            if is_revised and len(prior_revisions) >= 1:
                raise HTTPException(
                    status_code=403,
                    detail=f"You have already used your 1 included amendment for {tax_year}. Please escalate to a Fahm tax consultant for further revisions.",
                )

            (
                supabase_admin.table("tax_returns")
                .delete()
                .eq("user_id", user["id"])
                .eq("tax_year", tax_year)
                .eq("status", "draft")
                .execute()
            )
        except HTTPException:
            raise
        except Exception:
            pass

    calc = (payload.get("result") or {}).get("tax_calculation") or {}
    summary = calc.get("iris_form_114") or calc.get("summary") or {}
    now_iso = datetime.now(timezone.utc).isoformat()

    record = {
        "user_id": user["id"],
        "tax_year": tax_year,
        "status": "filed",
        "is_revised": is_revised,
        "filed_at": now_iso,
        "total_tax_chargeable": summary.get("code_920000_total_tax_chargeable") or summary.get("chargeable", 0),
        "admitted_tax_payable": summary.get("code_9203_admitted_tax_payable") or summary.get("payable", 0),
        "snapshot_json": payload,
    }

    if supabase_admin:
        try:
            res = supabase_admin.table("tax_returns").insert(record).execute()
            if res.data and len(res.data) > 0:
                return {"status": "filed", "return_record": res.data[0]}
        except Exception:
            pass

    return {"status": "filed", "return_record": record}


@app.post("/api/consultant-escalation")
async def request_consultant_review(
    payload: Dict[str, Any] = Body(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    ticket = {
        "user_id": user["id"],
        "tax_year": str(payload.get("tax_year") or "TY2027"),
        "issue_type": str(payload.get("issue_type") or "extraction_or_edge_case"),
        "notes": str(payload.get("notes") or ""),
        "status": "queued_for_consultant",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if supabase_admin:
        try:
            supabase_admin.table("consultant_tickets").insert(ticket).execute()
        except Exception:
            pass
    return {
        "status": "submitted",
        "message": "Flagged for a Fahm part-time tax consultant to review.",
    }


@app.get("/api/admin/status")
async def admin_status(user: Dict[str, Any] = Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")
    corpus = load_statutory_corpus()
    return {
        "llm_engine": "Gemini (Extraction) + Python Engine + Groq RAG",
        "indexed_chunks": len(corpus),
    }


@app.post("/api/admin/upload-law")
async def admin_upload_law(
    file: UploadFile = File(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required.")

    raw_bytes = await file.read()
    extracted_text = await asyncio.to_thread(extract_text_from_pdf_bytes, raw_bytes)
    if not extracted_text.strip():
        raise HTTPException(status_code=400, detail="Could not extract text from uploaded Finance Bill PDF.")

    corpus = load_statutory_corpus()
    paragraphs = [p.strip() for p in extracted_text.split("\n\n") if len(p.strip()) > 80]
    added = 0
    for idx, para in enumerate(paragraphs[:25]):
        corpus.append(
            {
                "section": f"{file.filename} — Clause {idx + 1}",
                "title": f"Uploaded Statutory Provision ({file.filename})",
                "content": para[:900],
            }
        )
        added += 1

    save_statutory_corpus(corpus)
    return {
        "status": "indexed",
        "message": f"Indexed {added} statutory passage(s) from {file.filename}.",
    }