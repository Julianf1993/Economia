package com.example.data

import com.example.model.PayslipRecord
import com.example.model.PayslipRecordDto
import com.example.model.toDomain
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import java.util.UUID

class PayslipRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("El usuario debe iniciar sesión con Google antes de acceder a sus nóminas.")
    }

    fun observePayslips(userId: String): Flow<List<PayslipRecord>> = flow {
        val uid = requireUserId()
        check(uid == userId) { "Usuario autenticado no coincide con el propietario." }

        val colRef = db.collection("users")
            .document(uid)
            .collection("payslips")
            .orderBy("createdAt", Query.Direction.DESCENDING)
        val path = "users/$uid/payslips"

        emitAll(
            colRef.snapshots()
                .map { snapshot ->
                    snapshot.documents.mapNotNull { doc ->
                        doc.toObject(
                            PayslipRecordDto::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        )?.toDomain()
                    }
                }
                .catch { error ->
                    val firestoreError = generateSequence(error) { it.cause }
                        .filterIsInstance<FirebaseFirestoreException>()
                        .firstOrNull()
                    if (firestoreError == null && error is CancellationException) throw error
                    val exceptionToLog = firestoreError ?: (error as? Exception)
                    if (exceptionToLog != null && auth.currentUser?.uid == uid) {
                        handleFirestoreError(exceptionToLog, OperationType.LIST, path)
                    }
                    throw error
                }
        )
    }

    suspend fun addPayslip(userId: String, record: PayslipRecord): Result<Unit> {
        val docId = "pay_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        val docPath = "users/${auth.currentUser?.uid ?: "unauthenticated"}/payslips/$docId"
        return try {
            val uid = requireUserId()
            check(uid == userId) { "El usuario cambió; operación cancelada." }

            val docRef = db.collection("users")
                .document(uid)
                .collection("payslips")
                .document(docId)

            val payload = mapOf(
                "userId" to uid,
                "fileName" to record.fileName.take(160).ifBlank { "nomina" },
                "periodLabel" to record.periodLabel.take(80).ifBlank { "Nómina" },
                "grossSalary" to record.grossSalary.coerceIn(0.0, 1_000_000.0),
                "irpfRateApplied" to record.irpfRateApplied.coerceIn(0.0, 100.0),
                "irpfWithheldAmount" to record.irpfWithheldAmount.coerceIn(0.0, 1_000_000.0),
                "socialSecurityAmount" to record.socialSecurityAmount.coerceIn(0.0, 1_000_000.0),
                "netSalary" to record.netSalary.coerceIn(0.0, 1_000_000.0),
                "payPeriodsPerYear" to record.payPeriodsPerYear.coerceIn(1, 24).toLong(),
                "notes" to record.notes.take(500),
                "createdAt" to FieldValue.serverTimestamp()
            )
            docRef.set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, docPath)
            Result.failure(e)
        }
    }

    suspend fun deletePayslip(userId: String, payslipId: String): Result<Unit> {
        val docPath = "users/${auth.currentUser?.uid ?: "unauthenticated"}/payslips/$payslipId"
        return try {
            val uid = requireUserId()
            check(uid == userId) { "El usuario cambió; operación cancelada." }
            require(payslipId.matches(Regex("^[a-zA-Z0-9_\\-]+$"))) {
                "ID de nómina inválido."
            }

            db.collection("users")
                .document(uid)
                .collection("payslips")
                .document(payslipId)
                .delete()
                .await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, docPath)
            Result.failure(e)
        }
    }
}
