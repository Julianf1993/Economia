package com.example.ui

import android.net.Uri
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.IrpfLegislationRepository
import com.example.data.PayslipAnalyzer
import com.example.data.PayslipRepository
import com.example.model.IrpfRecommendation
import com.example.model.IrpfTaxRules
import com.example.model.PayersMode
import com.example.model.PayslipRecord
import com.example.model.calculateIrpfRecommendation
import com.example.model.defaultIrpfTaxRules
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

sealed interface PayslipAnalysisState {
    data object Idle : PayslipAnalysisState
    data class Analyzing(val completed: Int, val total: Int) : PayslipAnalysisState
    data class Error(val message: String) : PayslipAnalysisState
}

sealed interface LegislationSyncState {
    data object Idle : LegislationSyncState
    data object Checking : LegislationSyncState
    data class Error(val message: String) : LegislationSyncState
}

data class PayslipsUiData(
    val payslips: List<PayslipRecord> = emptyList(),
    val payersMode: PayersMode = PayersMode.ONE_PAYER,
    val annualPeriodsOverride: Int? = null,
    val taxRules: IrpfTaxRules = defaultIrpfTaxRules(),
    val recommendation: IrpfRecommendation? = null,
    val analysisState: PayslipAnalysisState = PayslipAnalysisState.Idle,
    val legislationSyncState: LegislationSyncState = LegislationSyncState.Idle,
    val isLoadingList: Boolean = true
)

class PayslipsViewModel(
    private val repository: PayslipRepository,
    private val analyzer: PayslipAnalyzer,
    private val legislationRepository: IrpfLegislationRepository,
    private val currentUserId: String
) : ViewModel() {

    private companion object {
        const val TAG = "PayslipsVM"
        const val STOP_TIMEOUT_MILLIS = 5000L
    }

    private val _payersMode = MutableStateFlow(PayersMode.ONE_PAYER)
    private val _annualPeriodsOverride = MutableStateFlow<Int?>(null)
    private val _analysisState = MutableStateFlow<PayslipAnalysisState>(PayslipAnalysisState.Idle)
    private val _legislationSyncState = MutableStateFlow<LegislationSyncState>(LegislationSyncState.Idle)
    private val _events = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val events: SharedFlow<String> = _events.asSharedFlow()

    private var analysisJob: Job? = null
    private var legislationSyncJob: Job? = null

    private val payslipsStateFlow: Flow<Pair<List<PayslipRecord>, Boolean>> =
        repository.observePayslips(currentUserId)
            .map { list -> list to false }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val root = firestoreError ?: error
                Log.w(TAG, "Error observing payslips", root)
                _events.tryEmit(root.message ?: "No se pudieron cargar las nóminas")
                emit(emptyList<PayslipRecord>() to false)
            }

    private val optionsFlow: Flow<Triple<PayersMode, Int?, IrpfTaxRules>> = combine(
        _payersMode,
        _annualPeriodsOverride,
        legislationRepository.taxRules
    ) { mode, periodsOverride, rules ->
        Triple(mode, periodsOverride, rules)
    }

    val uiState: StateFlow<PayslipsUiData> = combine(
        payslipsStateFlow,
        optionsFlow,
        _analysisState,
        _legislationSyncState
    ) { (list, isLoading), (mode, periodsOverride, rules), analysis, syncState ->
        PayslipsUiData(
            payslips = list,
            payersMode = mode,
            annualPeriodsOverride = periodsOverride,
            taxRules = rules,
            recommendation = calculateIrpfRecommendation(
                payslips = list,
                payersMode = mode,
                overrideAnnualPeriods = periodsOverride,
                taxRules = rules
            ),
            analysisState = analysis,
            legislationSyncState = syncState,
            isLoadingList = isLoading
        )
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
        initialValue = PayslipsUiData()
    )

    fun setPayersMode(mode: PayersMode) {
        _payersMode.value = mode
    }

    fun setAnnualPeriodsOverride(periods: Int?) {
        _annualPeriodsOverride.value = periods
    }

    fun clearAnalysisError() {
        if (_analysisState.value is PayslipAnalysisState.Error) {
            _analysisState.value = PayslipAnalysisState.Idle
        }
    }

    fun clearLegislationError() {
        if (_legislationSyncState.value is LegislationSyncState.Error) {
            _legislationSyncState.value = LegislationSyncState.Idle
        }
    }

    fun syncLegislationIfStale() {
        if (legislationRepository.isStale() && legislationSyncJob?.isActive != true) {
            refreshLegislationNow(silentIfUnchanged = true)
        }
    }

    fun refreshLegislationNow(silentIfUnchanged: Boolean = false) {
        if (legislationSyncJob?.isActive == true) return
        legislationSyncJob = viewModelScope.launch {
            _legislationSyncState.value = LegislationSyncState.Checking
            try {
                val outcome = legislationRepository.refreshLegislationFromWeb()
                _legislationSyncState.value = LegislationSyncState.Idle
                if (outcome.changedFromPrevious) {
                    _events.tryEmit("Tablas IRPF ${outcome.rules.taxYear} actualizadas según normativa vigente")
                } else if (!silentIfUnchanged) {
                    _events.tryEmit("Normativa IRPF ${outcome.rules.taxYear} al día")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(TAG, "Error checking IRPF legislation online", e)
                val msg = buildReadableError(
                    e = e,
                    fallbackMessage = "No se pudo consultar la normativa vigente del IRPF."
                )
                _legislationSyncState.value = LegislationSyncState.Error(msg)
                if (!silentIfUnchanged) {
                    _events.tryEmit(msg)
                }
            }
        }
    }

    fun resetTaxRulesToDefault() {
        legislationRepository.resetToBuiltInDefaults()
        _legislationSyncState.value = LegislationSyncState.Idle
        _events.tryEmit("Tablas IRPF restauradas a la base integrada")
    }

    fun analyzeAndSavePayslips(uris: List<Uri>) {
        if (uris.isEmpty()) return
        if (analysisJob?.isActive == true) {
            _events.tryEmit("Espera a que termine el análisis actual")
            return
        }

        analysisJob = viewModelScope.launch {
            _analysisState.value = PayslipAnalysisState.Analyzing(completed = 0, total = uris.size)
            var savedCount = 0
            try {
                for ((index, uri) in uris.withIndex()) {
                    val record = analyzer.analyzePayslipUri(uri)
                    val saveResult = repository.addPayslip(currentUserId, record)
                    if (saveResult.isFailure) {
                        throw saveResult.exceptionOrNull()
                            ?: IllegalStateException("No se pudo guardar la nómina en la nube.")
                    }
                    savedCount++
                    _analysisState.value = PayslipAnalysisState.Analyzing(
                        completed = index + 1,
                        total = uris.size
                    )
                }
                _analysisState.value = PayslipAnalysisState.Idle
                val msg = if (savedCount == 1) {
                    "Nómina analizada y guardada"
                } else {
                    "$savedCount nóminas analizadas y guardadas"
                }
                _events.tryEmit(msg)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e(TAG, "Error analyzing/saving payslips", e)
                val errorText = buildReadableError(
                    e = e,
                    fallbackMessage = "No se pudo analizar la nómina. Comprueba tu conexión e inténtalo de nuevo."
                )
                _analysisState.value = PayslipAnalysisState.Error(errorText)
                _events.tryEmit(errorText)
            }
        }
    }

    fun deletePayslip(payslipId: String) {
        viewModelScope.launch {
            val result = repository.deletePayslip(currentUserId, payslipId)
            if (result.isSuccess) {
                _events.tryEmit("Nómina eliminada")
            } else {
                _events.tryEmit("No se pudo eliminar la nómina")
            }
        }
    }

    private fun buildReadableError(e: Exception, fallbackMessage: String): String {
        val raw = e.message?.trim().orEmpty()
        return when {
            raw.contains("app check", ignoreCase = true) ->
                "Error de verificación de la app (App Check): $raw"
            raw.isNotEmpty() -> raw
            else -> fallbackMessage
        }
    }
}
