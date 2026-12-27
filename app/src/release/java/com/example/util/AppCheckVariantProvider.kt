package com.example.util

import android.content.Context
import android.content.Intent

// La variante release nunca instala el proveedor debug de App Check.
internal fun installDebugAppCheckProvider(context: Context, intent: Intent?) = Unit
