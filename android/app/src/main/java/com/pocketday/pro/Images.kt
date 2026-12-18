package com.pocketday.pro

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import com.googlecode.tesseract.android.TessBaseAPI
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt

object Images {
  /** Camera and gallery files live here only while a receipt is being prepared. */
  fun temp(c: Context) = File(c.cacheDir, "work").apply { mkdirs() }

  private fun decode(f: File, maxSide: Int): Bitmap {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }; BitmapFactory.decodeFile(f.path, o)
    if (o.outWidth <= 0 || o.outHeight <= 0) throw IOException("Not an image")
    var s = 1; while (max(o.outWidth, o.outHeight) / (s * 2) >= maxSide) s *= 2
    val b = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = s }) ?: throw IOException("Not an image")
    val deg = when (ExifInterface(f).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f }
    return if (deg == 0f) b else Bitmap.createBitmap(b, 0, 0, b.width, b.height, Matrix().apply { postRotate(deg) }, true)
  }

  fun process(c: Context, path: String, o: JSONObject): String {
    val src = File(path).canonicalFile; if (!src.path.startsWith(temp(c).canonicalPath)) throw IOException("Unknown image")
    val limit = o.optInt("maxSide", 1600); var b = decode(src, limit)
    o.optJSONArray("crop")?.let { k ->
      val l = (k.getDouble(0) * b.width).roundToInt().coerceIn(0, b.width - 1); val t = (k.getDouble(1) * b.height).roundToInt().coerceIn(0, b.height - 1)
      val w = ((k.getDouble(2) * b.width).roundToInt() - l).coerceIn(1, b.width - l); val h = ((k.getDouble(3) * b.height).roundToInt() - t).coerceIn(1, b.height - t)
      b = Bitmap.createBitmap(b, l, t, w, h)
    }
    val m = Matrix(); val scale = limit.toFloat() / max(b.width, b.height); if (scale < 1f) m.postScale(scale, scale); m.postRotate(o.optInt("rotate", 0).toFloat())
    if (!m.isIdentity) b = Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
    if (o.optBoolean("contrast")) b = boost(b)
    val out = ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, o.optInt("quality", 85), out); val bytes = out.toByteArray()
    val r = JSONObject().put("width", b.width).put("height", b.height)
    if (o.optBoolean("dataUri")) return r.put("path", "").put("data", uri(bytes)).toString()
    val f = File(temp(c), UUID.randomUUID().toString() + ".jpg"); f.writeBytes(bytes); r.put("path", f.path)
    if (o.optBoolean("preview")) r.put("data", uri(bytes))
    return r.toString()
  }

  fun uri(b: ByteArray) = "data:image/jpeg;base64," + Base64.encodeToString(b, Base64.NO_WRAP)

  /** Greyscale, then stretches the darkest and lightest parts apart so faded thermal print reads better. */
  private fun boost(b: Bitmap): Bitmap {
    val small = Bitmap.createScaledBitmap(b, 128, 128, true); val px = IntArray(128 * 128); small.getPixels(px, 0, 128, 0, 0, 128, 128)
    val g = px.map { ((it shr 16 and 255) * 299 + (it shr 8 and 255) * 587 + (it and 255) * 114) / 1000 }.sorted(); val lo = g[g.size * 2 / 100]; val hi = g[g.size * 90 / 100]
    val k = if (hi - lo < 20) 1f else (255f / (hi - lo)).coerceAtMost(4f); val off = if (k == 1f) 0f else -lo * k
    val out = Bitmap.createBitmap(b.width, b.height, Bitmap.Config.ARGB_8888); val r = .299f * k; val gr = .587f * k; val bl = .114f * k
    Canvas(out).drawBitmap(b, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(ColorMatrix(floatArrayOf(r, gr, bl, 0f, off, r, gr, bl, 0f, off, r, gr, bl, 0f, off, 0f, 0f, 0f, 1f, 0f))) })
    return out
  }

  /** Reads text with the Tesseract models packed in the app. Works with no network and no Google services. */
  @Synchronized fun recognize(c: Context, path: String, langs: String): String {
    val root = File(c.noBackupFilesDir, "ocr"); val dir = File(root, "tessdata").apply { mkdirs() }
    val wanted = langs.split("+").filter { it == "eng" || it == "ben" }.ifEmpty { listOf("eng") }
    for (l in wanted) {
      val f = File(dir, "$l.traineddata"); val size = c.assets.open("tessdata/$l.traineddata").use { it.available().toLong() }
      if (f.length() != size) { val t = File(dir, "$l.part"); c.assets.open("tessdata/$l.traineddata").use { i -> t.outputStream().use { i.copyTo(it) } }; if (!t.renameTo(f)) throw IOException("Could not prepare text reading") }
    }
    val api = TessBaseAPI()
    try {
      if (!api.init(root.path, wanted.joinToString("+"))) throw IOException("Text reading could not start")
      api.pageSegMode = TessBaseAPI.PageSegMode.PSM_SINGLE_COLUMN
      api.setImage(decode(File(path), 2600))
      return api.utF8Text ?: ""
    } finally { api.recycle() }
  }
}
