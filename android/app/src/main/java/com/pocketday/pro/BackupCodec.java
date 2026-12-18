package com.pocketday.pro;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * The .pdbak container. Plain Java with no Android classes, so it is tested on any computer.
 *
 * Layout: "PDBAK1\n", iterations (int), salt (16), nonce prefix (7), then chunks. Each chunk is length (int) + AES-256-GCM
 * ciphertext. The nonce is prefix + counter (4) + last-chunk flag (1) and the header is authenticated with every chunk, so
 * reordering, cutting, or editing the file is detected. The key comes only from the password, so any phone can restore it.
 */
public final class BackupCodec {
  static final byte[] MAGIC = "PDBAK1\n".getBytes(StandardCharsets.US_ASCII);
  static final int ITERATIONS = 310_000;
  static final int CHUNK = 256 * 1024;
  static final long MAX_ENTRY = 512L * 1024 * 1024;

  private BackupCodec() {}

  public static class BadPassword extends IOException {
    public BadPassword() { super("Wrong password or damaged file"); }
  }

  public interface Source { InputStream open(String name) throws Exception; }

  static byte[] derive(char[] password, byte[] salt, int iterations) throws Exception {
    PBEKeySpec spec = new PBEKeySpec(password, salt, iterations, 256);
    try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
    finally { spec.clearPassword(); }
  }

  private static byte[] header(int iterations, byte[] salt, byte[] prefix) {
    return ByteBuffer.allocate(MAGIC.length + 4 + 16 + 7).put(MAGIC).putInt(iterations).put(salt).put(prefix).array();
  }

  private static byte[] nonce(byte[] prefix, int n, boolean last) {
    return ByteBuffer.allocate(12).put(prefix).putInt(n).put((byte) (last ? 1 : 0)).array();
  }

  static final class Encrypt extends OutputStream {
    private final DataOutputStream out; private final SecretKeySpec key; private final byte[] head, prefix; private final byte[] buf = new byte[CHUNK]; private int len, n; private boolean closed;

    Encrypt(OutputStream o, char[] password, int iterations) throws Exception {
      SecureRandom r = new SecureRandom(); byte[] salt = new byte[16]; prefix = new byte[7]; r.nextBytes(salt); r.nextBytes(prefix);
      head = header(iterations, salt, prefix); key = new SecretKeySpec(derive(password, salt, iterations), "AES"); out = new DataOutputStream(new BufferedOutputStream(o)); out.write(head);
    }

    private void flushChunk(boolean last) throws IOException {
      try {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, nonce(prefix, n++, last))); c.updateAAD(head);
        byte[] x = c.doFinal(buf, 0, len); out.writeInt(x.length); out.write(x); len = 0;
      } catch (java.security.GeneralSecurityException e) { throw new IOException(e); }
    }

    @Override public void write(int b) throws IOException { if (len == CHUNK) flushChunk(false); buf[len++] = (byte) b; }

    @Override public void write(byte[] b, int off, int count) throws IOException {
      while (count > 0) { if (len == CHUNK) flushChunk(false); int k = Math.min(count, CHUNK - len); System.arraycopy(b, off, buf, len, k); len += k; off += k; count -= k; }
    }

    @Override public void close() throws IOException { if (closed) return; closed = true; flushChunk(true); out.close(); }
  }

  static final class Decrypt extends InputStream {
    private final DataInputStream in; private final SecretKeySpec key; private final byte[] head, prefix; private byte[] cur = new byte[0]; private int pos, n; private boolean last;

    Decrypt(InputStream i, char[] password) throws Exception {
      in = new DataInputStream(new BufferedInputStream(i)); byte[] m = new byte[MAGIC.length];
      try { in.readFully(m); } catch (EOFException e) { throw new IOException("Not a PocketDay Pro backup"); }
      if (!Arrays.equals(m, MAGIC)) throw new IOException("Not a PocketDay Pro backup");
      int it = in.readInt(); if (it < 10_000 || it > 5_000_000) throw new BadPassword(); byte[] salt = new byte[16]; prefix = new byte[7]; in.readFully(salt); in.readFully(prefix);
      head = header(it, salt, prefix); key = new SecretKeySpec(derive(password, salt, it), "AES");
    }

    private boolean next() throws IOException {
      if (last) { if (in.read() != -1) throw new BadPassword(); return false; }
      byte[] x;
      try { int size = in.readInt(); if (size < 16 || size > CHUNK + 16) throw new BadPassword(); x = new byte[size]; in.readFully(x); } catch (EOFException e) { throw new BadPassword(); }
      byte[] r = open(x, false); if (r == null) { r = open(x, true); last = true; } if (r == null) throw new BadPassword(); n++; cur = r; pos = 0; return true;
    }

    private byte[] open(byte[] x, boolean end) throws IOException {
      try { Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, nonce(prefix, n, end))); c.updateAAD(head); return c.doFinal(x); }
      catch (AEADBadTagException e) { return null; } catch (java.security.GeneralSecurityException e) { throw new IOException(e); }
    }

    @Override public int read() throws IOException { byte[] b = new byte[1]; int k = read(b, 0, 1); return k < 0 ? -1 : b[0] & 255; }

    @Override public int read(byte[] b, int off, int count) throws IOException {
      if (count == 0) return 0; while (pos == cur.length) if (!next()) return -1;
      int k = Math.min(count, cur.length - pos); System.arraycopy(cur, pos, b, off, k); pos += k; return k;
    }

    @Override public void close() throws IOException { in.close(); }
  }

  static void copy(InputStream i, OutputStream o) throws IOException { byte[] b = new byte[32768]; int k; while ((k = i.read(b)) > 0) o.write(b, 0, k); }

  static String hex(byte[] b) { StringBuilder s = new StringBuilder(b.length * 2); for (byte x : b) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16)); return s.toString(); }

  static byte[] unhex(String s) { byte[] b = new byte[s.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16); return b; }

  /** Writes data.json and every receipt image, already decrypted by `files`, into one encrypted archive. */
  public static void write(OutputStream out, String json, String[] names, Source files, char[] password, int iterations) throws Exception {
    try (ZipOutputStream z = new ZipOutputStream(new Encrypt(out, password, iterations))) {
      z.putNextEntry(new ZipEntry("data.json")); byte[] j = json.getBytes(StandardCharsets.UTF_8); z.write(j); z.closeEntry(); z.setLevel(1);
      for (String n : names) { if (!safe(n)) throw new IOException("Unsafe file name"); try (InputStream i = files.open(n)) { z.putNextEntry(new ZipEntry("receipts/" + n)); copy(i, z); z.closeEntry(); } }
    }
  }

  static boolean safe(String n) { return n.matches("[A-Za-z0-9_-]{1,80}(\\.[a-z0-9]{1,5})?"); }

  /** Decrypts into memory (data.json) and `dir` (images). Reads to the end, so a damaged archive fails before anything is used. */
  public static String read(InputStream in, File dir, char[] password) throws Exception {
    String json = null; Decrypt d = new Decrypt(in, password);
    ZipInputStream z = new ZipInputStream(d); ZipEntry e;
    while ((e = z.getNextEntry()) != null) {
      String n = e.getName();
      if (n.equals("data.json")) { ByteArrayOutputStream o = new ByteArrayOutputStream(); limited(z, o); json = new String(o.toByteArray(), StandardCharsets.UTF_8); }
      else if (n.startsWith("receipts/") && safe(n.substring(9))) { try (OutputStream o = new FileOutputStream(new File(dir, n.substring(9)))) { limited(z, o); } }
      else throw new IOException("Unexpected entry in backup");
    }
    byte[] rest = new byte[8192]; while (d.read(rest) >= 0) { /* authenticate the tail */ } d.close();
    if (json == null) throw new IOException("Not a PocketDay Pro backup"); return json;
  }

  private static void limited(InputStream i, OutputStream o) throws IOException { byte[] b = new byte[32768]; long t = 0; int k; while ((k = i.read(b)) > 0) { t += k; if (t > MAX_ENTRY) throw new IOException("Backup entry is too large"); o.write(b, 0, k); } }

  static String sha256(InputStream i) throws Exception { MessageDigest m = MessageDigest.getInstance("SHA-256"); byte[] b = new byte[32768]; int k; while ((k = i.read(b)) > 0) m.update(b, 0, k); return hex(m.digest()); }
}
