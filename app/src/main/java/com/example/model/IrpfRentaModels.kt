package com.example.model

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import java.util.Calendar
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

data class PayslipRecord(
    val id: String,
    val fileName: String,
    val periodLabel: String,
    val grossSalary: Double,
    val irpfRateApplied: Double,
    val irpfWithheldAmount: Double,
    val socialSecurityAmount: Double,
    val netSalary: Double,
    val payPeriodsPerYear: Int,
    val notes: String,
    val createdAtMillis: Long = 0L
)

@Keep
@IgnoreExtraProperties
data class PayslipRecordDto(
    @DocumentId val id: String = "",
    val userId: String = "",
    val fileName: String = "",
    val periodLabel: String = "",
    val grossSalary: Double = 0.0,
    val irpfRateApplied: Double = 0.0,
    val irpfWithheldAmount: Double = 0.0,
    val socialSecurityAmount: Double = 0.0,
    val netSalary: Double = 0.0,
    val payPeriodsPerYear: Long = 12L,
    val notes: String = "",
    val createdAt: Timestamp? = null
)

fun PayslipRecordDto.toDomain(): PayslipRecord = PayslipRecord(
    id = id,
    fileName = fileName.ifBlank { "nomina" },
    periodLabel = periodLabel.ifBlank { "Nómina" },
    grossSalary = grossSalary.coerceIn(0.0, 1_000_000.0),
    irpfRateApplied = irpfRateApplied.coerceIn(0.0, 100.0),
    irpfWithheldAmount = irpfWithheldAmount.coerceIn(0.0, 1_000_000.0),
    socialSecurityAmount = socialSecurityAmount.coerceIn(0.0, 1_000_000.0),
    netSalary = netSalary.coerceIn(0.0, 1_000_000.0),
    payPeriodsPerYear = payPeriodsPerYear.toInt().coerceIn(1, 24),
    notes = notes,
    createdAtMillis = createdAt?.toDate()?.time ?: 0L
)

data class IrpfBracket(
    val upToEuro: Double?, // null represents the top open-ended bracket
    val ratePercent: Double
)

data class IrpfTaxRules(
    val taxYear: Int,
    val lastUpdatedLabel: String,
    val sourceSummary: String,
    val onePayerThresholdEuro: Double,
    val multiPayerThresholdEuro: Double,
    val generalDeductibleExpenseEuro: Double,
    val personalMinimumEuro: Double,
    val art20MaxIncomeFullEuro: Double,
    val art20MaxIncomeZeroEuro: Double,
    val art20MaxReductionEuro: Double,
    val art20Slope: Double,
    val brackets: List<IrpfBracket>,
    val sourceDomains: List<String> = emptyList(),
    val isSyncedFromLegislation: Boolean = false
)

fun defaultIrpfTaxRules(
    year: Int = Calendar.getInstance().get(Calendar.YEAR).coerceAtLeast(2025)
): IrpfTaxRules = IrpfTaxRules(
    taxYear = year,
    lastUpdatedLabel = "Base general integrada",
    sourceSummary = "Escala general combinada estatal + autonómica de referencia (LIRPF)",
    onePayerThresholdEuro = 22_000.0,
    multiPayerThresholdEuro = 15_876.0,
    generalDeductibleExpenseEuro = 2_000.0,
    personalMinimumEuro = 5_550.0,
    art20MaxIncomeFullEuro = 14_852.0,
    art20MaxIncomeZeroEuro = 19_747.50,
    art20MaxReductionEuro = 7_302.0,
    art20Slope = 1.4917,
    brackets = listOf(
        IrpfBracket(upToEuro = 12_450.0, ratePercent = 19.0),
        IrpfBracket(upToEuro = 20_200.0, ratePercent = 24.0),
        IrpfBracket(upToEuro = 35_200.0, ratePercent = 30.0),
        IrpfBracket(upToEuro = 60_000.0, ratePercent = 37.0),
        IrpfBracket(upToEuro = 300_000.0, ratePercent = 45.0),
        IrpfBracket(upToEuro = null, ratePercent = 47.0)
    ),
    sourceDomains = emptyList(),
    isSyncedFromLegislation = false
)

fun sanitizeIrpfTaxRules(candidate: IrpfTaxRules): IrpfTaxRules? {
    if (candidate.onePayerThresholdEuro <= 0.0 || candidate.multiPayerThresholdEuro <= 0.0) return null
    if (candidate.personalMinimumEuro < 0.0 || candidate.generalDeductibleExpenseEuro < 0.0) return null
    if (candidate.brackets.isEmpty()) return null

    val finiteBrackets = candidate.brackets
        .filter { it.upToEuro != null && it.upToEuro > 0.0 && it.ratePercent in 0.5..75.0 }
        .sortedBy { it.upToEuro }
    val topBracket = candidate.brackets.firstOrNull { it.upToEuro == null }
        ?: candidate.brackets.lastOrNull()?.copy(upToEuro = null)
        ?: return null
    if (topBracket.ratePercent !in 0.5..75.0) return null

    val normalizedBrackets = (finiteBrackets + topBracket)
        .distinctBy { it.upToEuro }

    val maxArt20Income = candidate.art20MaxIncomeZeroEuro.coerceAtLeast(candidate.art20MaxIncomeFullEuro)
    val span = maxArt20Income - candidate.art20MaxIncomeFullEuro
    val computedSlope = if (candidate.art20Slope > 0.0) {
        candidate.art20Slope
    } else if (span > 0.0 && candidate.art20MaxReductionEuro > 0.0) {
        round2(candidate.art20MaxReductionEuro / span)
    } else {
        1.4917
    }

    return candidate.copy(
        taxYear = candidate.taxYear.coerceIn(2024, 2100),
        onePayerThresholdEuro = round2(candidate.onePayerThresholdEuro),
        multiPayerThresholdEuro = round2(candidate.multiPayerThresholdEuro),
        generalDeductibleExpenseEuro = round2(candidate.generalDeductibleExpenseEuro),
        personalMinimumEuro = round2(candidate.personalMinimumEuro),
        art20MaxIncomeFullEuro = round2(candidate.art20MaxIncomeFullEuro.coerceAtLeast(0.0)),
        art20MaxIncomeZeroEuro = round2(maxArt20Income),
        art20MaxReductionEuro = round2(candidate.art20MaxReductionEuro.coerceAtLeast(0.0)),
        art20Slope = computedSlope,
        brackets = normalizedBrackets
    )
}

enum class PayersMode(val label: String, val filingThresholdEuro: Double) {
    ONE_PAYER("1 pagador", 22_000.0),
    MULTIPLE_PAYERS("2 o más pagadores", 15_876.0);

    fun thresholdFor(rules: IrpfTaxRules): Double = when (this) {
        ONE_PAYER -> rules.onePayerThresholdEuro
        MULTIPLE_PAYERS -> rules.multiPayerThresholdEuro
    }
}

data class IrpfRecommendation(
    val payslipCount: Int,
    val annualPeriodsUsed: Int,
    val estimatedAnnualGross: Double,
    val estimatedAnnualSocialSecurity: Double,
    val estimatedAnnualIrpfTax: Double,
    val currentAverageIrpfRate: Double,
    val estimatedAnnualWithheldAtCurrentRate: Double,
    val estimatedRentaBalanceWithCurrentRate: Double, // positive = a pagar, negative = a devolver
    val recommendedIrpfRate: Double,
    val catchUpIrpfRateRemainingYear: Double?, // if 1..annualPeriods-1 payslips uploaded and behind
    val mustFileRentaByIncome: Boolean,
    val filingThresholdEuro: Double,
    val taxYearUsed: Int
)

fun calculateIrpfRecommendation(
    payslips: List<PayslipRecord>,
    payersMode: PayersMode = PayersMode.ONE_PAYER,
    overrideAnnualPeriods: Int? = null,
    taxRules: IrpfTaxRules = defaultIrpfTaxRules()
): IrpfRecommendation? {
    if (payslips.isEmpty()) return null

    val count = payslips.size
    val periodsPerYear = (overrideAnnualPeriods ?: payslips.first().payPeriodsPerYear).coerceIn(1, 24)
    val totalGross = payslips.sumOf { it.grossSalary.coerceAtLeast(0.0) }
    val totalSs = payslips.sumOf { it.socialSecurityAmount.coerceAtLeast(0.0) }
    val totalWithheld = payslips.sumOf { p ->
        if (p.irpfWithheldAmount > 0.0) p.irpfWithheldAmount
        else round2(p.grossSalary * (p.irpfRateApplied / 100.0))
    }

    val scale = if (count >= periodsPerYear) 1.0 else periodsPerYear.toDouble() / count.toDouble()
    val annualGross = round2(totalGross * scale)
    val annualSs = round2(totalSs * scale)
    val annualWithheldCurrent = round2(totalWithheld * scale)

    val currentAvgRate = if (totalGross > 0.0) {
        round2((totalWithheld / totalGross) * 100.0)
    } else {
        round2(payslips.map { it.irpfRateApplied }.average())
    }

    val estimatedTax = computeSpanishIrpfQuota(
        annualGross = annualGross,
        annualSocialSecurity = annualSs,
        taxRules = taxRules
    )
    val maxBracketRate = (taxRules.brackets.maxOfOrNull { it.ratePercent } ?: 47.0).coerceIn(20.0, 75.0)
    val recommendedRate = if (annualGross > 0.0 && estimatedTax > 0.0) {
        // Round up to 0.1% so withholding covers the quota and avoids paying in Renta
        ceil((estimatedTax / annualGross) * 1000.0) / 10.0
    } else {
        0.0
    }.coerceIn(0.0, maxBracketRate)

    val balanceWithCurrent = round2(estimatedTax - annualWithheldCurrent)

    val catchUpRate = if (count < periodsPerYear && annualGross > 0.0) {
        val remainingPeriods = periodsPerYear - count
        val avgGrossPerPeriod = totalGross / count.toDouble()
        val remainingGross = avgGrossPerPeriod * remainingPeriods
        val remainingTaxNeeded = max(0.0, estimatedTax - totalWithheld)
        if (remainingGross > 0.0) {
            (ceil((remainingTaxNeeded / remainingGross) * 1000.0) / 10.0).coerceIn(0.0, maxBracketRate)
        } else {
            null
        }
    } else {
        null
    }

    val threshold = payersMode.thresholdFor(taxRules)
    return IrpfRecommendation(
        payslipCount = count,
        annualPeriodsUsed = periodsPerYear,
        estimatedAnnualGross = annualGross,
        estimatedAnnualSocialSecurity = annualSs,
        estimatedAnnualIrpfTax = estimatedTax,
        currentAverageIrpfRate = currentAvgRate,
        estimatedAnnualWithheldAtCurrentRate = annualWithheldCurrent,
        estimatedRentaBalanceWithCurrentRate = balanceWithCurrent,
        recommendedIrpfRate = recommendedRate,
        catchUpIrpfRateRemainingYear = catchUpRate,
        mustFileRentaByIncome = annualGross > threshold,
        filingThresholdEuro = threshold,
        taxYearUsed = taxRules.taxYear
    )
}

/**
 * Estimates annual Spanish general IRPF quota using the active [taxRules]
 * (brackets, general deductible expense, Art. 20 low-income reduction, and personal minimum).
 */
fun computeSpanishIrpfQuota(
    annualGross: Double,
    annualSocialSecurity: Double,
    taxRules: IrpfTaxRules = defaultIrpfTaxRules()
): Double {
    if (annualGross <= 0.0) return 0.0

    val afterSs = max(0.0, annualGross - annualSocialSecurity)
    val generalExpense = min(taxRules.generalDeductibleExpenseEuro, afterSs)
    val netWorkIncome = max(0.0, afterSs - generalExpense)

    // Art. 20 LIRPF reduction for low-to-middle earned income
    val art20Reduction = when {
        taxRules.art20MaxReductionEuro <= 0.0 -> 0.0
        netWorkIncome <= taxRules.art20MaxIncomeFullEuro ->
            min(netWorkIncome, taxRules.art20MaxReductionEuro)
        netWorkIncome < taxRules.art20MaxIncomeZeroEuro ->
            max(
                0.0,
                taxRules.art20MaxReductionEuro -
                    taxRules.art20Slope * (netWorkIncome - taxRules.art20MaxIncomeFullEuro)
            )
        else -> 0.0
    }

    val taxableBase = max(0.0, netWorkIncome - art20Reduction)
    if (taxableBase <= taxRules.personalMinimumEuro) return 0.0

    val grossQuota = applyGeneralScale(taxableBase, taxRules.brackets)
    val minimumQuota = applyGeneralScale(min(taxableBase, taxRules.personalMinimumEuro), taxRules.brackets)
    return max(0.0, round2(grossQuota - minimumQuota))
}

private fun applyGeneralScale(base: Double, brackets: List<IrpfBracket>): Double {
    if (base <= 0.0 || brackets.isEmpty()) return 0.0
    var remaining = base
    var prevLimit = 0.0
    var tax = 0.0
    for (bracket in brackets) {
        if (remaining <= 0.0) break
        val upperLimit = bracket.upToEuro ?: Double.POSITIVE_INFINITY
        val sliceWidth = max(0.0, upperLimit - prevLimit)
        val slice = min(remaining, sliceWidth)
        tax += slice * (bracket.ratePercent / 100.0)
        remaining -= slice
        prevLimit = upperLimit
    }
    return tax
}
