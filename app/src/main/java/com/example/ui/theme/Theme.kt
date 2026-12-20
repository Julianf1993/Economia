package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.example.model.AppCustomization
import com.example.model.CardCornerStyle
import com.example.model.ColorPalettePreset
import com.example.model.ThemeModePreference

@Immutable
data class FinanzasExtendedColors(
    val subtleSurface: Color,
    val border: Color,
    val borderStrong: Color,
    val emerald: Color,
    val emeraldVibrant: Color,
    val emeraldBg: Color,
    val emeraldBorder: Color,
    val emeraldTagBg: Color,
    val rose: Color,
    val roseVibrant: Color,
    val roseBg: Color,
    val violet: Color,
    val violetVibrant: Color,
    val violetBg: Color,
    val violetText: Color,
    val indigoTint: Color,
    val indigoBorder: Color,
    val ledgerBg: Color,
    val ledgerSecondary: Color,
    val ledgerText: Color,
    val ledgerTextMuted: Color,
    val ledgerSubText: Color,
    val textMuted: Color,
    val textSubtle: Color
)

private data class PaletteBundle(
    val lightPrimary: Color,
    val lightPrimaryHover: Color,
    val lightTint: Color,
    val lightBorder: Color,
    val lightPageBg: Color,
    val darkPrimary: Color,
    val darkTint: Color,
    val darkBorder: Color,
    val lightSecondary: Color,
    val darkSecondary: Color
)

private fun paletteBundleFor(preset: ColorPalettePreset): PaletteBundle = when (preset) {
    ColorPalettePreset.INDIGO_EMERALD -> PaletteBundle(
        lightPrimary = IndigoPrimary,
        lightPrimaryHover = IndigoPrimaryHover,
        lightTint = IndigoTintLight,
        lightBorder = IndigoBorderLight,
        lightPageBg = PageBgLight,
        darkPrimary = IndigoLightDark,
        darkTint = IndigoTintDark,
        darkBorder = IndigoPrimaryHover,
        lightSecondary = EmeraldAccent,
        darkSecondary = EmeraldVibrant
    )
    ColorPalettePreset.OCEAN_BLUE -> PaletteBundle(
        lightPrimary = OceanPrimaryLight,
        lightPrimaryHover = OceanPrimaryHover,
        lightTint = OceanTintLight,
        lightBorder = OceanBorderLight,
        lightPageBg = OceanBgLight,
        darkPrimary = OceanPrimaryDark,
        darkTint = OceanTintDark,
        darkBorder = OceanPrimaryHover,
        lightSecondary = OceanSecondaryLight,
        darkSecondary = OceanSecondaryDark
    )
    ColorPalettePreset.FOREST_MINT -> PaletteBundle(
        lightPrimary = ForestPrimaryLight,
        lightPrimaryHover = ForestPrimaryHover,
        lightTint = ForestTintLight,
        lightBorder = ForestBorderLight,
        lightPageBg = ForestBgLight,
        darkPrimary = ForestPrimaryDark,
        darkTint = ForestTintDark,
        darkBorder = ForestPrimaryHover,
        lightSecondary = ForestSecondaryLight,
        darkSecondary = ForestSecondaryDark
    )
    ColorPalettePreset.VIOLET_BERRY -> PaletteBundle(
        lightPrimary = BerryPrimaryLight,
        lightPrimaryHover = BerryPrimaryHover,
        lightTint = BerryTintLight,
        lightBorder = BerryBorderLight,
        lightPageBg = BerryBgLight,
        darkPrimary = BerryPrimaryDark,
        darkTint = BerryTintDark,
        darkBorder = BerryPrimaryHover,
        lightSecondary = BerrySecondaryLight,
        darkSecondary = BerrySecondaryDark
    )
    ColorPalettePreset.AMBER_TERRACOTTA -> PaletteBundle(
        lightPrimary = AmberPrimaryLight,
        lightPrimaryHover = AmberPrimaryHover,
        lightTint = AmberTintLight,
        lightBorder = AmberBorderLight,
        lightPageBg = AmberBgLight,
        darkPrimary = AmberPrimaryDark,
        darkTint = AmberTintDark,
        darkBorder = AmberPrimaryHover,
        lightSecondary = AmberSecondaryLight,
        darkSecondary = AmberSecondaryDark
    )
    ColorPalettePreset.SLATE_MONO -> PaletteBundle(
        lightPrimary = SlatePrimaryLight,
        lightPrimaryHover = SlatePrimaryHover,
        lightTint = SlateTintLight,
        lightBorder = SlateBorderLight,
        lightPageBg = PageBgLight,
        darkPrimary = SlatePrimaryDark,
        darkTint = SlateTintDark,
        darkBorder = BorderStrongDark,
        lightSecondary = SlateSecondaryLight,
        darkSecondary = SlateSecondaryDark
    )
    ColorPalettePreset.CRIMSON_GOLD -> PaletteBundle(
        lightPrimary = CrimsonPrimaryLight,
        lightPrimaryHover = CrimsonPrimaryHover,
        lightTint = CrimsonTintLight,
        lightBorder = CrimsonBorderLight,
        lightPageBg = CrimsonBgLight,
        darkPrimary = CrimsonPrimaryDark,
        darkTint = CrimsonTintDark,
        darkBorder = CrimsonPrimaryHover,
        lightSecondary = CrimsonSecondaryLight,
        darkSecondary = CrimsonSecondaryDark
    )
    ColorPalettePreset.TEAL_CORAL -> PaletteBundle(
        lightPrimary = TealPrimaryLight,
        lightPrimaryHover = TealPrimaryHover,
        lightTint = TealTintLight,
        lightBorder = TealBorderLight,
        lightPageBg = TealBgLight,
        darkPrimary = TealPrimaryDark,
        darkTint = TealTintDark,
        darkBorder = TealPrimaryHover,
        lightSecondary = TealSecondaryLight,
        darkSecondary = TealSecondaryDark
    )
    ColorPalettePreset.ROSE_COPPER -> PaletteBundle(
        lightPrimary = RoseCopperPrimaryLight,
        lightPrimaryHover = RoseCopperPrimaryHover,
        lightTint = RoseCopperTintLight,
        lightBorder = RoseCopperBorderLight,
        lightPageBg = RoseCopperBgLight,
        darkPrimary = RoseCopperPrimaryDark,
        darkTint = RoseCopperTintDark,
        darkBorder = RoseCopperPrimaryHover,
        lightSecondary = RoseCopperSecondaryLight,
        darkSecondary = RoseCopperSecondaryDark
    )
    ColorPalettePreset.SUNSET_PURPLE -> PaletteBundle(
        lightPrimary = SunsetPrimaryLight,
        lightPrimaryHover = SunsetPrimaryHover,
        lightTint = SunsetTintLight,
        lightBorder = SunsetBorderLight,
        lightPageBg = SunsetBgLight,
        darkPrimary = SunsetPrimaryDark,
        darkTint = SunsetTintDark,
        darkBorder = SunsetPrimaryHover,
        lightSecondary = SunsetSecondaryLight,
        darkSecondary = SunsetSecondaryDark
    )
    ColorPalettePreset.CYAN_LIME -> PaletteBundle(
        lightPrimary = CyanLimePrimaryLight,
        lightPrimaryHover = CyanLimePrimaryHover,
        lightTint = CyanLimeTintLight,
        lightBorder = CyanLimeBorderLight,
        lightPageBg = CyanLimeBgLight,
        darkPrimary = CyanLimePrimaryDark,
        darkTint = CyanLimeTintDark,
        darkBorder = CyanLimePrimaryHover,
        lightSecondary = CyanLimeSecondaryLight,
        darkSecondary = CyanLimeSecondaryDark
    )
    ColorPalettePreset.MIDNIGHT_ELECTRIC -> PaletteBundle(
        lightPrimary = MidnightPrimaryLight,
        lightPrimaryHover = MidnightPrimaryHover,
        lightTint = MidnightTintLight,
        lightBorder = MidnightBorderLight,
        lightPageBg = MidnightBgLight,
        darkPrimary = MidnightPrimaryDark,
        darkTint = MidnightTintDark,
        darkBorder = MidnightPrimaryHover,
        lightSecondary = MidnightSecondaryLight,
        darkSecondary = MidnightSecondaryDark
    )
}

fun parseHexColor(hex: String?): Color? {
    if (hex.isNullOrBlank()) return null
    val clean = hex.trim().removePrefix("#")
    return try {
        when (clean.length) {
            6 -> Color(android.graphics.Color.parseColor("#$clean"))
            8 -> Color(android.graphics.Color.parseColor("#$clean"))
            else -> null
        }
    } catch (_: Exception) {
        null
    }
}

fun isColorLight(color: Color): Boolean {
    val luminance = 0.299f * color.red + 0.587f * color.green + 0.114f * color.blue
    return luminance > 0.55f
}

fun paletteSwatchColors(preset: ColorPalettePreset): Pair<Color, Color> {
    val bundle = paletteBundleFor(preset)
    return bundle.lightPrimary to bundle.lightSecondary
}

private fun buildExtendedColors(
    darkTheme: Boolean,
    preset: ColorPalettePreset,
    customButtonColorHex: String? = null
): FinanzasExtendedColors {
    val bundle = paletteBundleFor(preset)
    val customButtonColor = parseHexColor(customButtonColorHex)
    val tint = customButtonColor?.copy(alpha = if (darkTheme) 0.22f else 0.10f)
        ?: if (!darkTheme) bundle.lightTint else bundle.darkTint
    val border = customButtonColor?.copy(alpha = if (darkTheme) 0.45f else 0.25f)
        ?: if (!darkTheme) bundle.lightBorder else bundle.darkBorder

    return if (!darkTheme) {
        FinanzasExtendedColors(
            subtleSurface = SubtleBgLight,
            border = BorderLight,
            borderStrong = BorderStrongLight,
            emerald = bundle.lightSecondary,
            emeraldVibrant = EmeraldVibrant,
            emeraldBg = EmeraldBgLight,
            emeraldBorder = EmeraldBorderLight,
            emeraldTagBg = EmeraldTagBgLight,
            rose = RoseAccent,
            roseVibrant = RoseVibrant,
            roseBg = RoseBgLight,
            violet = VioletAccent,
            violetVibrant = VioletVibrant,
            violetBg = VioletBgLight,
            violetText = VioletTextLight,
            indigoTint = tint,
            indigoBorder = border,
            ledgerBg = LedgerSlate,
            ledgerSecondary = LedgerSlateSecondary,
            ledgerText = LedgerText,
            ledgerTextMuted = LedgerTextMuted,
            ledgerSubText = tint,
            textMuted = TextMutedLight,
            textSubtle = TextSubtleLight
        )
    } else {
        FinanzasExtendedColors(
            subtleSurface = SubtleBgDark,
            border = BorderDark,
            borderStrong = BorderStrongDark,
            emerald = bundle.darkSecondary,
            emeraldVibrant = bundle.darkSecondary,
            emeraldBg = EmeraldBgDark,
            emeraldBorder = EmeraldBorderDark,
            emeraldTagBg = EmeraldBgDark,
            rose = RoseVibrant,
            roseVibrant = RoseVibrant,
            roseBg = RoseBgDark,
            violet = VioletVibrant,
            violetVibrant = VioletVibrant,
            violetBg = VioletBgDark,
            violetText = VioletVibrant,
            indigoTint = tint,
            indigoBorder = border,
            ledgerBg = LedgerSlate,
            ledgerSecondary = LedgerSlateSecondary,
            ledgerText = LedgerText,
            ledgerTextMuted = LedgerTextMuted,
            ledgerSubText = tint,
            textMuted = TextMutedDark,
            textSubtle = TextSubtleDark
        )
    }
}

private fun buildColorScheme(
    darkTheme: Boolean,
    preset: ColorPalettePreset,
    customButtonColorHex: String? = null
): ColorScheme {
    val bundle = paletteBundleFor(preset)
    val customButtonColor = parseHexColor(customButtonColorHex)

    val effectivePrimary = customButtonColor ?: if (!darkTheme) bundle.lightPrimary else bundle.darkPrimary
    val onPrimaryColor = if (isColorLight(effectivePrimary)) Color(0xFF0F172A) else Color.White
    val effectivePrimaryContainer = if (customButtonColor != null) {
        customButtonColor.copy(alpha = if (darkTheme) 0.24f else 0.12f)
    } else {
        if (!darkTheme) bundle.lightTint else bundle.darkTint
    }
    val onPrimaryContainerColor = if (customButtonColor != null) {
        if (darkTheme) customButtonColor.copy(alpha = 0.95f) else customButtonColor
    } else {
        if (!darkTheme) bundle.lightPrimaryHover else bundle.lightTint
    }

    return if (!darkTheme) {
        lightColorScheme(
            primary = effectivePrimary,
            onPrimary = onPrimaryColor,
            primaryContainer = effectivePrimaryContainer,
            onPrimaryContainer = onPrimaryContainerColor,
            secondary = bundle.lightSecondary,
            onSecondary = Color.White,
            secondaryContainer = EmeraldBgLight,
            onSecondaryContainer = bundle.lightSecondary,
            tertiary = VioletAccent,
            onTertiary = Color.White,
            tertiaryContainer = VioletBgLight,
            onTertiaryContainer = VioletTextLight,
            background = bundle.lightPageBg,
            onBackground = TextMainLight,
            surface = CardBgLight,
            onSurface = TextMainLight,
            surfaceVariant = SubtleBgLight,
            onSurfaceVariant = TextMutedLight,
            outline = BorderStrongLight,
            outlineVariant = BorderLight,
            error = RoseAccent,
            onError = Color.White,
            errorContainer = RoseBgLight,
            onErrorContainer = RoseAccent
        )
    } else {
        darkColorScheme(
            primary = effectivePrimary,
            onPrimary = onPrimaryColor,
            primaryContainer = effectivePrimaryContainer,
            onPrimaryContainer = onPrimaryContainerColor,
            secondary = bundle.darkSecondary,
            onSecondary = LedgerSlate,
            secondaryContainer = EmeraldBgDark,
            onSecondaryContainer = bundle.darkSecondary,
            tertiary = VioletVibrant,
            onTertiary = LedgerSlate,
            tertiaryContainer = VioletBgDark,
            onTertiaryContainer = VioletVibrant,
            background = PageBgDark,
            onBackground = TextMainDark,
            surface = CardBgDark,
            onSurface = TextMainDark,
            surfaceVariant = SubtleBgDark,
            onSurfaceVariant = TextMutedDark,
            outline = BorderStrongDark,
            outlineVariant = BorderDark,
            error = RoseVibrant,
            onError = LedgerSlate,
            errorContainer = RoseBgDark,
            onErrorContainer = RoseVibrant
        )
    }
}

private fun buildShapes(cornerStyle: CardCornerStyle): Shapes = when (cornerStyle) {
    CardCornerStyle.STANDARD -> Shapes(
        small = RoundedCornerShape(8.dp),
        medium = RoundedCornerShape(12.dp),
        large = RoundedCornerShape(16.dp),
        extraLarge = RoundedCornerShape(20.dp)
    )
    CardCornerStyle.ROUNDED -> Shapes(
        small = RoundedCornerShape(12.dp),
        medium = RoundedCornerShape(18.dp),
        large = RoundedCornerShape(24.dp),
        extraLarge = RoundedCornerShape(28.dp)
    )
    CardCornerStyle.COMPACT -> Shapes(
        small = RoundedCornerShape(4.dp),
        medium = RoundedCornerShape(6.dp),
        large = RoundedCornerShape(8.dp),
        extraLarge = RoundedCornerShape(12.dp)
    )
}

val LocalFinanzasColors = staticCompositionLocalOf {
    buildExtendedColors(darkTheme = false, preset = ColorPalettePreset.INDIGO_EMERALD)
}

val FinanzasShapes = buildShapes(CardCornerStyle.STANDARD)

object FinanzasTheme {
    val colors: FinanzasExtendedColors
        @Composable
        get() = LocalFinanzasColors.current
}

@Composable
fun FinanzasAppTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    customization: AppCustomization = AppCustomization(),
    content: @Composable () -> Unit
) {
    val resolvedDark = when (customization.themeMode) {
        ThemeModePreference.SYSTEM -> darkTheme
        ThemeModePreference.LIGHT -> false
        ThemeModePreference.DARK -> true
    }
    val colorScheme = buildColorScheme(resolvedDark, customization.palette, customization.customButtonColorHex)
    val extendedColors = buildExtendedColors(resolvedDark, customization.palette, customization.customButtonColorHex)
    val shapes = buildShapes(customization.cardCornerStyle)

    CompositionLocalProvider(LocalFinanzasColors provides extendedColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography,
            shapes = shapes,
            content = content
        )
    }
}
