package com.parkfree.nativecode

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.RectF
import android.media.ExifInterface
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.FileNotFoundException
import java.io.InputStream
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.suspendCancellableCoroutine

/** Enough detail for a sign's small print from a few metres away, without filling the phone's memory */
private const val READING_SIZE = 2400
/** Small print is easier to read enlarged */
private const val CLOSE_UP_SIZE = 1200

/**
 * Reads a photographed sign on the phone itself. Nothing is sent anywhere.
 * A `part` of a photo is given as shares of its width and height, from its top left corner.
 */
class SignReader(private val context: Context) {

  /** Lines of text, with their places as shares of the width and height of what was read */
  suspend fun text(photo: Uri, part: RectF?): List<Map<String, Any>> {
    val bitmap = if (part == null) load(photo, READING_SIZE) else closeUp(photo, part).let { scaled(it, CLOSE_UP_SIZE) }
    return recognise(bitmap).textBlocks.flatMap { it.lines }.mapNotNull { line ->
      line.boundingBox?.let { box ->
        mapOf(
          "text" to line.text,
          "x" to box.left.toDouble() / bitmap.width,
          "y" to box.top.toDouble() / bitmap.height,
          "width" to box.width().toDouble() / bitmap.width,
          "height" to box.height().toDouble() / bitmap.height
        )
      }
    }
  }

  /** A small copy: width and height in two bytes each, low byte first, then red, green, blue for each pixel */
  fun pixels(photo: Uri, longSide: Int, part: RectF?): ByteArray {
    val bitmap = if (part == null) load(photo, longSide) else closeUp(photo, part).let {
      if (max(it.width, it.height) > longSide) scaled(it, longSide) else it
    }
    val (width, height) = bitmap.width to bitmap.height
    val colors = IntArray(width * height)
    bitmap.getPixels(colors, 0, width, 0, 0, width, height)
    val out = ByteArray(4 + colors.size * 3)
    out[0] = width.toByte()
    out[1] = (width shr 8).toByte()
    out[2] = height.toByte()
    out[3] = (height shr 8).toByte()
    var at = 4
    for (color in colors) {
      out[at++] = (color shr 16).toByte()
      out[at++] = (color shr 8).toByte()
      out[at++] = color.toByte()
    }
    return out
  }

  private fun open(photo: Uri): InputStream =
    context.contentResolver.openInputStream(photo) ?: throw FileNotFoundException("No photo at $photo")

  /** The photo the right way up, its long side at most `longSide` pixels */
  private fun load(photo: Uri, longSide: Int): Bitmap {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(photo).use { BitmapFactory.decodeStream(it, null, size) }
    // Decoding only every nth pixel keeps a 50-megapixel photo out of memory
    val reduced = BitmapFactory.Options().apply { inSampleSize = 1 }
    while (max(size.outWidth, size.outHeight) / (reduced.inSampleSize * 2) >= longSide) reduced.inSampleSize *= 2
    val decoded = open(photo).use { BitmapFactory.decodeStream(it, null, reduced) }
      ?: throw FileNotFoundException("Not a photo: $photo")
    val scale = min(1f, longSide.toFloat() / max(decoded.width, decoded.height))
    return changed(decoded, scale, turn(photo))
  }

  /** Part of the photo the right way up, in full detail. Decodes no more than that part. */
  private fun closeUp(photo: Uri, part: RectF): Bitmap {
    val degrees = turn(photo)
    val stored = RectF(part).also { Matrix().apply { setRotate(-degrees, 0.5f, 0.5f) }.mapRect(it) }
    @Suppress("DEPRECATION") // Its replacement needs Android 12
    val decoder = open(photo).use { BitmapRegionDecoder.newInstance(it, false) }
      ?: throw FileNotFoundException("Not a photo: $photo")
    val (width, height) = decoder.width to decoder.height
    val area = Rect(
      (stored.left * width).toInt(), (stored.top * height).toInt(),
      (stored.right * width).toInt(), (stored.bottom * height).toInt()
    )
    if (!area.intersect(0, 0, width, height)) throw IllegalArgumentException("Not a part of the photo: $part")
    val piece = decoder.decodeRegion(area, null)
    decoder.recycle()
    return changed(piece, 1f, degrees)
  }

  /** How far a stored photo has to be turned clockwise to be upright */
  private fun turn(photo: Uri): Float = open(photo).use {
    when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }
  }

  private fun scaled(bitmap: Bitmap, longSide: Int): Bitmap =
    changed(bitmap, longSide.toFloat() / max(bitmap.width, bitmap.height), 0f)

  private fun changed(bitmap: Bitmap, scale: Float, degrees: Float): Bitmap {
    val change = Matrix().apply {
      postScale(scale, scale)
      postRotate(degrees)
    }
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, change, true)
  }

  private suspend fun recognise(bitmap: Bitmap): Text {
    val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    return suspendCancellableCoroutine { continuation ->
      reader.process(InputImage.fromBitmap(bitmap, 0))
        .addOnSuccessListener { continuation.resume(it) }
        .addOnFailureListener { continuation.resumeWithException(it) }
        .addOnCompleteListener { reader.close() }
    }
  }
}
