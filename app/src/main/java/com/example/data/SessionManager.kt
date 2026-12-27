package com.example.data

import android.content.Context
import android.content.SharedPreferences
import android.util.Log

class SessionManager(context: Context) {
    private val prefs: SharedPreferences = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    companion object {
        private const val TAG = "SessionManager"
        private const val PREFS_NAME = "finanzas_session_prefs"
        private const val KEY_MANUAL_SIGN_OUT = "manual_sign_out"
        private const val KEY_LAST_UID = "last_known_uid"
        private const val KEY_LAST_EMAIL = "last_known_email"
        private const val KEY_LAST_DISPLAY_NAME = "last_known_display_name"
    }

    /**
     * Indicates whether the user explicitly requested a manual sign-out.
     * Default is false so sessions remain persistently open.
     */
    var wasManuallySignedOut: Boolean
        get() = prefs.getBoolean(KEY_MANUAL_SIGN_OUT, false)
        private set(value) = prefs.edit().putBoolean(KEY_MANUAL_SIGN_OUT, value).apply()

    var lastKnownUid: String?
        get() = prefs.getString(KEY_LAST_UID, null)
        private set(value) = prefs.edit().putString(KEY_LAST_UID, value).apply()

    var lastKnownEmail: String?
        get() = prefs.getString(KEY_LAST_EMAIL, null)
        private set(value) = prefs.edit().putString(KEY_LAST_EMAIL, value).apply()

    var lastKnownDisplayName: String?
        get() = prefs.getString(KEY_LAST_DISPLAY_NAME, null)
        private set(value) = prefs.edit().putString(KEY_LAST_DISPLAY_NAME, value).apply()

    fun recordSignIn(uid: String, email: String?, displayName: String? = null) {
        prefs.edit()
            .putBoolean(KEY_MANUAL_SIGN_OUT, false)
            .putString(KEY_LAST_UID, uid)
            .putString(KEY_LAST_EMAIL, email)
            .putString(KEY_LAST_DISPLAY_NAME, displayName)
            .apply()
        Log.d(TAG, "Recorded active session for user UID: $uid ($email)")
    }

    fun recordManualSignOut() {
        prefs.edit()
            .putBoolean(KEY_MANUAL_SIGN_OUT, true)
            .remove(KEY_LAST_UID)
            .remove(KEY_LAST_EMAIL)
            .remove(KEY_LAST_DISPLAY_NAME)
            .apply()
        Log.d(TAG, "User manually requested sign-out; session cleared")
    }

    fun hasActiveSession(): Boolean {
        return !wasManuallySignedOut && !lastKnownUid.isNullOrBlank()
    }
}
