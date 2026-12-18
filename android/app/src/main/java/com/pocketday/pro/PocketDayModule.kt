package com.pocketday.pro

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import com.pocketday.pro.spec.NativePocketDaySpec
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.Executors

class PocketDayModule(private val rc: ReactApplicationContext) : NativePocketDaySpec(rc) {
  companion object { const val NAME = "PocketDay"; private const val BASE = 4100; const val PIN_ITERATIONS = 210_000 }

  private val io = Executors.newSingleThreadExecutor()
  private val c: Context get() = rc.applicationContext
  private var waiting: Pair<Int, (Int, Intent?) -> Unit>? = null; private var code = BASE
  private val results: ActivityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) { val w = waiting; if (w != null && w.first == requestCode) { waiting = null; w.second(resultCode, data) } }
  }

  init { rc.addActivityEventListener(results) }

  override fun getName() = NAME
  override fun invalidate() { rc.removeActivityEventListener(results); io.shutdown(); super.invalidate() }

  /** Error text never contains paths, names or amounts. */
  private fun job(p: Promise, f: () -> Any?) = io.execute { try { p.resolve(f()) } catch (e: BackupCodec.BadPassword) { p.reject("password", "Wrong password or damaged file") } catch (e: OutOfMemoryError) { p.reject("memory", "Not enough memory") } catch (e: Throwable) { p.reject("failed", "The operation failed: " + e.javaClass.simpleName) } }
  private fun ui(f: (FragmentActivity) -> Unit) { val a = rc.currentActivity as? FragmentActivity ?: return; a.runOnUiThread { f(a) } }
  private fun launch(i: Intent, p: Promise, f: (Int, Intent?) -> Unit) { val a = rc.currentActivity; if (a == null) { p.reject("failed", "No screen"); return }; waiting?.second?.invoke(Activity.RESULT_CANCELED, null); val k = code++; waiting = k to f; try { a.startActivityForResult(i, k) } catch (e: Exception) { waiting = null; p.reject("unavailable", "No app can do this") } }

  // ----- keys and identity -----
  override fun secret(name: String): String = Vault.key(c, name)
  override fun readSecret(name: String): String = try { Vault.get(c, "value.$name") ?: "" } catch (e: Exception) { "" }
  override fun writeSecret(name: String, value: String) = Vault.put(c, "value.$name", value)
  override fun randomHex(bytes: Double): String = BackupCodec.hex(ByteArray(bytes.toInt().coerceIn(1, 64)).also { SecureRandom().nextBytes(it) })
  override fun derive(password: String, saltHex: String, promise: Promise) = job(promise) { BackupCodec.hex(BackupCodec.derive(password.toCharArray(), BackupCodec.unhex(saltHex), PIN_ITERATIONS)) }
  override fun biometricStatus(): String = when (BiometricManager.from(c).canAuthenticate(BIOMETRIC_STRONG)) { BiometricManager.BIOMETRIC_SUCCESS -> "ok"; BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none_enrolled"; else -> "none" }

  override fun authenticate(title: String, subtitle: String, cancel: String, promise: Promise) {
    val a = rc.currentActivity as? FragmentActivity; if (a == null) { promise.resolve(false); return }
    a.runOnUiThread {
      var done = false; fun end(ok: Boolean) { if (!done) { done = true; promise.resolve(ok) } }
      val cb = object : BiometricPrompt.AuthenticationCallback() { override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = end(true); override fun onAuthenticationError(errorCode: Int, errString: CharSequence) = end(false) }
      try { BiometricPrompt(a, ContextCompat.getMainExecutor(a), cb).authenticate(BiometricPrompt.PromptInfo.Builder().setTitle(title).setSubtitle(subtitle).setNegativeButtonText(cancel).setAllowedAuthenticators(BIOMETRIC_STRONG).build()) } catch (e: Exception) { end(false) }
    }
  }

  // ----- window -----
  override fun setSecure(on: Boolean) { c.getSharedPreferences("ui", Context.MODE_PRIVATE).edit().putBoolean("secure", on).apply(); ui { if (on) it.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else it.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) } }
  override fun setLightBars(light: Boolean) = ui { WindowCompat.getInsetsController(it.window, it.window.decorView).apply { isAppearanceLightStatusBars = light; isAppearanceLightNavigationBars = light } }
  override fun haptic(kind: String) = ui { it.window.decorView.performHapticFeedback(if (Build.VERSION.SDK_INT >= 30 && kind == "warn") HapticFeedbackConstants.REJECT else if (Build.VERSION.SDK_INT >= 30 && kind == "ok") HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY) }
  override fun takeRoute(): String = MainActivity.route.also { MainActivity.route = "" }

  // ----- system file picker -----
  private fun picked(p: Promise): (Int, Intent?) -> Unit = { r, d -> p.resolve(if (r == Activity.RESULT_OK) d?.data?.toString() ?: "" else "") }
  override fun createDocument(name: String, mime: String, promise: Promise) = launch(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), promise, picked(promise))
  override fun openDocument(mime: String, promise: Promise) = launch(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime), promise, picked(promise))
  override fun openFolder(promise: Promise) = launch(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), promise) { r, d -> val u = if (r == Activity.RESULT_OK) d?.data else null; try { if (u != null) c.contentResolver.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION); promise.resolve(u?.toString() ?: "") } catch (e: SecurityException) { promise.resolve("") } }
  override fun createInFolder(tree: String, name: String, mime: String, promise: Promise) = job(promise) { val t = Uri.parse(tree); DocumentsContract.createDocument(c.contentResolver, DocumentsContract.buildDocumentUriUsingTree(t, DocumentsContract.getTreeDocumentId(t)), mime, name)?.toString() ?: throw IOException("No file") }
  private fun <T> output(uri: String, f: (java.io.OutputStream) -> T): T = try { (c.contentResolver.openOutputStream(Uri.parse(uri), "wt") ?: throw IOException("No file")).use(f) } catch (e: Throwable) { try { DocumentsContract.deleteDocument(c.contentResolver, Uri.parse(uri)) } catch (x: Exception) { /* an unfinished file may remain */ }; throw e }
  private fun put(uri: String, b: ByteArray): Double { output(uri) { it.write(b) }; return b.size.toDouble() }
  override fun writeText(uri: String, text: String, promise: Promise) = job(promise) { put(uri, text.toByteArray()) }
  override fun writeBase64(uri: String, data: String, promise: Promise) = job(promise) { put(uri, Base64.decode(data, Base64.DEFAULT)) }
  override fun writePdf(uri: String, reportJson: String, promise: Promise) = job(promise) { output(uri) { PdfWriter(c, JSONObject(reportJson)).write(it) }; 1.0 }

  // ----- images -----
  override fun captureImage(promise: Promise) {
    val f = File(Images.temp(c), UUID.randomUUID().toString() + ".jpg"); val u = FileProvider.getUriForFile(c, c.packageName + ".files", f)
    val i = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION); i.clipData = ClipData.newRawUri("", u)
    launch(i, promise) { r, _ -> promise.resolve(if (r == Activity.RESULT_OK && f.length() > 0) f.path else "") }
  }
  override fun pickImages(multiple: Boolean, promise: Promise) = launch(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple), promise) { r, d ->
    val l = ArrayList<Uri>(); if (r == Activity.RESULT_OK && d != null) { val k = d.clipData; if (k != null) for (i in 0 until k.itemCount) l.add(k.getItemAt(i).uri) else d.data?.let { l.add(it) } }
    job(promise) { val o = Arguments.createArray(); for (u in l.take(12)) { val f = File(Images.temp(c), UUID.randomUUID().toString() + ".img"); (c.contentResolver.openInputStream(u) ?: throw IOException("No file")).use { i -> f.outputStream().use { i.copyTo(it) } }; o.pushString(f.path) }; o }
  }
  override fun processImage(path: String, optionsJson: String, promise: Promise) = job(promise) { Images.process(c, path, JSONObject(optionsJson)) }
  override fun recognize(path: String, languages: String, promise: Promise) = job(promise) { Images.recognize(c, path, languages) }
  override fun storeReceipt(path: String, promise: Promise) = job(promise) { val b = File(path).readBytes(); val n = UUID.randomUUID().toString() + ".jpg"; Receipts.save(c, n, b); JSONObject().put("file", n).put("sha256", BackupCodec.sha256(ByteArrayInputStream(b))).put("bytes", b.size).toString() }
  override fun loadReceipt(file: String, promise: Promise) = job(promise) { Images.uri(Receipts.read(c, file)) }
  override fun deleteReceipt(file: String, promise: Promise) = job(promise) { Receipts.file(c, file).delete() }
  override fun clearTemp() { io.execute { Images.temp(c).deleteRecursively(); staging().deleteRecursively() } }

  // ----- backup -----
  private fun staging() = File(c.noBackupFilesDir, "restore")
  override fun writeBackup(uri: String, json: String, filesJson: String, password: String, promise: Promise) = job(promise) {
    val a = JSONArray(filesJson); val names = Array(a.length()) { a.getString(it) }.filter { Receipts.file(c, it).exists() }.toTypedArray(); val tmp = File(c.noBackupFilesDir, "backup.tmp")
    try { tmp.outputStream().use { o -> BackupCodec.write(o, json, names, { ByteArrayInputStream(Receipts.read(c, it)) }, password.toCharArray(), BackupCodec.ITERATIONS) }; output(uri) { o -> tmp.inputStream().use { it.copyTo(o) } }; tmp.length().toDouble() } finally { tmp.delete() }
  }
  override fun readBackup(uri: String, password: String, promise: Promise) = job(promise) { val d = staging(); d.deleteRecursively(); d.mkdirs(); try { (c.contentResolver.openInputStream(Uri.parse(uri)) ?: throw IOException("No file")).use { BackupCodec.read(it, d, password.toCharArray()) } } catch (e: Throwable) { d.deleteRecursively(); throw e } }
  override fun commitRestoredFiles(promise: Promise) = job(promise) { var n = 0; staging().listFiles()?.forEach { if (!Receipts.file(c, it.name).exists()) { Receipts.save(c, it.name, it.readBytes()); n++ } }; staging().deleteRecursively(); n.toDouble() }
  override fun discardRestoredFiles() { io.execute { staging().deleteRecursively() } }
  override fun saveLocalSnapshot(json: String, filesJson: String, promise: Promise) = job(promise) { val f = File(c.noBackupFilesDir, "before-upgrade.bin"); f.writeBytes(Vault.seal(c, "snapshot", json.toByteArray())); f.length().toDouble() }
  override fun wipeFiles(promise: Promise) = job(promise) { Receipts.dir(c).deleteRecursively(); Images.temp(c).deleteRecursively(); c.noBackupFilesDir.listFiles()?.filter { it.name != "ocr" && !it.name.contains("work") }?.forEach { it.deleteRecursively() }; c.contentResolver.persistedUriPermissions.forEach { try { c.contentResolver.releasePersistableUriPermission(it.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (e: SecurityException) { /* already gone */ } }; Vault.wipe(c); true }

  // ----- reminders and widgets -----
  override fun notificationStatus(): String = if (Reminders.allowed(c)) "granted" else "denied"
  override fun requestNotifications(promise: Promise) {
    if (Reminders.allowed(c)) { promise.resolve(true); return }; val a = rc.currentActivity
    if (Build.VERSION.SDK_INT < 33 || a !is PermissionAwareActivity) { promise.resolve(false); return }
    a.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 4099, PermissionListener { k, _, _ -> if (k == 4099) { promise.resolve(Reminders.allowed(c)); true } else false })
  }
  override fun notifyNow(id: String, title: String, body: String, route: String, isPrivate: Boolean) { io.execute { Reminders.show(c, id, title, body, route, isPrivate) } }
  override fun scheduleReminders(json: String, isPrivate: Boolean) { io.execute { try { Reminders.save(c, json, isPrivate) } catch (e: Exception) { /* the in-app list still shows everything */ } } }
  override fun updateWidgets(json: String) { io.execute { try { Widgets.save(c, json) } catch (e: Exception) { /* widgets keep their last values */ } } }
}
