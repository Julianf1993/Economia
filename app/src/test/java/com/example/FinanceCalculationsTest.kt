package com.example

import com.example.model.DeductionItemData
import com.example.model.DeductionType
import com.example.model.EarningItemData
import com.example.model.EarningType
import com.example.model.FinanceConfigDto
import com.example.model.IncomeMode
import com.example.model.IrpfBracket
import com.example.model.PartnerSalaryItemData
import com.example.model.PartnerSalaryItemDto
import com.example.model.PayersMode
import com.example.model.PayslipRecord
import com.example.model.SalaryConfigDto
import com.example.model.calculateIrpfRecommendation
import com.example.model.computeMonthlyMetrics
import com.example.model.computeSalaryMetrics
import com.example.model.computeSpanishIrpfQuota
import com.example.model.defaultIrpfTaxRules
import com.example.model.formatEuro
import com.example.model.formatSignedEuro
import com.example.model.originalFinanceState
import com.example.model.sanitizeIrpfTaxRules
import com.example.model.toDomain
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FinanceCalculationsTest {
    @Test
    fun originalState_matchesHtmlBaselineToTheCent() {
        val state = originalFinanceState()
        val metrics = computeSalaryMetrics(state)

        assertEquals(5, metrics.earningsBreakdown.size)
        assertEquals(573.00, metrics.earningsBreakdown[0].subtotal, 0.001)
        assertEquals(1876.53, metrics.earningsBreakdown[1].subtotal, 0.001)
        assertEquals(444.15, metrics.earningsBreakdown[2].subtotal, 0.001)
        assertEquals(109.10, metrics.earningsBreakdown[3].subtotal, 0.001)
        assertEquals(367.00, metrics.earningsBreakdown[4].subtotal, 0.001)
        assertEquals(3369.78, metrics.totalBruto, 0.001)

        assertEquals(5, metrics.deductionBreakdown.size)
        assertEquals(606.56, metrics.deductionBreakdown[0].amount, 0.001)
        assertEquals(163.43, metrics.deductionBreakdown[1].amount, 0.001)
        assertEquals(52.23, metrics.deductionBreakdown[2].amount, 0.001)
        assertEquals(3.37, metrics.deductionBreakdown[3].amount, 0.001)
        assertEquals(135.28, metrics.deductionBreakdown[4].amount, 0.001)

        assertEquals(960.87, metrics.totalDescuentos, 0.001)
        assertEquals(2408.91, metrics.tuNeto, 0.001)
        assertEquals(2408.91, metrics.totalNetoConjunto, 0.001)
        assertEquals("3.369,78 €", formatEuro(metrics.totalBruto))
        assertEquals("2.408,91 €", formatEuro(metrics.tuNeto))

        val monthly = computeMonthlyMetrics(state, metrics.activeSyncedIncome)
        assertEquals(5, monthly.monthTotals.size)
        assertEquals(2630.0, monthly.maxAmount, 0.001)
        assertEquals("Enero", monthly.maxMonth)
        assertEquals(2460.0, monthly.minAmount, 0.001)
        assertEquals("Marzo", monthly.minMonth)
        assertEquals("−221,09 €", formatSignedEuro(monthly.monthDiffs[0]))
    }

    @Test
    fun soloVsConjuntoIncomeMode_switchesActiveSyncedIncome() {
        val base = originalFinanceState()
        val withPartner = base.copy(
            incomeMode = IncomeMode.CONJUNTO,
            partnerSalaries = listOf(
                PartnerSalaryItemData("p0", "Sueldo de Lis", 1200.0),
                PartnerSalaryItemData("p1", "Extra", 300.0)
            )
        )
        val combinedMetrics = computeSalaryMetrics(withPartner)
        assertEquals(1500.00, combinedMetrics.sueldoNovia, 0.001)
        assertEquals(3908.91, combinedMetrics.activeSyncedIncome, 0.001)

        val soloMetrics = computeSalaryMetrics(withPartner.copy(incomeMode = IncomeMode.SOLO))
        assertEquals(2408.91, soloMetrics.activeSyncedIncome, 0.001)

        val withoutPartners = computeSalaryMetrics(withPartner.copy(partnerSalaries = emptyList()))
        assertEquals(0.0, withoutPartners.sueldoNovia, 0.001)
        assertEquals(2408.91, withoutPartners.totalNetoConjunto, 0.001)
    }

    @Test
    fun customEarningsAndDeductions_addEditRemoveAndToggleRecalculateGrossAndNet() {
        val base = originalFinanceState()

        val customized = base.copy(
            earnings = listOf(
                EarningItemData("e1", "Salario base", EarningType.FIXED, amount = 2000.0),
                EarningItemData("e2", "Guardias", EarningType.QUANTITY_RATE, quantity = 4, rate = 125.0)
            ),
            deductions = listOf(
                DeductionItemData("d1", "IRPF", DeductionType.PERCENTAGE, 15.0),
                DeductionItemData("d2", "SS", DeductionType.PERCENTAGE, 5.0),
                DeductionItemData("d3", "Seguro médico", DeductionType.FIXED, 100.0)
            )
        )
        val m = computeSalaryMetrics(customized)
        // totalBruto = 2000 + (4 * 125) = 2500.00
        // 15% = 375.00, 5% = 125.00, fixed = 100.00 -> totalDescuentos = 600.00
        assertEquals(2000.00, m.earningsBreakdown[0].subtotal, 0.001)
        assertEquals(500.00, m.earningsBreakdown[1].subtotal, 0.001)
        assertEquals(2500.00, m.totalBruto, 0.001)
        assertEquals(600.00, m.totalDescuentos, 0.001)
        assertEquals(1900.00, m.tuNeto, 0.001)
        assertEquals(1900.00, m.activeSyncedIncome, 0.001)

        // Removing all earnings zeroes gross and percentage deductions
        val noEarnings = computeSalaryMetrics(customized.copy(earnings = emptyList()))
        assertEquals(0.0, noEarnings.totalBruto, 0.001)
        assertEquals(100.0, noEarnings.totalDescuentos, 0.001)
        assertEquals(-100.0, noEarnings.tuNeto, 0.001)
    }

    @Test
    fun legacyDtoWithoutEarningsOrDeductionsFields_fallsBackToDefaults() {
        val legacyDto = FinanceConfigDto(
            salary = SalaryConfigDto(
                etiquetaAdicional = "Bonus",
                conceptoAdicional = 400.0,
                montoFijo = 1800.0,
                diasNocturnidad = 10,
                valorNocturnidad = 20.0,
                diasFestivos = 2,
                valorFestivos = 25.0,
                incentivos = 150.0,
                pctIrpf = 21.5,
                etiquetaNovia = "Sueldo de Lis",
                sueldoNovia = 1100.0
            ),
            earnings = null,
            deductions = null,
            partnerSalaries = null
        )
        val domain = legacyDto.toDomain()
        assertEquals(5, domain.earnings.size)
        assertEquals("Bonus", domain.earnings[0].name)
        assertEquals(400.0, domain.earnings[0].amount, 0.001)
        assertEquals(10, domain.earnings[2].quantity)
        assertEquals(20.0, domain.earnings[2].rate, 0.001)
        assertEquals(5, domain.deductions.size)
        assertEquals("IRPF", domain.deductions[0].name)
        assertEquals(21.5, domain.deductions[0].value, 0.001)
        assertEquals(1, domain.partnerSalaries.size)
        assertEquals("Sueldo de Lis", domain.partnerSalaries[0].name)
        assertEquals(1100.0, domain.partnerSalaries[0].amount, 0.001)

        val explicitEmptyDto = FinanceConfigDto(
            salary = SalaryConfigDto(pctIrpf = 21.5),
            earnings = emptyList(),
            deductions = emptyList(),
            partnerSalaries = emptyList()
        )
        val emptyDomain = explicitEmptyDto.toDomain()
        assertEquals(0, emptyDomain.earnings.size)
        assertEquals(0, emptyDomain.deductions.size)
        assertEquals(0, emptyDomain.partnerSalaries.size)

        val multiPartnerDto = FinanceConfigDto(
            partnerSalaries = listOf(
                PartnerSalaryItemDto("Nómina A", 950.0),
                PartnerSalaryItemDto("Nómina B", 450.0)
            )
        )
        val multiDomain = multiPartnerDto.toDomain()
        assertEquals(2, multiDomain.partnerSalaries.size)
        assertEquals(1400.0, computeSalaryMetrics(multiDomain).sueldoNovia, 0.001)
    }

    @Test
    fun spanishIrpfQuotaAndPayslipRecommendation_handlesThresholdsAndPeriods() {
        assertNull(calculateIrpfRecommendation(emptyList()))

        // Low income ~15.000 €/yr should yield 0 € IRPF quota after general deduction & Art. 20
        val lowQuota = computeSpanishIrpfQuota(annualGross = 15_000.0, annualSocialSecurity = 975.0)
        assertEquals(0.0, lowQuota, 0.01)

        val twoLowPayslips = listOf(
            PayslipRecord(
                id = "p1",
                fileName = "enero.pdf",
                periodLabel = "Enero 2026",
                grossSalary = 1500.0,
                irpfRateApplied = 2.0,
                irpfWithheldAmount = 30.0,
                socialSecurityAmount = 97.5,
                netSalary = 1372.5,
                payPeriodsPerYear = 12,
                notes = ""
            )
        )
        val onePayerLow = calculateIrpfRecommendation(twoLowPayslips, PayersMode.ONE_PAYER)
        assertNotNull(onePayerLow)
        assertFalse(onePayerLow!!.mustFileRentaByIncome)

        val twoPayersSameGross = calculateIrpfRecommendation(twoLowPayslips, PayersMode.MULTIPLE_PAYERS)
        assertTrue(twoPayersSameGross!!.mustFileRentaByIncome)

        // ~3.369,78 €/month * 12 = 40.437,36 €/year with 14% withheld -> must recommend higher IRPF to avoid paying
        val midPayslip = listOf(
            PayslipRecord(
                id = "p2",
                fileName = "marzo.pdf",
                periodLabel = "Marzo 2026",
                grossSalary = 3369.78,
                irpfRateApplied = 14.0,
                irpfWithheldAmount = 471.77,
                socialSecurityAmount = 219.03,
                netSalary = 2678.98,
                payPeriodsPerYear = 12,
                notes = ""
            )
        )
        val midRec12 = calculateIrpfRecommendation(midPayslip, PayersMode.ONE_PAYER)!!
        assertTrue(midRec12.mustFileRentaByIncome)
        assertTrue(midRec12.recommendedIrpfRate > 17.0 && midRec12.recommendedIrpfRate < 23.0)
        assertTrue(midRec12.estimatedRentaBalanceWithCurrentRate > 0.0)
        assertNotNull(midRec12.catchUpIrpfRateRemainingYear)
        assertTrue(midRec12.catchUpIrpfRateRemainingYear!! > midRec12.recommendedIrpfRate)

        val midRec14 = calculateIrpfRecommendation(midPayslip, PayersMode.ONE_PAYER, overrideAnnualPeriods = 14)!!
        assertEquals(14, midRec14.annualPeriodsUsed)
        assertTrue(midRec14.recommendedIrpfRate > midRec12.recommendedIrpfRate)
    }

    @Test
    fun updatedIrpfTaxRules_recalculatesThresholdsAndRecommendedRate() {
        val samplePayslip = listOf(
            PayslipRecord(
                id = "p1",
                fileName = "nomina.pdf",
                periodLabel = "Abril 2027",
                grossSalary = 1500.0, // 18.000 €/año
                irpfRateApplied = 10.0,
                irpfWithheldAmount = 150.0,
                socialSecurityAmount = 97.5,
                netSalary = 1252.5,
                payPeriodsPerYear = 12,
                notes = ""
            )
        )

        val currentRules = defaultIrpfTaxRules(2026)
        val recCurrent = calculateIrpfRecommendation(
            payslips = samplePayslip,
            payersMode = PayersMode.MULTIPLE_PAYERS,
            taxRules = currentRules
        )!!
        // 18.000 > 15.876 -> must file under 2026 rules
        assertTrue(recCurrent.mustFileRentaByIncome)

        // Simulate legislation raising multi-payer threshold to 20.000 € & lowering brackets
        val futureRules = sanitizeIrpfTaxRules(
            currentRules.copy(
                taxYear = 2028,
                multiPayerThresholdEuro = 20_000.0,
                brackets = listOf(
                    IrpfBracket(upToEuro = 12_450.0, ratePercent = 15.0),
                    IrpfBracket(upToEuro = null, ratePercent = 20.0)
                )
            )
        )!!
        val recFuture = calculateIrpfRecommendation(
            payslips = samplePayslip,
            payersMode = PayersMode.MULTIPLE_PAYERS,
            taxRules = futureRules
        )!!
        assertEquals(2028, recFuture.taxYearUsed)
        assertEquals(20_000.0, recFuture.filingThresholdEuro, 0.01)
        assertFalse(recFuture.mustFileRentaByIncome)
        assertTrue(recFuture.recommendedIrpfRate < recCurrent.recommendedIrpfRate)
    }
}
