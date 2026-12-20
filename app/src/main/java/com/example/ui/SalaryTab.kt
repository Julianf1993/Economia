package com.example.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.model.DeductionType
import com.example.model.PartnerSalaryItemData
import com.example.model.buildSummaryClipboardText
import com.example.model.formatEuro
import com.example.model.formatPercent
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.components.DecimalNumberField
import com.example.ui.components.EditableLabelField
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.TabularNumberStyle

@Composable
fun SalaryTab(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel,
    modifier: Modifier = Modifier
) {
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        val isWide = maxWidth >= 880.dp
        val scrollState = rememberScrollState()

        if (isWide) {
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(scrollState)
                    .padding(horizontal = 20.dp, vertical = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(20.dp),
                verticalAlignment = Alignment.Top
            ) {
                Column(
                    modifier = Modifier.weight(1.35f),
                    verticalArrangement = Arrangement.spacedBy(18.dp)
                ) {
                    EarningsCard(uiData = uiData, viewModel = viewModel)
                    DeductionsCard(uiData = uiData, viewModel = viewModel)
                    PartnerSalaryCard(uiData = uiData, viewModel = viewModel)
                }

                Column(
                    modifier = Modifier.weight(0.95f),
                    verticalArrangement = Arrangement.spacedBy(18.dp)
                ) {
                    SummaryLedgerCard(uiData = uiData, viewModel = viewModel)
                }
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(scrollState)
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                SummaryLedgerCard(uiData = uiData, viewModel = viewModel)
                EarningsCard(uiData = uiData, viewModel = viewModel)
                DeductionsCard(uiData = uiData, viewModel = viewModel)
                PartnerSalaryCard(uiData = uiData, viewModel = viewModel)
                Spacer(modifier = Modifier.height(12.dp))
            }
        }
    }
}

@Composable
private fun PartnerSalaryCard(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel
) {
    val ext = FinanzasTheme.colors
    val partnerSalaries = uiData.financeState.partnerSalaries
    var pendingDeleteIndex by remember { mutableStateOf<Int?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }

    pendingDeleteIndex?.let { idx ->
        val itemName = partnerSalaries.getOrNull(idx)?.name?.ifBlank { "Nómina adicional" }
            ?: "Nómina adicional"
        ConfirmActionDialog(
            title = "¿Eliminar nómina adicional?",
            message = "Se eliminará «$itemName» del cálculo conjunto. Si te equivocas, podrás revertirlo con Deshacer.",
            onConfirm = {
                viewModel.deletePartnerSalary(idx)
                pendingDeleteIndex = null
            },
            onDismiss = { pendingDeleteIndex = null }
        )
    }

    if (showAddDialog) {
        AddPartnerSalaryDialog(
            onConfirm = { name, amount ->
                viewModel.addPartnerSalary(name = name, amount = amount)
                showAddDialog = false
            },
            onDismiss = { showAddDialog = false }
        )
    }

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, ext.border),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column {
            SectionHeader(
                title = stringResource(R.string.salary_partner_title),
                badgeText = "Suma al neto",
                badgeBg = ext.violetBg,
                badgeColor = ext.violetText
            )

            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (partnerSalaries.isEmpty()) {
                    Surface(
                        color = ext.subtleSurface,
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, ext.border),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "No hay nóminas adicionales activas. Puedes añadir otra si necesitas sumar otro sueldo neto.",
                            style = MaterialTheme.typography.bodySmall,
                            color = ext.textMuted,
                            modifier = Modifier.padding(14.dp)
                        )
                    }
                } else {
                    partnerSalaries.forEachIndexed { idx, item ->
                        key(item.id) {
                            EditablePartnerSalaryRow(
                                index = idx,
                                item = item,
                                onNameChange = { label -> viewModel.updatePartnerSalaryName(idx, label) },
                                onAmountChange = { amount -> viewModel.updatePartnerSalaryAmount(idx, amount) },
                                onDelete = { pendingDeleteIndex = idx }
                            )
                        }
                    }
                }

                OutlinedButton(
                    onClick = { showAddDialog = true },
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, ext.violet.copy(alpha = 0.35f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = ext.violetBg,
                        contentColor = ext.violetText
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .defaultMinSize(minHeight = 48.dp)
                        .testTag("add_partner_salary_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Add,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Añadir nómina adicional",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold)
                    )
                }
            }
        }
    }
}

@Composable
private fun EditablePartnerSalaryRow(
    index: Int,
    item: PartnerSalaryItemData,
    onNameChange: (String) -> Unit,
    onAmountChange: (Double) -> Unit,
    onDelete: () -> Unit
) {
    val ext = FinanzasTheme.colors
    Surface(
        color = ext.subtleSurface,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, ext.border)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                EditableLabelField(
                    value = item.name,
                    onValueChange = onNameChange,
                    backgroundColor = MaterialTheme.colorScheme.surface,
                    borderColor = ext.border,
                    focusBorderColor = ext.violet,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    minHeight = 44.dp,
                    modifier = Modifier
                        .weight(1f)
                        .testTag("input_partner_name_$index")
                )

                Box(
                    modifier = Modifier
                        .size(48.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onDelete)
                        .testTag("delete_partner_salary_$index"),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Filled.Close,
                        contentDescription = "Eliminar ${item.name.ifBlank { "nómina adicional" }}",
                        tint = ext.textMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Importe neto mensual",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.textMuted,
                    modifier = Modifier.weight(1f)
                )
                DecimalNumberField(
                    value = item.amount,
                    onValueChange = onAmountChange,
                    accentColor = ext.violet,
                    backgroundColor = MaterialTheme.colorScheme.surface,
                    borderColor = ext.borderStrong,
                    modifier = Modifier.width(136.dp),
                    testTag = if (index == 0) "input_sueldo_novia" else "input_partner_amount_$index"
                )
            }
        }
    }
}

@Composable
private fun AddPartnerSalaryDialog(
    onConfirm: (name: String, amount: Double) -> Unit,
    onDismiss: () -> Unit
) {
    val ext = FinanzasTheme.colors
    var name by remember { mutableStateOf("") }
    var amount by remember { mutableDoubleStateOf(0.0) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surface,
        title = {
            Text(
                text = "Nueva nómina adicional",
                style = MaterialTheme.typography.titleMedium
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = "Nombre",
                        style = MaterialTheme.typography.labelMedium,
                        color = ext.textMuted
                    )
                    EditableLabelField(
                        value = name,
                        onValueChange = { name = it },
                        backgroundColor = ext.subtleSurface,
                        borderColor = ext.borderStrong,
                        focusBorderColor = ext.violet,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                        minHeight = 46.dp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("add_partner_name_input")
                    )
                }

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = "Importe neto mensual",
                        style = MaterialTheme.typography.labelMedium,
                        color = ext.textMuted
                    )
                    DecimalNumberField(
                        value = amount,
                        onValueChange = { amount = it },
                        suffix = "€",
                        decimals = 2,
                        maxValue = 1_000_000.0,
                        accentColor = ext.violet,
                        backgroundColor = ext.subtleSurface,
                        borderColor = ext.borderStrong,
                        modifier = Modifier.fillMaxWidth(),
                        testTag = "add_partner_amount_input"
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onConfirm(
                        name.ifBlank { "Nómina adicional" },
                        amount
                    )
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = ext.violet,
                    contentColor = Color.White
                ),
                modifier = Modifier.testTag("confirm_add_partner_button")
            ) {
                Text("Añadir")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancelar")
            }
        }
    )
}

@Composable
private fun SummaryLedgerCard(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel
) {
    val ext = FinanzasTheme.colors
    val m = uiData.salaryMetrics
    val clipboard = LocalClipboardManager.current
    val partners = m.partnerSalariesBreakdown

    Surface(
        shape = MaterialTheme.shapes.large,
        color = ext.ledgerBg,
        shadowElevation = 6.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = stringResource(R.string.salary_summary_title),
                    style = MaterialTheme.typography.titleMedium,
                    color = ext.ledgerText
                )

                OutlinedButton(
                    onClick = {
                        val text = buildSummaryClipboardText(uiData.financeState, m)
                        clipboard.setText(AnnotatedString(text))
                        viewModel.notifyMessage("Desglose copiado al portapapeles")
                    },
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, ext.ledgerTextMuted.copy(alpha = 0.35f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = ext.ledgerText),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    modifier = Modifier
                        .height(34.dp)
                        .testTag("copy_summary_button")
                ) {
                    Icon(
                        imageVector = Icons.Filled.ContentCopy,
                        contentDescription = "Copiar desglose",
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Copiar",
                        style = MaterialTheme.typography.labelMedium
                    )
                }
            }

            HorizontalDivider(color = ext.ledgerSecondary)

            val grossLabel = when (m.earningsBreakdown.size) {
                0 -> "Total Bruto (sin devengos)"
                1 -> "Total Bruto (1 devengo)"
                else -> "Total Bruto (${m.earningsBreakdown.size} devengos)"
            }

            val irpfDeduction = m.deductionBreakdown.firstOrNull {
                it.item.type == DeductionType.PERCENTAGE &&
                    it.item.name.contains("IRPF", ignoreCase = true)
            }
            val discountsLabel = when {
                irpfDeduction != null -> "Total Descuentos (IRPF ${formatPercent(irpfDeduction.item.value)}%)"
                m.deductionBreakdown.isEmpty() -> "Total Descuentos (sin deducciones)"
                m.deductionBreakdown.size == 1 -> "Total Descuentos (1 concepto)"
                else -> "Total Descuentos (${m.deductionBreakdown.size} conceptos)"
            }

            SummaryLine(
                label = grossLabel,
                value = formatEuro(m.totalBruto),
                valueColor = ext.emeraldVibrant
            )
            SummaryLine(
                label = discountsLabel,
                value = "− ${formatEuro(m.totalDescuentos)}",
                valueColor = ext.roseVibrant
            )

            Surface(
                color = Color.White.copy(alpha = 0.08f),
                shape = MaterialTheme.shapes.small
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Tu Sueldo Neto",
                        style = MaterialTheme.typography.titleSmall,
                        color = ext.ledgerText
                    )
                    Text(
                        text = formatEuro(m.tuNeto),
                        style = TabularNumberStyle.copy(fontSize = 15.sp),
                        color = ext.emeraldVibrant
                    )
                }
            }

            partners.forEach { partner ->
                val partnerLabel = partner.name.trim().ifEmpty { "Nómina adicional" }
                SummaryLine(
                    label = "(+) $partnerLabel",
                    value = "+ ${formatEuro(partner.amount)}",
                    valueColor = ext.violetVibrant
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(MaterialTheme.shapes.medium)
                    .background(
                        Brush.linearGradient(
                            colors = listOf(
                                MaterialTheme.colorScheme.primary,
                                ext.emerald
                            )
                        )
                    )
                    .padding(16.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = if (partners.isEmpty()) "TOTAL NETO" else "TOTAL NETO CONJUNTO",
                            style = MaterialTheme.typography.labelSmall,
                            color = ext.ledgerSubText
                        )
                        val subtitle = when {
                            partners.isEmpty() -> "Tu sueldo neto mensual"
                            partners.size == 1 -> "Tu sueldo neto + ${partners[0].name.trim().ifEmpty { "Nómina adicional" }}"
                            else -> "Tu sueldo neto + ${partners.size} nóminas adicionales"
                        }
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.85f)
                        )
                    }
                    Text(
                        text = formatEuro(m.totalNetoConjunto),
                        style = TabularNumberStyle.copy(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold),
                        color = Color.White
                    )
                }
            }
        }
    }
}

@Composable
private fun SummaryLine(
    label: String,
    value: String,
    valueColor: Color
) {
    val ext = FinanzasTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = ext.ledgerTextMuted,
            modifier = Modifier.weight(1f)
        )
        Text(
            text = value,
            style = TabularNumberStyle.copy(fontSize = 14.sp),
            color = valueColor
        )
    }
}

@Composable
fun SectionHeader(
    title: String,
    badgeText: String? = null,
    badgeBg: Color = Color.Transparent,
    badgeColor: Color = Color.Transparent
) {
    val ext = FinanzasTheme.colors
    Column {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(ext.subtleSurface)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface
            )
            if (badgeText != null) {
                Surface(
                    color = badgeBg,
                    shape = CircleShape
                ) {
                    Text(
                        text = badgeText.uppercase(),
                        style = MaterialTheme.typography.labelSmall,
                        color = badgeColor,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
        }
        HorizontalDivider(color = ext.border)
    }
}
