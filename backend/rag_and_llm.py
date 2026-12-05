import os
import re
import json
from io import BytesIO
from pathlib import Path
from typing import List, Dict, Any, Tuple
from pypdf import PdfReader
from langchain_core.messages import SystemMessage, HumanMessage
from langchain_groq import ChatGroq
from langchain_google_genai import ChatGoogleGenerativeAI

LAWS_DIR = Path(__file__).resolve().parent / "laws"
LAWS_DIR.mkdir(parents=True, exist_ok=True)

CORE_STATUTORY_KNOWLEDGE = """
[Income Tax Ordinance 2001 & Finance Acts 2025/2026 — Core Statutory Grounding]
1. Section 12 & First Schedule (Salary): Individuals whose salary exceeds 75% of taxable income are taxed under the Salaried Slab Regime (exempt up to Rs. 600,000). Employer tax deducted under Section 149 is fully adjustable.
2. Section 15 & Section 15A (Income from Property): Gross rent is eligible for an automatic 1/5th (20%) repair and collection allowance under Section 15A(1)(a), plus provincial/municipal property tax paid under Section 15A(1)(d).
3. Section 154A (IT & ITeS Export Proceeds): Foreign remittances for software, IT, or IT-enabled services realized through banking channels (supported by bank PRC slips) are taxed under Final Tax Regime at 0.25% for PSEB-registered freelancers/companies and 1.0% for non-PSEB exporters.
4. Section 37(1A) & Sections 236C / 236K (Property Transactions): Capital gains on immovable property acquired on or after July 1, 2024 are taxed at 15% for Active Filers (ATL). Advance tax paid on sale (236C) or purchase (236K) via FBR CPR is adjustable/claimable.
5. Section 41 (Agricultural Income): Agricultural income derived from land in Pakistan is exempt from federal income tax, but must be declared in Form 114(1) Code 6100 to reconcile asset growth in Form 116.
6. Section 60 (Zakat): Zakat paid under the Zakat and Ushr Ordinance is deductible from total income.
7. Section 61 (Charitable Donations): Donations via crossed cheque/banking channel to approved NPOs (Thirteenth Schedule) qualify for an average-rate tax credit up to 30% of taxable income.
8. Section 63 (Voluntary Pension System): Contributions to an SECP-approved VPS fund qualify for an average-rate tax credit up to 20% of taxable income.
9. Section 236 (Mobile & Utility WHT): Advance tax collected on mobile phone bills/top-ups and domestic electricity/gas bills is adjustable against normal tax liability.
10. Section 116 (Wealth Statement): Closing Net Assets (703002) MUST equal Opening Net Assets (703001) + Total Inflows (7031) - Personal Living Expenses & Taxes Paid (7099), leaving an Unreconciled Difference of 0.
"""


def resolve_backend_llm(json_mode: bool = False) -> Tuple[Any, str]:
    """Reads API keys strictly from backend .env (Groq primary, Gemini fallback)."""
    groq_key = (os.getenv("GROQ_API_KEY") or "").strip()
    gemini_key = (os.getenv("GEMINI_API_KEY") or "").strip()

    if groq_key and not groq_key.startswith("your_"):
        return (
            ChatGroq(
                model="openai/gpt-oss-120b",
                groq_api_key=groq_key,
                temperature=0.0,
                max_tokens=8192,
                reasoning_effort="low",
            ),
            "Groq (GPT-OSS 120B)",
        )

    if gemini_key and not gemini_key.startswith("your_"):
        kwargs: Dict[str, Any] = {
            "model": "gemini-2.5-flash",
            "google_api_key": gemini_key,
            "temperature": 0.0,
        }
        if json_mode:
            kwargs["model_kwargs"] = {"response_mime_type": "application/json"}
        return ChatGoogleGenerativeAI(**kwargs), "Gemini 2.5 Flash"

    return None, "Deterministic Statutory Engine (No LLM API Key in .env)"

def _parse_llm_json(raw_text: str) -> Dict[str, Any]:
    """Strips reasoning blocks/markdown fences and parses JSON safely."""
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.DOTALL).strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()

    try:
        return json.loads(cleaned)
    except Exception:
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise


def _to_float(val: Any) -> float:
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        num_str = re.sub(r"[^\d.-]", "", val)
        try:
            return float(num_str) if num_str else 0.0
        except ValueError:
            return 0.0
    return 0.0


def extract_text_from_pdf_bytes(raw_bytes: bytes, filename: str = "document.pdf") -> str:
    """Extracts plain text page-by-page from an uploaded PDF file."""
    try:
        reader = PdfReader(BytesIO(raw_bytes))
        pages = []
        for idx, page in enumerate(reader.pages):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append(f"--- {filename} (Page {idx + 1}) ---\n{txt}")
        if not pages:
            return f"--- {filename} (SCANNED_IMAGE_NO_TEXT: 0 selectable characters found across {len(reader.pages)} pages) ---"
        return "\n\n".join(pages)
    except Exception as e:
        return f"--- {filename} (UNREADABLE_PDF: {e}) ---"


def ingest_law_pdf_to_disk(raw_bytes: bytes, filename: str) -> int:
    safe_name = Path(filename).name
    pdf_path = LAWS_DIR / safe_name
    pdf_path.write_bytes(raw_bytes)

    reader = PdfReader(BytesIO(raw_bytes))
    chunks = []
    for idx, page in enumerate(reader.pages):
        txt = (page.extract_text() or "").strip()
        if txt:
            chunks.append({"page": idx + 1, "text": txt})

    index_path = LAWS_DIR / f"{pdf_path.stem}.index.json"
    index_path.write_text(json.dumps(chunks, ensure_ascii=False, indent=2), encoding="utf-8")
    return len(chunks)


def ensure_laws_indexed() -> List[Dict[str, Any]]:
    indexed = []
    for pdf_file in sorted(LAWS_DIR.glob("*.pdf")):
        index_file = LAWS_DIR / f"{pdf_file.stem}.index.json"
        if not index_file.exists():
            ingest_law_pdf_to_disk(pdf_file.read_bytes(), pdf_file.name)
        try:
            chunks = json.loads(index_file.read_text(encoding="utf-8"))
            indexed.append({"name": pdf_file.name, "chunks": len(chunks)})
        except Exception:
            indexed.append({"name": pdf_file.name, "chunks": 0})
    return indexed


def retrieve_relevant_law_snippets(query: str, top_k: int = 4) -> List[str]:
    ensure_laws_indexed()
    terms = [w for w in re.findall(r"[a-zA-Z0-9]+", query.lower()) if len(w) > 3]
    scored: List[Tuple[int, str]] = []

    for index_file in LAWS_DIR.glob("*.index.json"):
        try:
            chunks = json.loads(index_file.read_text(encoding="utf-8"))
            for ch in chunks:
                txt = ch.get("text", "")
                low = txt.lower()
                score = sum(low.count(t) for t in terms)
                if score > 0:
                    snippet = f"[{index_file.stem} p.{ch.get('page')}]: {txt[:900]}"
                    scored.append((score, snippet))
        except Exception:
            continue

    scored.sort(key=lambda x: x[0], reverse=True)
    return [s[1] for s in scored[:top_k]]


async def extract_figures_from_pdfs(extracted_texts: List[str]) -> Dict[str, Any]:
    """Parses Bank Statements, WHT Certs, Mobile/Utility Tax Certs, Salary Slips, Prior Returns & Deeds."""
    llm, engine_name = resolve_backend_llm(json_mode=True)
    if not extracted_texts:
        return {"extracted_keys": [], "detected_documents_summary": "No files uploaded."}

    # Check if all uploaded PDFs were image-only scans
    readable_texts = [t for t in extracted_texts if "SCANNED_IMAGE_NO_TEXT" not in t and "UNREADABLE_PDF" not in t]
    if not readable_texts:
        return {
            "extracted_keys": [],
            "detected_documents_summary": (
                "The uploaded PDF(s) appear to be scanned images without selectable text. "
                "Please upload text-based e-statements/certificates or fill in the missing fields below."
            ),
        }

    if not llm:
        return {
            "extracted_keys": [],
            "detected_documents_summary": "PDF text extracted, but no LLM API key is configured in .env.",
        }

    combined_text = "\n\n".join(readable_texts)[:22000]
    expected_keys = [
        "annual_salary",
        "wht_salary_sec149",
        "freelance_export_income",
        "wht_freelance_sec154a",
        "freelance_local_income",
        "annual_rental_income",
        "property_tax_paid",
        "agricultural_income",
        "bank_profit_income",
        "wht_bank_profit_sec151",
        "wht_telecom_sec236",
        "zakat_paid",
        "charitable_donations",
        "pension_contribution",
        "opening_wealth",
        "property_purchase_value",
        "property_sale_proceeds",
        "property_sale_cost_basis",
        "wht_property_sec236c_236k",
        "expense_household_groceries",
        "expense_utilities_bills",
        "expense_rent_paid",
        "expense_travel_fuel",
        "expense_education_medical",
        "expense_other_personal",
    ]

    system_prompt = """
You are an expert Pakistani FBR Chartered Accountant parser.
Analyze the uploaded financial PDF text (Bank Statements, Employer Salary Tax Certificates Sec 149, Bank PRC Remittance Slips Sec 154A, Mobile/Telecom & Electricity/Gas Utility WHT Certificates Sec 236, Previous Year FBR Tax Return Form 114/116, or Property Sale/Purchase Deeds).

RULES:
1. Extract annual PKR income AND withholding taxes (WHT) already deducted (salary WHT, export PRC WHT, bank profit WHT, mobile/telecom & electricity/gas bill WHT under Sec 236).
2. Inspect bank statement debits/outflows and categorize personal living expenses (groceries, utility bills, rent paid, fuel/travel, education/medical, other personal spending).
3. If a Previous Year FBR Return / Form 116 Wealth Statement is present, extract its Closing Net Assets as `opening_wealth`.
4. Output ONLY a single JSON object with numeric values (no commas, no currency symbols) and a `detected_documents_summary` string. Use 0 for any field not found in the text.

Required JSON schema:
{
  "annual_salary": 0,
  "wht_salary_sec149": 0,
  "freelance_export_income": 0,
  "wht_freelance_sec154a": 0,
  "freelance_local_income": 0,
  "annual_rental_income": 0,
  "property_tax_paid": 0,
  "agricultural_income": 0,
  "bank_profit_income": 0,
  "wht_bank_profit_sec151": 0,
  "wht_telecom_sec236": 0,
  "zakat_paid": 0,
  "charitable_donations": 0,
  "pension_contribution": 0,
  "opening_wealth": 0,
  "property_purchase_value": 0,
  "property_sale_proceeds": 0,
  "property_sale_cost_basis": 0,
  "wht_property_sec236c_236k": 0,
  "expense_household_groceries": 0,
  "expense_utilities_bills": 0,
  "expense_rent_paid": 0,
  "expense_travel_fuel": 0,
  "expense_education_medical": 0,
  "expense_other_personal": 0,
  "detected_documents_summary": "Summary of documents parsed and amounts found."
}
"""

    try:
        resp = await llm.ainvoke([
            SystemMessage(content=system_prompt),
            HumanMessage(content=f"Extract figures from these documents:\n\n{combined_text}"),
        ])
        raw_content = resp.content if isinstance(resp.content, str) else json.dumps(resp.content)
        parsed = _parse_llm_json(raw_content)

        normalized: Dict[str, Any] = {}
        extracted_keys: List[str] = []
        for k in expected_keys:
            num_val = _to_float(parsed.get(k, 0))
            normalized[k] = num_val
            if num_val > 0:
                extracted_keys.append(k)

        normalized["extracted_keys"] = extracted_keys
        normalized["detected_documents_summary"] = str(
            parsed.get("detected_documents_summary")
            or f"Parsed {len(readable_texts)} document(s) and extracted {len(extracted_keys)} non-zero fields."
        )
        normalized["engine_used"] = engine_name
        return normalized
    except Exception as e:
        return {
            "extracted_keys": [],
            "detected_documents_summary": f"Document text read ({len(readable_texts)} file(s)), but AI parser encountered a formatting issue ({str(e)[:80]}). Please enter figures below.",
        }


async def generate_filing_guide_and_advice(
    profile: Dict[str, Any], tax_result: Dict[str, Any]
) -> Dict[str, Any]:
    """Generates plain-English FBR IRIS 2.0 filing instructions grounded in statutory RAG."""
    llm, engine_name = resolve_backend_llm(json_mode=True)
    f114 = tax_result["iris_form_114"]
    w116 = tax_result["iris_wealth_form_116"]

    query = (
        f"salary {profile.get('annual_salary')} freelance export 154A {profile.get('freelance_export_income')} "
        f"property rent 15A {profile.get('annual_rental_income')} agricultural 41 {profile.get('agricultural_income')} "
        f"capital gain 37 236C 236K telecom 236 donations 61 pension 63 wealth 116"
    )
    retrieved_chunks = retrieve_relevant_law_snippets(query)
    rag_context = CORE_STATUTORY_KNOWLEDGE + (
        "\n\n[Uploaded Finance Act PDF Excerpts]\n" + "\n\n".join(retrieved_chunks)
        if retrieved_chunks
        else ""
    )

    fallback_steps = [
        f"Log in to FBR IRIS 2.0 (iris.fbr.gov.pk) and open Declaration → Normal Return 114(1) for {tax_result['tax_year']}.",
        f"Under Employment → Salary (Code 1000), enter Rs. {f114['code_1000_salary']:,.0f}.",
        f"Under Property (Code 2000), enter Gross Rent Rs. {f114['code_2000_property_gross']:,.0f}; verify 20% Repair Allowance Rs. {f114['code_2031_repair_allowance_20pct']:,.0f} is claimed in Code 2031.",
        f"Under Final / Fixed Tax → IT/Software Exports (Code 640001, Sec 154A), enter Rs. {f114['code_640001_freelance_export_154a']:,.0f}.",
        f"Under Exempt Income → Agriculture (Code 6100, Sec 41), declare Rs. {f114['code_6100_agricultural_exempt_sec41']:,.0f}.",
        f"Under Adjustable Tax (Code 920100), verify Rs. {f114['code_920100_total_tax_deducted_wht']:,.0f} (Employer, Bank, Mobile & Utility WHT certificates) matches FBR MIS records.",
        f"Open Wealth Statement Form 116: enter Opening Wealth Rs. {w116['code_703001_opening_wealth']:,.0f} (Code 703001), Personal Expenses Rs. {w116['code_7089_personal_expenses']:,.0f} (Code 7089), and confirm Closing Wealth Rs. {w116['code_703002_closing_wealth']:,.0f} leaves Unreconciled Difference = 0.",
        f"Click Calculate, generate PSID if Admitted Tax Payable (Rs. {f114['code_9203_admitted_tax_payable']:,.0f}) > 0, and submit with your 4-digit IRIS PIN.",
    ]

    fallback_summary = (
        f"Under {tax_result['regime_label']}, your total tax chargeable is Rs. {f114['code_920000_total_tax_chargeable']:,.0f} "
        f"against Rs. {f114['code_920100_total_tax_deducted_wht']:,.0f} already withheld at source. "
        f"Your Form 116 Wealth Statement reconciles cleanly to Closing Net Assets of Rs. {w116['code_703002_closing_wealth']:,.0f} with zero unreconciled difference."
    )

    if not llm:
        return {
            "engine_used": engine_name,
            "ai_tax_advisor_summary": fallback_summary,
            "retrieved_citations": retrieved_chunks,
            "step_by_step_guide": fallback_steps,
        }

    prompt = f"""
You are Taxly, an expert Pakistani FBR Tax Advisor. Using ONLY the statutory context and exact deterministic numbers below, write a concise 3-sentence advisory summary and an 8-step FBR IRIS 2.0 filing guide referencing exact IRIS codes.

Statutory Context:
{rag_context}

Computed Return Summary:
- Tax Year: {tax_result['tax_year']} ({tax_result['regime_label']})
- Form 114(1): {json.dumps(f114)}
- Form 116 Wealth: {json.dumps(w116)}

Return ONLY a JSON object:
{{
  "ai_tax_advisor_summary": "3-sentence plain-English summary citing relevant sections of the Income Tax Ordinance 2001.",
  "step_by_step_guide": ["Step 1...", "Step 2...", "Step 3...", "Step 4...", "Step 5...", "Step 6...", "Step 7...", "Step 8..."]
}}
"""
    try:
        resp = await llm.ainvoke([HumanMessage(content=prompt)])
        raw_content = resp.content if isinstance(resp.content, str) else json.dumps(resp.content)
        parsed = _parse_llm_json(raw_content)
        return {
            "engine_used": engine_name,
            "ai_tax_advisor_summary": parsed.get("ai_tax_advisor_summary", fallback_summary),
            "retrieved_citations": retrieved_chunks,
            "step_by_step_guide": parsed.get("step_by_step_guide", fallback_steps),
        }
    except Exception:
        pass

    return {
        "engine_used": engine_name,
        "ai_tax_advisor_summary": fallback_summary,
        "retrieved_citations": retrieved_chunks,
        "step_by_step_guide": fallback_steps,
    }