package com.pocketday.pro

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Random keys and small secrets, each wrapped by an AES key that never leaves Android Keystore. */
object Vault {
  private const val ALIAS = "pocketday.master.v1"
  private fun prefs(c: Context) = c.getSharedPreferences("vault", Context.MODE_PRIVATE)

  @Synchronized private fun master(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    g.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
    return g.generateKey()
  }

  @Synchronized fun put(c: Context, name: String, value: String) {
    if (value.isEmpty()) { prefs(c).edit().remove(name).commit(); return }
    val x = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, master()); updateAAD(name.toByteArray()) }
    val s = Base64.encodeToString(x.iv + x.doFinal(value.toByteArray()), Base64.NO_WRAP)
    check(prefs(c).edit().putString(name, s).commit()) { "Could not store a protected value" }
  }

  @Synchronized fun get(c: Context, name: String): String? {
    val b = Base64.decode(prefs(c).getString(name, null) ?: return null, Base64.NO_WRAP)
    val x = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, master(), GCMParameterSpec(128, b, 0, 12)); updateAAD(name.toByteArray()) }
    return String(x.doFinal(b, 12, b.size - 12))
  }

  /** Returns the 256-bit key with this name as hex, creating it on first use. A key that cannot be unwrapped is never replaced silently. */
  @Synchronized fun key(c: Context, name: String): String =
    get(c, "key.$name") ?: BackupCodec.hex(ByteArray(32).also { SecureRandom().nextBytes(it) }).also { put(c, "key.$name", it) }

  fun seal(c: Context, name: String, data: ByteArray): ByteArray {
    val x = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, SecretKeySpec(BackupCodec.unhex(key(c, name)), "AES")) }
    return x.iv + x.doFinal(data)
  }

  fun open(c: Context, name: String, data: ByteArray): ByteArray {
    val x = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, SecretKeySpec(BackupCodec.unhex(key(c, name)), "AES"), GCMParameterSpec(128, data, 0, 12)) }
    return x.doFinal(data, 12, data.size - 12)
  }

  /** Forgets everything except the preferences key, whose file stays open while the app runs. */
  fun wipe(c: Context) {
    val keep = setOf("key.prefs"); val e = prefs(c).edit()
    prefs(c).all.keys.filter { it !in keep }.forEach { e.remove(it) }
    e.commit()
  }
}

/** Receipt images, encrypted one by one in private storage. */
object Receipts {
  fun dir(c: Context) = File(c.filesDir, "receipts").apply { mkdirs() }
  fun file(c: Context, name: String): File { require(BackupCodec.safe(name)) { "Bad file name" }; return File(dir(c), name) }

  fun save(c: Context, name: String, data: ByteArray) {
    val f = file(c, name); val t = File(f.parentFile, "$name.part")
    t.outputStream().use { it.write(Vault.seal(c, "receipts", data)); it.fd.sync() }
    check(t.renameTo(f)) { "Could not store the image" }
  }

  fun read(c: Context, name: String): ByteArray = Vault.open(c, "receipts", file(c, name).readBytes())
}
