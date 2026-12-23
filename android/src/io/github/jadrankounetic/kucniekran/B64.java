package io.github.jadrankounetic.kucniekran;

import java.io.ByteArrayOutputStream;

/** Base64 without Android classes, so that the camera code can also be tested on a computer. */
final class B64 {
  private static final String A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  static String enc(byte[] b) {
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < b.length; i += 3) {
      int v = (b[i] & 255) << 16 | (i + 1 < b.length ? (b[i + 1] & 255) << 8 : 0) | (i + 2 < b.length ? b[i + 2] & 255 : 0);
      s.append(A.charAt(v >> 18)).append(A.charAt(v >> 12 & 63)).append(i + 1 < b.length ? A.charAt(v >> 6 & 63) : '=').append(i + 2 < b.length ? A.charAt(v & 63) : '=');
    }
    return s.toString();
  }
  static byte[] dec(String s) {
    ByteArrayOutputStream o = new ByteArrayOutputStream(); int v = 0, n = 0;
    for (int i = 0; i < s.length(); i++) {
      int c = A.indexOf(s.charAt(i)); if (c < 0) continue;
      v = v << 6 | c; n += 6; if (n >= 8) { n -= 8; o.write(v >> n & 255); }
    }
    return o.toByteArray();
  }
}
