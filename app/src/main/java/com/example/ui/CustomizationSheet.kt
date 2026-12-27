package com.example.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.PieChart
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Savings
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material.icons.filled.Wallpaper
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.data.CustomizationRepository
import com.example.data.ImageSlot
import com.example.model.AppCustomization
import com.example.model.AppIconMode
import com.example.model.BackgroundMode
import com.example.model.CardCornerStyle
import com.example.model.ColorPalettePreset
import com.example.model.IconShapeStyle
import com.example.model.ThemeModePreference
import com.example.model.VectorBadgeIcon
import com.example.ui.components.ConfirmActionDialog
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.isColorLight
import com.example.ui.theme.paletteSwatchColors
import com.example.ui.theme.parseHexColor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import kotlin.math.roundToInt

private data class ButtonColorChoice(
    val hex: String,
    val name: String,
    val color: Color
)

private val CURATED_BUTTON_COLORS = listOf(
    ButtonColorChoice("#4F46E5", "Índigo Real", Color(0xFF4F46E5)),
    ButtonColorChoice("#2563EB", "Azul Eléctrico", Color(0xFF2563EB)),
    ButtonColorChoice("#0284C7", "Azul Océano", Color(0xFF0284C7)),
    ButtonColorChoice("#0891B2", "Cian Vivo", Color(0xFF0891B2)),
    ButtonColorChoice("#0D9488", "Turquesa", Color(0xFF0D9488)),
    ButtonColorChoice("#059669", "Esmeralda", Color(0xFF059669)),
    ButtonColorChoice("#16A34A", "Verde Jade", Color(0xFF16A34A)),
    ButtonColorChoice("#65A30D", "Lima Ácida", Color(0xFF65A30D)),
    ButtonColorChoice("#CA8A04", "Dorado Intenso", Color(0xFFCA8A04)),
    ButtonColorChoice("#D97706", "Ámbar Cálido", Color(0xFFD97706)),
    ButtonColorChoice("#EA580C", "Naranja Fuego", Color(0xFFEA580C)),
    ButtonColorChoice("#DC2626", "Rojo Carmesí", Color(0xFFDC2626)),
    ButtonColorChoice("#E11D48", "Rosa Rubí", Color(0xFFE11D48)),
    ButtonColorChoice("#DB2777", "Fucsia Neón", Color(0xFFDB2777)),
    ButtonColorChoice("#9333EA", "Violeta Brillante", Color(0xFF9333EA)),
    ButtonColorChoice("#7C3AED", "Púrpura Profundo", Color(0xFF7C3AED)),
    ButtonColorChoice("#475569", "Grafito Pizarra", Color(0xFF475569)),
    ButtonColorChoice("#0F172A", "Obsidiana Noche", Color(0xFF0F172A)),
    ButtonColorChoice("#78350F", "Bronce Café", Color(0xFF78350F)),
    ButtonColorChoice("#BE185D", "Magenta Oscuro", Color(0xFFBE185D))
)

@Composable
fun rememberDecodedBitmap(path: String?): ImageBitmap? {
    val bitmap by produceState<ImageBitmap?>(initialValue = null, key1 = path) {
        value = if (path.isNullOrBlank()) {
            null
        } else {
            withContext(Dispatchers.IO) {
                runCatching {
                    val file = File(path)
                    if (!file.exists()) return@runCatching null
                    val decoded: Bitmap? = BitmapFactory.decodeFile(file.absolutePath)
                    decoded?.asImageBitmap()
                }.getOrNull()
            }
        }
    }
    return bitmap
}

fun vectorIconFor(badge: VectorBadgeIcon): ImageVector = when (badge) {
    VectorBadgeIcon.WALLET -> Icons.Filled.AccountBalanceWallet
    VectorBadgeIcon.SAVINGS -> Icons.Filled.Savings
    VectorBadgeIcon.TRENDING -> Icons.Filled.TrendingUp
    VectorBadgeIcon.BANK -> Icons.Filled.AccountBalance
    VectorBadgeIcon.PAYMENTS -> Icons.Filled.Payments
    VectorBadgeIcon.GRAPH -> Icons.Filled.PieChart
}

@Composable
fun AppBrandLogo(
    customization: AppCustomization,
    size: Dp = 36.dp,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    val shape = when (customization.iconShape) {
        IconShapeStyle.CIRCLE -> CircleShape
        IconShapeStyle.ROUNDED -> RoundedCornerShape((size.value * 0.28f).dp)
    }
    val customBitmap = if (customization.appIconMode == AppIconMode.CUSTOM_IMAGE) {
        rememberDecodedBitmap(customization.customIconPath)
    } else {
        null
    }

    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(
                Brush.linearGradient(
                    colors = listOf(
                        MaterialTheme.colorScheme.primary,
                        ext.emerald
                    )
                )
            ),
        contentAlignment = Alignment.Center
    ) {
        when {
            customization.appIconMode == AppIconMode.CUSTOM_IMAGE && customBitmap != null -> {
                Image(
                    bitmap = customBitmap,
                    contentDescription = stringResource(R.string.app_name),
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
            customization.appIconMode == AppIconMode.VECTOR_ICON -> {
                Icon(
                    imageVector = vectorIconFor(customization.vectorIcon),
                    contentDescription = stringResource(R.string.app_name),
                    tint = Color.White,
                    modifier = Modifier.size((size.value * 0.56f).dp)
                )
            }
            else -> {
                Text(
                    text = "€",
                    fontSize = (size.value * 0.50f).sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = Color.White
                )
            }
        }
    }
}

@Composable
fun CustomizationBackgroundLayer(
    customization: AppCustomization,
    modifier: Modifier = Modifier
) {
    val bgColor = MaterialTheme.colorScheme.background
    val primaryTint = MaterialTheme.colorScheme.primaryContainer
    val secondaryTint = MaterialTheme.colorScheme.secondaryContainer
    val wallpaperBitmap = if (customization.backgroundMode == BackgroundMode.IMAGE) {
        rememberDecodedBitmap(customization.wallpaperPath)
    } else {
        null
    }

    Box(modifier = modifier.background(bgColor)) {
        when (customization.backgroundMode) {
            BackgroundMode.SOLID -> Unit
            BackgroundMode.GRADIENT -> {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                colors = listOf(
                                    primaryTint.copy(alpha = 0.55f),
                                    bgColor,
                                    secondaryTint.copy(alpha = 0.40f)
                                )
                            )
                        )
                )
            }
            BackgroundMode.IMAGE -> {
                if (wallpaperBitmap != null) {
                    Image(
                        bitmap = wallpaperBitmap,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(bgColor.copy(alpha = customization.wallpaperOverlayAlpha))
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CustomizationSheet(
    customization: AppCustomization,
    repository: CustomizationRepository,
    onDismiss: () -> Unit,
    onFeedback: (String) -> Unit
) {
    val ext = FinanzasTheme.colors
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var wallpaperUrl by remember(customization.wallpaperSourceUrl) {
        mutableStateOf(customization.wallpaperSourceUrl.orEmpty())
    }
    var iconUrl by remember(customization.customIconSourceUrl) {
        mutableStateOf(customization.customIconSourceUrl.orEmpty())
    }
    var apiKeyInput by remember(customization.geminiApiKey) {
        mutableStateOf(customization.geminiApiKey)
    }
    var buttonHexInput by remember(customization.customButtonColorHex) {
        mutableStateOf(customization.customButtonColorHex.orEmpty())
    }
    var buttonHexError by remember { mutableStateOf<String?>(null) }
    var isDownloadingWallpaper by remember { mutableStateOf(false) }
    var isDownloadingIcon by remember { mutableStateOf(false) }
    var wallpaperError by remember { mutableStateOf<String?>(null) }
    var iconError by remember { mutableStateOf<String?>(null) }
    var confirmReset by remember { mutableStateOf(false) }

    val wallpaperPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            wallpaperError = null
            scope.launch {
                repository.importImageFromUri(ImageSlot.WALLPAPER, uri)
                    .onSuccess { onFeedback("Fondo actualizado con tu imagen") }
                    .onFailure { wallpaperError = it.message ?: "No se pudo cargar la imagen" }
            }
        }
    }

    val iconPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            iconError = null
            scope.launch {
                repository.importImageFromUri(ImageSlot.APP_ICON, uri)
                    .onSuccess { onFeedback("Icono actualizado con tu imagen") }
                    .onFailure { iconError = it.message ?: "No se pudo cargar la imagen" }
            }
        }
    }

    if (confirmReset) {
        ConfirmActionDialog(
            title = "¿Restablecer apariencia original?",
            message = "Volverán los colores, fondo, tarjetas e icono predeterminados de Finanzas Personales.",
            confirmLabel = "Restablecer",
            isDestructive = true,
            onConfirm = {
                confirmReset = false
                repository.resetAll()
                wallpaperUrl = ""
                iconUrl = ""
                buttonHexInput = ""
                buttonHexError = null
                wallpaperError = null
                iconError = null
                onFeedback("Apariencia restablecida")
            },
            onDismiss = { confirmReset = false }
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        imageVector = Icons.Filled.Palette,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary
                    )
                    Column {
                        Text(
                            text = "Ajustes y personalización",
                            style = MaterialTheme.typography.titleLarge,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            text = "Colores, fondo, tarjetas e icono de la app",
                            style = MaterialTheme.typography.bodySmall,
                            color = ext.textMuted
                        )
                    }
                }
                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.testTag("close_customization_button")
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Close,
                        contentDescription = "Cerrar ajustes"
                    )
                }
            }

            // Live Mini Preview
            Card(
                shape = MaterialTheme.shapes.large,
                border = BorderStroke(1.dp, ext.border),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(modifier = Modifier.fillMaxWidth()) {
                    CustomizationBackgroundLayer(
                        customization = customization,
                        modifier = Modifier.matchParentSize()
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        AppBrandLogo(customization = customization, size = 48.dp)
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(R.string.brand_title),
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onBackground
                            )
                            Text(
                                text = "${customization.palette.label} · ${customization.themeMode.label}",
                                style = MaterialTheme.typography.bodySmall,
                                color = ext.textMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Surface(
                            color = MaterialTheme.colorScheme.primary,
                            shape = MaterialTheme.shapes.small
                        ) {
                            Text(
                                text = "Vista previa",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onPrimary,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }

            // Theme Mode
            CustomizationSection(title = "Modo de tema") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    ThemeModePreference.entries.forEach { mode ->
                        val selected = customization.themeMode == mode
                        SelectablePill(
                            label = mode.label,
                            selected = selected,
                            onClick = { repository.setThemeMode(mode) },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("theme_mode_${mode.name.lowercase()}")
                        )
                    }
                }
            }

            // Palette Presets
            CustomizationSection(title = "Paleta de colores") {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    maxItemsInEachRow = 2
                ) {
                    ColorPalettePreset.entries.forEach { preset ->
                        val selected = customization.palette == preset
                        val (primarySwatch, secondarySwatch) = paletteSwatchColors(preset)
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = if (selected) ext.indigoTint else ext.subtleSurface,
                            border = BorderStroke(
                                width = if (selected) 1.5.dp else 1.dp,
                                color = if (selected) MaterialTheme.colorScheme.primary else ext.border
                            ),
                            modifier = Modifier
                                .fillMaxWidth(0.485f)
                                .heightIn(min = 52.dp)
                                .clip(MaterialTheme.shapes.medium)
                                .clickable { repository.setPalette(preset) }
                                .testTag("palette_${preset.name.lowercase()}")
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Box(modifier = Modifier.size(24.dp)) {
                                    Box(
                                        modifier = Modifier
                                            .size(16.dp)
                                            .clip(CircleShape)
                                            .background(primarySwatch)
                                    )
                                    Box(
                                        modifier = Modifier
                                            .size(14.dp)
                                            .align(Alignment.BottomEnd)
                                            .clip(CircleShape)
                                            .background(secondarySwatch)
                                            .border(1.5.dp, MaterialTheme.colorScheme.surface, CircleShape)
                                    )
                                }
                                Text(
                                    text = preset.label,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (selected) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.onSurface
                                    },
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                if (selected) {
                                    Icon(
                                        imageVector = Icons.Filled.Check,
                                        contentDescription = "Seleccionada",
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Button & Action Color Section
            CustomizationSection(title = "Color de botones y acciones") {
                Text(
                    text = "Personaliza el color de los botones principales independientemente de la paleta general.",
                    style = MaterialTheme.typography.bodySmall,
                    color = ext.textMuted
                )

                val isAutoSelected = customization.customButtonColorHex == null
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = if (isAutoSelected) ext.indigoTint else ext.subtleSurface,
                    border = BorderStroke(
                        width = if (isAutoSelected) 1.5.dp else 1.dp,
                        color = if (isAutoSelected) MaterialTheme.colorScheme.primary else ext.border
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(MaterialTheme.shapes.medium)
                        .clickable {
                            repository.setCustomButtonColor(null)
                            buttonHexInput = ""
                            buttonHexError = null
                            onFeedback("Color de botones sincronizado con la paleta")
                        }
                        .testTag("button_color_auto")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        val (primarySwatch, secondarySwatch) = paletteSwatchColors(customization.palette)
                        Box(
                            modifier = Modifier
                                .size(24.dp)
                                .clip(CircleShape)
                                .background(
                                    Brush.linearGradient(
                                        listOf(primarySwatch, secondarySwatch)
                                    )
                                )
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Automático (según la paleta activa)",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (isAutoSelected) FontWeight.Bold else FontWeight.Medium,
                                color = if (isAutoSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
                            )
                            Text(
                                text = "Usa el tono principal de ${customization.palette.label}",
                                style = MaterialTheme.typography.bodySmall,
                                color = ext.textMuted
                            )
                        }
                        if (isAutoSelected) {
                            Icon(
                                imageVector = Icons.Filled.Check,
                                contentDescription = "Seleccionado",
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(2.dp))

                Text(
                    text = "Selección directa de color para botones:",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    CURATED_BUTTON_COLORS.forEach { choice ->
                        val isChosen = customization.customButtonColorHex.equals(choice.hex, ignoreCase = true)
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(choice.color)
                                .border(
                                    width = if (isChosen) 2.5.dp else 1.dp,
                                    color = if (isChosen) MaterialTheme.colorScheme.onSurface else Color.Black.copy(alpha = 0.15f),
                                    shape = CircleShape
                                )
                                .clickable {
                                    repository.setCustomButtonColor(choice.hex)
                                    buttonHexInput = choice.hex
                                    buttonHexError = null
                                    onFeedback("Color de botones: ${choice.name}")
                                }
                                .testTag("button_color_${choice.hex.removePrefix("#").lowercase()}"),
                            contentAlignment = Alignment.Center
                        ) {
                            if (isChosen) {
                                Icon(
                                    imageVector = Icons.Filled.Check,
                                    contentDescription = choice.name,
                                    tint = if (isColorLight(choice.color)) Color(0xFF0F172A) else Color.White,
                                    modifier = Modifier.size(20.dp)
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(4.dp))

                Text(
                    text = "O introduce un código HEX personalizado:",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val previewColor = parseHexColor(buttonHexInput)
                    Box(
                        modifier = Modifier
                            .size(52.dp)
                            .clip(MaterialTheme.shapes.small)
                            .background(previewColor ?: ext.subtleSurface)
                            .border(1.dp, ext.border, MaterialTheme.shapes.small),
                        contentAlignment = Alignment.Center
                    ) {
                        if (previewColor == null) {
                            Text("#", color = ext.textMuted, fontWeight = FontWeight.Bold)
                        }
                    }

                    OutlinedTextField(
                        value = buttonHexInput,
                        onValueChange = { newVal ->
                            buttonHexInput = newVal.take(9)
                            buttonHexError = null
                        },
                        label = { Text("Color HEX") },
                        placeholder = { Text("#4F46E5 o #FF4081") },
                        singleLine = true,
                        isError = buttonHexError != null,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("custom_button_hex_input"),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = {
                            keyboard?.hide()
                            val parsed = parseHexColor(buttonHexInput)
                            if (parsed != null) {
                                val clean = "#" + buttonHexInput.trim().removePrefix("#").uppercase()
                                repository.setCustomButtonColor(clean)
                                buttonHexError = null
                                onFeedback("Color de botones personalizado aplicado: $clean")
                            } else {
                                buttonHexError = "Formato no válido (ej: #FF5722)"
                            }
                        })
                    )

                    Button(
                        onClick = {
                            keyboard?.hide()
                            val parsed = parseHexColor(buttonHexInput)
                            if (parsed != null) {
                                val clean = "#" + buttonHexInput.trim().removePrefix("#").uppercase()
                                repository.setCustomButtonColor(clean)
                                buttonHexError = null
                                onFeedback("Color de botones personalizado aplicado: $clean")
                            } else {
                                buttonHexError = "Formato no válido (ej: #FF5722)"
                            }
                        },
                        modifier = Modifier.testTag("apply_custom_button_hex_button")
                    ) {
                        Text("Aplicar")
                    }
                }

                if (buttonHexError != null) {
                    Text(
                        text = buttonHexError.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.rose
                    )
                }

                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = ext.subtleSurface,
                    border = BorderStroke(1.dp, ext.border),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "Vista previa en vivo de tus botones:",
                            style = MaterialTheme.typography.labelSmall,
                            color = ext.textMuted
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Button(
                                onClick = {},
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Principal", maxLines = 1)
                            }
                            FilledTonalButton(
                                onClick = {},
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Tonal", maxLines = 1)
                            }
                            OutlinedButton(
                                onClick = {},
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Borde", maxLines = 1)
                            }
                        }
                    }
                }
            }

            // Card Corner Style
            CustomizationSection(title = "Estilo de tarjetas") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    CardCornerStyle.entries.forEach { style ->
                        SelectablePill(
                            label = style.label,
                            selected = customization.cardCornerStyle == style,
                            onClick = { repository.setCardCornerStyle(style) },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("corner_style_${style.name.lowercase()}")
                        )
                    }
                }
            }

            HorizontalDivider(color = ext.border)

            // App Background Section
            CustomizationSection(title = "Fondo de la aplicación") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    BackgroundMode.entries.forEach { mode ->
                        val enabled = mode != BackgroundMode.IMAGE || customization.wallpaperPath != null
                        SelectablePill(
                            label = mode.label,
                            selected = customization.backgroundMode == mode,
                            onClick = {
                                if (enabled) {
                                    repository.setBackgroundMode(mode)
                                } else {
                                    wallpaperPicker.launch(
                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                    )
                                }
                            },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("bg_mode_${mode.name.lowercase()}")
                        )
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilledTonalButton(
                        onClick = {
                            wallpaperPicker.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                            )
                        },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                            .testTag("pick_wallpaper_photo_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.PhotoLibrary,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Imagen personal")
                    }

                    if (customization.wallpaperPath != null) {
                        OutlinedButton(
                            onClick = {
                                repository.clearCustomImage(ImageSlot.WALLPAPER)
                                wallpaperError = null
                                onFeedback("Fondo personalizado eliminado")
                            },
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .testTag("clear_wallpaper_button")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.DeleteOutline,
                                contentDescription = "Quitar imagen de fondo",
                                tint = ext.rose,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedTextField(
                        value = wallpaperUrl,
                        onValueChange = {
                            wallpaperUrl = it
                            wallpaperError = null
                        },
                        label = { Text("URL de imagen de fondo") },
                        placeholder = { Text("https://...") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Uri,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                keyboard?.hide()
                                if (!isDownloadingWallpaper && wallpaperUrl.isNotBlank()) {
                                    isDownloadingWallpaper = true
                                    wallpaperError = null
                                    scope.launch {
                                        repository.downloadImageFromUrl(ImageSlot.WALLPAPER, wallpaperUrl)
                                            .onSuccess { onFeedback("Fondo descargado correctamente") }
                                            .onFailure { wallpaperError = it.message ?: "No se pudo descargar" }
                                        isDownloadingWallpaper = false
                                    }
                                }
                            }
                        ),
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("wallpaper_url_input")
                    )

                    Button(
                        onClick = {
                            keyboard?.hide()
                            isDownloadingWallpaper = true
                            wallpaperError = null
                            scope.launch {
                                repository.downloadImageFromUrl(ImageSlot.WALLPAPER, wallpaperUrl)
                                    .onSuccess { onFeedback("Fondo descargado correctamente") }
                                    .onFailure { wallpaperError = it.message ?: "No se pudo descargar" }
                                isDownloadingWallpaper = false
                            }
                        },
                        enabled = !isDownloadingWallpaper && wallpaperUrl.isNotBlank(),
                        shape = MaterialTheme.shapes.medium,
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 14.dp),
                        modifier = Modifier
                            .heightIn(min = 52.dp)
                            .testTag("download_wallpaper_url_button")
                    ) {
                        if (isDownloadingWallpaper) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                color = MaterialTheme.colorScheme.onPrimary,
                                strokeWidth = 2.dp
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Filled.Download,
                                contentDescription = "Descargar fondo desde URL",
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }

                if (wallpaperError != null) {
                    Text(
                        text = wallpaperError.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.rose
                    )
                }

                if (customization.backgroundMode == BackgroundMode.IMAGE && customization.wallpaperPath != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Wallpaper,
                                    contentDescription = null,
                                    tint = ext.textMuted,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "Velo de legibilidad",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                            }
                            Text(
                                text = "${(customization.wallpaperOverlayAlpha * 100).roundToInt()}%",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                        Slider(
                            value = customization.wallpaperOverlayAlpha,
                            onValueChange = { repository.setWallpaperOverlayAlpha(it) },
                            valueRange = 0.25f..0.92f,
                            modifier = Modifier.testTag("wallpaper_overlay_slider")
                        )
                    }
                }
            }

            HorizontalDivider(color = ext.border)

            // App Icon Section
            CustomizationSection(title = "Icono de la app") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    AppIconMode.entries.forEach { mode ->
                        val hasCustom = customization.customIconPath != null
                        SelectablePill(
                            label = mode.label,
                            selected = customization.appIconMode == mode,
                            onClick = {
                                if (mode == AppIconMode.CUSTOM_IMAGE && !hasCustom) {
                                    iconPicker.launch(
                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                    )
                                } else {
                                    repository.setAppIconMode(mode)
                                }
                            },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("icon_mode_${mode.name.lowercase()}")
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    IconShapeStyle.entries.forEach { shapeStyle ->
                        SelectablePill(
                            label = "Forma: ${shapeStyle.label}",
                            selected = customization.iconShape == shapeStyle,
                            onClick = { repository.setIconShape(shapeStyle) },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("icon_shape_${shapeStyle.name.lowercase()}")
                        )
                    }
                }

                // Vector Icons Grid
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    VectorBadgeIcon.entries.forEach { iconOption ->
                        val isSelected = customization.appIconMode == AppIconMode.VECTOR_ICON &&
                            customization.vectorIcon == iconOption
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = if (isSelected) ext.indigoTint else ext.subtleSurface,
                            border = BorderStroke(
                                width = if (isSelected) 1.5.dp else 1.dp,
                                color = if (isSelected) MaterialTheme.colorScheme.primary else ext.border
                            ),
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .clip(MaterialTheme.shapes.medium)
                                .clickable { repository.setVectorIcon(iconOption) }
                                .testTag("vector_icon_${iconOption.name.lowercase()}")
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    imageVector = vectorIconFor(iconOption),
                                    contentDescription = iconOption.label,
                                    tint = if (isSelected) MaterialTheme.colorScheme.primary else ext.textMuted,
                                    modifier = Modifier.size(18.dp)
                                )
                                Text(
                                    text = iconOption.label,
                                    style = MaterialTheme.typography.labelMedium,
                                    color = if (isSelected) {
                                        MaterialTheme.colorScheme.primary
                                    } else {
                                        MaterialTheme.colorScheme.onSurface
                                    }
                                )
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilledTonalButton(
                        onClick = {
                            iconPicker.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                            )
                        },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 48.dp)
                            .testTag("pick_icon_photo_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.PhotoLibrary,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Foto personal para icono")
                    }

                    if (customization.customIconPath != null) {
                        OutlinedButton(
                            onClick = {
                                repository.clearCustomImage(ImageSlot.APP_ICON)
                                iconError = null
                                onFeedback("Icono personalizado eliminado")
                            },
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .testTag("clear_icon_button")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.DeleteOutline,
                                contentDescription = "Quitar imagen del icono",
                                tint = ext.rose,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedTextField(
                        value = iconUrl,
                        onValueChange = {
                            iconUrl = it
                            iconError = null
                        },
                        label = { Text("URL de imagen para icono") },
                        placeholder = { Text("https://...") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Uri,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                keyboard?.hide()
                                if (!isDownloadingIcon && iconUrl.isNotBlank()) {
                                    isDownloadingIcon = true
                                    iconError = null
                                    scope.launch {
                                        repository.downloadImageFromUrl(ImageSlot.APP_ICON, iconUrl)
                                            .onSuccess { onFeedback("Icono descargado correctamente") }
                                            .onFailure { iconError = it.message ?: "No se pudo descargar" }
                                        isDownloadingIcon = false
                                    }
                                }
                            }
                        ),
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("icon_url_input")
                    )

                    Button(
                        onClick = {
                            keyboard?.hide()
                            isDownloadingIcon = true
                            iconError = null
                            scope.launch {
                                repository.downloadImageFromUrl(ImageSlot.APP_ICON, iconUrl)
                                    .onSuccess { onFeedback("Icono descargado correctamente") }
                                    .onFailure { iconError = it.message ?: "No se pudo descargar" }
                                isDownloadingIcon = false
                            }
                        },
                        enabled = !isDownloadingIcon && iconUrl.isNotBlank(),
                        shape = MaterialTheme.shapes.medium,
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 14.dp),
                        modifier = Modifier
                            .heightIn(min = 52.dp)
                            .testTag("download_icon_url_button")
                    ) {
                        if (isDownloadingIcon) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                color = MaterialTheme.colorScheme.onPrimary,
                                strokeWidth = 2.dp
                            )
                        } else {
                            Icon(
                                imageVector = Icons.Filled.Download,
                                contentDescription = "Descargar icono desde URL",
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }

                if (iconError != null) {
                    Text(
                        text = iconError.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.rose
                    )
                }
            }

            HorizontalDivider(color = ext.border)

            // Gemini API Key Section
            CustomizationSection(title = "Inteligencia Artificial (Gemini)") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Introduce tu API Key personal de Gemini. Se usará para actualizar la legislación del IRPF con gemini-3.5-flash-lite y búsqueda de Google.",
                        style = MaterialTheme.typography.bodySmall,
                        color = ext.textMuted
                    )
                    OutlinedTextField(
                        value = apiKeyInput,
                        onValueChange = { newVal ->
                            apiKeyInput = newVal
                            repository.setGeminiApiKey(newVal)
                        },
                        label = { Text("Gemini API Key") },
                        placeholder = { Text("AIza...") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = {
                                keyboard?.hide()
                                onFeedback("API Key de Gemini guardada")
                            }
                        ),
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("gemini_api_key_input")
                    )
                }
            }

            HorizontalDivider(color = ext.border)

            // Reset to defaults
            TextButton(
                onClick = { confirmReset = true },
                colors = ButtonDefaults.textButtonColors(contentColor = ext.rose),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("reset_customization_button")
            ) {
                Icon(
                    imageVector = Icons.Filled.RestartAlt,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Restablecer diseño original",
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}

@Composable
private fun CustomizationSection(
    title: String,
    content: @Composable () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurface,
            fontWeight = FontWeight.Bold
        )
        content()
    }
}

@Composable
private fun SelectablePill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val ext = FinanzasTheme.colors
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = if (selected) MaterialTheme.colorScheme.primary else ext.subtleSurface,
        border = BorderStroke(
            width = 1.dp,
            color = if (selected) MaterialTheme.colorScheme.primary else ext.border
        ),
        modifier = modifier
            .heightIn(min = 48.dp)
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
                color = if (selected) {
                    MaterialTheme.colorScheme.onPrimary
                } else {
                    MaterialTheme.colorScheme.onSurface
                },
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}
