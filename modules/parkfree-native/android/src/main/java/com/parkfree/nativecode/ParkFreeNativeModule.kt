package com.parkfree.nativecode

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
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

    // The first is how Google marks the phones of its own test lab
    Function("isTestDevice") {
      Settings.System.getString(context.contentResolver, "firebase.test.lab") == "true" ||
        Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish"
    }

    AsyncFunction("readText") Coroutine { photo: Uri, longSide: Int, part: List<Float>? ->
      withContext(Dispatchers.Default) { SignReader(context).text(photo, longSide, part?.let(::Part)) }
    }

    AsyncFunction("readPicture") Coroutine { grey: ByteArray, width: Int ->
      withContext(Dispatchers.Default) { SignReader(context).text(grey, width) }
    }

    AsyncFunction("readPixels") Coroutine { photo: Uri, longSide: Int, part: List<Float>? ->
      withContext(Dispatchers.Default) { SignReader(context).pixels(photo, longSide, part?.let(::Part)) }
    }

    AsyncFunction("cutOut") Coroutine { photo: Uri, longSide: Int, part: List<Float>, light: Float ->
      withContext(Dispatchers.Default) { SignReader(context).cutOut(photo, longSide, Part(part), light) }
    }
  }
}
