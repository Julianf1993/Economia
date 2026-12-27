package com.example.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.IrpfRecommendation
import com.example.model.IrpfTaxRules
import com.example.model.PayersMode
import com.example.model.PayslipRecord
import com.example.model.formatEuro
import com.example.model.formatPercent
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.TabularNumberStyle

@Composable
fun PayslipsTab(
    payslipsUiData: PayslipsUiData,
    payslipsViewModel: PayslipsViewModel,
    onApplyIrpf: (Double) -> Unit,
    modifier: Modifier = Modifier
) {
    val scrollState = rememberScrollState()
    var pendingDeletePayslip by remember { mutableStateOf<PayslipRecord?>(null) }

    LaunchedEffect(Unit) {
        payslipsViewModel.syncLegislationIfStale()
    }

    val docPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            payslipsViewModel.analyzeAndSavePayslips(uris)
        }
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia(maxItems = 5)
    ) { uris ->
        if (uris.isNotEmpty()) {
            payslipsViewModel.analyzeAndSavePayslips(uris)
        }
    }

    pendingDeletePayslip?.let { target ->
        ConfirmActionDialog(
            title = "¿Eliminar nómina?",
            message = "Se eliminará «${target.periodLabel}» (${target.fileName}) y se recalculará tu recomendación de IRPF.",
            onConfirm = {
                payslipsViewModel.deletePayslip(target.id)
                pendingDeletePayslip = null
            },
            onDismiss = { pendingDeletePayslip = null }
        )
    }

    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.TopCenter
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .widthIn(max = 860.dp)
                .verticalScroll(scrollState)
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            UploadPayslipCard(
                analysisState = payslipsUiData.analysisState,
                onPickDocument = {
                    docPickerLauncher.launch(arrayOf("application/pdf", "image/*"))
                },
                onPickPhotos = {
                    photoPickerLauncher.launch(
                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                    )
                },
                onDismissError = { payslipsViewModel.clearAnalysisError() }
            )

            UploadedPayslipsListCard(
                payslips = payslipsUiData.payslips,
                isLoadingList = payslipsUiData.isLoadingList,
                onRequestDelete = { payslip -> pendingDeletePayslip = payslip }
            )

            IrpfRecommendationSection(
                recommendation = payslipsUiData.recommendation,
                payersMode = payslipsUiData.payersMode,
                annualPeriodsOverride = payslipsUiData.annualPeriodsOverride,
                taxRules = payslipsUiData.taxRules,
                legislationSyncState = payslipsUiData.legislationSyncState,
                onSelectPayersMode = { payslipsViewModel.setPayersMode(it) },
                onSelectPeriodsOverride = { payslipsViewModel.setAnnualPeriodsOverride(it) },
                onApplyIrpf = onApplyIrpf,
                onRefreshLegislation = { payslipsViewModel.refreshLegislationNow() },
                onDismissLegislationError = { payslipsViewModel.clearLegislationError() },
                onResetLegislation = { payslipsViewModel.resetTaxRulesToDefault() }
            )

            Spacer(modifier = Modifier.height(12.dp))
        }
    }
}

@Composable
private fun UploadPayslipCard(
    analysisState: PayslipAnalysisState,
    onPickDocument: () -> Unit,
    onPickPhotos: () -> Unit,
    onDismissError: () -> Unit
) {
    val ext = FinanzasTheme.colors
    val isAnalyzing = analysisState is PayslipAnalysisState.Analyzing

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = BorderStroke(1.dp, ext.border),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column {
            SectionHeader(
                title = "Subir nóminas",
                badgeText = "PDF o foto",
                badgeBg = ext.indigoTint,
                badgeColor = MaterialTheme.colorScheme.primary
            )

            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text(
                    text = "Sube tus nóminas en PDF o imagen. Analizaremos tu salario bruto, retenciones de IRPF y cotizaciones a la Seguridad Social para indicarte abajo qué IRPF te conviene tener.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = ext.textMuted
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onPickDocument,
                        enabled = !isAnalyzing,
                        shape = MaterialTheme.shapes.small,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary
                        ),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 48.dp)
                            .testTag("upload_payslip_doc_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.UploadFile,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Subir PDF / archivo",
                            style = MaterialTheme.typography.labelLarge,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    OutlinedButton(
                        onClick = onPickPhotos,
                        enabled = !isAnalyzing,
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, ext.emeraldBorder),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = ext.emeraldBg,
                            contentColor = ext.emerald
                        ),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp),
                        modifier = Modifier
                            .weight(1f)
                            .defaultMinSize(minHeight = 48.dp)
                            .testTag("upload_payslip_photo_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.PhotoLibrary,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Elegir foto",
                            style = MaterialTheme.typography.labelLarge,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                when (analysisState) {
                    is PayslipAnalysisState.Analyzing -> {
                        Surface(
                            color = ext.indigoTint,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, ext.indigoBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(20.dp),
                                    strokeWidth = 2.5.dp,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                val currentStep = (analysisState.completed + 1).coerceAtMost(analysisState.total)
                                Text(
                                    text = "Analizando nómina $currentStep de ${analysisState.total}...",
                                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                        }
                    }

                    is PayslipAnalysisState.Error -> {
                        Surface(
                            color = ext.roseBg,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, ext.rose.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(start = 12.dp, top = 8.dp, bottom = 8.dp, end = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = analysisState.message,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.rose,
                                    modifier = Modifier.weight(1f)
                                )
                                IconButton(
                                    onClick = onDismissError,
                                    modifier = Modifier.size(48.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.Close,
                                        contentDescription = "Cerrar aviso de error",
                                        tint = ext.rose
                                    )
                                }
                            }
                        }
                    }

                    PayslipAnalysisState.Idle -> Unit
                }
            }
        }
    }
}

@Composable
private fun UploadedPayslipsListCard(
    payslips: List<PayslipRecord>,
    isLoadingList: Boolean,
    onRequestDelete: (PayslipRecord) -> Unit
) {
    val ext = FinanzasTheme.colors
    var isExpanded by rememberSaveable { mutableStateOf(false) }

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
                    .defaultMinSize(minHeight = 52.dp)
                    .clickable { isExpanded = !isExpanded }
                    .padding(horizontal = 16.dp, vertical = 12.dp)
                    .testTag("toggle_payslips_list"),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Nóminas registradas",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    Text(
                        text = if (isExpanded) {
                            "Pulsa para plegar"
                        } else if (payslips.isEmpty()) {
                            "Sin nóminas todavía · Pulsa para desplegar"
                        } else {
                            "Pulsa para desplegar y ver detalle"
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
                            text = "${payslips.size}",
                            style = MaterialTheme.typography.labelSmall,
                            color = ext.emerald,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }

                    Icon(
                        imageVector = if (isExpanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                        contentDescription = if (isExpanded) "Plegar nóminas registradas" else "Desplegar nóminas registradas",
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
                        if (isLoadingList && payslips.isEmpty()) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 12.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(20.dp),
                                    strokeWidth = 2.dp
                                )
                                Spacer(modifier = Modifier.width(10.dp))
                                Text(
                                    text = "Cargando nóminas guardadas...",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = ext.textMuted
                                )
                            }
                        } else if (payslips.isEmpty()) {
                            Surface(
                                color = ext.subtleSurface,
                                shape = MaterialTheme.shapes.small,
                                border = BorderStroke(1.dp, ext.border),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.ReceiptLong,
                                        contentDescription = null,
                                        tint = ext.textMuted,
                                        modifier = Modifier.size(24.dp)
                                    )
                                    Text(
                                        text = "Aún no has subido ninguna nómina. Cuantas más nóminas del año subas, más exacto será el cálculo de IRPF.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = ext.textMuted
                                    )
                                }
                            }
                        } else {
                            payslips.forEachIndexed { idx, payslip ->
                                PayslipItemCard(
                                    index = idx,
                                    payslip = payslip,
                                    onDeleteClick = { onRequestDelete(payslip) }
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PayslipItemCard(
    index: Int,
    payslip: PayslipRecord,
    onDeleteClick: () -> Unit
) {
    val ext = FinanzasTheme.colors

    Surface(
        color = ext.subtleSurface,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, ext.border)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = payslip.periodLabel,
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Surface(
                            color = ext.indigoTint,
                            shape = CircleShape,
                            border = BorderStroke(1.dp, ext.indigoBorder)
                        ) {
                            Text(
                                text = "${payslip.payPeriodsPerYear} pagas",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                            )
                        }
                    }
                    Text(
                        text = payslip.fileName,
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.textMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                IconButton(
                    onClick = onDeleteClick,
                    modifier = Modifier
                        .size(48.dp)
                        .testTag("delete_payslip_$index")
                ) {
                    Icon(
                        imageVector = Icons.Filled.DeleteOutline,
                        contentDescription = "Eliminar nómina ${payslip.periodLabel}",
                        tint = ext.textMuted
                    )
                }
            }

            HorizontalDivider(color = ext.border)

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                PayslipStatCell(
                    label = "Bruto",
                    value = formatEuro(payslip.grossSalary),
                    valueColor = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f)
                )
                PayslipStatCell(
                    label = "IRPF (${formatPercent(payslip.irpfRateApplied)}%)",
                    value = formatEuro(payslip.irpfWithheldAmount),
                    valueColor = ext.rose,
                    modifier = Modifier.weight(1f)
                )
                PayslipStatCell(
                    label = "Seg. Social",
                    value = formatEuro(payslip.socialSecurityAmount),
                    valueColor = ext.textMuted,
                    modifier = Modifier.weight(1f)
                )
                PayslipStatCell(
                    label = "Neto",
                    value = formatEuro(payslip.netSalary),
                    valueColor = ext.emerald,
                    modifier = Modifier.weight(1f)
                )
            }

            if (payslip.notes.isNotBlank()) {
                Text(
                    text = payslip.notes,
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.textMuted
                )
            }
        }
    }
}

@Composable
private fun PayslipStatCell(
    label: String,
    value: String,
    valueColor: Color,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall,
            color = ext.textMuted,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Text(
            text = value,
            style = TabularNumberStyle.copy(fontSize = 13.sp, fontWeight = FontWeight.Bold),
            color = valueColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun IrpfRecommendationSection(
    recommendation: IrpfRecommendation?,
    payersMode: PayersMode,
    annualPeriodsOverride: Int?,
    taxRules: IrpfTaxRules,
    legislationSyncState: LegislationSyncState,
    onSelectPayersMode: (PayersMode) -> Unit,
    onSelectPeriodsOverride: (Int?) -> Unit,
    onApplyIrpf: (Double) -> Unit,
    onRefreshLegislation: () -> Unit,
    onDismissLegislationError: () -> Unit,
    onResetLegislation: () -> Unit
) {
    val ext = FinanzasTheme.colors

    if (recommendation == null) {
        Card(
            shape = MaterialTheme.shapes.large,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
            border = BorderStroke(1.dp, ext.border)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = "IRPF recomendado para la Renta",
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = "Cuando subas tus nóminas arriba, aquí verás el porcentaje de IRPF recomendado para evitar sorpresas o no tener que pagar de más al hacer la Declaración de la Renta.",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.textMuted
                )
                IrpfLegislationCardPanel(
                    taxRules = taxRules,
                    syncState = legislationSyncState,
                    isDarkTheme = false,
                    onRefresh = onRefreshLegislation,
                    onDismissError = onDismissLegislationError,
                    onResetToDefault = onResetLegislation
                )
            }
        }
        return
    }

    Surface(
        shape = MaterialTheme.shapes.large,
        color = ext.ledgerBg,
        shadowElevation = 6.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "IRPF recomendado para la Renta",
                style = MaterialTheme.typography.titleMedium,
                color = ext.ledgerText
            )

            // Options row 1: Payers count
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Situación de pagadores en el año",
                    style = MaterialTheme.typography.labelSmall,
                    color = ext.ledgerTextMuted
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DarkOptionPill(
                        label = "1 pagador",
                        selected = payersMode == PayersMode.ONE_PAYER,
                        onClick = { onSelectPayersMode(PayersMode.ONE_PAYER) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("payers_mode_one")
                    )
                    DarkOptionPill(
                        label = "2 o más pagadores",
                        selected = payersMode == PayersMode.MULTIPLE_PAYERS,
                        onClick = { onSelectPayersMode(PayersMode.MULTIPLE_PAYERS) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("payers_mode_multi")
                    )
                }
            }

            // Options row 2: Pay periods per year
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Pagas anuales estimadas",
                    style = MaterialTheme.typography.labelSmall,
                    color = ext.ledgerTextMuted
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DarkOptionPill(
                        label = "Auto (${recommendation.annualPeriodsUsed})",
                        selected = annualPeriodsOverride == null,
                        onClick = { onSelectPeriodsOverride(null) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("periods_auto")
                    )
                    DarkOptionPill(
                        label = "12 pagas",
                        selected = annualPeriodsOverride == 12,
                        onClick = { onSelectPeriodsOverride(12) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("periods_12")
                    )
                    DarkOptionPill(
                        label = "14 pagas",
                        selected = annualPeriodsOverride == 14,
                        onClick = { onSelectPeriodsOverride(14) },
                        modifier = Modifier
                            .weight(1f)
                            .testTag("periods_14")
                    )
                }
            }

            // Hero Highlight Box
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
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(
                            text = "IRPF RECOMENDADO EN NÓMINA",
                            style = MaterialTheme.typography.labelSmall,
                            color = ext.ledgerSubText
                        )
                        Text(
                            text = "Para no tener que pagar al declarar la Renta",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.9f)
                        )
                    }
                    Spacer(modifier = Modifier.width(12.dp))
                    Text(
                        text = "${formatPercent(recommendation.recommendedIrpfRate)}%",
                        style = TabularNumberStyle.copy(fontSize = 28.sp, fontWeight = FontWeight.ExtraBold),
                        color = Color.White,
                        modifier = Modifier.testTag("recommended_irpf_value")
                    )
                }
            }

            // Threshold status explanation
            val thresholdText = if (recommendation.mustFileRentaByIncome) {
                "Con ${formatEuro(recommendation.estimatedAnnualGross)} brutos anuales superas el umbral de ${formatEuro(recommendation.filingThresholdEuro)} (${payersMode.label}), por lo que tendrás que presentar la Renta. Con un ${formatPercent(recommendation.recommendedIrpfRate)}% cubrirías tu cuota sin pagar diferencia."
            } else {
                "Con ${formatEuro(recommendation.estimatedAnnualGross)} brutos anuales no superas el límite general de ${formatEuro(recommendation.filingThresholdEuro)} (${payersMode.label}) para estar obligado a declarar. Si decides presentarla o quieres ir cubierto, el porcentaje exacto sería ${formatPercent(recommendation.recommendedIrpfRate)}%."
            }
            Surface(
                color = Color.White.copy(alpha = 0.08f),
                shape = MaterialTheme.shapes.small
            ) {
                Text(
                    text = thresholdText,
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.ledgerText,
                    modifier = Modifier.padding(12.dp)
                )
            }

            HorizontalDivider(color = ext.ledgerSecondary)

            LedgerMetricRow(
                label = "Bruto anual estimado (${recommendation.annualPeriodsUsed} pagas)",
                value = formatEuro(recommendation.estimatedAnnualGross),
                valueColor = ext.emeraldVibrant
            )
            LedgerMetricRow(
                label = "Seg. Social anual estimada",
                value = "− ${formatEuro(recommendation.estimatedAnnualSocialSecurity)}",
                valueColor = ext.ledgerTextMuted
            )
            LedgerMetricRow(
                label = "Cuota IRPF anual estimada (${taxRules.taxYear})",
                value = formatEuro(recommendation.estimatedAnnualIrpfTax),
                valueColor = ext.ledgerText
            )
            LedgerMetricRow(
                label = "Retención media en tus nóminas",
                value = "${formatPercent(recommendation.currentAverageIrpfRate)}%",
                valueColor = ext.violetVibrant
            )

            val balance = recommendation.estimatedRentaBalanceWithCurrentRate
            val (balanceText, balanceColor) = when {
                balance > 0.0 -> "+ ${formatEuro(balance)} (a pagar)" to ext.roseVibrant
                balance < 0.0 -> "− ${formatEuro(-balance)} (a devolver)" to ext.emeraldVibrant
                else -> "0,00 € (cuadrada)" to ext.emeraldVibrant
            }
            LedgerMetricRow(
                label = "Resultado Renta si sigues con ${formatPercent(recommendation.currentAverageIrpfRate)}%",
                value = balanceText,
                valueColor = balanceColor
            )

            val catchUp = recommendation.catchUpIrpfRateRemainingYear
            if (
                catchUp != null &&
                recommendation.payslipCount < recommendation.annualPeriodsUsed &&
                catchUp > recommendation.recommendedIrpfRate + 0.05
            ) {
                val remaining = recommendation.annualPeriodsUsed - recommendation.payslipCount
                Surface(
                    color = ext.roseBg.copy(alpha = 0.16f),
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, ext.roseVibrant.copy(alpha = 0.45f))
                ) {
                    Text(
                        text = "Compensación para las $remaining pagas restantes del año: si ya te han retenido un ${formatPercent(recommendation.currentAverageIrpfRate)}% en ${recommendation.payslipCount} nómina(s), necesitarías subir al ${formatPercent(catchUp)}% el resto del año para quedar a 0.",
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.ledgerText,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            Button(
                onClick = { onApplyIrpf(recommendation.recommendedIrpfRate) },
                shape = MaterialTheme.shapes.small,
                colors = ButtonDefaults.buttonColors(
                    containerColor = ext.emerald,
                    contentColor = Color.White
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = 48.dp)
                    .testTag("apply_recommended_irpf_button")
            ) {
                Icon(
                    imageVector = Icons.Filled.CheckCircle,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Aplicar ${formatPercent(recommendation.recommendedIrpfRate)}% de IRPF en 1. Sueldo",
                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold)
                )
            }

            IrpfLegislationCardPanel(
                taxRules = taxRules,
                syncState = legislationSyncState,
                isDarkTheme = true,
                onRefresh = onRefreshLegislation,
                onDismissError = onDismissLegislationError,
                onResetToDefault = onResetLegislation
            )

            Text(
                text = "Estimación orientativa según normativa vigente (${taxRules.taxYear}) sin deducciones familiares o autonómicas específicas.",
                style = MaterialTheme.typography.labelSmall,
                color = ext.ledgerTextMuted
            )
        }
    }
}

@Composable
private fun IrpfLegislationCardPanel(
    taxRules: IrpfTaxRules,
    syncState: LegislationSyncState,
    isDarkTheme: Boolean,
    onRefresh: () -> Unit,
    onDismissError: () -> Unit,
    onResetToDefault: () -> Unit
) {
    val ext = FinanzasTheme.colors
    var showBrackets by rememberSaveable { mutableStateOf(false) }

    val surfaceBg = if (isDarkTheme) Color.White.copy(alpha = 0.06f) else ext.subtleSurface
    val borderColor = if (isDarkTheme) ext.ledgerSecondary else ext.border
    val primaryText = if (isDarkTheme) ext.ledgerText else MaterialTheme.colorScheme.onSurface
    val mutedText = if (isDarkTheme) ext.ledgerTextMuted else ext.textMuted
    val isChecking = syncState is LegislationSyncState.Checking

    Surface(
        color = surfaceBg,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, borderColor),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Public,
                        contentDescription = null,
                        tint = if (taxRules.isSyncedFromLegislation) {
                            if (isDarkTheme) ext.emeraldVibrant else ext.emerald
                        } else {
                            mutedText
                        },
                        modifier = Modifier.size(18.dp)
                    )
                    Column {
                        Text(
                            text = "Normativa IRPF ${taxRules.taxYear}",
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                            color = primaryText
                        )
                        Text(
                            text = taxRules.lastUpdatedLabel,
                            style = MaterialTheme.typography.labelSmall,
                            color = mutedText
                        )
                    }
                }

                OutlinedButton(
                    onClick = onRefresh,
                    enabled = !isChecking,
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, borderColor),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = if (isDarkTheme) ext.emeraldVibrant else MaterialTheme.colorScheme.primary
                    ),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                    modifier = Modifier
                        .defaultMinSize(minHeight = 40.dp)
                        .testTag("refresh_irpf_legislation_button")
                ) {
                    if (isChecking) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(14.dp),
                            strokeWidth = 2.dp,
                            color = if (isDarkTheme) ext.emeraldVibrant else MaterialTheme.colorScheme.primary
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Consultando...",
                            style = MaterialTheme.typography.labelMedium
                        )
                    } else {
                        Icon(
                            imageVector = Icons.Filled.Sync,
                            contentDescription = null,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Actualizar tablas",
                            style = MaterialTheme.typography.labelMedium
                        )
                    }
                }
            }

            if (syncState is LegislationSyncState.Error) {
                Surface(
                    color = ext.roseBg.copy(alpha = if (isDarkTheme) 0.18f else 1f),
                    shape = RoundedCornerShape(8.dp),
                    border = BorderStroke(1.dp, ext.rose.copy(alpha = 0.4f))
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 10.dp, top = 4.dp, bottom = 4.dp, end = 2.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = syncState.message,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isDarkTheme) ext.roseVibrant else ext.rose,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(
                            onClick = onDismissError,
                            modifier = Modifier.size(36.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Close,
                                contentDescription = "Cerrar aviso",
                                tint = if (isDarkTheme) ext.roseVibrant else ext.rose,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { showBrackets = !showBrackets }
                    .padding(vertical = 4.dp)
                    .testTag("toggle_tax_tables"),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (showBrackets) "Ocultar tramos y umbrales aplicados" else "Ver tramos y umbrales aplicados",
                    style = MaterialTheme.typography.labelMedium,
                    color = if (isDarkTheme) ext.emeraldVibrant else MaterialTheme.colorScheme.primary
                )
                Icon(
                    imageVector = if (showBrackets) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                    contentDescription = if (showBrackets) "Ocultar tablas" else "Ver tablas",
                    tint = if (isDarkTheme) ext.emeraldVibrant else MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(18.dp)
                )
            }

            AnimatedVisibility(visible = showBrackets) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    HorizontalDivider(color = borderColor)
                    Text(
                        text = taxRules.sourceSummary,
                        style = MaterialTheme.typography.bodySmall,
                        color = mutedText
                    )
                    Text(
                        text = "Umbral Renta: 1 pagador ${formatEuro(taxRules.onePayerThresholdEuro)} · 2+ pagadores ${formatEuro(taxRules.multiPayerThresholdEuro)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = primaryText
                    )
                    Text(
                        text = "Mínimo personal: ${formatEuro(taxRules.personalMinimumEuro)} · Gasto trabajo: ${formatEuro(taxRules.generalDeductibleExpenseEuro)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = primaryText
                    )

                    var prevLimit = 0.0
                    taxRules.brackets.forEach { bracket ->
                        val rangeLabel = if (bracket.upToEuro == null) {
                            "Desde ${formatEuro(prevLimit)}"
                        } else {
                            val label = "De ${formatEuro(prevLimit)} a ${formatEuro(bracket.upToEuro)}"
                            prevLimit = bracket.upToEuro
                            label
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = rangeLabel,
                                style = MaterialTheme.typography.labelSmall,
                                color = mutedText
                            )
                            Text(
                                text = "${formatPercent(bracket.ratePercent)}%",
                                style = TabularNumberStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
                                color = primaryText
                            )
                        }
                    }

                    if (taxRules.sourceDomains.isNotEmpty()) {
                        Text(
                            text = "Fuentes consultadas: ${taxRules.sourceDomains.joinToString(", ")}",
                            style = MaterialTheme.typography.labelSmall,
                            color = mutedText
                        )
                    }

                    if (taxRules.isSyncedFromLegislation) {
                        TextButton(
                            onClick = onResetToDefault,
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                            modifier = Modifier.testTag("reset_irpf_tables_button")
                        ) {
                            Text(
                                text = "Restaurar tabla base integrada",
                                style = MaterialTheme.typography.labelSmall,
                                color = mutedText
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DarkOptionPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Surface(
        color = if (selected) MaterialTheme.colorScheme.primary else Color.White.copy(alpha = 0.08f),
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(
            1.dp,
            if (selected) MaterialTheme.colorScheme.primary else ext.ledgerSecondary
        ),
        modifier = modifier
            .defaultMinSize(minHeight = 48.dp)
            .clip(RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
    ) {
        Box(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
                color = if (selected) Color.White else ext.ledgerTextMuted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun LedgerMetricRow(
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
            style = MaterialTheme.typography.bodySmall,
            color = ext.ledgerTextMuted,
            modifier = Modifier
                .weight(1f)
                .padding(end = 8.dp)
        )
        Text(
            text = value,
            style = TabularNumberStyle.copy(fontSize = 14.sp, fontWeight = FontWeight.Bold),
            color = valueColor
        )
    }
}
