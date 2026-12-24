package com.parkfree.nativecode

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** What the app needs from Android that no package offers. See src/services/native.ts. */
class ParkFreeNativeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ParkFreeNative")

    Function("canScheduleExactAlarms") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
        context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
    }

    Function("openExactAlarmSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val settings = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
        context.startActivity(settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }

    AsyncFunction("readText") Coroutine { photo: Uri, part: List<Float>? ->
      withContext(Dispatchers.Default) { SignReader(context).text(photo, part?.let(::toRect)) }
    }

    AsyncFunction("readPixels") Coroutine { photo: Uri, longSide: Int, part: List<Float>? ->
      withContext(Dispatchers.Default) { SignReader(context).pixels(photo, longSide, part?.let(::toRect)) }
    }
  }

  /** From x, y, width and height */
  private fun toRect(part: List<Float>) = part.let { (x, y, width, height) -> RectF(x, y, x + width, y + height) }
}
