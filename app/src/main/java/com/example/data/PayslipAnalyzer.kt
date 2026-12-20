package com.example.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import com.example.model.PayslipRecord
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.QuotaExceededException
import com.google.firebase.ai.type.RequestTimeoutException
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.ServerException
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.io.ByteArrayOutputStream

class PayslipAnalyzer(context: Context) {
    private val appContext = context.applicationContext

    private companion object {
        const val TAG = "PayslipAnalyzer"
        const val PRIMARY_TIMEOUT_MS = 25_000L
        const val FALLBACK_TIMEOUT_MS = 35_000L
        const val MAX_RAW_BYTES = 15 * 1024 * 1024 // Keep well under 20MB Gemini inline limit

        val TRANSIENT_HTTP_STATUS_REGEX = Regex("\\b(?:429|503|504)\\b")
        val NON_TRANSIENT_HTTP_STATUS_REGEX = Regex("\\b(?:400|401|403)\\b")
        val TRANSIENT_SERVER_ERROR_PHRASES = listOf(
            "unavailable",
            "overloaded",
            "high demand",
            "resource exhausted",
            "resource_exhausted",
            "quota",
            "rate limit",
            "too many requests",
            "deadline exceeded"
        )
    }

    private val payslipSchema = Schema.obj(
        properties = mapOf(
            "isPayslip" to Schema.boolean(
                description = "True si el documento o imagen es una nómina o recibo de salarios; false en caso contrario"
            ),
            "periodLabel" to Schema.string(
                description = "Mes y año de la nómina en español, por ejemplo 'Marzo 2026' o 'Enero 2026'"
            ),
            "grossSalary" to Schema.double(
                description = "Total devengado o salario bruto mensual de esta nómina en euros"
            ),
            "irpfRateApplied" to Schema.double(
                description = "Porcentaje de retención de IRPF aplicado en esta nómina (por ejemplo 18.0)"
            ),
            "irpfWithheldAmount" to Schema.double(
                description = "Importe retenido por IRPF en euros en esta nómina"
            ),
            "socialSecurityAmount" to Schema.double(
                description = "Suma total de cotizaciones a la Seguridad Social a cargo del trabajador en euros (contingencias comunes, desempleo, formación, MEI)"
            ),
            "netSalary" to Schema.double(
                description = "Líquido total a percibir o salario neto en euros"
            ),
            "payPeriodsPerYear" to Schema.integer(
                description = "Número habitual de pagas al año inferido: 12 si incluye prorrata de pagas extra, 14 si no está prorrateada"
            ),
            "notes" to Schema.string(
                description = "Resumen breve en español de lo detectado (por ejemplo 'Pagas prorrateadas' o aclaración si algún dato faltaba)"
            )
        )
    )

    private fun buildGenerationConfig(level: ThinkingLevel) = generationConfig {
        responseMimeType = "application/json"
        responseSchema = payslipSchema
        maxOutputTokens = 4096
        thinkingConfig = thinkingConfig {
            thinkingLevel = level
        }
    }

    private val primaryModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-4-hydrogen",
            generationConfig = buildGenerationConfig(ThinkingLevel.LOW)
        )
    }

    private val fallbackModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-3.5-flash-lite",
            generationConfig = buildGenerationConfig(ThinkingLevel.MINIMAL)
        )
    }

    private fun isTransientAiFailure(e: Exception): Boolean {
        if (e is RequestTimeoutException || e is QuotaExceededException) {
            return true
        }
        if (e is ServerException) {
            val message = e.message.orEmpty().lowercase()
            if ("app check" in message || NON_TRANSIENT_HTTP_STATUS_REGEX.containsMatchIn(message)) {
                return false
            }
            return TRANSIENT_HTTP_STATUS_REGEX.containsMatchIn(message) ||
                TRANSIENT_SERVER_ERROR_PHRASES.any { phrase -> phrase in message }
        }
        return false
    }

    private suspend fun <T> runWithFallback(block: suspend (GenerativeModel) -> T): T {
        try {
            return withTimeout(PRIMARY_TIMEOUT_MS) { block(primaryModel) }
        } catch (e: TimeoutCancellationException) {
            currentCoroutineContext().ensureActive()
            Log.w(TAG, "Primary model timed out after ${PRIMARY_TIMEOUT_MS}ms; falling back", e)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!isTransientAiFailure(e)) {
                throw e
            }
            Log.w(TAG, "Primary model hit transient error; falling back", e)
        }
        return withTimeout(FALLBACK_TIMEOUT_MS) { block(fallbackModel) }
    }

    suspend fun analyzePayslipUri(uri: Uri): PayslipRecord {
        val loaded = withContext(Dispatchers.IO) { readUriPayload(uri) }

        val instruction = """
            Analiza este documento o imagen de nómina española.
            Extrae con precisión los siguientes campos numéricos en euros (sin símbolo €):
            - isPayslip: true si es una nómina/recibo salarial, false si no lo es.
            - periodLabel: mes y año del período liquidado (por ejemplo "Marzo 2026").
            - grossSalary: Total Devengado (salario bruto de la nómina).
            - irpfRateApplied: % de retención IRPF aplicado. Si solo figura el importe y el bruto, calcúlalo.
            - irpfWithheldAmount: importe en € retenido por IRPF. Si solo figura el % y el bruto, calcúlalo.
            - socialSecurityAmount: total deducido por Seguridad Social a cargo del trabajador (contingencias comunes, desempleo, FP, MEI). No incluyas el IRPF ni cuotas sindicales/socios.
            - netSalary: Líquido total a percibir.
            - payPeriodsPerYear: 12 si tiene paga extra prorrateada o no consta paga aparte, 14 si se indica prorrata aparte o 14 pagas.
            - notes: una frase breve en español indicando cualquier detalle relevante.
        """.trimIndent()

        val prompt = content {
            if (loaded.bitmap != null) {
                image(loaded.bitmap)
            } else {
                inlineData(loaded.bytes, loaded.mimeType)
            }
            text(instruction)
        }

        val jsonString = runWithFallback { model ->
            val buffer = StringBuilder()
            model.generateContentStream(prompt).collect { chunk ->
                val delta = chunk.text
                if (!delta.isNullOrEmpty()) {
                    buffer.append(delta)
                }
            }
            buffer.toString()
        }

        if (jsonString.isBlank()) {
            throw IllegalStateException("La IA no devolvió datos al analizar ${loaded.fileName}.")
        }

        val json = JSONObject(jsonString)
        val isPayslip = json.optBoolean("isPayslip", true)
        if (!isPayslip) {
            throw IllegalArgumentException(
                "El archivo «${loaded.fileName}» no parece ser una nómina válida."
            )
        }

        val gross = json.optDouble("grossSalary", 0.0).let { if (it.isFinite()) it.coerceIn(0.0, 1_000_000.0) else 0.0 }
        var irpfPct = json.optDouble("irpfRateApplied", 0.0).let { if (it.isFinite()) it.coerceIn(0.0, 100.0) else 0.0 }
        var irpfAmt = json.optDouble("irpfWithheldAmount", 0.0).let { if (it.isFinite()) it.coerceIn(0.0, 1_000_000.0) else 0.0 }
        if (irpfAmt == 0.0 && irpfPct > 0.0 && gross > 0.0) {
            irpfAmt = com.example.model.round2(gross * (irpfPct / 100.0))
        } else if (irpfPct == 0.0 && irpfAmt > 0.0 && gross > 0.0) {
            irpfPct = com.example.model.round2((irpfAmt / gross) * 100.0)
        }

        val ssAmt = json.optDouble("socialSecurityAmount", 0.0).let { if (it.isFinite()) it.coerceIn(0.0, 1_000_000.0) else 0.0 }
        val net = json.optDouble("netSalary", 0.0).let { if (it.isFinite()) it.coerceIn(0.0, 1_000_000.0) else 0.0 }
        val periods = json.optInt("payPeriodsPerYear", 12).coerceIn(1, 24)
        val periodLabel = json.optString("periodLabel", "").trim().ifEmpty { "Nómina" }.take(80)
        val notes = json.optString("notes", "").trim().take(500)

        return PayslipRecord(
            id = "",
            fileName = loaded.fileName.take(160),
            periodLabel = periodLabel,
            grossSalary = gross,
            irpfRateApplied = irpfPct,
            irpfWithheldAmount = irpfAmt,
            socialSecurityAmount = ssAmt,
            netSalary = net,
            payPeriodsPerYear = periods,
            notes = notes
        )
    }

    private data class LoadedPayload(
        val fileName: String,
        val mimeType: String,
        val bytes: ByteArray,
        val bitmap: Bitmap?
    )

    private fun readUriPayload(uri: Uri): LoadedPayload {
        val resolver = appContext.contentResolver
        val mimeType = resolver.getType(uri) ?: "application/pdf"
        val fileName = resolveFileName(uri)

        val rawBytes = resolver.openInputStream(uri)?.use { stream ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            var total = 0
            while (true) {
                val read = stream.read(buf)
                if (read <= 0) break
                total += read
                if (total > MAX_RAW_BYTES) {
                    throw IllegalArgumentException(
                        "El archivo «$fileName» supera el límite de 15 MB."
                    )
                }
                out.write(buf, 0, read)
            }
            out.toByteArray()
        } ?: throw IllegalStateException("No se pudo abrir el archivo «$fileName».")

        if (rawBytes.isEmpty()) {
            throw IllegalArgumentException("El archivo «$fileName» está vacío.")
        }

        if (mimeType.startsWith("image/")) {
            val bitmap = decodeScaledBitmap(rawBytes)
                ?: throw IllegalArgumentException("No se pudo decodificar la imagen «$fileName».")
            return LoadedPayload(
                fileName = fileName,
                mimeType = mimeType,
                bytes = rawBytes,
                bitmap = bitmap
            )
        }

        val supportedMime = if (mimeType == "application/pdf" || fileName.endsWith(".pdf", ignoreCase = true)) {
            "application/pdf"
        } else {
            mimeType
        }
        return LoadedPayload(
            fileName = fileName,
            mimeType = supportedMime,
            bytes = rawBytes,
            bitmap = null
        )
    }

    private fun resolveFileName(uri: Uri): String {
        appContext.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)
                        if (!name.isNullOrBlank()) return name
                    }
                }
            }
        return uri.lastPathSegment?.substringAfterLast('/')?.ifBlank { null } ?: "nomina.pdf"
    }

    private fun decodeScaledBitmap(bytes: ByteArray): Bitmap? {
        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, boundsOpts)
        val maxDim = maxOf(boundsOpts.outWidth, boundsOpts.outHeight)
        var sampleSize = 1
        while (maxDim / sampleSize > 2048) {
            sampleSize *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts)
    }
}
