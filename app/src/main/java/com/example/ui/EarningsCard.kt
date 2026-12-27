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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.model.EarningItemData
import com.example.model.formatEuro
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.components.DecimalNumberField
import com.example.ui.components.EditableLabelField
import com.example.ui.components.IntegerStepperField
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.TabularNumberStyle

@Composable
fun EarningsCard(
    uiData: FinanzasUiData,
    viewModel: FinanzasViewModel
) {
    val ext = FinanzasTheme.colors
    val m = uiData.salaryMetrics
    val breakdown = m.earningsBreakdown
    var isExpanded by rememberSaveable { mutableStateOf(false) }
    var pendingDeleteIndex by remember { mutableStateOf<Int?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }

    pendingDeleteIndex?.let { idx ->
        val itemName = breakdown.getOrNull(idx)?.item?.name?.ifBlank { "Devengo" } ?: "Devengo"
        ConfirmActionDialog(
            title = "¿Eliminar devengo?",
            message = "Se eliminará «$itemName» de tus devengos. Si te equivocas, podrás revertirlo con Deshacer.",
            onConfirm = {
                viewModel.deleteEarning(idx)
                pendingDeleteIndex = null
            },
            onDismiss = { pendingDeleteIndex = null }
        )
    }

    if (showAddDialog) {
        AddEarningDialog(
            onConfirm = { name, type, amount, quantity, rate ->
                viewModel.addEarning(
                    name = name,
                    type = type,
                    amount = amount,
                    quantity = quantity,
                    rate = rate
                )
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
                    .testTag("toggle_earnings_card"),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.salary_earnings_title),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = if (isExpanded) {
                            "Pulsa para plegar"
                        } else {
                            "${breakdown.size} devengos · Pulsa para desplegar"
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
                        color = ext.emeraldBg,
                        shape = CircleShape
                    ) {
                        Text(
                            text = formatEuro(m.totalBruto),
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                            color = ext.emerald,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                    Icon(
                        imageVector = if (isExpanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                        contentDescription = if (isExpanded) "Plegar devengos" else "Desplegar devengos",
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
                                    text = "No hay devengos activos. Pulsa el botón inferior para añadir un concepto salarial.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.textMuted,
                                    modifier = Modifier.padding(14.dp)
                                )
                            }
                        } else {
                            breakdown.forEachIndexed { idx, computed ->
                                key(computed.item.id) {
                                    EditableEarningRow(
                                        index = idx,
                                        item = computed.item,
                                        subtotal = computed.subtotal,
                                        onNameChange = { name -> viewModel.updateEarningName(idx, name) },
                                        onAmountChange = { amount -> viewModel.updateEarningAmount(idx, amount) },
                                        onQuantityChange = { qty -> viewModel.updateEarningQuantity(idx, qty) },
                                        onStepQuantity = { delta -> viewModel.stepEarningQuantity(idx, delta) },
                                        onRateChange = { rate -> viewModel.updateEarningRate(idx, rate) },
                                        onDelete = { pendingDeleteIndex = idx }
                                    )
                                }
                            }
                        }

                        OutlinedButton(
                            onClick = { showAddDialog = true },
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, ext.emeraldBorder),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = ext.emeraldBg,
                                contentColor = ext.emerald
                            ),
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .defaultMinSize(minHeight = 48.dp)
                                .testTag("add_earning_button")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Add,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "Añadir devengo",
                                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold)
                            )
                        }
                    }
                }
            }

            // Total Bruto Footer Bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(ext.emerald)
                    .padding(horizontal = 18.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = if (breakdown.size == 1) {
                            "1 devengo activo"
                        } else {
                            "${breakdown.size} devengos activos"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.White.copy(alpha = 0.88f)
                    )
                    Text(
                        text = "Total Bruto",
                        style = MaterialTheme.typography.titleMedium,
                        color = Color.White
                    )
                }
                Text(
                    text = formatEuro(m.totalBruto),
                    style = TabularNumberStyle.copy(fontSize = 20.sp, fontWeight = FontWeight.ExtraBold),
                    color = Color.White
                )
            }
        }
    }
}

@Composable
private fun EditableEarningRow(
    index: Int,
    item: EarningItemData,
    subtotal: Double,
    onNameChange: (String) -> Unit,
    onAmountChange: (Double) -> Unit,
    onQuantityChange: (Int) -> Unit,
    onStepQuantity: (Int) -> Unit,
    onRateChange: (Double) -> Unit,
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
                    focusBorderColor = ext.emerald,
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
                        contentDescription = "Eliminar devengo",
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
                    text = if (item.type == com.example.model.EarningType.FIXED) "Importe fijo" else "Cantidad × Valor",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.textMuted
                )
                if (item.type == com.example.model.EarningType.FIXED) {
                    DecimalNumberField(
                        value = item.amount,
                        onValueChange = onAmountChange,
                        backgroundColor = MaterialTheme.colorScheme.surface,
                        borderColor = ext.borderStrong,
                        modifier = Modifier.width(136.dp)
                    )
                } else {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IntegerStepperField(
                            value = item.quantity,
                            onValueChange = onQuantityChange,
                            onStep = onStepQuantity,
                            modifier = Modifier.width(96.dp)
                        )
                        Text("×", color = ext.textMuted)
                        DecimalNumberField(
                            value = item.rate,
                            onValueChange = onRateChange,
                            backgroundColor = MaterialTheme.colorScheme.surface,
                            borderColor = ext.borderStrong,
                            modifier = Modifier.width(104.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AddEarningDialog(
    onConfirm: (name: String, type: com.example.model.EarningType, amount: Double, quantity: Int, rate: Double) -> Unit,
    onDismiss: () -> Unit
) {
    val ext = FinanzasTheme.colors
    var name by remember { mutableStateOf("") }
    var isFixed by remember { mutableStateOf(true) }
    var amount by remember { mutableDoubleStateOf(0.0) }
    var quantity by remember { mutableStateOf(0) }
    var rate by remember { mutableDoubleStateOf(0.0) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surface,
        title = { Text("Nuevo devengo", style = MaterialTheme.typography.titleMedium) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Nombre", style = MaterialTheme.typography.labelMedium, color = ext.textMuted)
                    EditableLabelField(
                        value = name,
                        onValueChange = { name = it },
                        backgroundColor = ext.subtleSurface,
                        borderColor = ext.borderStrong,
                        focusBorderColor = ext.emerald,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                        minHeight = 46.dp,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    EarningsPill(
                        label = "Importe fijo",
                        selected = isFixed,
                        onClick = { isFixed = true },
                        modifier = Modifier.weight(1f)
                    )
                    EarningsPill(
                        label = "Cantidad × Valor",
                        selected = !isFixed,
                        onClick = { isFixed = false },
                        modifier = Modifier.weight(1f)
                    )
                }
                if (isFixed) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Importe (€)", style = MaterialTheme.typography.labelMedium, color = ext.textMuted)
                        DecimalNumberField(
                            value = amount,
                            onValueChange = { amount = it },
                            suffix = "€",
                            decimals = 2,
                            backgroundColor = ext.subtleSurface,
                            borderColor = ext.borderStrong,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Cantidad", style = MaterialTheme.typography.labelMedium, color = ext.textMuted)
                            IntegerStepperField(
                                value = quantity,
                                onValueChange = { quantity = it },
                                onStep = { quantity = (quantity + it).coerceAtLeast(0) },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Valor unitario (€)", style = MaterialTheme.typography.labelMedium, color = ext.textMuted)
                            DecimalNumberField(
                                value = rate,
                                onValueChange = { rate = it },
                                suffix = "€",
                                decimals = 2,
                                backgroundColor = ext.subtleSurface,
                                borderColor = ext.borderStrong,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onConfirm(
                        name.ifBlank { "Devengo" },
                        if (isFixed) com.example.model.EarningType.FIXED else com.example.model.EarningType.QUANTITY_RATE,
                        amount,
                        quantity,
                        rate
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = ext.emerald, contentColor = Color.White)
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
private fun EarningsPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (selected) ext.emerald else ext.subtleSurface,
        border = BorderStroke(1.dp, if (selected) ext.emerald else ext.border),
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
                color = if (selected) Color.White else MaterialTheme.colorScheme.onSurface
            )
        }
    }
}
