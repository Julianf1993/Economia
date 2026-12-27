package com.example.model

enum class ThemeModePreference(val label: String) {
    SYSTEM("Sistema"),
    LIGHT("Claro"),
    DARK("Oscuro");

    companion object {
        fun fromName(name: String?): ThemeModePreference =
            entries.firstOrNull { it.name == name } ?: SYSTEM
    }
}

enum class ColorPalettePreset(val label: String) {
    INDIGO_EMERALD("Índigo y Esmeralda"),
    OCEAN_BLUE("Océano y Cian"),
    FOREST_MINT("Bosque y Menta"),
    VIOLET_BERRY("Violeta y Fucsia"),
    AMBER_TERRACOTTA("Ámbar y Terracota"),
    SLATE_MONO("Grafito Clásico"),
    CRIMSON_GOLD("Carmesí y Dorado"),
    TEAL_CORAL("Turquesa y Coral"),
    ROSE_COPPER("Rosa y Cobre"),
    SUNSET_PURPLE("Atardecer Neón"),
    CYAN_LIME("Cian y Lima"),
    MIDNIGHT_ELECTRIC("Medianoche Eléctrico");

    companion object {
        fun fromName(name: String?): ColorPalettePreset =
            entries.firstOrNull { it.name == name } ?: INDIGO_EMERALD
    }
}

enum class BackgroundMode(val label: String) {
    SOLID("Sólido"),
    GRADIENT("Degradado"),
    IMAGE("Imagen");

    companion object {
        fun fromName(name: String?): BackgroundMode =
            entries.firstOrNull { it.name == name } ?: SOLID
    }
}

enum class AppIconMode(val label: String) {
    EURO_MONOGRAM("Monograma €"),
    VECTOR_ICON("Icono"),
    CUSTOM_IMAGE("Imagen");

    companion object {
        fun fromName(name: String?): AppIconMode =
            entries.firstOrNull { it.name == name } ?: EURO_MONOGRAM
    }
}

enum class VectorBadgeIcon(val label: String) {
    WALLET("Cartera"),
    SAVINGS("Ahorro"),
    TRENDING("Crecimiento"),
    BANK("Banco"),
    PAYMENTS("Pagos"),
    GRAPH("Gráfico");

    companion object {
        fun fromName(name: String?): VectorBadgeIcon =
            entries.firstOrNull { it.name == name } ?: WALLET
    }
}

enum class IconShapeStyle(val label: String) {
    ROUNDED("Redondeado"),
    CIRCLE("Circular");

    companion object {
        fun fromName(name: String?): IconShapeStyle =
            entries.firstOrNull { it.name == name } ?: ROUNDED
    }
}

enum class CardCornerStyle(val label: String) {
    STANDARD("Estándar"),
    ROUNDED("Suave"),
    COMPACT("Nítido");

    companion object {
        fun fromName(name: String?): CardCornerStyle =
            entries.firstOrNull { it.name == name } ?: STANDARD
    }
}

data class AppCustomization(
    val themeMode: ThemeModePreference = ThemeModePreference.SYSTEM,
    val palette: ColorPalettePreset = ColorPalettePreset.INDIGO_EMERALD,
    val customButtonColorHex: String? = null,
    val backgroundMode: BackgroundMode = BackgroundMode.SOLID,
    val wallpaperPath: String? = null,
    val wallpaperSourceUrl: String? = null,
    val wallpaperOverlayAlpha: Float = 0.72f,
    val appIconMode: AppIconMode = AppIconMode.EURO_MONOGRAM,
    val vectorIcon: VectorBadgeIcon = VectorBadgeIcon.WALLET,
    val iconShape: IconShapeStyle = IconShapeStyle.ROUNDED,
    val customIconPath: String? = null,
    val customIconSourceUrl: String? = null,
    val cardCornerStyle: CardCornerStyle = CardCornerStyle.STANDARD,
    val geminiApiKey: String = ""
)
