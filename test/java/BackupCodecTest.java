package com.pocketday.pro;
import java.io.*; import java.nio.file.*; import java.util.*;
public class BackupCodecTest {
  static int n; static void ok(String s, boolean b) { System.out.println((b ? "PASS " : "FAIL ") + s); if (!b) n++; }
  static boolean fails(byte[] f, String pw) throws Exception { File d = Files.createTempDirectory("r").toFile(); try { BackupCodec.read(new ByteArrayInputStream(f), d, pw.toCharArray()); return false; } catch (IOException e) { return true; } }
  public static void main(String[] a) throws Exception {
    int it = 20000; Random r = new Random(1); StringBuilder sb = new StringBuilder("{\"বাংলা\":\"৳\""); while (sb.length() < 900_000) sb.append(Long.toHexString(r.nextLong())); sb.append("}"); String json = sb.toString(); byte[] img = new byte[700_000]; r.nextBytes(img);
    ByteArrayOutputStream o = new ByteArrayOutputStream(); BackupCodec.write(o, json, new String[] {"abc-1.jpg", "b_2.jpg"}, x -> new ByteArrayInputStream(x.startsWith("a") ? img : new byte[0]), "পাসওয়ার্ড 123".toCharArray(), it); byte[] f = o.toByteArray();
    File d = Files.createTempDirectory("r").toFile(); ok("round trip json", BackupCodec.read(new ByteArrayInputStream(f), d, "পাসওয়ার্ড 123".toCharArray()).equals(json)); ok("round trip image", Arrays.equals(Files.readAllBytes(new File(d, "abc-1.jpg").toPath()), img) && new File(d, "b_2.jpg").length() == 0);
    ok("wrong password", fails(f, "wrong")); ok("not a backup", fails("hello world, this is text".getBytes(), "x")); ok("empty file", fails(new byte[0], "x")); ok("cut file", fails(Arrays.copyOf(f, f.length - 1), "পাসওয়ার্ড 123")); int first = 34 + 4 + BackupCodec.CHUNK + 16; ok("cut at chunk boundary", fails(Arrays.copyOf(f, first), "পাসওয়ার্ড 123")); ok("bytes added at end", fails(Arrays.copyOf(f, f.length + 3), "পাসওয়ার্ড 123"));
    boolean all = true; for (int i = 0; i < 60; i++) { byte[] g = f.clone(); g[r.nextInt(g.length)] ^= 1 << r.nextInt(8); all &= fails(g, "পাসওয়ার্ড 123"); } ok("60 random single-bit changes all detected", all);
    byte[] sw = f.clone(); int c = BackupCodec.CHUNK + 20; System.arraycopy(f, 34, sw, 34 + c, c); System.arraycopy(f, 34 + c, sw, 34, c); ok("swapped chunks", fails(sw, "পাসওয়ার্ড 123"));
    boolean t = false; try { BackupCodec.write(new ByteArrayOutputStream(), "{}", new String[] {"../x"}, x -> new ByteArrayInputStream(img), "p".toCharArray(), it); } catch (IOException e) { t = true; } ok("unsafe file names refused", t); ok("plain text is not visible", !new String(f, "UTF-8").contains("data.json"));
    ok("PBKDF2-SHA256 known answer", BackupCodec.hex(BackupCodec.derive("passwd".toCharArray(), "salt".getBytes(), 1)).equals("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc")); System.exit(n == 0 ? 0 : 1);
  }
}
