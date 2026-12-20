package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.theme.FinanzasTheme
import com.example.ui.theme.JetBrainsMonoFontFamily
import java.util.Locale
import kotlin.math.abs

@Composable
fun DecimalNumberField(
    value: Double,
    onValueChange: (Double) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String = "€",
    decimals: Int = 2,
    maxValue: Double = 1_000_000.0,
    compactIntegerWhenZero: Boolean = false,
    accentColor: Color? = null,
    backgroundColor: Color? = null,
    borderColor: Color? = null,
    testTag: String? = null
) {
    val ext = FinanzasTheme.colors
    val focusManager = LocalFocusManager.current
    var isFocused by remember { mutableStateOf(false) }

    fun formatValue(v: Double): String {
        return if (compactIntegerWhenZero) {
            if (v == 0.0) "0"
            else if (v % 1.0 == 0.0) v.toLong().toString()
            else String.format(Locale.US, "%.${decimals}f", v)
        } else {
            String.format(Locale.US, "%.${decimals}f", v)
        }
    }

    var text by remember { mutableStateOf(formatValue(value)) }

    LaunchedEffect(value, isFocused) {
        if (!isFocused) {
            val parsedCurrent = text.replace(',', '.').toDoubleOrNull()
            if (parsedCurrent == null || abs(parsedCurrent - value) > 0.0001) {
                text = formatValue(value)
            } else {
                val formatted = formatValue(value)
                if (text != formatted) text = formatted
            }
        }
    }

    val resolvedBg = backgroundColor ?: if (isFocused) MaterialTheme.colorScheme.surface else ext.subtleSurface
    val resolvedBorder = when {
        isFocused -> accentColor ?: MaterialTheme.colorScheme.primary
        borderColor != null -> borderColor
        else -> ext.borderStrong
    }
    val textColor = when {
        compactIntegerWhenZero && value == 0.0 && !isFocused -> ext.textSubtle
        accentColor != null -> accentColor
        else -> MaterialTheme.colorScheme.onSurface
    }

    val fieldModifier = modifier
        .defaultMinSize(minHeight = 44.dp)
        .clip(MaterialTheme.shapes.small)
        .background(resolvedBg)
        .border(
            width = if (isFocused) 1.5.dp else 1.dp,
            color = resolvedBorder,
            shape = MaterialTheme.shapes.small
        )
        .padding(horizontal = 10.dp, vertical = 8.dp)
        .let { if (testTag != null) it.testTag(testTag) else it }

    Row(
        modifier = fieldModifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.End
    ) {
        BasicTextField(
            value = text,
            onValueChange = { raw ->
                val normalized = raw.replace(',', '.')
                val filtered = buildString {
                    var hasDot = false
                    for (ch in normalized) {
                        if (ch.isDigit()) append(ch)
                        else if (ch == '.' && !hasDot) {
                            hasDot = true
                            append(ch)
                        }
                    }
                }
                text = filtered
                val parsed = filtered.toDoubleOrNull()
                if (parsed != null) {
                    onValueChange(parsed.coerceIn(0.0, maxValue))
                } else if (filtered.isEmpty()) {
                    onValueChange(0.0)
                }
            },
            singleLine = true,
            textStyle = TextStyle(
                fontFamily = JetBrainsMonoFontFamily,
                fontWeight = if (compactIntegerWhenZero && value == 0.0 && !isFocused) FontWeight.Medium else FontWeight.Bold,
                fontSize = 14.sp,
                color = textColor,
                textAlign = TextAlign.End,
                fontFeatureSettings = "tnum"
            ),
            cursorBrush = SolidColor(accentColor ?: MaterialTheme.colorScheme.primary),
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Decimal,
                imeAction = ImeAction.Done
            ),
            keyboardActions = KeyboardActions(
                onDone = { focusManager.clearFocus() }
            ),
            modifier = Modifier
                .weight(1f)
                .onFocusChanged { focusState ->
                    isFocused = focusState.isFocused
                    if (!focusState.isFocused) {
                        text = formatValue(value)
                    }
                }
        )
        if (suffix.isNotEmpty()) {
            Text(
                text = " $suffix",
                style = MaterialTheme.typography.labelLarge,
                color = accentColor ?: ext.textMuted
            )
        }
    }
}

@Composable
fun IntegerStepperField(
    value: Int,
    onValueChange: (Int) -> Unit,
    onStep: (Int) -> Unit,
    modifier: Modifier = Modifier,
    maxValue: Int = 365,
    decrementTag: String? = null,
    incrementTag: String? = null
) {
    val ext = FinanzasTheme.colors
    val focusManager = LocalFocusManager.current
    var isFocused by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf(value.toString()) }

    LaunchedEffect(value, isFocused) {
        if (!isFocused) {
            text = value.toString()
        }
    }

    Surface(
        modifier = modifier.height(48.dp),
        shape = MaterialTheme.shapes.small,
        color = ext.subtleSurface,
        border = BorderStroke(1.dp, ext.borderStrong)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .size(44.dp, 48.dp)
                    .clickable { onStep(-1) }
                    .let { if (decrementTag != null) it.testTag(decrementTag) else it },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Filled.Remove,
                    contentDescription = "Restar unidad",
                    tint = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.size(18.dp)
                )
            }

            Box(
                modifier = Modifier
                    .width(50.dp)
                    .height(48.dp)
                    .background(MaterialTheme.colorScheme.surface)
                    .border(1.dp, ext.border),
                contentAlignment = Alignment.Center
            ) {
                BasicTextField(
                    value = text,
                    onValueChange = { raw ->
                        val maxDigits = maxValue.toString().length
                        val digits = raw.filter { it.isDigit() }.take(maxDigits)
                        text = digits
                        val parsed = digits.toIntOrNull() ?: 0
                        onValueChange(parsed.coerceIn(0, maxValue))
                    },
                    singleLine = true,
                    textStyle = TextStyle(
                        fontFamily = JetBrainsMonoFontFamily,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp,
                        color = MaterialTheme.colorScheme.onSurface,
                        textAlign = TextAlign.Center,
                        fontFeatureSettings = "tnum"
                    ),
                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Number,
                        imeAction = ImeAction.Done
                    ),
                    keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                    modifier = Modifier
                        .fillMaxWidth()
                        .onFocusChanged { fs ->
                            isFocused = fs.isFocused
                            if (!fs.isFocused) text = value.toString()
                        }
                )
            }

            Box(
                modifier = Modifier
                    .size(44.dp, 48.dp)
                    .clickable { onStep(1) }
                    .let { if (incrementTag != null) it.testTag(incrementTag) else it },
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Filled.Add,
                    contentDescription = "Sumar día",
                    tint = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.size(18.dp)
                )
            }
        }
    }
}

@Composable
fun EditableLabelField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    maxLength: Int = 60,
    backgroundColor: Color = Color.Transparent,
    borderColor: Color? = null,
    focusBorderColor: Color? = null,
    textStyle: TextStyle = MaterialTheme.typography.titleSmall,
    minHeight: Dp = 40.dp
) {
    val ext = FinanzasTheme.colors
    val focusManager = LocalFocusManager.current
    var isFocused by remember { mutableStateOf(false) }

    val resolvedBorder = when {
        isFocused -> focusBorderColor ?: MaterialTheme.colorScheme.primary
        borderColor != null -> borderColor
        else -> Color.Transparent
    }
    val resolvedBg = if (isFocused) MaterialTheme.colorScheme.surface else backgroundColor

    Box(
        modifier = modifier
            .defaultMinSize(minHeight = minHeight)
            .clip(MaterialTheme.shapes.small)
            .background(resolvedBg)
            .then(
                if (resolvedBorder != Color.Transparent) {
                    Modifier.border(
                        width = if (isFocused) 1.5.dp else 1.dp,
                        color = resolvedBorder,
                        shape = MaterialTheme.shapes.small
                    )
                } else {
                    Modifier
                }
            )
            .padding(horizontal = 8.dp, vertical = 6.dp),
        contentAlignment = Alignment.CenterStart
    ) {
        BasicTextField(
            value = value,
            onValueChange = { onValueChange(it.take(maxLength)) },
            singleLine = true,
            textStyle = textStyle.copy(color = MaterialTheme.colorScheme.onSurface),
            cursorBrush = SolidColor(focusBorderColor ?: MaterialTheme.colorScheme.primary),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
            modifier = Modifier
                .fillMaxWidth()
                .onFocusChanged { isFocused = it.isFocused }
        )
    }
}
