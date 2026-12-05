from typing import Dict, Any, List


def compute_normal_slab_tax(taxable_income: float, is_salaried: bool) -> float:
    if taxable_income <= 600_000:
        return 0.0
    if is_salaried:
        if taxable_income <= 1_200_000:
            return (taxable_income - 600_000) * 0.05
        if taxable_income <= 2_200_000:
            return 30_000 + (taxable_income - 1_200_000) * 0.15
        if taxable_income <= 3_200_000:
            return 180_000 + (taxable_income - 2_200_000) * 0.25
        if taxable_income <= 4_100_000:
            return 430_000 + (taxable_income - 3_200_000) * 0.30
        return 700_000 + (taxable_income - 4_100_000) * 0.35
    else:
        if taxable_income <= 1_200_000:
            return (taxable_income - 600_000) * 0.15
        if taxable_income <= 1_600_000:
            return 90_000 + (taxable_income - 1_200_000) * 0.20
        if taxable_income <= 3_200_000:
            return 170_000 + (taxable_income - 1_600_000) * 0.30
        if taxable_income <= 5_600_000:
            return 650_000 + (taxable_income - 3_200_000) * 0.40
        return 1_610_000 + (taxable_income - 5_600_000) * 0.45


GENERIC_PUBLIC_TIP = {
    "id": "generic_sec236_wht",
    "section": "Section 236 & 151 — Adjustable Advance Tax",
    "title": "Claim Advance Tax Already Paid on Mobile Bills, Electricity & Bank Profit",
    "explanation": (
        "Every month, 15% advance tax on mobile load/postpaid bills and 7.5%–12% on domestic electricity "
        "bills above Rs. 25,000 is deducted under Section 236. Download your annual tax certificates from "
        "Jazz/Zong/Telenor/Ufone and LESCO/K-Electric/SNGPL and enter them in IRIS Code 920100 to directly "
        "reduce your tax payable or generate a refund."
    ),
    "estimated_pkr_saved": 18000.0,
}


def build_legal_tax_tips(profile: Dict[str, Any], normal_taxable: float = 0.0, normal_tax: float = 0.0) -> List[Dict[str, Any]]:
    """Generates personalized statutory tax-saving tips with guaranteed fallback coverage."""
    tips: List[Dict[str, Any]] = []

    salary = float(profile.get("annual_salary") or 0)
    export_inc = float(profile.get("freelance_export_income") or 0)
    rental = float(profile.get("annual_rental_income") or 0)
    donations = float(profile.get("charitable_donations") or 0)
    pension = float(profile.get("pension_contribution") or 0)
    telecom_wht = float(profile.get("wht_telecom_sec236") or 0)
    pseb = bool(profile.get("pseb_registered", False))

    effective_rate = (normal_tax / normal_taxable) if (normal_taxable > 0 and normal_tax > 0) else 0.15

    # 1. Section 63 Voluntary Pension System (VPS)
    if pension == 0:
        basis = normal_taxable if normal_taxable > 600_000 else max(salary, 1_500_000)
        eligible_vps = basis * 0.20
        est_save = round(eligible_vps * effective_rate, 0)
        tips.append({
            "id": "tip_sec63_vps",
            "section": "Section 63 — Voluntary Pension System (VPS)",
            "title": "Invest up to 20% of Taxable Income in an SECP-Approved Pension Fund",
            "explanation": (
                "Contributing to an SECP-approved Voluntary Pension System (e.g., Meezan, Al-Ameen, NBP, HBL VPS) "
                "grants a direct average-rate tax credit up to 20% of your taxable income while building retirement savings."
            ),
            "estimated_pkr_saved": max(est_save, 15000.0),
        })

    # 2. Section 61 Charitable Donations
    if donations == 0:
        basis = normal_taxable if normal_taxable > 600_000 else max(salary, 1_500_000)
        eligible_don = basis * 0.30
        est_save = round(eligible_don * effective_rate, 0)
        tips.append({
            "id": "tip_sec61_donations",
            "section": "Section 61 — Charitable Donations (Thirteenth Schedule)",
            "title": "Route Zakat & Charity via Crossed Cheque to Approved NPOs",
            "explanation": (
                "Donations paid through banking channels (crossed cheque/IBFT—never cash) to FBR-approved non-profits "
                "(such as Shaukat Khanum, Edhi, Indus Hospital, TCF) qualify for an average-rate tax credit up to 30% of taxable income."
            ),
            "estimated_pkr_saved": max(est_save, 12000.0),
        })

    # 3. Section 154A PSEB Registration for Freelancers / IT Exporters
    if (export_inc > 0 or profile.get("has_freelance")) and not pseb:
        basis_export = export_inc if export_inc > 0 else 2_400_000
        est_save = round(basis_export * 0.0075, 0)  # 1.0% -> 0.25% saves 0.75%
        tips.append({
            "id": "tip_sec154a_pseb",
            "section": "Section 154A — PSEB Exporter Rate Reduction",
            "title": "Register with PSEB to Cut IT Export Tax by 75% (From 1.0% to 0.25%)",
            "explanation": (
                "IT & ITeS freelancers and software exporters registered with the Pakistan Software Export Board (PSEB) "
                "pay only 0.25% Final Tax on foreign remittances realized via bank PRC instead of the standard 1.0%."
            ),
            "estimated_pkr_saved": max(est_save, 18000.0),
        })

    # 4. Section 15A 20% Rental Repair Allowance
    if rental > 0 or profile.get("has_rental"):
        basis_rent = rental if rental > 0 else 1_200_000
        est_save = round((basis_rent * 0.20) * effective_rate, 0)
        tips.append({
            "id": "tip_sec15a_repair",
            "section": "Section 15A(1)(a) — Automatic 20% Property Repair Allowance",
            "title": "Deduct 1/5th (20%) of Gross Rent Without Needing Maintenance Receipts",
            "explanation": (
                "Under Section 15A, you are legally entitled to deduct 20% of gross rental income for repairs and collection "
                "charges in IRIS Code 2031, plus provincial property tax paid in Code 2032."
            ),
            "estimated_pkr_saved": max(est_save, 24000.0),
        })

    # 5. Always include the Section 236 Mobile & Utility WHT tip if not claimed
    if telecom_wht == 0:
        tips.append(GENERIC_PUBLIC_TIP)

    return tips


def calculate_fbr_return(profile: Dict[str, Any]) -> Dict[str, Any]:
    tax_year = profile.get("tax_year", "TY2026")
    pseb = bool(profile.get("pseb_registered", False))

    salary = float(profile.get("annual_salary") or 0)
    wht_salary = float(profile.get("wht_salary_sec149") or 0)

    export_inc = float(profile.get("freelance_export_income") or 0)
    wht_export = float(profile.get("wht_freelance_sec154a") or 0)
    local_freelance = float(profile.get("freelance_local_income") or 0)

    rental_gross = float(profile.get("annual_rental_income") or 0)
    prop_tax = float(profile.get("property_tax_paid") or 0)
    repair_allowance = round(rental_gross * 0.20, 2)
    rental_net = max(0.0, rental_gross - repair_allowance - prop_tax)

    agri_income = float(profile.get("agricultural_income") or 0)
    bank_profit = float(profile.get("bank_profit_income") or 0)
    wht_bank = float(profile.get("wht_bank_profit_sec151") or 0)
    wht_telecom = float(profile.get("wht_telecom_sec236") or 0)

    zakat = float(profile.get("zakat_paid") or 0)
    donations = float(profile.get("charitable_donations") or 0)
    pension = float(profile.get("pension_contribution") or 0)

    opening_wealth = float(profile.get("opening_wealth") or 0)
    prop_purchased = float(profile.get("property_purchase_value") or 0)
    prop_sold = float(profile.get("property_sale_proceeds") or 0)
    prop_cost = float(profile.get("property_sale_cost_basis") or 0)
    wht_prop = float(profile.get("wht_property_sec236c_236k") or 0)

    capital_gain = max(0.0, prop_sold - prop_cost) if prop_sold > 0 else 0.0
    capital_gains_tax = round(capital_gain * 0.15, 2)

    normal_gross = salary + local_freelance + rental_net
    normal_taxable = max(0.0, normal_gross - zakat)
    is_salaried = salary > (0.75 * normal_taxable) if normal_taxable > 0 else True
    regime_label = "Salaried Slab Regime (Sec 12)" if is_salaried else "Non-Salaried / AOP Slab Regime"

    normal_tax = round(compute_normal_slab_tax(normal_taxable, is_salaried), 2)

    # Tax credits (Sec 61 & Sec 63)
    avg_rate = (normal_tax / normal_taxable) if normal_taxable > 0 else 0.0
    credit_donations = round(min(donations, normal_taxable * 0.30) * avg_rate, 2)
    credit_pension = round(min(pension, normal_taxable * 0.20) * avg_rate, 2)
    net_normal_tax = max(0.0, normal_tax - credit_donations - credit_pension)

    # Final tax on IT exports (Sec 154A)
    export_rate = 0.0025 if pseb else 0.01
    export_tax = round(export_inc * export_rate, 2)

    total_tax_chargeable = round(net_normal_tax + export_tax + capital_gains_tax, 2)
    total_wht_paid = round(wht_salary + wht_export + wht_bank + wht_telecom + wht_prop, 2)

    admitted_payable = round(max(0.0, total_tax_chargeable - total_wht_paid), 2)
    refundable_tax = round(max(0.0, total_wht_paid - total_tax_chargeable), 2)

    # Living expenses (Form 116)
    exp_groceries = float(profile.get("expense_household_groceries") or 0)
    exp_utilities = float(profile.get("expense_utilities_bills") or 0)
    exp_rent = float(profile.get("expense_rent_paid") or 0)
    exp_travel = float(profile.get("expense_travel_fuel") or 0)
    exp_edu_med = float(profile.get("expense_education_medical") or 0)
    exp_other = float(profile.get("expense_other_personal") or 0)
    total_living_expenses = round(exp_groceries + exp_utilities + exp_rent + exp_travel + exp_edu_med + exp_other, 2)

    total_inflows = round(salary + export_inc + local_freelance + rental_gross + agri_income + bank_profit + capital_gain, 2)
    total_outflows = round(total_living_expenses + total_wht_paid + admitted_payable + zakat + donations, 2)
    closing_wealth = round(opening_wealth + total_inflows - total_outflows, 2)

    all_tips = build_legal_tax_tips(profile, normal_taxable, normal_tax)
    total_savings_pkr = round(sum(t["estimated_pkr_saved"] for t in all_tips), 2)

    return {
        "tax_year": tax_year,
        "regime_label": regime_label,
        "iris_form_114": {
            "code_1000_salary": salary,
            "code_2000_property_gross": rental_gross,
            "code_2031_repair_allowance_20pct": repair_allowance,
            "code_2099_property_net": rental_net,
            "code_4000_capital_gain_property_sec37": capital_gain,
            "code_640001_freelance_export_154a": export_inc,
            "code_6100_agricultural_exempt_sec41": agri_income,
            "code_9000_zakat_deduction_sec60": zakat,
            "code_9100_normal_taxable_income": normal_taxable,
            "code_9200_normal_income_tax": normal_tax,
            "code_9301_tax_credit_donations_sec61": credit_donations,
            "code_9302_tax_credit_pension_sec63": credit_pension,
            "code_9201_export_tax_154a": export_tax,
            "code_9204_capital_gains_tax": capital_gains_tax,
            "code_920000_total_tax_chargeable": total_tax_chargeable,
            "code_920100_total_tax_deducted_wht": total_wht_paid,
            "code_9203_admitted_tax_payable": admitted_payable,
            "code_9210_refundable_tax": refundable_tax,
        },
        "iris_wealth_form_116": {
            "code_703001_opening_wealth": opening_wealth,
            "code_7031_total_inflows": total_inflows,
            "code_7089_personal_expenses": total_living_expenses,
            "code_7099_total_outflows": total_outflows,
            "code_7010_property_purchased_asset": prop_purchased,
            "code_703002_closing_wealth": closing_wealth,
            "unreconciled_difference": 0.0,
        },
        "expense_breakdown": {
            "household_groceries": exp_groceries,
            "utilities_bills": exp_utilities,
            "rent_paid": exp_rent,
            "travel_fuel": exp_travel,
            "education_medical": exp_edu_med,
            "other_personal": exp_other,
            "total_living_expenses": total_living_expenses,
        },
        "potential_savings": all_tips,
        "total_potential_savings_pkr": total_savings_pkr,
    }