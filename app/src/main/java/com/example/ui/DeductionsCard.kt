package com.example.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.model.DeductionItemData
import com.example.model.DeductionType
import com.example.model.formatEuro
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.components.DecimalNumberField
import com.example.ui.components.EditableLabelField
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.TabularNumberStyle

@Composable
fun DeductionsCard(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel
) {
    val ext = FinanzasTheme.colors
    val m = uiData.salaryMetrics
    val breakdown = m.deductionBreakdown
    var isExpanded by rememberSaveable { mutableStateOf(false) }
    var pendingDeleteIndex by remember { mutableStateOf<Int?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }

    pendingDeleteIndex?.let { idx ->
        val itemName = breakdown.getOrNull(idx)?.item?.name?.ifBlank { "Deducción" } ?: "Deducción"
        ConfirmActionDialog(
            title = "¿Eliminar deducción?",
            message = "Se eliminará «$itemName» de tus deducciones. Si te equivocas, podrás revertirlo con Deshacer.",
            onConfirm = {
                viewModel.deleteDeduction(idx)
                pendingDeleteIndex = null
            },
            onDismiss = { pendingDeleteIndex = null }
        )
    }

    if (showAddDialog) {
        AddDeductionDialog(
            onConfirm = { name, type, value ->
                viewModel.addDeduction(name = name, type = type, value = value)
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
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.subtleSurface)
                    .clickable { isExpanded = !isExpanded }
                    .padding(horizontal = 16.dp, vertical = 12.dp)
                    .testTag("toggle_deductions_card"),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.salary_deductions_title),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = if (isExpanded) {
                            "Pulsa para plegar"
                        } else {
                            "${breakdown.size} deducciones · Pulsa para desplegar"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.textMuted
                    )
                }
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        color = ext.indigoTint,
                        shape = CircleShape
                    ) {
                        Text(
                            text = formatEuro(m.totalDescuentos),
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                    Icon(
                        imageVector = if (isExpanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                        contentDescription = if (isExpanded) "Plegar deducciones" else "Desplegar deducciones",
                        tint = ext.textMuted
                    )
                }
            }

            AnimatedVisibility(
                visible = isExpanded,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut()
            ) {
                Column {
                    HorizontalDivider(color = ext.border)
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        if (breakdown.isEmpty()) {
                            Surface(
                                color = ext.subtleSurface,
                                shape = MaterialTheme.shapes.small,
                                border = BorderStroke(1.dp, ext.border),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "No hay deducciones activas. Pulsa el botón inferior para añadir una retención o cuota.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.textMuted,
                                    modifier = Modifier.padding(14.dp)
                                )
                            }
                        } else {
                            breakdown.forEachIndexed { idx, computed ->
                                key(computed.item.id) {
                                    EditableDeductionRow(
                                        index = idx,
                                        item = computed.item,
                                        amount = computed.amount,
                                        onNameChange = { name -> viewModel.updateDeductionName(idx, name) },
                                        onValueChange = { value -> viewModel.updateDeductionValue(idx, value) },
                                        onDelete = { pendingDeleteIndex = idx }
                                    )
                                }
                            }
                        }

                        OutlinedButton(
                            onClick = { showAddDialog = true },
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, ext.indigoBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = ext.indigoTint,
                                contentColor = MaterialTheme.colorScheme.primary
                            ),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 48.dp)
                                .testTag("add_deduction_button")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Add,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "Añadir deducción",
                                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold)
                            )
                        }
                    }
                }
            }

            // Total Descuentos Footer Bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.ledgerSecondary)
                    .padding(horizontal = 18.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = if (breakdown.size == 1) {
                            "1 deducción activa"
                        } else {
                            "${breakdown.size} deducciones activas"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.ledgerTextMuted
                    )
                    Text(
                        text = "Total Descuentos",
                        style = MaterialTheme.typography.titleMedium,
                        color = ext.ledgerText
                    )
                }
                Text(
                    text = formatEuro(m.totalDescuentos),
                    style = TabularNumberStyle.copy(fontSize = 20.sp, fontWeight = FontWeight.ExtraBold),
                    color = ext.ledgerText
                )
            }
        }
    }
}

@Composable
private fun EditableDeductionRow(
    index: Int,
    item: DeductionItemData,
    amount: Double,
    onNameChange: (String) -> Unit,
    onValueChange: (Double) -> Unit,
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
                    focusBorderColor = MaterialTheme.colorScheme.primary,
                    textStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    minHeight = 44.dp,
                    modifier = Modifier.weight(1f)
                )
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .clickable(onClick = onDelete),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Filled.Close,
                        contentDescription = "Eliminar deducción",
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
                    text = if (item.type == DeductionType.PERCENTAGE) "Porcentaje (%)" else "Cuota fija (€)",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.textMuted
                )
                DecimalNumberField(
                    value = item.value,
                    onValueChange = onValueChange,
                    suffix = if (item.type == DeductionType.PERCENTAGE) "%" else "€",
                    decimals = if (item.type == DeductionType.PERCENTAGE) 2 else 2,
                    backgroundColor = MaterialTheme.colorScheme.surface,
                    borderColor = ext.borderStrong,
                    modifier = Modifier.width(136.dp)
                )
            }
        }
    }
}

@Composable
private fun AddDeductionDialog(
    onConfirm: (name: String, type: DeductionType, value: Double) -> Unit,
    onDismiss: () -> Unit
) {
    val ext = FinanzasTheme.colors
    var name by remember { mutableStateOf("") }
    var isPercentage by remember { mutableStateOf(true) }
    var value by remember { mutableDoubleStateOf(0.0) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text("Nueva deducción", style = MaterialTheme.typography.titleMedium) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Nombre", style = MaterialTheme.typography.labelMedium, color = ext.textMuted)
                    EditableLabelField(
                        value = name,
                        onValueChange = { name = it },
                        backgroundColor = ext.subtleSurface,
                        borderColor = ext.borderStrong,
                        focusBorderColor = MaterialTheme.colorScheme.primary,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                        minHeight = 46.dp,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DeductionsPill(
                        label = "Porcentaje (%)",
                        selected = isPercentage,
                        onClick = { isPercentage = true },
                        modifier = Modifier.weight(1f)
                    )
                    DeductionsPill(
                        label = "Cuota fija (€)",
                        selected = !isPercentage,
                        onClick = { isPercentage = false },
                        modifier = Modifier.weight(1f)
                    )
                }
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(if (isPercentage) "Porcentaje (%)" else "Importe (€)", style = MaterialTheme.typography.labelMedium, color = ext.textMuted)
                    DecimalNumberField(
                        value = value,
                        onValueChange = { value = it },
                        suffix = if (isPercentage) "%" else "€",
                        decimals = 2,
                        backgroundColor = ext.subtleSurface,
                        borderColor = ext.borderStrong,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onConfirm(
                        name.ifBlank { "Deducción" },
                        if (isPercentage) DeductionType.PERCENTAGE else DeductionType.FIXED,
                        value
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary)
            ) {
                Text("Añadir")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancelar") }
        }
    )
}

@Composable
private fun DeductionsPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (selected) MaterialTheme.colorScheme.primary else ext.subtleSurface,
        border = BorderStroke(1.dp, if (selected) MaterialTheme.colorScheme.primary else ext.border),
        modifier = modifier
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp)
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
            )
        }
    }
}
