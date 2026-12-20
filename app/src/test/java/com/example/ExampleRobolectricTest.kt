package com.example

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ExampleRobolectricTest {

  @Test
  fun `read string from context`() {
    val context = ApplicationProvider.getApplicationContext<Context>()
    val appName = context.getString(R.string.app_name)
    assertEquals("Finanzas", appName)
  }

  @Test
  fun `all twelve palette presets are defined and have valid swatches`() {
    assertEquals(12, com.example.model.ColorPalettePreset.entries.size)
    com.example.model.ColorPalettePreset.entries.forEach { preset ->
      val (primary, secondary) = com.example.ui.theme.paletteSwatchColors(preset)
      org.junit.Assert.assertNotNull(primary)
      org.junit.Assert.assertNotNull(secondary)
    }
  }

  @Test
  fun `custom button color parsing and contrast validation`() {
    val indigo = com.example.ui.theme.parseHexColor("#4F46E5")
    org.junit.Assert.assertNotNull(indigo)
    org.junit.Assert.assertFalse(com.example.ui.theme.isColorLight(indigo!!))

    val white = com.example.ui.theme.parseHexColor("#FFFFFF")
    org.junit.Assert.assertNotNull(white)
    org.junit.Assert.assertTrue(com.example.ui.theme.isColorLight(white!!))

    val invalid = com.example.ui.theme.parseHexColor("not_a_color")
    org.junit.Assert.assertNull(invalid)
  }
}
