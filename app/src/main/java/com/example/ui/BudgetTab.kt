package com.example.ui

import kotlin.math.abs
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.model.IncomeMode
import com.example.model.formatEuro
import com.example.model.formatSignedEuro
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.components.DecimalNumberField
import com.example.ui.components.EditableLabelField
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.TabularNumberStyle

private val STICKY_CONCEPT_WIDTH = 128.dp
private val MONTH_COL_WIDTH = 112.dp

@Composable
fun BudgetTab(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel,
    modifier: Modifier = Modifier
) {
    val scrollState = rememberScrollState()

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        TopSummarySection(uiData = uiData, viewModel = viewModel)
        MonthlyBreakdownTableCard(uiData = uiData, viewModel = viewModel)
        Spacer(modifier = Modifier.height(12.dp))
    }
}

@Composable
private fun TopSummarySection(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel
) {
    val ext = FinanzasTheme.colors
    val bm = uiData.budgetMetrics

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
            val isWide = maxWidth >= 820.dp

            if (isWide) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    SyncedIncomeCard(
                        uiData = uiData,
                        viewModel = viewModel,
                        modifier = Modifier.weight(1.55f)
                    )
                    KpiCard(
                        label = stringResource(R.string.budget_kpi_max),
                        amount = formatEuro(bm.maxAmount),
                        monthName = bm.maxMonth,
                        amountColor = ext.rose,
                        modifier = Modifier.weight(1f)
                    )
                    KpiCard(
                        label = stringResource(R.string.budget_kpi_min),
                        amount = formatEuro(bm.minAmount),
                        monthName = bm.minMonth,
                        amountColor = ext.emerald,
                        modifier = Modifier.weight(1f)
                    )
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    SyncedIncomeCard(
                        uiData = uiData,
                        viewModel = viewModel,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        KpiCard(
                            label = stringResource(R.string.budget_kpi_max),
                            amount = formatEuro(bm.maxAmount),
                            monthName = bm.maxMonth,
                            amountColor = ext.rose,
                            modifier = Modifier.weight(1f)
                        )
                        KpiCard(
                            label = stringResource(R.string.budget_kpi_min),
                            amount = formatEuro(bm.minAmount),
                            monthName = bm.minMonth,
                            amountColor = ext.emerald,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }

        FirstMonthBalanceCard(uiData = uiData, modifier = Modifier.fillMaxWidth())
    }
}

@Composable
private fun FirstMonthBalanceCard(
    uiData: FinanzasUiData,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    val firstMonthName = uiData.financeState.months.firstOrNull() ?: "Primer mes"
    val diff = uiData.budgetMetrics.monthDiffs.firstOrNull() ?: 0.0
    val isSurplus = diff >= 0.0
    val amountStr = formatEuro(abs(diff))
    val labelText = if (isSurplus) "Sobra en $firstMonthName" else "Falta en $firstMonthName"
    val color = if (isSurplus) ext.emerald else ext.rose

    Card(
        modifier = modifier,
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.5.dp, color),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = labelText.uppercase(),
                    style = MaterialTheme.typography.labelSmall,
                    color = ext.textMuted
                )
                Text(
                    text = if (isSurplus) "Hay un excedente de $amountStr respecto a tus ingresos activos." else "Faltan $amountStr para cubrir los gastos de este mes.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }
            Spacer(modifier = Modifier.width(12.dp))
            Text(
                text = formatSignedEuro(diff),
                style = TabularNumberStyle.copy(fontSize = 18.sp, fontWeight = FontWeight.ExtraBold),
                color = color,
                maxLines = 1
            )
        }
    }
}

@Composable
private fun SyncedIncomeCard(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    val mode = uiData.financeState.incomeMode

    Card(
        modifier = modifier,
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, ext.indigoBorder),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = stringResource(R.string.budget_synced_income_title),
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Surface(
                        color = ext.indigoTint,
                        shape = CircleShape,
                        border = BorderStroke(1.dp, ext.indigoBorder)
                    ) {
                        Text(
                            text = stringResource(R.string.budget_live_badge).uppercase(),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                        )
                    }
                }

                Text(
                    text = formatEuro(uiData.salaryMetrics.activeSyncedIncome),
                    style = TabularNumberStyle.copy(fontSize = 22.sp, fontWeight = FontWeight.ExtraBold),
                    color = MaterialTheme.colorScheme.primary
                )
            }

            Surface(
                color = MaterialTheme.colorScheme.background,
                shape = MaterialTheme.shapes.small,
                border = BorderStroke(1.dp, ext.border)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    IncomeModeButton(
                        text = stringResource(R.string.budget_mode_combined),
                        selected = mode == IncomeMode.CONJUNTO,
                        onClick = { viewModel.setIncomeMode(IncomeMode.CONJUNTO) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("mode_conjunto_button")
                    )
                    IncomeModeButton(
                        text = stringResource(R.string.budget_mode_solo),
                        selected = mode == IncomeMode.SOLO,
                        onClick = { viewModel.setIncomeMode(IncomeMode.SOLO) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("mode_solo_button")
                    )
                }
            }
        }
    }
}

@Composable
private fun IncomeModeButton(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Surface(
        color = if (selected) MaterialTheme.colorScheme.primary else Color.Transparent,
        shape = RoundedCornerShape(6.dp),
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .clickable(onClick = onClick)
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = if (selected) MaterialTheme.colorScheme.onPrimary else ext.textMuted,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp)
        )
    }
}

@Composable
private fun KpiCard(
    label: String,
    amount: String,
    monthName: String,
    amountColor: Color,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Card(
        modifier = modifier,
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, ext.border),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Text(
                text = label.uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = ext.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = amount,
                style = TabularNumberStyle.copy(fontSize = 19.sp, fontWeight = FontWeight.ExtraBold),
                color = amountColor,
                maxLines = 1
            )
            Text(
                text = monthName,
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
                color = ext.textMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun MonthlyBreakdownTableCard(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel
) {
    val ext = FinanzasTheme.colors
    val months = uiData.financeState.months
    val categories = uiData.financeState.categories
    val bm = uiData.budgetMetrics
    val horizontalScroll = rememberScrollState()
    var pendingDeleteMonthIndex by remember { mutableStateOf<Int?>(null) }
    var pendingDeleteCategoryIndex by remember { mutableStateOf<Int?>(null) }

    pendingDeleteMonthIndex?.let { mIdx ->
        val monthName = months.getOrNull(mIdx)?.ifBlank { "Mes" } ?: "Mes"
        ConfirmActionDialog(
            title = "¿Eliminar mes?",
            message = "Se eliminará la columna «$monthName» y sus gastos asociados. Podrás revertirlo con Deshacer.",
            onConfirm = {
                viewModel.deleteMonth(mIdx)
                pendingDeleteMonthIndex = null
            },
            onDismiss = { pendingDeleteMonthIndex = null }
        )
    }

    pendingDeleteCategoryIndex?.let { cIdx ->
        val categoryName = categories.getOrNull(cIdx)?.name?.ifBlank { "Concepto" } ?: "Concepto"
        ConfirmActionDialog(
            title = "¿Eliminar concepto?",
            message = "Se eliminará la fila «$categoryName» del presupuesto. Podrás revertirlo con Deshacer.",
            onConfirm = {
                viewModel.deleteCategory(cIdx)
                pendingDeleteCategoryIndex = null
            },
            onDismiss = { pendingDeleteCategoryIndex = null }
        )
    }

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, ext.border),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column {
            // Card Header with Add Concept / Add Month buttons
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.subtleSurface)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.budget_table_title),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = "Desliza horizontalmente para ver los meses",
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.textMuted
                    )
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.subtleSurface)
                    .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = { viewModel.addCategory() },
                    shape = MaterialTheme.shapes.small,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                    modifier = Modifier
                        .height(40.dp)
                        .testTag("add_concept_button")
                ) {
                    Text(
                        text = stringResource(R.string.budget_add_concept),
                        style = MaterialTheme.typography.labelLarge
                    )
                }

                Button(
                    onClick = { viewModel.addMonth() },
                    shape = MaterialTheme.shapes.small,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = ext.emerald,
                        contentColor = Color.White
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                    modifier = Modifier
                        .height(40.dp)
                        .testTag("add_month_button")
                ) {
                    Text(
                        text = stringResource(R.string.budget_add_month),
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            }

            HorizontalDivider(color = ext.border)

            // TABLE HEADER ROW
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.subtleSurface),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .width(STICKY_CONCEPT_WIDTH)
                        .padding(horizontal = 10.dp, vertical = 12.dp),
                    contentAlignment = Alignment.CenterStart
                ) {
                    Text(
                        text = "CONCEPTO",
                        style = MaterialTheme.typography.labelSmall,
                        color = ext.textMuted
                    )
                }
                VerticalDivider(modifier = Modifier.height(44.dp), color = ext.border)

                Row(
                    modifier = Modifier
                        .weight(1f)
                        .horizontalScroll(horizontalScroll),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    months.forEachIndexed { mIdx, monthName ->
                        Row(
                            modifier = Modifier
                                .width(MONTH_COL_WIDTH)
                                .padding(horizontal = 4.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            EditableLabelField(
                                value = monthName,
                                onValueChange = { viewModel.updateMonthName(mIdx, it) },
                                maxLength = 40,
                                textStyle = MaterialTheme.typography.labelMedium.copy(
                                    fontWeight = FontWeight.Bold,
                                    textAlign = TextAlign.End
                                ),
                                minHeight = 36.dp,
                                modifier = Modifier.weight(1f)
                            )
                            if (months.size > 1) {
                                Box(
                                    modifier = Modifier
                                        .size(32.dp)
                                        .clip(CircleShape)
                                        .clickable { pendingDeleteMonthIndex = mIdx }
                                        .testTag("delete_month_$mIdx"),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Close,
                                        contentDescription = "Eliminar mes $monthName",
                                        tint = ext.textSubtle,
                                        modifier = Modifier.size(14.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            HorizontalDivider(color = ext.border)

            // CATEGORY BODY ROWS
            categories.forEachIndexed { cIdx, category ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.surface),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // Sticky Category Name + Delete
                    Row(
                        modifier = Modifier
                            .width(STICKY_CONCEPT_WIDTH)
                            .padding(start = 6.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        EditableLabelField(
                            value = category.name,
                            onValueChange = { viewModel.updateCategoryName(cIdx, it) },
                            maxLength = 60,
                            textStyle = MaterialTheme.typography.bodyMedium.copy(
                                fontWeight = FontWeight.SemiBold
                            ),
                            minHeight = 40.dp,
                            modifier = Modifier.weight(1f)
                        )
                        if (categories.size > 1) {
                            Box(
                                modifier = Modifier
                                    .size(30.dp)
                                    .clip(CircleShape)
                                    .clickable { pendingDeleteCategoryIndex = cIdx }
                                    .testTag("delete_category_$cIdx"),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Close,
                                    contentDescription = "Eliminar ${category.name}",
                                    tint = ext.textSubtle,
                                    modifier = Modifier.size(14.dp)
                                )
                            }
                        }
                    }

                    VerticalDivider(modifier = Modifier.height(52.dp), color = ext.border)

                    // Scrollable Value Cells
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .horizontalScroll(horizontalScroll),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        months.forEachIndexed { mIdx, _ ->
                            val cellVal = category.values.getOrNull(mIdx) ?: 0.0
                            Box(
                                modifier = Modifier
                                    .width(MONTH_COL_WIDTH)
                                    .padding(horizontal = 6.dp, vertical = 4.dp)
                            ) {
                                DecimalNumberField(
                                    value = cellVal,
                                    onValueChange = { v -> viewModel.updateBudgetCell(cIdx, mIdx, v) },
                                    suffix = "",
                                    decimals = 2,
                                    compactIntegerWhenZero = true,
                                    borderColor = ext.border,
                                    modifier = Modifier.fillMaxWidth(),
                                    testTag = "budget_cell_${cIdx}_${mIdx}"
                                )
                            }
                        }
                    }
                }
                HorizontalDivider(color = ext.border)
            }

            // FOOTER ROW 1: TOTAL MES
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.ledgerBg),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .width(STICKY_CONCEPT_WIDTH)
                        .padding(horizontal = 10.dp, vertical = 14.dp),
                    contentAlignment = Alignment.CenterStart
                ) {
                    Text(
                        text = "TOTAL MES",
                        style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.ExtraBold),
                        color = ext.ledgerText
                    )
                }
                VerticalDivider(modifier = Modifier.height(46.dp), color = ext.ledgerSecondary)

                Row(
                    modifier = Modifier
                        .weight(1f)
                        .horizontalScroll(horizontalScroll),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    bm.monthTotals.forEach { tot ->
                        Box(
                            modifier = Modifier
                                .width(MONTH_COL_WIDTH)
                                .padding(horizontal = 8.dp, vertical = 14.dp),
                            contentAlignment = Alignment.CenterEnd
                        ) {
                            Text(
                                text = formatEuro(tot),
                                style = TabularNumberStyle.copy(fontSize = 13.sp, fontWeight = FontWeight.ExtraBold),
                                color = ext.ledgerText,
                                maxLines = 1
                            )
                        }
                    }
                }
            }
        }
    }
}
