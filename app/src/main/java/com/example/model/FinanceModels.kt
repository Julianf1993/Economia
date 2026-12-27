package com.example.model

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp
import kotlin.math.abs
import kotlin.math.round

enum class MainTab {
    SUELDO,
    PRESUPUESTO,
    NOMINAS
}

enum class IncomeMode(val wireValue: String) {
    CONJUNTO("conjunto"),
    SOLO("solo");

    companion object {
        fun fromWire(raw: String?): IncomeMode =
            entries.firstOrNull { it.wireValue == raw } ?: CONJUNTO
    }
}

enum class DeductionType(val wireValue: String) {
    PERCENTAGE("percentage"),
    FIXED("fixed");

    companion object {
        fun fromWire(raw: String?): DeductionType =
            entries.firstOrNull { it.wireValue == raw } ?: PERCENTAGE
    }
}

enum class EarningType(val wireValue: String) {
    FIXED("fixed"),
    QUANTITY_RATE("quantity_rate");

    companion object {
        fun fromWire(raw: String?): EarningType =
            entries.firstOrNull { it.wireValue == raw } ?: FIXED
    }
}

data class SalaryData(
    val etiquetaAdicional: String = "Adicional",
    val conceptoAdicional: Double = 573.00,
    val montoFijo: Double = 1876.53,
    val diasNocturnidad: Int = 21,
    val valorNocturnidad: Double = 21.15,
    val diasFestivos: Int = 5,
    val valorFestivos: Double = 21.82,
    val incentivos: Double = 367.00,
    val pctIrpf: Double = 18.0,
    val etiquetaNovia: String = "Sueldo de Lis",
    val sueldoNovia: Double = 0.00
)

data class EarningItemData(
    val id: String,
    val name: String,
    val type: EarningType,
    val amount: Double = 0.0,
    val quantity: Int = 0,
    val rate: Double = 0.0
)

data class DeductionItemData(
    val id: String,
    val name: String,
    val type: DeductionType,
    val value: Double
)

data class PartnerSalaryItemData(
    val id: String,
    val name: String,
    val amount: Double = 0.0
)

data class BudgetCategoryData(
    val id: String,
    val name: String,
    val values: List<Double>
)

data class FinanceState(
    val incomeMode: IncomeMode = IncomeMode.CONJUNTO,
    val salary: SalaryData = SalaryData(),
    val earnings: List<EarningItemData> = defaultEarnings(),
    val deductions: List<DeductionItemData> = defaultDeductions(pctIrpf = 18.0),
    val partnerSalaries: List<PartnerSalaryItemData> = defaultPartnerSalaries(),
    val months: List<String> = ORIGINAL_MONTHS,
    val categories: List<BudgetCategoryData> = ORIGINAL_CATEGORIES
)

@Keep
@IgnoreExtraProperties
data class SalaryConfigDto(
    val etiquetaAdicional: String = "Adicional",
    val conceptoAdicional: Double = 573.00,
    val montoFijo: Double = 1876.53,
    val diasNocturnidad: Long = 21L,
    val valorNocturnidad: Double = 21.15,
    val diasFestivos: Long = 5L,
    val valorFestivos: Double = 21.82,
    val incentivos: Double = 367.00,
    val pctIrpf: Double = 18.0,
    val etiquetaNovia: String = "Sueldo de Lis",
    val sueldoNovia: Double = 0.00
)

@Keep
@IgnoreExtraProperties
data class EarningItemDto(
    val name: String = "",
    val type: String = EarningType.FIXED.wireValue,
    val amount: Double = 0.0,
    val quantity: Long = 0L,
    val rate: Double = 0.0
)

@Keep
@IgnoreExtraProperties
data class DeductionItemDto(
    val name: String = "",
    val type: String = DeductionType.PERCENTAGE.wireValue,
    val value: Double = 0.0
)

@Keep
@IgnoreExtraProperties
data class PartnerSalaryItemDto(
    val name: String = "",
    val amount: Double = 0.0
)

@Keep
@IgnoreExtraProperties
data class BudgetCategoryDto(
    val name: String = "",
    val values: List<Double> = emptyList()
)

@Keep
@IgnoreExtraProperties
data class FinanceConfigDto(
    @DocumentId val id: String = "",
    val userId: String = "",
    val incomeMode: String = IncomeMode.CONJUNTO.wireValue,
    val salary: SalaryConfigDto = SalaryConfigDto(),
    val earnings: List<EarningItemDto>? = null,
    val deductions: List<DeductionItemDto>? = null,
    val partnerSalaries: List<PartnerSalaryItemDto>? = null,
    val months: List<String> = emptyList(),
    val categories: List<BudgetCategoryDto> = emptyList(),
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

data class ComputedEarning(
    val item: EarningItemData,
    val subtotal: Double
)

data class ComputedDeduction(
    val item: DeductionItemData,
    val amount: Double
)

data class SalaryMetrics(
    val earningsBreakdown: List<ComputedEarning>,
    val totalBruto: Double,
    val deductionBreakdown: List<ComputedDeduction>,
    val totalDescuentos: Double,
    val tuNeto: Double,
    val partnerSalariesBreakdown: List<PartnerSalaryItemData>,
    val sueldoNovia: Double,
    val totalNetoConjunto: Double,
    val activeSyncedIncome: Double
)

data class MonthlyBudgetMetrics(
    val monthTotals: List<Double>,
    val monthDiffs: List<Double>,
    val maxAmount: Double,
    val maxMonth: String,
    val minAmount: Double,
    val minMonth: String
)

object FixedRates {
    const val PCT_CONTINGENCIAS = 4.85
    const val PCT_DESEMPLEO = 1.55
    const val PCT_FORMACION = 0.10
    const val CUOTA_SOCIOS = 135.28
}

fun defaultEarnings(salary: SalaryData = SalaryData()): List<EarningItemData> = listOf(
    EarningItemData(
        id = "earn_0",
        name = salary.etiquetaAdicional.ifBlank { "Adicional" },
        type = EarningType.FIXED,
        amount = salary.conceptoAdicional.coerceIn(0.0, 1_000_000.0)
    ),
    EarningItemData(
        id = "earn_1",
        name = "Monto fijo",
        type = EarningType.FIXED,
        amount = salary.montoFijo.coerceIn(0.0, 1_000_000.0)
    ),
    EarningItemData(
        id = "earn_2",
        name = "Nocturnidad",
        type = EarningType.QUANTITY_RATE,
        quantity = salary.diasNocturnidad.coerceIn(0, 1000),
        rate = salary.valorNocturnidad.coerceIn(0.0, 100_000.0)
    ),
    EarningItemData(
        id = "earn_3",
        name = "Festivos",
        type = EarningType.QUANTITY_RATE,
        quantity = salary.diasFestivos.coerceIn(0, 1000),
        rate = salary.valorFestivos.coerceIn(0.0, 100_000.0)
    ),
    EarningItemData(
        id = "earn_4",
        name = "Incentivos",
        type = EarningType.FIXED,
        amount = salary.incentivos.coerceIn(0.0, 1_000_000.0)
    )
)

fun defaultDeductions(pctIrpf: Double = 18.0): List<DeductionItemData> = listOf(
    DeductionItemData("ded_0", "IRPF", DeductionType.PERCENTAGE, pctIrpf.coerceIn(0.0, 100.0)),
    DeductionItemData("ded_1", "Contingencias comunes", DeductionType.PERCENTAGE, FixedRates.PCT_CONTINGENCIAS),
    DeductionItemData("ded_2", "Desempleo", DeductionType.PERCENTAGE, FixedRates.PCT_DESEMPLEO),
    DeductionItemData("ded_3", "Formación profesional", DeductionType.PERCENTAGE, FixedRates.PCT_FORMACION),
    DeductionItemData("ded_4", "Cuota socios", DeductionType.FIXED, FixedRates.CUOTA_SOCIOS)
)

val MONTH_SUGGESTIONS = listOf(
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
)

val ORIGINAL_MONTHS = listOf("Enero", "Febrero", "Marzo", "Abril", "Mayo")

val ORIGINAL_CATEGORIES = listOf(
    BudgetCategoryData("cat_0", "Servicios", listOf(420.0, 360.0, 420.0, 360.0, 420.0)),
    BudgetCategoryData("cat_1", "Alquiler", listOf(1090.0, 1090.0, 1090.0, 1090.0, 1090.0)),
    BudgetCategoryData("cat_2", "Comida", listOf(350.0, 400.0, 350.0, 400.0, 350.0)),
    BudgetCategoryData("cat_3", "Ahorro", listOf(150.0, 200.0, 200.0, 200.0, 200.0)),
    BudgetCategoryData("cat_4", "Juli", listOf(260.0, 200.0, 200.0, 200.0, 200.0)),
    BudgetCategoryData("cat_5", "Lis", listOf(260.0, 200.0, 200.0, 200.0, 200.0)),
    BudgetCategoryData("cat_6", "Orange", listOf(0.0, 50.0, 0.0, 56.0, 65.0)),
    BudgetCategoryData("cat_7", "Tarjeta", listOf(100.0, 0.0, 0.0, 0.0, 0.0))
)

fun defaultPartnerSalaries(salary: SalaryData = SalaryData()): List<PartnerSalaryItemData> = listOf(
    PartnerSalaryItemData(
        id = "partner_0",
        name = salary.etiquetaNovia.ifBlank { "Sueldo de Lis" },
        amount = salary.sueldoNovia.coerceIn(0.0, 1_000_000.0)
    )
)

fun originalFinanceState(): FinanceState = FinanceState(
    incomeMode = IncomeMode.CONJUNTO,
    salary = SalaryData(),
    earnings = defaultEarnings(),
    deductions = defaultDeductions(pctIrpf = 18.0),
    partnerSalaries = defaultPartnerSalaries(),
    months = ORIGINAL_MONTHS,
    categories = ORIGINAL_CATEGORIES
)

fun round2(num: Double): Double {
    if (!num.isFinite()) return 0.0
    return round(num * 100.0) / 100.0
}

fun formatEuro(amount: Double): String {
    val safeVal = if (amount.isFinite()) round2(amount) else 0.0
    val negative = safeVal < 0
    val absVal = abs(safeVal)
    val fixed = String.format(java.util.Locale.US, "%.2f", absVal)
    val parts = fixed.split('.')
    val intPart = parts[0].reversed().chunked(3).joinToString(".").reversed()
    val formatted = "$intPart,${parts[1]} €"
    return if (negative) "−$formatted" else formatted
}

fun formatSignedEuro(amount: Double): String {
    val valRounded = round2(amount)
    return when {
        valRounded > 0.0 -> "+${formatEuro(valRounded)}"
        valRounded < 0.0 -> "−${formatEuro(abs(valRounded))}"
        else -> formatEuro(0.0)
    }
}

fun formatPercent(pct: Double): String {
    val safe = if (pct.isFinite()) pct else 0.0
    return String.format(java.util.Locale.US, "%.2f", safe)
        .trimEnd('0')
        .let { if (it.endsWith('.')) "${it}0" else it }
        .replace('.', ',')
}

fun computeSalaryMetrics(state: FinanceState): SalaryMetrics {
    val earningsBreakdown = state.earnings.map { item ->
        val subtotal = when (item.type) {
            EarningType.FIXED -> round2(item.amount.coerceIn(0.0, 1_000_000.0))
            EarningType.QUANTITY_RATE -> round2(
                item.quantity.coerceIn(0, 1000) * item.rate.coerceIn(0.0, 100_000.0)
            )
        }
        ComputedEarning(item = item, subtotal = subtotal)
    }
    val totalBruto = round2(earningsBreakdown.sumOf { it.subtotal })

    val breakdown = state.deductions.map { item ->
        val amount = when (item.type) {
            DeductionType.PERCENTAGE -> round2(totalBruto * (item.value.coerceIn(0.0, 100.0) / 100.0))
            DeductionType.FIXED -> round2(item.value.coerceIn(0.0, 1_000_000.0))
        }
        ComputedDeduction(item = item, amount = amount)
    }

    val totalDescuentos = round2(breakdown.sumOf { it.amount })
    val tuNeto = round2(totalBruto - totalDescuentos)
    val partnerBreakdown = state.partnerSalaries.map { item ->
        item.copy(amount = round2(item.amount.coerceIn(0.0, 1_000_000.0)))
    }
    val sueldoNovia = round2(partnerBreakdown.sumOf { it.amount })
    val totalNetoConjunto = round2(tuNeto + sueldoNovia)
    val activeSyncedIncome = if (state.incomeMode == IncomeMode.SOLO) tuNeto else totalNetoConjunto

    return SalaryMetrics(
        earningsBreakdown = earningsBreakdown,
        totalBruto = totalBruto,
        deductionBreakdown = breakdown,
        totalDescuentos = totalDescuentos,
        tuNeto = tuNeto,
        partnerSalariesBreakdown = partnerBreakdown,
        sueldoNovia = sueldoNovia,
        totalNetoConjunto = totalNetoConjunto,
        activeSyncedIncome = activeSyncedIncome
    )
}

fun computeMonthlyMetrics(state: FinanceState, syncedIncome: Double): MonthlyBudgetMetrics {
    val numMonths = state.months.size
    if (numMonths == 0) {
        return MonthlyBudgetMetrics(emptyList(), emptyList(), 0.0, "—", 0.0, "—")
    }

    val totals = DoubleArray(numMonths) { 0.0 }
    state.categories.forEach { cat ->
        for (m in 0 until numMonths) {
            val v = cat.values.getOrNull(m) ?: 0.0
            totals[m] = round2(totals[m] + round2(v.coerceAtLeast(0.0)))
        }
    }

    var maxVal = Double.NEGATIVE_INFINITY
    var minVal = Double.POSITIVE_INFINITY
    var maxMonth = "—"
    var minMonth = "—"

    val diffList = mutableListOf<Double>()
    val totalList = totals.toList()

    totalList.forEachIndexed { idx, tot ->
        diffList.add(round2(syncedIncome - tot))
        val monthName = state.months[idx].ifBlank { "Mes ${idx + 1}" }
        if (tot > maxVal) {
            maxVal = tot
            maxMonth = monthName
        }
        if (tot < minVal) {
            minVal = tot
            minMonth = monthName
        }
    }

    return MonthlyBudgetMetrics(
        monthTotals = totalList,
        monthDiffs = diffList,
        maxAmount = if (maxVal == Double.NEGATIVE_INFINITY) 0.0 else maxVal,
        maxMonth = maxMonth,
        minAmount = if (minVal == Double.POSITIVE_INFINITY) 0.0 else minVal,
        minMonth = minMonth
    )
}

fun buildSummaryClipboardText(state: FinanceState, m: SalaryMetrics): String {
    val earningLines = m.earningsBreakdown.map { (item, subtotal) ->
        val name = item.name.trim().ifEmpty { "Devengo" }
        when (item.type) {
            EarningType.FIXED -> "• $name: ${formatEuro(subtotal)}"
            EarningType.QUANTITY_RATE -> "• $name (${item.quantity} × ${formatEuro(item.rate)}): ${formatEuro(subtotal)}"
        }
    }

    val deductionLines = m.deductionBreakdown.map { (item, amount) ->
        val name = item.name.trim().ifEmpty { "Deducción" }
        val suffix = when (item.type) {
            DeductionType.PERCENTAGE -> "${formatPercent(item.value)}%"
            DeductionType.FIXED -> "Cuota fija"
        }
        "• $name ($suffix): -${formatEuro(amount)}"
    }

    val partnerLines = m.partnerSalariesBreakdown.map { item ->
        val name = item.name.trim().ifEmpty { "Nómina adicional" }
        "(+) $name: ${formatEuro(item.amount)}"
    }

    return buildList {
        add(if (partnerLines.isNotEmpty()) "RESUMEN DE NÓMINA Y TOTAL CONJUNTO" else "RESUMEN DE NÓMINA")
        add("------------------------------")
        addAll(earningLines)
        add("TOTAL BRUTO: ${formatEuro(m.totalBruto)}")
        add("------------------------------")
        addAll(deductionLines)
        add("TOTAL DESCUENTOS: -${formatEuro(m.totalDescuentos)}")
        add("TU SUELDO NETO: ${formatEuro(m.tuNeto)}")
        if (partnerLines.isNotEmpty()) {
            add("------------------------------")
            addAll(partnerLines)
            add("TOTAL NETO CONJUNTO: ${formatEuro(m.totalNetoConjunto)}")
        }
    }.joinToString("\n")
}

fun FinanceConfigDto.toDomain(): FinanceState {
    val safeMonths = months.takeIf { it.isNotEmpty() }
        ?.take(24)
        ?.mapIndexed { idx, name -> name.ifBlank { "Mes ${idx + 1}" } }
        ?: ORIGINAL_MONTHS

    val safeCategories = categories.takeIf { it.isNotEmpty() }
        ?.take(50)
        ?.mapIndexed { cIdx, dto ->
            val alignedValues = List(safeMonths.size) { mIdx ->
                (dto.values.getOrNull(mIdx) ?: 0.0).coerceIn(0.0, 1_000_000.0)
            }
            BudgetCategoryData(
                id = "cat_${cIdx}_${dto.name.hashCode()}",
                name = dto.name.ifBlank { "Concepto ${cIdx + 1}" },
                values = alignedValues
            )
        }
        ?: ORIGINAL_CATEGORIES

    val domainSalary = SalaryData(
        etiquetaAdicional = salary.etiquetaAdicional,
        conceptoAdicional = salary.conceptoAdicional.coerceIn(0.0, 1_000_000.0),
        montoFijo = salary.montoFijo.coerceIn(0.0, 1_000_000.0),
        diasNocturnidad = salary.diasNocturnidad.toInt().coerceIn(0, 365),
        valorNocturnidad = salary.valorNocturnidad.coerceIn(0.0, 100_000.0),
        diasFestivos = salary.diasFestivos.toInt().coerceIn(0, 365),
        valorFestivos = salary.valorFestivos.coerceIn(0.0, 100_000.0),
        incentivos = salary.incentivos.coerceIn(0.0, 1_000_000.0),
        pctIrpf = salary.pctIrpf.coerceIn(0.0, 100.0),
        etiquetaNovia = salary.etiquetaNovia,
        sueldoNovia = salary.sueldoNovia.coerceIn(0.0, 1_000_000.0)
    )

    val safeEarnings = earnings?.take(30)?.mapIndexed { eIdx, dto ->
        val type = EarningType.fromWire(dto.type)
        EarningItemData(
            id = "earn_${eIdx}_${dto.name.hashCode()}",
            name = dto.name,
            type = type,
            amount = dto.amount.coerceIn(0.0, 1_000_000.0),
            quantity = dto.quantity.toInt().coerceIn(0, 1000),
            rate = dto.rate.coerceIn(0.0, 100_000.0)
        )
    } ?: defaultEarnings(domainSalary)

    val safeDeductions = deductions?.take(30)?.mapIndexed { dIdx, dto ->
        val type = DeductionType.fromWire(dto.type)
        val maxVal = if (type == DeductionType.FIXED) 1_000_000.0 else 100.0
        DeductionItemData(
            id = "ded_${dIdx}_${dto.name.hashCode()}",
            name = dto.name,
            type = type,
            value = dto.value.coerceIn(0.0, maxVal)
        )
    } ?: defaultDeductions(pctIrpf = domainSalary.pctIrpf)

    val safePartnerSalaries = partnerSalaries?.take(20)?.mapIndexed { pIdx, dto ->
        PartnerSalaryItemData(
            id = "partner_${pIdx}_${dto.name.hashCode()}",
            name = dto.name,
            amount = dto.amount.coerceIn(0.0, 1_000_000.0)
        )
    } ?: defaultPartnerSalaries(domainSalary)

    return FinanceState(
        incomeMode = IncomeMode.fromWire(incomeMode),
        salary = domainSalary,
        earnings = safeEarnings,
        deductions = safeDeductions,
        partnerSalaries = safePartnerSalaries,
        months = safeMonths,
        categories = safeCategories
    )
}
