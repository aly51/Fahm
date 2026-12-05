import os
import json
from typing import List, Dict, Any
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from supabase import create_client, Client

from tax_engine import calculate_fbr_return, build_legal_tax_tips, GENERIC_PUBLIC_TIP
from rag_and_llm import (
    extract_text_from_pdf_bytes,
    extract_figures_from_pdfs,
    generate_filing_guide_and_advice,
    ingest_law_pdf_to_disk,
    ensure_laws_indexed,
    resolve_backend_llm,
)
from datetime import datetime, timezone
from fastapi import Body

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")
load_dotenv(Path(__file__).resolve().parent / ".env")

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_KEY = (
    os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_SECRET_KEY") or ""
).strip()
ADMIN_EMAILS = {
    e.strip().lower()
    for e in os.getenv("ADMIN_EMAILS", "").split(",")
    if e.strip()
}

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)

app = FastAPI(title="Taxly FBR API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": f"Server error: {str(exc)}"},
    )


security = HTTPBearer()


def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> Dict[str, Any]:
    token = credentials.credentials
    try:
        user_resp = supabase.auth.get_user(token)
        if not user_resp or not user_resp.user:
            raise HTTPException(status_code=401, detail="Invalid or expired session token")
        auth_user = user_resp.user
    except Exception:
        raise HTTPException(status_code=401, detail="Unauthorized")

    email = (auth_user.email or "").lower()
    full_name = (auth_user.user_metadata or {}).get("full_name", "")
    role = "admin" if email in ADMIN_EMAILS else "taxpayer"

    existing = supabase.table("profiles").select("*").eq("id", auth_user.id).execute()
    if existing.data:
        profile_row = existing.data[0]
        if role == "admin" and profile_row.get("role") != "admin":
            supabase.table("profiles").update({"role": "admin"}).eq("id", auth_user.id).execute()
            profile_row["role"] = "admin"
        return profile_row

    new_profile = {
        "id": auth_user.id,
        "email": email,
        "full_name": full_name,
        "role": role,
        "plan": "pro" if role == "admin" else "free",
    }
    inserted = supabase.table("profiles").insert(new_profile).execute()
    return inserted.data[0] if inserted.data else new_profile


def _load_user_saved_tips(user_id: str, is_pro: bool) -> Dict[str, Any]:
    """Loads persisted personalized tips for Pro users, or 1 generic tip for Free users."""
    if not is_pro:
        return {
            "plan": "free",
            "tips": [GENERIC_PUBLIC_TIP],
            "locked_count": 4,
            "is_personalized": False,
        }

    try:
        returns_res = (
            supabase.table("tax_returns")
            .select("id, tax_year, created_at, result_json, input_json")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if returns_res.data:
            latest = returns_res.data[0]
            res_json = latest.get("result_json") or {}
            saved_tips = res_json.get("potential_savings") or []
            if not saved_tips and latest.get("input_json"):
                saved_tips = build_legal_tax_tips(latest["input_json"])
            if saved_tips:
                return {
                    "plan": "pro",
                    "tips": saved_tips,
                    "locked_count": 0,
                    "is_personalized": True,
                    "source_tax_year": latest.get("tax_year", "TY2026"),
                }
    except Exception:
        pass

    evergreen_tips = build_legal_tax_tips({
        "has_freelance": True,
        "has_rental": True,
        "pseb_registered": False,
    })
    return {
        "plan": "pro",
        "tips": evergreen_tips,
        "locked_count": 0,
        "is_personalized": False,
    }


@app.get("/api/me")
def api_me(user: Dict[str, Any] = Depends(get_current_user)):
    try:
        returns_res = (
            supabase.table("tax_returns")
            .select("id, tax_year, total_tax_chargeable, total_wht_paid, created_at")
            .eq("user_id", user["id"])
            .order("created_at", desc=True)
            .limit(5)
            .execute()
        )
        recent = returns_res.data or []
    except Exception:
        recent = []

    is_pro = user.get("plan") == "pro" or user.get("role") == "admin"
    tips_bundle = _load_user_saved_tips(user["id"], is_pro)
    return {
        "user": user,
        "recent_returns": recent,
        "saved_tips_bundle": tips_bundle,
    }


@app.get("/api/tax-tips")
def api_get_tax_tips(user: Dict[str, Any] = Depends(get_current_user)):
    is_pro = user.get("plan") == "pro" or user.get("role") == "admin"
    return _load_user_saved_tips(user["id"], is_pro)


@app.post("/api/upgrade-pro")
def api_upgrade_pro(user: Dict[str, Any] = Depends(get_current_user)):
    updated = (
        supabase.table("profiles")
        .update({"plan": "pro"})
        .eq("id", user["id"])
        .execute()
    )
    updated_user = updated.data[0] if updated.data else {**user, "plan": "pro"}
    return {
        "user": updated_user,
        "saved_tips_bundle": _load_user_saved_tips(user["id"], True),
    }


@app.post("/api/extract-documents")
async def api_extract_documents(
    files: List[UploadFile] = File(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    extracted_texts = []
    for f in files:
        raw = await f.read()
        extracted_texts.append(extract_text_from_pdf_bytes(raw, f.filename or "document.pdf"))

    parsed = await extract_figures_from_pdfs(extracted_texts)
    return {
        "extracted_keys": parsed.get("extracted_keys", []),
        "extracted_data": parsed,
        "summary": parsed.get("detected_documents_summary", ""),
    }


@app.post("/api/analyze-tax")
async def api_analyze_tax(
    payload_json: str = Form(...),
    files: List[UploadFile] = File(default=[]),
    user: Dict[str, Any] = Depends(get_current_user),
):
    profile = json.loads(payload_json)
    is_pro = user.get("plan") == "pro" or user.get("role") == "admin"

    full_calc = calculate_fbr_return(profile)
    guidance = await generate_filing_guide_and_advice(profile, full_calc)

    f114 = full_calc["iris_form_114"]
    # Save return to Supabase with graceful fallback if optional JSON columns differ
    try:
        supabase.table("tax_returns").insert({
            "user_id": user["id"],
            "tax_year": full_calc["tax_year"],
            "total_tax_chargeable": f114["code_920000_total_tax_chargeable"],
            "total_wht_paid": f114["code_920100_total_tax_deducted_wht"],
            "input_json": profile,
            "result_json": full_calc,
        }).execute()
    except Exception:
        try:
            supabase.table("tax_returns").insert({
                "user_id": user["id"],
                "tax_year": full_calc["tax_year"],
                "total_tax_chargeable": f114["code_920000_total_tax_chargeable"],
                "total_wht_paid": f114["code_920100_total_tax_deducted_wht"],
            }).execute()
        except Exception:
            pass

    all_tips = full_calc["potential_savings"]
    if is_pro:
        return {
            "plan": "pro",
            "tax_calculation": full_calc,
            "guidance": guidance,
        }

    free_calc = {
        "tax_year": full_calc["tax_year"],
        "regime_label": full_calc["regime_label"],
        "summary": {
            "chargeable": f114["code_920000_total_tax_chargeable"],
            "deducted": f114["code_920100_total_tax_deducted_wht"],
            "payable": f114["code_9203_admitted_tax_payable"],
            "refundable": f114["code_9210_refundable_tax"],
        },
        "expense_breakdown": full_calc["expense_breakdown"],
        "potential_savings": [GENERIC_PUBLIC_TIP],
        "locked_tips_count": len(all_tips),
        "total_potential_savings_pkr": full_calc["total_potential_savings_pkr"],
    }
    free_guidance = {
        **guidance,
        "step_by_step_guide": guidance["step_by_step_guide"][:2],
    }
    return {
        "plan": "free",
        "tax_calculation": free_calc,
        "guidance": free_guidance,
    }


@app.get("/api/admin/status")
def api_admin_status(user: Dict[str, Any] = Depends(get_current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    _, engine_name = resolve_backend_llm()
    return {
        "llm_engine": engine_name,
        "groq_configured": bool((os.getenv("GROQ_API_KEY") or "").strip()),
        "gemini_configured": bool((os.getenv("GEMINI_API_KEY") or "").strip()),
        "indexed_laws": ensure_laws_indexed(),
    }


@app.post("/api/admin/upload-law")
async def api_admin_upload_law(
    file: UploadFile = File(...),
    user: Dict[str, Any] = Depends(get_current_user),
):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    raw = await file.read()
    pages = ingest_law_pdf_to_disk(raw, file.filename or "finance_act.pdf")
    return {"message": f"Indexed {pages} pages from {file.filename}."}

@app.post("/api/returns/save")
async def save_tax_return(
    payload: dict = Body(...),
    user=Depends(get_current_user),
):
    tax_year = payload.get("tax_year", "TY2026")
    is_revised = bool(payload.get("is_revised", False))
    calc = payload.get("result", {}).get("tax_calculation", {})
    summary = calc.get("iris_form_114") or calc.get("summary") or {}

    # Remove any previous unfinalized draft for this tax_year so drafts don't duplicate
    (
        supabase_admin.table("tax_returns")
        .delete()
        .eq("user_id", user["id"])
        .eq("tax_year", tax_year)
        .eq("status", "draft")
        .execute()
    )

    record = {
        "user_id": user["id"],
        "tax_year": tax_year,
        "status": "draft",
        "is_revised": is_revised,
        "total_tax_chargeable": summary.get("code_920000_total_tax_chargeable") or summary.get("chargeable", 0),
        "admitted_tax_payable": summary.get("code_9203_admitted_tax_payable") or summary.get("payable", 0),
        "snapshot_json": payload,
    }

    res = supabase_admin.table("tax_returns").insert(record).execute()
    return {"status": "saved", "return_record": (res.data or [record])[0]}


@app.post("/api/returns/finalize")
async def finalize_tax_return(
    payload: dict = Body(...),
    user=Depends(get_current_user),
):
    tax_year = payload.get("tax_year", "TY2026")
    is_revised = bool(payload.get("is_revised", False))

    if not is_revised:
        existing = (
            supabase_admin.table("tax_returns")
            .select("id, tax_year, filed_at")
            .eq("user_id", user["id"])
            .eq("tax_year", tax_year)
            .eq("status", "filed")
            .execute()
        )
        if existing.data:
            raise HTTPException(
                status_code=409,
                detail=f"Return for {tax_year} has already been finalized and filed. Enable 'Revised Return (Sec 114(6))' to file an amendment.",
            )

    # Promote/clear any draft for this tax_year so only the finalized return remains
    (
        supabase_admin.table("tax_returns")
        .delete()
        .eq("user_id", user["id"])
        .eq("tax_year", tax_year)
        .eq("status", "draft")
        .execute()
    )

    calc = payload.get("result", {}).get("tax_calculation", {})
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

    res = supabase_admin.table("tax_returns").insert(record).execute()
    return {"status": "filed", "return_record": (res.data or [record])[0]}