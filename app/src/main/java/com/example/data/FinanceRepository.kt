package com.example.data

import android.content.Context
import com.example.R
import com.example.model.FinanceConfigDto
import com.example.model.FinanceState
import com.example.model.ORIGINAL_MONTHS
import com.example.model.toDomain
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await

class FinanceRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    constructor(context: Context) : this(
        FirebaseFirestore.getInstance(
            context.applicationContext.getString(R.string.firestore_database_id)
        )
    )

    companion object {
        const val CONFIG_CURRENT = "current"
        const val CONFIG_BASE = "base"
    }

    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("El usuario debe iniciar sesión con Google antes de acceder a Firestore.")
    }

    fun observeConfig(userId: String, configId: String): Flow<FinanceConfigDto?> = flow {
        val uid = requireUserId()
        check(uid == userId) { "Usuario autenticado no coincide con el propietario." }
        require(configId == CONFIG_CURRENT || configId == CONFIG_BASE) {
            "ID de configuración inválido: $configId"
        }

        val docRef = db.collection("users")
            .document(uid)
            .collection("financeConfigs")
            .document(configId)
        val path = docRef.path

        emitAll(
            docRef.snapshots()
                .map { snapshot ->
                    if (!snapshot.exists()) null
                    else snapshot.toObject(
                        FinanceConfigDto::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    )
                }
                .catch { error ->
                    val firestoreError = generateSequence(error) { it.cause }
                        .filterIsInstance<FirebaseFirestoreException>()
                        .firstOrNull()
                    if (firestoreError == null && error is CancellationException) throw error
                    val exceptionToLog = firestoreError ?: (error as? Exception)
                    if (exceptionToLog != null && auth.currentUser?.uid == uid) {
                        handleFirestoreError(exceptionToLog, OperationType.GET, path)
                    }
                    throw error
                }
        )
    }

    suspend fun saveConfig(userId: String, configId: String, state: FinanceState): Result<Unit> {
        var docPath = "users/${auth.currentUser?.uid ?: "unauthenticated"}/financeConfigs/$configId"
        return try {
            val uid = requireUserId()
            check(uid == userId) { "El usuario cambió; operación cancelada." }
            require(configId == CONFIG_CURRENT || configId == CONFIG_BASE) {
                "ID de configuración inválido: $configId"
            }

            val docRef = db.collection("users")
                .document(uid)
                .collection("financeConfigs")
                .document(configId)
            docPath = docRef.path

            val sanitized = sanitizeForRules(state)
            val irpfValue = sanitized.deductions
                .firstOrNull { it.type == com.example.model.DeductionType.PERCENTAGE && it.name.contains("IRPF", ignoreCase = true) }
                ?.value
                ?: sanitized.salary.pctIrpf
            val partnerTotal = sanitized.partnerSalaries.sumOf { it.amount }.coerceIn(0.0, 1_000_000.0)
            val firstPartnerLabel = sanitized.partnerSalaries.firstOrNull()?.name?.take(60)
                ?: sanitized.salary.etiquetaNovia.take(60)
            val salaryMap = mapOf(
                "etiquetaAdicional" to sanitized.salary.etiquetaAdicional,
                "conceptoAdicional" to sanitized.salary.conceptoAdicional,
                "montoFijo" to sanitized.salary.montoFijo,
                "diasNocturnidad" to sanitized.salary.diasNocturnidad.toLong(),
                "valorNocturnidad" to sanitized.salary.valorNocturnidad,
                "diasFestivos" to sanitized.salary.diasFestivos.toLong(),
                "valorFestivos" to sanitized.salary.valorFestivos,
                "incentivos" to sanitized.salary.incentivos,
                "pctIrpf" to irpfValue,
                "etiquetaNovia" to firstPartnerLabel,
                "sueldoNovia" to partnerTotal
            )
            val earningsList = sanitized.earnings.map { earn ->
                mapOf(
                    "name" to earn.name,
                    "type" to earn.type.wireValue,
                    "amount" to earn.amount,
                    "quantity" to earn.quantity.toLong(),
                    "rate" to earn.rate
                )
            }
            val deductionsList = sanitized.deductions.map { ded ->
                mapOf(
                    "name" to ded.name,
                    "type" to ded.type.wireValue,
                    "value" to ded.value
                )
            }
            val partnerSalariesList = sanitized.partnerSalaries.map { partner ->
                mapOf(
                    "name" to partner.name,
                    "amount" to partner.amount
                )
            }
            val categoriesList = sanitized.categories.map { cat ->
                mapOf(
                    "name" to cat.name,
                    "values" to cat.values
                )
            }

            val existingDoc = docRef.get().await()
            if (existingDoc.exists()) {
                val updatePayload = mapOf(
                    "incomeMode" to sanitized.incomeMode.wireValue,
                    "salary" to salaryMap,
                    "earnings" to earningsList,
                    "deductions" to deductionsList,
                    "partnerSalaries" to partnerSalariesList,
                    "months" to sanitized.months,
                    "categories" to categoriesList,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                docRef.update(updatePayload).await()
            } else {
                val createPayload = mapOf(
                    "userId" to uid,
                    "incomeMode" to sanitized.incomeMode.wireValue,
                    "salary" to salaryMap,
                    "earnings" to earningsList,
                    "deductions" to deductionsList,
                    "partnerSalaries" to partnerSalariesList,
                    "months" to sanitized.months,
                    "categories" to categoriesList,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                docRef.set(createPayload).await()
            }

            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, docPath)
            Result.failure(e)
        }
    }

    suspend fun getBaseConfig(userId: String): Result<FinanceState?> {
        var docPath = "users/${auth.currentUser?.uid ?: "unauthenticated"}/financeConfigs/$CONFIG_BASE"
        return try {
            val uid = requireUserId()
            check(uid == userId) { "El usuario cambió; operación cancelada." }
            val docRef = db.collection("users")
                .document(uid)
                .collection("financeConfigs")
                .document(CONFIG_BASE)
            docPath = docRef.path

            val snapshot = docRef.get().await()
            val domain = if (snapshot.exists()) {
                snapshot.toObject(
                    FinanceConfigDto::class.java,
                    DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                )?.toDomain()
            } else {
                null
            }
            Result.success(domain)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.GET, docPath)
            Result.failure(e)
        }
    }

    private fun sanitizeForRules(state: FinanceState): FinanceState {
        val safeMonths = state.months
            .take(24)
            .ifEmpty { ORIGINAL_MONTHS }
            .mapIndexed { idx, name ->
                name.take(40).ifEmpty { "Mes ${idx + 1}" }
            }

        val safeCategories = state.categories
            .take(50)
            .ifEmpty { com.example.model.ORIGINAL_CATEGORIES }
            .map { cat ->
                val alignedValues = List(safeMonths.size) { mIdx ->
                    (cat.values.getOrNull(mIdx) ?: 0.0)
                        .let { if (it.isFinite()) it else 0.0 }
                        .coerceIn(0.0, 1_000_000.0)
                }
                cat.copy(
                    name = cat.name.take(60),
                    values = alignedValues
                )
            }

        val safeEarnings = state.earnings
            .take(30)
            .map { earn ->
                val cleanAmount = if (earn.amount.isFinite()) earn.amount.coerceIn(0.0, 1_000_000.0) else 0.0
                val cleanRate = if (earn.rate.isFinite()) earn.rate.coerceIn(0.0, 100_000.0) else 0.0
                earn.copy(
                    name = earn.name.take(60),
                    amount = cleanAmount,
                    quantity = earn.quantity.coerceIn(0, 1000),
                    rate = cleanRate
                )
            }

        val safeDeductions = state.deductions
            .take(30)
            .map { ded ->
                val maxVal = if (ded.type == com.example.model.DeductionType.FIXED) 1_000_000.0 else 100.0
                val cleanVal = if (ded.value.isFinite()) ded.value.coerceIn(0.0, maxVal) else 0.0
                ded.copy(
                    name = ded.name.take(60),
                    value = cleanVal
                )
            }

        val safePartnerSalaries = state.partnerSalaries
            .take(20)
            .map { partner ->
                val cleanAmount = if (partner.amount.isFinite()) partner.amount.coerceIn(0.0, 1_000_000.0) else 0.0
                partner.copy(
                    name = partner.name.take(60),
                    amount = cleanAmount
                )
            }

        val s = state.salary
        return state.copy(
            salary = s.copy(
                etiquetaAdicional = s.etiquetaAdicional.take(60),
                conceptoAdicional = s.conceptoAdicional.coerceIn(0.0, 1_000_000.0),
                montoFijo = s.montoFijo.coerceIn(0.0, 1_000_000.0),
                diasNocturnidad = s.diasNocturnidad.coerceIn(0, 365),
                valorNocturnidad = s.valorNocturnidad.coerceIn(0.0, 100_000.0),
                diasFestivos = s.diasFestivos.coerceIn(0, 365),
                valorFestivos = s.valorFestivos.coerceIn(0.0, 100_000.0),
                incentivos = s.incentivos.coerceIn(0.0, 1_000_000.0),
                pctIrpf = s.pctIrpf.coerceIn(0.0, 100.0),
                etiquetaNovia = s.etiquetaNovia.take(60),
                sueldoNovia = s.sueldoNovia.coerceIn(0.0, 1_000_000.0)
            ),
            earnings = safeEarnings,
            deductions = safeDeductions,
            partnerSalaries = safePartnerSalaries,
            months = safeMonths,
            categories = safeCategories
        )
    }
}
