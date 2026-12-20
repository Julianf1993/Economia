package com.example.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import com.example.model.AppCustomization
import com.example.model.AppIconMode
import com.example.model.BackgroundMode
import com.example.model.CardCornerStyle
import com.example.model.ColorPalettePreset
import com.example.model.IconShapeStyle
import com.example.model.ThemeModePreference
import com.example.model.VectorBadgeIcon
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.max
import kotlin.math.roundToInt

enum class ImageSlot(val prefix: String, val maxDimensionPx: Int) {
    WALLPAPER("wallpaper", 1920),
    APP_ICON("app_icon", 512)
}

class CustomizationRepository(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val storageDir = File(appContext.filesDir, "customization").apply { mkdirs() }

    private val _customization = MutableStateFlow(loadFromPrefs())
    val customization: StateFlow<AppCustomization> = _customization.asStateFlow()

    fun setThemeMode(mode: ThemeModePreference) {
        updateState { it.copy(themeMode = mode) }
    }

    fun setPalette(palette: ColorPalettePreset) {
        updateState { it.copy(palette = palette) }
    }

    fun setBackgroundMode(mode: BackgroundMode) {
        updateState { it.copy(backgroundMode = mode) }
    }

    fun setWallpaperOverlayAlpha(alpha: Float) {
        updateState { it.copy(wallpaperOverlayAlpha = alpha.coerceIn(0.25f, 0.92f)) }
    }

    fun setAppIconMode(mode: AppIconMode) {
        updateState { it.copy(appIconMode = mode) }
    }

    fun setVectorIcon(icon: VectorBadgeIcon) {
        updateState { it.copy(vectorIcon = icon, appIconMode = AppIconMode.VECTOR_ICON) }
    }

    fun setIconShape(shape: IconShapeStyle) {
        updateState { it.copy(iconShape = shape) }
    }

    fun setCardCornerStyle(style: CardCornerStyle) {
        updateState { it.copy(cardCornerStyle = style) }
    }

    fun setCustomButtonColor(hex: String?) {
        val sanitized = hex?.trim()?.takeIf { it.isNotEmpty() }
        updateState { it.copy(customButtonColorHex = sanitized) }
    }

    fun setGeminiApiKey(key: String) {
        updateState { it.copy(geminiApiKey = key.trim()) }
    }

    fun clearCustomImage(slot: ImageSlot) {
        val current = _customization.value
        when (slot) {
            ImageSlot.WALLPAPER -> {
                deleteFileQuietly(current.wallpaperPath)
                updateState {
                    it.copy(
                        wallpaperPath = null,
                        wallpaperSourceUrl = null,
                        backgroundMode = if (it.backgroundMode == BackgroundMode.IMAGE) {
                            BackgroundMode.SOLID
                        } else {
                            it.backgroundMode
                        }
                    )
                }
            }
            ImageSlot.APP_ICON -> {
                deleteFileQuietly(current.customIconPath)
                updateState {
                    it.copy(
                        customIconPath = null,
                        customIconSourceUrl = null,
                        appIconMode = if (it.appIconMode == AppIconMode.CUSTOM_IMAGE) {
                            AppIconMode.EURO_MONOGRAM
                        } else {
                            it.appIconMode
                        }
                    )
                }
            }
        }
    }

    fun resetAll() {
        val current = _customization.value
        deleteFileQuietly(current.wallpaperPath)
        deleteFileQuietly(current.customIconPath)
        storageDir.listFiles()?.forEach { file ->
            runCatching { file.delete() }
        }
        val defaults = AppCustomization()
        _customization.value = defaults
        saveToPrefs(defaults)
    }

    suspend fun importImageFromUri(slot: ImageSlot, uri: Uri): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val bytes = appContext.contentResolver.openInputStream(uri)?.use { stream ->
                readBoundedBytes(stream, MAX_GALLERY_BYTES)
            } ?: error("No se pudo abrir la imagen seleccionada.")

            val savedFile = decodeScaleAndSave(bytes = bytes, slot = slot)
            applySavedImage(slot = slot, savedPath = savedFile.absolutePath, sourceUrl = null)
        }
    }

    suspend fun downloadImageFromUrl(slot: ImageSlot, rawUrl: String): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val trimmed = rawUrl.trim()
            if (trimmed.isEmpty()) {
                error("Introduce una URL de imagen válida.")
            }
            val parsedUri = Uri.parse(trimmed)
            val scheme = parsedUri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") {
                error("La URL debe empezar por https:// o http://")
            }

            val bytes = downloadBytesFollowingRedirects(trimmed, remainingRedirects = 3)
            val savedFile = decodeScaleAndSave(bytes = bytes, slot = slot)
            applySavedImage(slot = slot, savedPath = savedFile.absolutePath, sourceUrl = trimmed)
        }
    }

    private fun downloadBytesFollowingRedirects(urlString: String, remainingRedirects: Int): ByteArray {
        val connection = (URL(urlString).openConnection() as HttpURLConnection).apply {
            connectTimeout = 12_000
            readTimeout = 20_000
            instanceFollowRedirects = true
            requestMethod = "GET"
            setRequestProperty("User-Agent", "FinanzasPersonalesAndroid/1.0")
            setRequestProperty("Accept", "image/*,*/*;q=0.8")
        }

        return try {
            val code = connection.responseCode
            if (code in 300..399) {
                val location = connection.getHeaderField("Location")
                if (!location.isNullOrBlank() && remainingRedirects > 0) {
                    val resolved = URL(URL(urlString), location).toString()
                    connection.disconnect()
                    return downloadBytesFollowingRedirects(resolved, remainingRedirects - 1)
                }
            }
            if (code !in 200..299) {
                error("El servidor respondió con código HTTP $code.")
            }
            val contentType = connection.contentType?.lowercase().orEmpty()
            if (contentType.isNotEmpty() && !contentType.startsWith("image/") && !contentType.contains("octet-stream")) {
                error("La URL no apunta a una imagen compatible ($contentType).")
            }
            connection.inputStream.use { stream ->
                readBoundedBytes(stream, MAX_DOWNLOAD_BYTES)
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun readBoundedBytes(stream: InputStream, maxBytes: Int): ByteArray {
        val buffer = ByteArray(16 * 1024)
        val out = ByteArrayOutputStream()
        var total = 0
        while (true) {
            val read = stream.read(buffer)
            if (read == -1) break
            total += read
            if (total > maxBytes) {
                error("La imagen supera el tamaño máximo permitido (${maxBytes / (1024 * 1024)} MB).")
            }
            out.write(buffer, 0, read)
        }
        val result = out.toByteArray()
        if (result.isEmpty()) {
            error("El archivo de imagen está vacío.")
        }
        return result
    }

    private fun decodeScaleAndSave(bytes: ByteArray, slot: ImageSlot): File {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            error("El archivo seleccionado o descargado no es una imagen válida.")
        }

        val maxDim = slot.maxDimensionPx
        var sampleSize = 1
        while ((bounds.outWidth / sampleSize) > maxDim * 2 || (bounds.outHeight / sampleSize) > maxDim * 2) {
            sampleSize *= 2
        }

        val decodeOptions = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOptions)
            ?: error("No se pudo decodificar la imagen.")

        val longest = max(decoded.width, decoded.height)
        val finalBitmap = if (longest > maxDim) {
            val scale = maxDim.toFloat() / longest.toFloat()
            val targetW = max(1, (decoded.width * scale).roundToInt())
            val targetH = max(1, (decoded.height * scale).roundToInt())
            Bitmap.createScaledBitmap(decoded, targetW, targetH, true).also {
                if (it !== decoded) decoded.recycle()
            }
        } else {
            decoded
        }

        val usePng = slot == ImageSlot.APP_ICON && finalBitmap.hasAlpha()
        val ext = if (usePng) "png" else "jpg"
        val format = if (usePng) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
        val quality = if (usePng) 100 else 90

        storageDir.mkdirs()
        val outputFile = File(storageDir, "${slot.prefix}_${System.currentTimeMillis()}.$ext")
        FileOutputStream(outputFile).use { fos ->
            if (!finalBitmap.compress(format, quality, fos)) {
                error("No se pudo guardar la imagen procesada.")
            }
        }
        finalBitmap.recycle()
        return outputFile
    }

    private fun applySavedImage(slot: ImageSlot, savedPath: String, sourceUrl: String?) {
        val oldPath = when (slot) {
            ImageSlot.WALLPAPER -> _customization.value.wallpaperPath
            ImageSlot.APP_ICON -> _customization.value.customIconPath
        }
        updateState { current ->
            when (slot) {
                ImageSlot.WALLPAPER -> current.copy(
                    backgroundMode = BackgroundMode.IMAGE,
                    wallpaperPath = savedPath,
                    wallpaperSourceUrl = sourceUrl
                )
                ImageSlot.APP_ICON -> current.copy(
                    appIconMode = AppIconMode.CUSTOM_IMAGE,
                    customIconPath = savedPath,
                    customIconSourceUrl = sourceUrl
                )
            }
        }
        if (oldPath != null && oldPath != savedPath) {
            deleteFileQuietly(oldPath)
        }
    }

    private fun updateState(transform: (AppCustomization) -> AppCustomization) {
        val updated = transform(_customization.value)
        _customization.value = updated
        saveToPrefs(updated)
    }

    private fun deleteFileQuietly(path: String?) {
        if (path.isNullOrBlank()) return
        runCatching { File(path).delete() }
    }

    private fun loadFromPrefs(): AppCustomization {
        val raw = prefs.getString(KEY_JSON, null) ?: return AppCustomization()
        return runCatching {
            val json = JSONObject(raw)
            val wallpaperPath = json.optString("wallpaperPath").takeIf { it.isNotBlank() && File(it).exists() }
            val customIconPath = json.optString("customIconPath").takeIf { it.isNotBlank() && File(it).exists() }
            val parsedBg = BackgroundMode.fromName(json.optString("backgroundMode"))
            val parsedIconMode = AppIconMode.fromName(json.optString("appIconMode"))

            AppCustomization(
                themeMode = ThemeModePreference.fromName(json.optString("themeMode")),
                palette = ColorPalettePreset.fromName(json.optString("palette")),
                customButtonColorHex = json.optString("customButtonColorHex").takeIf { it.isNotBlank() },
                backgroundMode = if (parsedBg == BackgroundMode.IMAGE && wallpaperPath == null) {
                    BackgroundMode.SOLID
                } else {
                    parsedBg
                },
                wallpaperPath = wallpaperPath,
                wallpaperSourceUrl = json.optString("wallpaperSourceUrl").takeIf { it.isNotBlank() },
                wallpaperOverlayAlpha = json.optDouble("wallpaperOverlayAlpha", 0.72).toFloat().coerceIn(0.25f, 0.92f),
                appIconMode = if (parsedIconMode == AppIconMode.CUSTOM_IMAGE && customIconPath == null) {
                    AppIconMode.EURO_MONOGRAM
                } else {
                    parsedIconMode
                },
                vectorIcon = VectorBadgeIcon.fromName(json.optString("vectorIcon")),
                iconShape = IconShapeStyle.fromName(json.optString("iconShape")),
                customIconPath = customIconPath,
                customIconSourceUrl = json.optString("customIconSourceUrl").takeIf { it.isNotBlank() },
                cardCornerStyle = CardCornerStyle.fromName(json.optString("cardCornerStyle")),
                geminiApiKey = json.optString("geminiApiKey", "").trim()
            )
        }.getOrDefault(AppCustomization())
    }

    private fun saveToPrefs(state: AppCustomization) {
        val json = JSONObject().apply {
            put("themeMode", state.themeMode.name)
            put("palette", state.palette.name)
            put("customButtonColorHex", state.customButtonColorHex ?: "")
            put("backgroundMode", state.backgroundMode.name)
            put("wallpaperPath", state.wallpaperPath ?: "")
            put("wallpaperSourceUrl", state.wallpaperSourceUrl ?: "")
            put("wallpaperOverlayAlpha", state.wallpaperOverlayAlpha.toDouble())
            put("appIconMode", state.appIconMode.name)
            put("vectorIcon", state.vectorIcon.name)
            put("iconShape", state.iconShape.name)
            put("customIconPath", state.customIconPath ?: "")
            put("customIconSourceUrl", state.customIconSourceUrl ?: "")
            put("cardCornerStyle", state.cardCornerStyle.name)
            put("geminiApiKey", state.geminiApiKey)
        }
        prefs.edit().putString(KEY_JSON, json.toString()).apply()
    }

    companion object {
        private const val PREFS_NAME = "finanzas_customization_prefs"
        private const val KEY_JSON = "customization_v1"
        private const val MAX_GALLERY_BYTES = 20 * 1024 * 1024
        private const val MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024
    }
}
