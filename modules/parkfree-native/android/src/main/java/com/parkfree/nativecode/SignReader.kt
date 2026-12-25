package com.parkfree.nativecode

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.InputStream
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.suspendCancellableCoroutine

/** A piece of a photo, possibly slanted, to be drawn as if it were seen from straight ahead */
class Part(numbers: List<Float>) {
  /** x and y of its top left, top right and bottom left corners, as shares of the photo's sides */
  val corners: FloatArray
  /** Its height for a width of 1 */
  val ratio: Float

  init {
    require(numbers.size == 7 && numbers[6] > 0) { "Not a part of a photo: $numbers" }
    val (x, y) = numbers
    corners = floatArrayOf(x, y, x + numbers[2], y + numbers[3], x + numbers[4], y + numbers[5])
    ratio = numbers[6]
  }
}

/** Reads a photographed sign on the phone itself. Nothing is sent anywhere. */
class SignReader(private val context: Context) {

  /**
   * Lines of text. Their `place` is the top left corner and the ways from there to the top right and
   * bottom left ones, as shares of the width and height of what was read.
   * Small print is easier to read enlarged, so a part always gets the size asked for.
   */
  suspend fun text(photo: Uri, longSide: Int, part: Part?): List<Map<String, Any>> =
    lines(if (part == null) load(photo, longSide) else draw(photo, part, longSide, enlarged = true))

  /** The lines on a grey picture, one byte for each pixel */
  suspend fun text(grey: ByteArray, width: Int): List<Map<String, Any>> {
    val colors = IntArray(grey.size) { at -> (grey[at].toInt() and 0xff).let { Color.rgb(it, it, it) } }
    return lines(Bitmap.createBitmap(colors, width, grey.size / width, Bitmap.Config.ARGB_8888))
  }

  /** A small copy: width and height in two bytes each, low byte first, then red, green, blue for each pixel */
  fun pixels(photo: Uri, longSide: Int, part: Part?): ByteArray {
    val bitmap = if (part == null) load(photo, longSide) else draw(photo, part, longSide, enlarged = false)
    val (width, height) = bitmap.width to bitmap.height
    val colors = IntArray(width * height)
    bitmap.getPixels(colors, 0, width, 0, 0, width, height)
    bitmap.recycle()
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

  /** A part of the photo as a picture to show, its colours this many times as light */
  fun cutOut(photo: Uri, longSide: Int, part: Part, light: Float): String {
    val file = ByteArrayOutputStream()
    draw(photo, part, longSide, enlarged = false, light).compress(Bitmap.CompressFormat.JPEG, 85, file)
    return "data:image/jpeg;base64," + Base64.encodeToString(file.toByteArray(), Base64.NO_WRAP)
  }

  private suspend fun lines(bitmap: Bitmap): List<Map<String, Any>> {
    val (width, height) = bitmap.width.toDouble() to bitmap.height.toDouble()
    val found = recognise(bitmap).textBlocks.flatMap { it.lines }.mapNotNull { line ->
      // Clockwise, from where the text begins
      line.cornerPoints?.let { (topLeft, topRight, _, bottomLeft) ->
        mapOf(
          "text" to line.text,
          "place" to listOf(
            topLeft.x / width, topLeft.y / height,
            (topRight.x - topLeft.x) / width, (topRight.y - topLeft.y) / height,
            (bottomLeft.x - topLeft.x) / width, (bottomLeft.y - topLeft.y) / height
          )
        )
      }
    }
    bitmap.recycle()
    return found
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
    val change = Matrix().apply {
      postScale(scale, scale)
      postRotate(turn(photo))
    }
    return Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, change, true)
  }

  /** Decodes no more of the photo than this part, in no more detail than needed */
  private fun draw(photo: Uri, part: Part, longSide: Int, enlarged: Boolean, light: Float = 1f): Bitmap {
    @Suppress("DEPRECATION") // Its replacement needs Android 12
    val decoder = open(photo).use { BitmapRegionDecoder.newInstance(it, false) }
      ?: throw FileNotFoundException("Not a photo: $photo")
    // Where its corners are on the stored photo, which may lie on its side
    val corners = part.corners.clone()
    Matrix().apply {
      setRotate(-turn(photo), 0.5f, 0.5f)
      postScale(decoder.width.toFloat(), decoder.height.toFloat())
    }.mapPoints(corners)
    val (left, top) = corners
    val across = hypot(corners[2] - left, corners[3] - top)
    val down = hypot(corners[4] - left, corners[5] - top)
    var width = longSide / max(1f, part.ratio)
    if (!enlarged) width = min(width, min(across, down / part.ratio))
    val drawn = Bitmap.createBitmap(
      max(1, width.roundToInt()), max(1, (width * part.ratio).roundToInt()), Bitmap.Config.ARGB_8888
    )
    drawn.eraseColor(Color.BLACK)

    val xs = listOf(left, corners[2], corners[4], corners[2] + corners[4] - left)
    val ys = listOf(top, corners[3], corners[5], corners[3] + corners[5] - top)
    val area = Rect(floor(xs.min()).toInt(), floor(ys.min()).toInt(), ceil(xs.max()).toInt(), ceil(ys.max()).toInt())
    if (area.intersect(0, 0, decoder.width, decoder.height)) {
      val reduced = BitmapFactory.Options().apply { inSampleSize = 1 }
      while (min(across / drawn.width, down / drawn.height) >= reduced.inSampleSize * 2) reduced.inSampleSize *= 2
      val piece = decoder.decodeRegion(area, reduced)
      val place = Matrix().apply {
        setPolyToPoly(corners, 0, floatArrayOf(0f, 0f, drawn.width.toFloat(), 0f, 0f, drawn.height.toFloat()), 0, 3)
        preTranslate(area.left.toFloat(), area.top.toFloat())
        preScale(area.width().toFloat() / piece.width, area.height().toFloat() / piece.height)
      }
      val paint = Paint(Paint.FILTER_BITMAP_FLAG)
      if (light != 1f) paint.colorFilter = ColorMatrixColorFilter(ColorMatrix().apply { setScale(light, light, light, 1f) })
      Canvas(drawn).drawBitmap(piece, place, paint)
      piece.recycle()
    }
    decoder.recycle()
    return drawn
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
