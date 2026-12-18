package com.pocketday.pro

import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayInputStream
import java.io.File
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

@RunWith(AndroidJUnit4::class)
class DeviceTest {
  private val ins = InstrumentationRegistry.getInstrumentation(); private val c: Context = ins.targetContext
  private fun picture(lines: List<String>, bengali: Boolean = false, blur: Boolean = false): String {
    var b = Bitmap.createBitmap(1000, 160 + lines.size * 80, Bitmap.Config.ARGB_8888); val v = Canvas(b); v.drawColor(Color.WHITE)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 46f; color = Color.BLACK; typeface = if (bengali) Typeface.createFromAsset(c.assets, "fonts/NotoSansBengali-Regular.ttf") else Typeface.MONOSPACE }
    lines.forEachIndexed { i, s -> v.drawText(s, 60f, 110f + i * 80, p) }
    if (blur) b = Bitmap.createScaledBitmap(Bitmap.createScaledBitmap(b, 40, 25, true), b.width, b.height, true)
    val f = File(Images.temp(c), "t${System.nanoTime()}.jpg"); f.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 92, it) }; return f.path
  }

  @Test fun keysAreStableAndWrapped() {
    val a = Vault.key(c, "t1"); assertEquals(64, a.length); assertEquals(a, Vault.key(c, "t1")); assertFalse(a == Vault.key(c, "t2"))
    assertFalse(c.getSharedPreferences("vault", 0).all.values.any { it.toString().contains(a) })
  }

  @Test fun receiptsAreEncryptedOnDisk() {
    val d = "JPEGDATA-secret".repeat(500).toByteArray(); Receipts.save(c, "test-1.jpg", d); assertTrue(Receipts.read(c, "test-1.jpg").contentEquals(d)); assertFalse(String(Receipts.file(c, "test-1.jpg").readBytes(), Charsets.ISO_8859_1).contains("secret")); Receipts.file(c, "test-1.jpg").delete()
  }

  @Test fun readsEnglishReceipt() {
    val o = JSONObject(Images.process(c, picture(listOf("SHWAPNO", "Date: 15/12/2026", "Rice 5kg      450.00", "Egg 12        180.00", "Grand Total   630.00")), JSONObject().put("contrast", true)))
    val t = Images.recognize(c, o.getString("path"), "eng"); assertTrue(t, t.uppercase().contains("SHWAPNO") && t.contains("630.00") && t.contains("15/12/2026"))
  }

  @Test fun readsBengaliText() { val t = Images.recognize(c, picture(listOf("মোট টাকা", "ধন্যবাদ"), true), "ben+eng"); assertTrue(t, t.contains("মোট")) }

  @Test fun blurryImageDoesNotCrash() { val t = Images.recognize(c, picture(listOf("Grand Total 630.00"), blur = true), "eng"); assertFalse(t.contains("630.00")) }

  @Test fun pdfRendersBengaliAndManyPages() {
    val rows = JSONArray(); for (i in 1..120) rows.put(JSONArray(listOf("১৫/১২/২০২৬", "খরচ", "মুদি বাজার ক্ষ্ম", "৳১,২৫,৪৫০.০০")))
    val r = JSONObject().put("title", "মাসিক আয়-ব্যয় বিবরণী").put("bengali", true).put("page", "পৃষ্ঠা").put("lines", JSONArray(listOf("নাম: রহিম"))).put("summary", JSONArray(listOf(JSONArray(listOf("মোট আয়", "৳৫০,০০০.০০")), JSONArray(listOf("মোট খরচ", "৳২০,০০০.০০")))))
      .put("charts", JSONArray(listOf(JSONObject().put("title", "খরচ").put("kind", "donut").put("items", JSONArray(listOf(JSONObject().put("label", "খাবার").put("value", 5).put("text", "৳৫").put("color", "#F59E0B"), JSONObject().put("label", "ভাড়া").put("value", 7).put("text", "৳৭")))), JSONObject().put("title", "ধারা").put("kind", "line").put("items", JSONArray(listOf(JSONObject().put("label", "a").put("value", -5).put("text", ""), JSONObject().put("label", "b").put("value", 9).put("text", "")))))))
      .put("tables", JSONArray(listOf(JSONObject().put("title", "লেনদেন").put("head", JSONArray(listOf("তারিখ", "ধরন", "বিভাগ", "পরিমাণ"))).put("right", JSONArray(listOf(false, false, false, true))).put("rows", rows)))).put("notes", JSONArray(listOf("শেষ")))
    val f = File(c.getExternalFilesDir(null), "report.pdf"); f.outputStream().use { PdfWriter(c, r).write(it) }
    PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)).use { p -> assertTrue(p.pageCount >= 3); p.openPage(0).use { g -> val b = Bitmap.createBitmap(1190, 1684, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.WHITE) }; g.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY); File(c.getExternalFilesDir(null), "report.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) } } }
  }

  @Test fun backupWorksWithAndroidCrypto() {
    val f = File(c.cacheDir, "t.pdbak"); f.outputStream().use { BackupCodec.write(it, "{\"a\":\"৳\"}", arrayOf("x.jpg"), { ByteArrayInputStream(ByteArray(300_000) { 7 }) }, "pass word".toCharArray(), 20_000) }
    val d = File(c.cacheDir, "o").apply { mkdirs() }; assertEquals("{\"a\":\"৳\"}", f.inputStream().use { BackupCodec.read(it, d, "pass word".toCharArray()) }); assertEquals(300_000L, File(d, "x.jpg").length())
    var bad = false; try { f.inputStream().use { BackupCodec.read(it, d, "nope".toCharArray()) } } catch (e: BackupCodec.BadPassword) { bad = true }; assertTrue(bad)
  }

  @Test fun reminderShowsOnceEvenIfRunTwice() {
    if (android.os.Build.VERSION.SDK_INT >= 33) ins.uiAutomation.grantRuntimePermission(c.packageName, android.Manifest.permission.POST_NOTIFICATIONS)
    val nm = c.getSystemService(NotificationManager::class.java); nm.cancelAll(); val at = LocalDateTime.now().minusMinutes(1).truncatedTo(ChronoUnit.MINUTES).toString()
    Reminders.save(c, JSONArray(listOf(JSONObject().put("id", "t${System.nanoTime()}").put("at", at).put("title", "Wi-Fi is due today").put("body", "Amount: 1,000").put("route", "Recurring"))).toString(), true)
    Reminders.run(c); Thread.sleep(800); val n = nm.activeNotifications.filter { it.packageName == c.packageName }; assertEquals(1, n.size); assertEquals("PocketDay Pro", n[0].notification.publicVersion.extras.getString("android.title")); nm.cancelAll(); Thread.sleep(400); Reminders.run(c); Thread.sleep(800); assertEquals(0, nm.activeNotifications.size)
    Reminders.save(c, "[]", true)
  }
}
