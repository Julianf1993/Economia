package com.example.ui

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.FinanceRepository
import com.example.model.BudgetCategoryData
import com.example.model.DeductionItemData
import com.example.model.DeductionType
import com.example.model.EarningItemData
import com.example.model.EarningType
import com.example.model.FinanceState
import com.example.model.IncomeMode
import com.example.model.MONTH_SUGGESTIONS
import com.example.model.MainTab
import com.example.model.MonthlyBudgetMetrics
import com.example.model.PartnerSalaryItemData
import com.example.model.SalaryData
import com.example.model.SalaryMetrics
import com.example.model.computeMonthlyMetrics
import com.example.model.computeSalaryMetrics
import com.example.model.formatPercent
import com.example.model.originalFinanceState
import com.example.model.round2
import com.example.model.toDomain
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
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
import java.util.UUID

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Success<T>(val data: T) : UiState<T>
    data class Error(val message: String) : UiState<Nothing>
}

data class FinanzasUiData(
    val activeTab: MainTab,
    val financeState: FinanceState,
    val salaryMetrics: SalaryMetrics,
    val budgetMetrics: MonthlyBudgetMetrics,
    val hasBaseSaved: Boolean,
    val isSyncing: Boolean,
    val canUndo: Boolean
)

@OptIn(FlowPreview::class)
class FinanzasViewModel(
    private val repository: FinanceRepository,
    private val currentUserId: String
) : ViewModel() {

    private companion object {
        const val TAG = "FinanzasVM"
        const val STOP_TIMEOUT_MILLIS = 5000L
        const val SAVE_DEBOUNCE_MS = 450L
        const val MAX_UNDO_STEPS = 25
    }

    private val _activeTab = MutableStateFlow(MainTab.SUELDO)
    private val _draftState = MutableStateFlow<FinanceState?>(null)
    private val _isSyncing = MutableStateFlow(false)
    private val _undoHistory = MutableStateFlow<List<FinanceState>>(emptyList())
    private val _hasPendingTypingSnapshot = MutableStateFlow(false)
    private val _events = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val events: SharedFlow<String> = _events.asSharedFlow()

    private var saveDebounceJob: Job? = null
    private var pendingTypingSnapshot: FinanceState? = null
    private var seededInitial = false

    private val remoteCurrentFlow: StateFlow<UiState<FinanceState>> =
        repository.observeConfig(currentUserId, FinanceRepository.CONFIG_CURRENT)
            .map<_, UiState<FinanceState>> { dto ->
                if (dto == null) {
                    val defaults = originalFinanceState()
                    if (!seededInitial) {
                        seededInitial = true
                        viewModelScope.launch {
                            repository.saveConfig(currentUserId, FinanceRepository.CONFIG_CURRENT, defaults)
                        }
                    }
                    if (_draftState.value == null) {
                        _draftState.value = defaults
                    }
                    UiState.Success(defaults)
                } else {
                    val domain = dto.toDomain()
                    if (_draftState.value == null) {
                        _draftState.value = domain
                    }
                    UiState.Success(domain)
                }
            }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val rootError = firestoreError ?: error
                Log.w(TAG, "Error observing current finance config", rootError)
                emit(UiState.Error(rootError.message ?: "Error al sincronizar con la nube"))
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
                initialValue = UiState.Loading
            )

    private val hasBaseFlow: StateFlow<Boolean> =
        repository.observeConfig(currentUserId, FinanceRepository.CONFIG_BASE)
            .map { it != null }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                Log.w(TAG, "Error observing base config", firestoreError ?: error)
                emit(false)
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
                initialValue = false
            )

    private val statusFlow: Flow<Triple<MainTab, Boolean, Boolean>> = combine(
        _activeTab,
        hasBaseFlow,
        _isSyncing
    ) { tab, hasBase, syncing ->
        Triple(tab, hasBase, syncing)
    }

    private val canUndoFlow: Flow<Boolean> = combine(
        _undoHistory,
        _hasPendingTypingSnapshot
    ) { history, hasPendingTyping ->
        history.isNotEmpty() || hasPendingTyping
    }

    val uiState: StateFlow<UiState<FinanzasUiData>> = combine(
        remoteCurrentFlow,
        _draftState,
        statusFlow,
        canUndoFlow
    ) { remote, draft, (tab, hasBase, syncing), canUndo ->
        when (remote) {
            is UiState.Loading -> UiState.Loading
            is UiState.Error -> {
                if (draft != null) {
                    val sMetrics = computeSalaryMetrics(draft)
                    val bMetrics = computeMonthlyMetrics(draft, sMetrics.activeSyncedIncome)
                    UiState.Success(
                        FinanzasUiData(
                            activeTab = tab,
                            financeState = draft,
                            salaryMetrics = sMetrics,
                            budgetMetrics = bMetrics,
                            hasBaseSaved = hasBase,
                            isSyncing = syncing,
                            canUndo = canUndo
                        )
                    )
                } else {
                    UiState.Error(remote.message)
                }
            }
            is UiState.Success -> {
                val active = draft ?: remote.data
                val sMetrics = computeSalaryMetrics(active)
                val bMetrics = computeMonthlyMetrics(active, sMetrics.activeSyncedIncome)
                UiState.Success(
                    FinanzasUiData(
                        activeTab = tab,
                        financeState = active,
                        salaryMetrics = sMetrics,
                        budgetMetrics = bMetrics,
                        hasBaseSaved = hasBase,
                        isSyncing = syncing,
                        canUndo = canUndo
                    )
                )
            }
        }
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
        initialValue = UiState.Loading
    )

    fun selectTab(tab: MainTab) {
        _activeTab.value = tab
    }

    fun undo() {
        saveDebounceJob?.cancel()
        val activePending = pendingTypingSnapshot
        if (activePending != null) {
            pendingTypingSnapshot = null
            _hasPendingTypingSnapshot.value = false
            _draftState.value = activePending
            saveImmediately(activePending)
            _events.tryEmit("Último cambio deshecho")
            return
        }

        val history = _undoHistory.value
        if (history.isEmpty()) return
        val previous = history.last()
        _undoHistory.value = history.dropLast(1)
        _draftState.value = previous
        saveImmediately(previous)
        _events.tryEmit("Último cambio deshecho")
    }

    fun setIncomeMode(mode: IncomeMode) {
        updateStateImmediate { it.copy(incomeMode = mode) }
    }

    fun updateSalary(debounced: Boolean = true, transform: (SalaryData) -> SalaryData) {
        val current = _draftState.value ?: originalFinanceState()
        val updated = current.copy(salary = transform(current.salary))
        if (updated == current) return
        if (debounced) {
            beginTypingSnapshot(current)
            _draftState.value = updated
            scheduleSave(updated)
        } else {
            commitPendingTypingSnapshot()
            pushUndoSnapshot(current)
            _draftState.value = updated
            saveImmediately(updated)
        }
    }

    fun addEarning(
        name: String = "Nuevo devengo",
        type: EarningType = EarningType.FIXED,
        amount: Double = 0.0,
        quantity: Int = 0,
        rate: Double = 0.0
    ) {
        val current = _draftState.value ?: originalFinanceState()
        if (current.earnings.size >= 30) {
            _events.tryEmit("Máximo de 30 devengos alcanzado")
            return
        }
        val cleanName = name.trim().ifEmpty { "Nuevo devengo" }.take(60)
        val cleanAmount = if (amount.isFinite()) amount.coerceIn(0.0, 1_000_000.0) else 0.0
        val cleanRate = if (rate.isFinite()) rate.coerceIn(0.0, 100_000.0) else 0.0
        val newItem = EarningItemData(
            id = "earn_${UUID.randomUUID()}",
            name = cleanName,
            type = type,
            amount = if (type == EarningType.FIXED) cleanAmount else 0.0,
            quantity = if (type == EarningType.QUANTITY_RATE) quantity.coerceIn(0, 1000) else 0,
            rate = if (type == EarningType.QUANTITY_RATE) cleanRate else 0.0
        )
        val updated = current.copy(earnings = current.earnings + newItem)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Devengo \"$cleanName\" añadido")
    }

    fun updateEarningName(index: Int, newName: String) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val nextList = current.earnings.toMutableList()
        nextList[index] = nextList[index].copy(name = newName.take(60))
        val updated = current.copy(earnings = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun updateEarningAmount(index: Int, amount: Double) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val cleanAmount = if (amount.isFinite()) amount.coerceIn(0.0, 1_000_000.0) else 0.0
        val nextList = current.earnings.toMutableList()
        nextList[index] = nextList[index].copy(amount = cleanAmount)
        val updated = current.copy(earnings = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun updateEarningQuantity(index: Int, quantity: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val nextList = current.earnings.toMutableList()
        nextList[index] = nextList[index].copy(quantity = quantity.coerceIn(0, 1000))
        val updated = current.copy(earnings = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun stepEarningQuantity(index: Int, delta: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val nextList = current.earnings.toMutableList()
        val item = nextList[index]
        nextList[index] = item.copy(quantity = (item.quantity + delta).coerceIn(0, 1000))
        val updated = current.copy(earnings = nextList)
        if (updated == current) return
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
    }

    fun updateEarningRate(index: Int, rate: Double) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val cleanRate = if (rate.isFinite()) rate.coerceIn(0.0, 100_000.0) else 0.0
        val nextList = current.earnings.toMutableList()
        nextList[index] = nextList[index].copy(rate = cleanRate)
        val updated = current.copy(earnings = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun toggleEarningType(index: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val item = current.earnings[index]
        val nextType = if (item.type == EarningType.FIXED) {
            EarningType.QUANTITY_RATE
        } else {
            EarningType.FIXED
        }
        val nextItem = if (nextType == EarningType.FIXED && item.amount == 0.0) {
            val computed = (item.quantity * item.rate).coerceIn(0.0, 1_000_000.0)
            item.copy(type = nextType, amount = computed)
        } else {
            item.copy(type = nextType)
        }
        val nextList = current.earnings.toMutableList()
        nextList[index] = nextItem
        val updated = current.copy(earnings = nextList)
        if (updated == current) return
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
    }

    fun deleteEarning(index: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.earnings.indices) return
        val removedName = current.earnings[index].name.ifBlank { "Devengo" }
        val nextList = current.earnings.filterIndexed { idx, _ -> idx != index }
        val updated = current.copy(earnings = nextList)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Devengo \"$removedName\" eliminado")
    }

    fun addDeduction(
        name: String = "Nueva deducción",
        type: DeductionType = DeductionType.PERCENTAGE,
        value: Double = 0.0
    ) {
        val current = _draftState.value ?: originalFinanceState()
        if (current.deductions.size >= 30) {
            _events.tryEmit("Máximo de 30 deducciones alcanzado")
            return
        }
        val cleanName = name.trim().ifEmpty { "Nueva deducción" }.take(60)
        val maxVal = if (type == DeductionType.FIXED) 1_000_000.0 else 100.0
        val cleanVal = if (value.isFinite()) value.coerceIn(0.0, maxVal) else 0.0
        val newItem = DeductionItemData(
            id = "ded_${UUID.randomUUID()}",
            name = cleanName,
            type = type,
            value = cleanVal
        )
        val updated = current.copy(deductions = current.deductions + newItem)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Deducción \"$cleanName\" añadida")
    }

    fun updateDeductionName(index: Int, newName: String) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.deductions.indices) return
        val nextList = current.deductions.toMutableList()
        nextList[index] = nextList[index].copy(name = newName.take(60))
        val updated = current.copy(deductions = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun updateDeductionValue(index: Int, value: Double) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.deductions.indices) return
        val item = current.deductions[index]
        val maxVal = if (item.type == DeductionType.FIXED) 1_000_000.0 else 100.0
        val cleanVal = if (value.isFinite()) value.coerceIn(0.0, maxVal) else 0.0
        val nextList = current.deductions.toMutableList()
        nextList[index] = item.copy(value = cleanVal)
        val nextSalary = if (item.type == DeductionType.PERCENTAGE && item.name.contains("IRPF", ignoreCase = true)) {
            current.salary.copy(pctIrpf = cleanVal)
        } else {
            current.salary
        }
        val updated = current.copy(salary = nextSalary, deductions = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun toggleDeductionType(index: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.deductions.indices) return
        val item = current.deductions[index]
        val nextType = if (item.type == DeductionType.PERCENTAGE) DeductionType.FIXED else DeductionType.PERCENTAGE
        val nextValue = if (nextType == DeductionType.PERCENTAGE) item.value.coerceIn(0.0, 100.0) else item.value.coerceIn(0.0, 1_000_000.0)
        val nextList = current.deductions.toMutableList()
        nextList[index] = item.copy(type = nextType, value = nextValue)
        val updated = current.copy(deductions = nextList)
        if (updated == current) return
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
    }

    fun deleteDeduction(index: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.deductions.indices) return
        val removedName = current.deductions[index].name.ifBlank { "Deducción" }
        val nextList = current.deductions.filterIndexed { idx, _ -> idx != index }
        val updated = current.copy(deductions = nextList)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Deducción \"$removedName\" eliminada")
    }

    fun applyIrpfPercentage(rate: Double) {
        val current = _draftState.value ?: originalFinanceState()
        val cleanRate = if (rate.isFinite()) round2(rate).coerceIn(0.0, 100.0) else 0.0
        val idx = current.deductions.indexOfFirst {
            it.name.contains("IRPF", ignoreCase = true)
        }
        val nextDeductions = if (idx >= 0) {
            current.deductions.toMutableList().apply {
                this[idx] = this[idx].copy(type = DeductionType.PERCENTAGE, value = cleanRate)
            }
        } else {
            listOf(
                DeductionItemData(
                    id = "ded_${UUID.randomUUID()}",
                    name = "IRPF",
                    type = DeductionType.PERCENTAGE,
                    value = cleanRate
                )
            ) + current.deductions
        }
        val updated = current.copy(
            salary = current.salary.copy(pctIrpf = cleanRate),
            deductions = nextDeductions
        )
        if (updated != current) {
            commitPendingTypingSnapshot()
            pushUndoSnapshot(current)
            _draftState.value = updated
            saveImmediately(updated)
        }
        _events.tryEmit("IRPF del ${formatPercent(cleanRate)}% aplicado en 1. Sueldo")
    }

    fun addPartnerSalary(
        name: String = "Nómina adicional",
        amount: Double = 0.0
    ) {
        val current = _draftState.value ?: originalFinanceState()
        if (current.partnerSalaries.size >= 20) {
            _events.tryEmit("Máximo de 20 nóminas adicionales alcanzado")
            return
        }
        val cleanName = name.trim().ifEmpty { "Nómina adicional" }.take(60)
        val cleanAmount = if (amount.isFinite()) amount.coerceIn(0.0, 1_000_000.0) else 0.0
        val newItem = PartnerSalaryItemData(
            id = "partner_${UUID.randomUUID()}",
            name = cleanName,
            amount = cleanAmount
        )
        val updated = current.copy(partnerSalaries = current.partnerSalaries + newItem)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Nómina \"$cleanName\" añadida")
    }

    fun updatePartnerSalaryName(index: Int, newName: String) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.partnerSalaries.indices) return
        val nextList = current.partnerSalaries.toMutableList()
        nextList[index] = nextList[index].copy(name = newName.take(60))
        val updated = current.copy(partnerSalaries = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun updatePartnerSalaryAmount(index: Int, amount: Double) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.partnerSalaries.indices) return
        val cleanAmount = if (amount.isFinite()) amount.coerceIn(0.0, 1_000_000.0) else 0.0
        val nextList = current.partnerSalaries.toMutableList()
        nextList[index] = nextList[index].copy(amount = cleanAmount)
        val updated = current.copy(partnerSalaries = nextList)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun deletePartnerSalary(index: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (index !in current.partnerSalaries.indices) return
        val removedName = current.partnerSalaries[index].name.ifBlank { "Nómina adicional" }
        val nextList = current.partnerSalaries.filterIndexed { idx, _ -> idx != index }
        val updated = current.copy(partnerSalaries = nextList)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Nómina \"$removedName\" eliminada")
    }

    fun updateMonthName(monthIndex: Int, newName: String) {
        val current = _draftState.value ?: originalFinanceState()
        if (monthIndex !in current.months.indices) return
        val nextMonths = current.months.toMutableList()
        nextMonths[monthIndex] = newName.take(40)
        val updated = current.copy(months = nextMonths)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun updateCategoryName(catIndex: Int, newName: String) {
        val current = _draftState.value ?: originalFinanceState()
        if (catIndex !in current.categories.indices) return
        val nextCats = current.categories.toMutableList()
        nextCats[catIndex] = nextCats[catIndex].copy(name = newName.take(60))
        val updated = current.copy(categories = nextCats)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun updateBudgetCell(catIndex: Int, monthIndex: Int, value: Double) {
        val current = _draftState.value ?: originalFinanceState()
        if (catIndex !in current.categories.indices || monthIndex !in current.months.indices) return
        val nextCats = current.categories.toMutableList()
        val cat = nextCats[catIndex]
        val nextValues = cat.values.toMutableList()
        while (nextValues.size < current.months.size) nextValues.add(0.0)
        nextValues[monthIndex] = value.coerceIn(0.0, 1_000_000.0)
        nextCats[catIndex] = cat.copy(values = nextValues)
        val updated = current.copy(categories = nextCats)
        if (updated == current) return
        beginTypingSnapshot(current)
        _draftState.value = updated
        scheduleSave(updated)
    }

    fun addMonth() {
        val current = _draftState.value ?: originalFinanceState()
        if (current.months.size >= 24) {
            _events.tryEmit("Máximo de 24 meses alcanzado")
            return
        }
        val nextIdx = current.months.size
        val suggested = MONTH_SUGGESTIONS.getOrNull(nextIdx) ?: "Mes ${nextIdx + 1}"
        val nextMonths = current.months + suggested
        val nextCats = current.categories.map { cat ->
            cat.copy(values = cat.values + 0.0)
        }
        val updated = current.copy(months = nextMonths, categories = nextCats)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Mes \"$suggested\" añadido")
    }

    fun deleteMonth(monthIndex: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (current.months.size <= 1 || monthIndex !in current.months.indices) return
        val removed = current.months[monthIndex]
        val nextMonths = current.months.filterIndexed { idx, _ -> idx != monthIndex }
        val nextCats = current.categories.map { cat ->
            cat.copy(values = cat.values.filterIndexed { idx, _ -> idx != monthIndex })
        }
        val updated = current.copy(months = nextMonths, categories = nextCats)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Mes \"$removed\" eliminado")
    }

    fun addCategory() {
        val current = _draftState.value ?: originalFinanceState()
        if (current.categories.size >= 50) {
            _events.tryEmit("Máximo de 50 conceptos alcanzado")
            return
        }
        val newCat = BudgetCategoryData(
            id = "cat_${UUID.randomUUID()}",
            name = "Concepto ${current.categories.size + 1}",
            values = List(current.months.size) { 0.0 }
        )
        val updated = current.copy(categories = current.categories + newCat)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Nuevo concepto añadido")
    }

    fun deleteCategory(catIndex: Int) {
        val current = _draftState.value ?: originalFinanceState()
        if (current.categories.size <= 1 || catIndex !in current.categories.indices) return
        val removed = current.categories[catIndex].name
        val nextCats = current.categories.filterIndexed { idx, _ -> idx != catIndex }
        val updated = current.copy(categories = nextCats)
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
        _events.tryEmit("Concepto \"$removed\" eliminado")
    }

    fun saveAsBase() {
        val current = _draftState.value ?: originalFinanceState()
        viewModelScope.launch {
            _isSyncing.value = true
            val result = repository.saveConfig(currentUserId, FinanceRepository.CONFIG_BASE, current)
            _isSyncing.value = false
            if (result.isSuccess) {
                _events.tryEmit("Configuración completa guardada como tu base")
            } else {
                _events.tryEmit("No se pudo guardar tu base en la nube")
            }
        }
    }

    fun loadBase() {
        viewModelScope.launch {
            _isSyncing.value = true
            val result = repository.getBaseConfig(currentUserId)
            if (result.isSuccess) {
                val base = result.getOrNull()
                if (base == null) {
                    _isSyncing.value = false
                    _events.tryEmit("Aún no has guardado ninguna base personalizada")
                } else {
                    val current = _draftState.value
                    if (current != null && current != base) {
                        commitPendingTypingSnapshot()
                        pushUndoSnapshot(current)
                    }
                    _draftState.value = base
                    val saveResult = repository.saveConfig(currentUserId, FinanceRepository.CONFIG_CURRENT, base)
                    _isSyncing.value = false
                    if (saveResult.isSuccess) {
                        _events.tryEmit("Base personalizada cargada")
                    } else {
                        _events.tryEmit("Error al aplicar la base guardada")
                    }
                }
            } else {
                _isSyncing.value = false
                _events.tryEmit("Error al cargar la base guardada")
            }
        }
    }

    fun restoreOriginals() {
        val current = _draftState.value ?: originalFinanceState()
        val originals = originalFinanceState()
        if (current != originals) {
            commitPendingTypingSnapshot()
            pushUndoSnapshot(current)
        }
        _draftState.value = originals
        saveImmediately(originals)
        _events.tryEmit("Valores originales restaurados")
    }

    fun notifyMessage(msg: String) {
        _events.tryEmit(msg)
    }

    private fun updateStateImmediate(transform: (FinanceState) -> FinanceState) {
        val current = _draftState.value ?: originalFinanceState()
        val updated = transform(current)
        if (updated == current) return
        commitPendingTypingSnapshot()
        pushUndoSnapshot(current)
        _draftState.value = updated
        saveImmediately(updated)
    }

    private fun beginTypingSnapshot(current: FinanceState) {
        if (pendingTypingSnapshot == null) {
            pendingTypingSnapshot = current
            _hasPendingTypingSnapshot.value = true
        }
    }

    private fun commitPendingTypingSnapshot() {
        val pending = pendingTypingSnapshot ?: return
        pendingTypingSnapshot = null
        _hasPendingTypingSnapshot.value = false
        pushUndoSnapshot(pending)
    }

    private fun pushUndoSnapshot(snapshot: FinanceState) {
        val list = _undoHistory.value
        if (list.lastOrNull() == snapshot) return
        _undoHistory.value = (list + snapshot).takeLast(MAX_UNDO_STEPS)
    }

    private fun scheduleSave(state: FinanceState) {
        saveDebounceJob?.cancel()
        saveDebounceJob = viewModelScope.launch {
            delay(SAVE_DEBOUNCE_MS)
            commitPendingTypingSnapshot()
            _isSyncing.value = true
            val result = repository.saveConfig(currentUserId, FinanceRepository.CONFIG_CURRENT, state)
            _isSyncing.value = false
            if (result.isFailure) {
                _events.tryEmit("Error al guardar cambios en la nube")
            }
        }
    }

    private fun saveImmediately(state: FinanceState) {
        saveDebounceJob?.cancel()
        viewModelScope.launch {
            _isSyncing.value = true
            val result = repository.saveConfig(currentUserId, FinanceRepository.CONFIG_CURRENT, state)
            _isSyncing.value = false
            if (result.isFailure) {
                _events.tryEmit("Error al sincronizar con la nube")
            }
        }
    }
}
