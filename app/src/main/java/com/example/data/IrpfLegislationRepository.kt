package com.example.data

import android.content.Context
import android.net.Uri
import android.util.Log
import com.example.model.IrpfBracket
import com.example.model.IrpfTaxRules
import com.example.model.defaultIrpfTaxRules
import com.example.model.sanitizeIrpfTaxRules
import com.google.firebase.Firebase
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.QuotaExceededException
import com.google.firebase.ai.type.RequestTimeoutException
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.ServerException
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.type.Tool
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

data class IrpfSyncOutcome(
    val rules: IrpfTaxRules,
    val changedFromPrevious: Boolean
)

class IrpfLegislationRepository(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private companion object {
        const val TAG = "IrpfLegislationRepo"
        const val PREFS_NAME = "finanzas_irpf_rules_prefs"
        const val KEY_RULES_JSON = "cached_tax_rules_json"
        const val KEY_LAST_CHECKED_MS = "last_checked_epoch_ms"
        const val STALE_AFTER_MS = 7L * 24L * 60L * 60L * 1000L // 7 days

        const val PRIMARY_TIMEOUT_MS = 25_000L
        const val FALLBACK_TIMEOUT_MS = 35_000L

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

    private val _taxRules = MutableStateFlow(loadCachedRules() ?: defaultIrpfTaxRules())
    val taxRules: StateFlow<IrpfTaxRules> = _taxRules.asStateFlow()

    private val _lastCheckedEpochMs = MutableStateFlow(prefs.getLong(KEY_LAST_CHECKED_MS, 0L))
    val lastCheckedEpochMs: StateFlow<Long> = _lastCheckedEpochMs.asStateFlow()

    fun isStale(nowMillis: Long = System.currentTimeMillis()): Boolean {
        val last = _lastCheckedEpochMs.value
        return last <= 0L || (nowMillis - last) >= STALE_AFTER_MS
    }

    private val bracketSchema = Schema.obj(
        properties = mapOf(
            "upToEuro" to Schema.double(
                description = "Límite superior de base liquidable del tramo en euros (null si es el último tramo sin límite superior)",
                nullable = true
            ),
            "ratePercent" to Schema.double(
                description = "Tipo marginal combinado (estatal + autonómico de referencia) en porcentaje, por ejemplo 19.0 o 24.0"
            )
        ),
        optionalProperties = listOf("upToEuro")
    )

    private val legislationSchema = Schema.obj(
        properties = mapOf(
            "taxYear" to Schema.integer(description = "Año fiscal vigente de la tabla IRPF consultada"),
            "sourceSummary" to Schema.string(description = "Resumen breve en español citando normativa AEAT / BOE o cambios recientes si los hubiera"),
            "onePayerThresholdEuro" to Schema.double(description = "Límite anual de ingresos con 1 pagador para no estar obligado a presentar Renta en euros (ej. 22000.0)"),
            "multiPayerThresholdEuro" to Schema.double(description = "Límite anual de ingresos con 2 o más pagadores cuando del segundo y restantes se superan 1500 euros (ej. 15876.0)"),
            "generalDeductibleExpenseEuro" to Schema.double(description = "Otros gastos deducibles generales del rendimiento del trabajo en euros (ej. 2000.0)"),
            "personalMinimumEuro" to Schema.double(description = "Mínimo personal del contribuyente general en euros (ej. 5550.0)"),
            "art20MaxIncomeFullEuro" to Schema.double(description = "Rendimiento neto del trabajo hasta el cual aplica reducción máxima Art. 20 LIRPF (ej. 14852.0)"),
            "art20MaxIncomeZeroEuro" to Schema.double(description = "Rendimiento neto del trabajo a partir del cual la reducción Art. 20 llega a 0 (ej. 19747.50)"),
            "art20MaxReductionEuro" to Schema.double(description = "Cuantía máxima de reducción Art. 20 LIRPF en euros (ej. 7302.0)"),
            "art20Slope" to Schema.double(description = "Coeficiente reductor lineal Art. 20 LIRPF (ej. 1.4917)"),
            "brackets" to Schema.array(
                items = bracketSchema,
                description = "Lista ordenada de tramos progresivos del IRPF general combinado (estatal + autonómico estándar) hasta el último tramo sin límite"
            )
        )
    )

    private fun buildModelConfig(level: ThinkingLevel) = generationConfig {
        responseMimeType = "application/json"
        responseSchema = legislationSchema
        maxOutputTokens = 4096
        thinkingConfig = thinkingConfig {
            thinkingLevel = level
        }
    }

    private val primaryModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-3.5-flash-lite",
            generationConfig = buildModelConfig(ThinkingLevel.LOW),
            tools = listOf(Tool.googleSearch())
        )
    }

    private val fallbackModel by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-3.5-flash-lite",
            generationConfig = buildModelConfig(ThinkingLevel.MINIMAL),
            tools = listOf(Tool.googleSearch())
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
            Log.w(TAG, "Primary legislation model timed out after ${PRIMARY_TIMEOUT_MS}ms; falling back", e)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!isTransientAiFailure(e)) {
                throw e
            }
            Log.w(TAG, "Primary legislation model hit transient error; falling back", e)
        }
        return withTimeout(FALLBACK_TIMEOUT_MS) { block(fallbackModel) }
    }

    suspend fun refreshLegislationFromWeb(): IrpfSyncOutcome {
        val currentYear = Calendar.getInstance().get(Calendar.YEAR).coerceAtLeast(2025)
        val prompt = """
            Busca en fuentes oficiales españolas (Agencia Tributaria / AEAT, BOE, Ley del IRPF) los tramos y parámetros vigentes del IRPF en España para $currentYear (o la última campaña/ejercicio aprobado aplicable hoy).
            Devuelve exclusivamente los datos estructurados según el esquema JSON con:
            - taxYear: año fiscal vigente aplicable.
            - sourceSummary: breve explicación en español de la normativa vigente encontrada (indicando si hubo subida del umbral de 2 pagadores o cambio de escala).
            - onePayerThresholdEuro: límite general con 1 pagador para estar obligado a presentar la Renta.
            - multiPayerThresholdEuro: límite con 2 o más pagadores (cuando del 2.º y siguientes se superan 1.500 €).
            - generalDeductibleExpenseEuro: gasto deducible general de trabajo (normalmente 2000 €).
            - personalMinimumEuro: mínimo del contribuyente general estatal (normalmente 5550 €).
            - art20MaxIncomeFullEuro, art20MaxIncomeZeroEuro, art20MaxReductionEuro, art20Slope: parámetros de la reducción por rendimientos del trabajo del Art. 20 LIRPF vigente.
            - brackets: escala general combinada (estatal + autonómica de referencia para no residentes/escala general) ordenada de menor a mayor límite superior (upToEuro en €, y null en el último tramo).
        """.trimIndent()

        val (jsonText, domains) = runWithFallback { model ->
            val buffer = StringBuilder()
            val foundDomains = LinkedHashSet<String>()
            model.generateContentStream(prompt).collect { chunk ->
                val delta = chunk.text
                if (!delta.isNullOrEmpty()) {
                    buffer.append(delta)
                }
                val metadata = chunk.candidates.firstOrNull()?.groundingMetadata
                metadata?.groundingChunks?.forEach { gChunk ->
                    val rawUrl = gChunk.web?.uri ?: return@forEach
                    val host = runCatching { Uri.parse(rawUrl).host }.getOrNull()
                        ?.removePrefix("www.")
                        ?.takeIf { it.isNotBlank() }
                    if (host != null) {
                        foundDomains.add(host)
                    } else if (!gChunk.web?.title.isNullOrBlank()) {
                        foundDomains.add(gChunk.web?.title.orEmpty())
                    }
                }
            }
            buffer.toString() to foundDomains.toList().take(5)
        }

        if (jsonText.isBlank()) {
            throw IllegalStateException("No se recibió respuesta al consultar la normativa del IRPF.")
        }

        val parsed = parseTaxRulesFromJson(
            jsonString = jsonText,
            sourceDomains = domains,
            syncedLabel = formatCheckDateLabel(System.currentTimeMillis()),
            isSynced = true
        )
        val sanitized = sanitizeIrpfTaxRules(parsed)
            ?: throw IllegalStateException("Los datos recibidos de las tablas del IRPF no tienen un formato válido.")

        val previous = _taxRules.value
        val changed = !rulesEquivalent(previous, sanitized)
        val now = System.currentTimeMillis()
        withContext(Dispatchers.IO) {
            saveCachedRules(sanitized, now)
        }
        _taxRules.value = sanitized
        _lastCheckedEpochMs.value = now
        return IrpfSyncOutcome(rules = sanitized, changedFromPrevious = changed)
    }

    fun resetToBuiltInDefaults() {
        val defaults = defaultIrpfTaxRules()
        prefs.edit()
            .remove(KEY_RULES_JSON)
            .remove(KEY_LAST_CHECKED_MS)
            .apply()
        _taxRules.value = defaults
        _lastCheckedEpochMs.value = 0L
    }

    private fun rulesEquivalent(a: IrpfTaxRules, b: IrpfTaxRules): Boolean {
        return a.taxYear == b.taxYear &&
            a.onePayerThresholdEuro == b.onePayerThresholdEuro &&
            a.multiPayerThresholdEuro == b.multiPayerThresholdEuro &&
            a.generalDeductibleExpenseEuro == b.generalDeductibleExpenseEuro &&
            a.personalMinimumEuro == b.personalMinimumEuro &&
            a.art20MaxIncomeFullEuro == b.art20MaxIncomeFullEuro &&
            a.art20MaxIncomeZeroEuro == b.art20MaxIncomeZeroEuro &&
            a.art20MaxReductionEuro == b.art20MaxReductionEuro &&
            a.brackets == b.brackets
    }

    private fun parseTaxRulesFromJson(
        jsonString: String,
        sourceDomains: List<String>,
        syncedLabel: String,
        isSynced: Boolean
    ): IrpfTaxRules {
        val obj = JSONObject(jsonString)
        val bracketsArray = obj.optJSONArray("brackets") ?: JSONArray()
        val brackets = buildList {
            for (i in 0 until bracketsArray.length()) {
                val b = bracketsArray.optJSONObject(i) ?: continue
                val upTo = if (b.isNull("upToEuro")) null else {
                    val v = b.optDouble("upToEuro", -1.0)
                    if (v.isFinite() && v > 0.0) v else null
                }
                val rate = b.optDouble("ratePercent", 0.0)
                if (rate.isFinite() && rate > 0.0) {
                    add(IrpfBracket(upToEuro = upTo, ratePercent = rate))
                }
            }
        }
        val persistedDomains = if (sourceDomains.isNotEmpty()) {
            sourceDomains
        } else {
            val arr = obj.optJSONArray("sourceDomains")
            if (arr != null) {
                (0 until arr.length()).mapNotNull { idx ->
                    arr.optString(idx).takeIf { it.isNotBlank() }
                }
            } else {
                emptyList()
            }
        }

        val fallback = defaultIrpfTaxRules()
        return IrpfTaxRules(
            taxYear = obj.optInt("taxYear", fallback.taxYear),
            lastUpdatedLabel = obj.optString("lastUpdatedLabel", "").ifBlank { syncedLabel },
            sourceSummary = obj.optString("sourceSummary", fallback.sourceSummary).trim().take(280),
            onePayerThresholdEuro = obj.optDouble("onePayerThresholdEuro", fallback.onePayerThresholdEuro),
            multiPayerThresholdEuro = obj.optDouble("multiPayerThresholdEuro", fallback.multiPayerThresholdEuro),
            generalDeductibleExpenseEuro = obj.optDouble("generalDeductibleExpenseEuro", fallback.generalDeductibleExpenseEuro),
            personalMinimumEuro = obj.optDouble("personalMinimumEuro", fallback.personalMinimumEuro),
            art20MaxIncomeFullEuro = obj.optDouble("art20MaxIncomeFullEuro", fallback.art20MaxIncomeFullEuro),
            art20MaxIncomeZeroEuro = obj.optDouble("art20MaxIncomeZeroEuro", fallback.art20MaxIncomeZeroEuro),
            art20MaxReductionEuro = obj.optDouble("art20MaxReductionEuro", fallback.art20MaxReductionEuro),
            art20Slope = obj.optDouble("art20Slope", fallback.art20Slope),
            brackets = brackets,
            sourceDomains = persistedDomains,
            isSyncedFromLegislation = obj.optBoolean("isSyncedFromLegislation", isSynced)
        )
    }

    private fun saveCachedRules(rules: IrpfTaxRules, checkedAtMs: Long) {
        val obj = JSONObject().apply {
            put("taxYear", rules.taxYear)
            put("lastUpdatedLabel", rules.lastUpdatedLabel)
            put("sourceSummary", rules.sourceSummary)
            put("onePayerThresholdEuro", rules.onePayerThresholdEuro)
            put("multiPayerThresholdEuro", rules.multiPayerThresholdEuro)
            put("generalDeductibleExpenseEuro", rules.generalDeductibleExpenseEuro)
            put("personalMinimumEuro", rules.personalMinimumEuro)
            put("art20MaxIncomeFullEuro", rules.art20MaxIncomeFullEuro)
            put("art20MaxIncomeZeroEuro", rules.art20MaxIncomeZeroEuro)
            put("art20MaxReductionEuro", rules.art20MaxReductionEuro)
            put("art20Slope", rules.art20Slope)
            put("isSyncedFromLegislation", rules.isSyncedFromLegislation)
            put("brackets", JSONArray().apply {
                rules.brackets.forEach { bracket ->
                    put(JSONObject().apply {
                        if (bracket.upToEuro == null) put("upToEuro", JSONObject.NULL)
                        else put("upToEuro", bracket.upToEuro)
                        put("ratePercent", bracket.ratePercent)
                    })
                }
            })
            put("sourceDomains", JSONArray().apply {
                rules.sourceDomains.forEach { put(it) }
            })
        }
        prefs.edit()
            .putString(KEY_RULES_JSON, obj.toString())
            .putLong(KEY_LAST_CHECKED_MS, checkedAtMs)
            .apply()
    }

    private fun loadCachedRules(): IrpfTaxRules? {
        val raw = prefs.getString(KEY_RULES_JSON, null) ?: return null
        return runCatching {
            val parsed = parseTaxRulesFromJson(
                jsonString = raw,
                sourceDomains = emptyList(),
                syncedLabel = "Caché local",
                isSynced = true
            )
            sanitizeIrpfTaxRules(parsed)
        }.getOrNull()
    }

    private fun formatCheckDateLabel(epochMs: Long): String {
        val fmt = SimpleDateFormat("dd/MM/yyyy", Locale("es", "ES"))
        return "Comprobado ${fmt.format(Date(epochMs))}"
    }
}
