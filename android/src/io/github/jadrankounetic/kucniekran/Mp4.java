package io.github.jadrankounetic.kucniekran;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Writes the camera's own H.264/H.265 pictures into an MP4 file, without encoding them again. No Android classes. */
final class Mp4 {
  private static final int HZ = 90000;
  private final RandomAccessFile f; private final boolean h265; private final int w, h; private final byte[][] sets; private final long born;
  private final byte[] buf = new byte[256 * 1024]; private int fill = 0; private long pos = 0;
  private int n = 0; private int[] sizes = new int[8192], lens = new int[8192]; private long[] at = new long[8192]; private final List<Integer> keys = new ArrayList<Integer>();
  private long lastUs = 0, total = 0;

  /** sets: { VPS or null, SPS, PPS }; born: when the first picture was taken (ms). */
  Mp4(File file, boolean h265, int w, int h, byte[][] sets, long born) throws IOException {
    this.h265 = h265; this.w = w; this.h = h; this.sets = sets; this.born = born;
    f = new RandomAccessFile(file, "rw"); f.setLength(0);
    put(box("ftyp", "isom".getBytes("US-ASCII"), i32(512), ("isomiso2" + (h265 ? "hvc1" : "avc1") + "mp41").getBytes("US-ASCII")));
    put(cat(i32(1), "mdat".getBytes("US-ASCII"), i64(0))); // the length is written at the end
  }
  long size() { return pos; }
  long ms() { return total * 1000 / HZ; }

  /** One picture with start codes (parameter sets are left out: they are in the header of the file). */
  void add(byte[] d, long us, boolean key) throws IOException {
    if (n == sizes.length) { sizes = Arrays.copyOf(sizes, n * 2); lens = Arrays.copyOf(lens, n * 2); at = Arrays.copyOf(at, n * 2); }
    if (n > 0) { long t = (us - lastUs) * 9 / 100; if (t < 1 || t > 10L * HZ) t = n > 1 ? lens[n - 2] : HZ / 20; lens[n - 1] = (int) t; total += t; } // a jump in the camera's clock
    lastUs = us; long from = pos;
    for (int[] p : nals(d)) if (!isSet(d[p[0]], h265)) { put(i32(p[1])); put(d, p[0], p[1]); }
    at[n] = from; sizes[n] = (int) (pos - from); if (key) keys.add(n + 1); n++;
  }
  void close() throws IOException {
    try {
      if (n == 0) return;
      lens[n - 1] = n > 1 ? lens[n - 2] : HZ / 20; total += lens[n - 1];
      long data = pos; put(moov()); flush();
      f.seek(ftyp() + 8); f.write(i64(data - ftyp()));
    } finally { f.close(); }
  }
  private static int ftyp() { return 8 + 4 + 4 + 16; }

  /** Offset and length of each part between the start codes 0 0 0 1. */
  static List<int[]> nals(byte[] d) {
    List<int[]> o = new ArrayList<int[]>(); int s = -1;
    for (int i = 0; i + 3 < d.length; i++) if (d[i] == 0 && d[i + 1] == 0 && d[i + 2] == 0 && d[i + 3] == 1) { if (s >= 0 && i > s) o.add(new int[] { s, i - s }); s = i + 4; i += 3; }
    if (s >= 0 && s < d.length) o.add(new int[] { s, d.length - s });
    return o;
  }
  static boolean isSet(byte b, boolean h265) { int t = h265 ? b >> 1 & 63 : b & 31; return h265 ? t >= 32 && t <= 34 : t == 7 || t == 8; }
  /** { VPS, SPS, PPS } from a key picture. */
  static byte[][] sets(byte[] d, boolean h265) {
    byte[][] s = new byte[3][];
    for (int[] p : nals(d)) { byte b = d[p[0]]; if (isSet(b, h265)) s[h265 ? (b >> 1 & 63) - 32 : (b & 31) - 6] = Arrays.copyOfRange(d, p[0], p[0] + p[1]); }
    return s[1] == null || s[2] == null || h265 && s[0] == null ? null : s;
  }

  // ---- the header ----
  private byte[] moov() throws IOException {
    int made = (int) (born / 1000 + 2082844800L); int ms = (int) ms(); byte[] unity = cat(i32(0x10000), i32(0), i32(0), i32(0), i32(0x10000), i32(0), i32(0), i32(0), i32(0x40000000));
    ByteArrayOutputStream stts = new ByteArrayOutputStream(); int runs = 0;
    for (int i = 0; i < n; ) { int j = i; while (j < n && lens[j] == lens[i]) j++; stts.write(i32(j - i)); stts.write(i32(lens[i])); runs++; i = j; }
    ByteBuffer stss = ByteBuffer.allocate(8 + 4 * keys.size()); stss.putInt(0).putInt(keys.size()); for (int k : keys) stss.putInt(k);
    ByteBuffer stsz = ByteBuffer.allocate(12 + 4 * n), co = ByteBuffer.allocate(8 + 8 * n); stsz.putInt(0).putInt(0).putInt(n); co.putInt(0).putInt(n);
    for (int i = 0; i < n; i++) { stsz.putInt(sizes[i]); co.putLong(at[i]); }
    byte[] entry = box(h265 ? "hvc1" : "avc1", new byte[6], i16(1), new byte[16], i16(w), i16(h), i32(0x480000), i32(0x480000), i32(0), i16(1), new byte[32], i16(24), i16(0xFFFF), h265 ? hvcC() : avcC());
    byte[] stbl = box("stbl", box("stsd", i32(0), i32(1), entry), box("stts", i32(0), i32(runs), stts.toByteArray()), box("stss", stss.array()),
      box("stsc", i32(0), i32(1), i32(1), i32(1), i32(1)), box("stsz", stsz.array()), box("co64", co.array()));
    byte[] minf = box("minf", box("vmhd", i32(1), new byte[8]), box("dinf", box("dref", i32(0), i32(1), box("url ", i32(1)))), stbl);
    byte[] mdia = box("mdia", box("mdhd", i32(0), i32(made), i32(made), i32(HZ), i32((int) total), i16(0x55C4), i16(0)), box("hdlr", i32(0), i32(0), "vide".getBytes("US-ASCII"), new byte[12], "Kamera\0".getBytes("US-ASCII")), minf);
    byte[] trak = box("trak", box("tkhd", i32(3), i32(made), i32(made), i32(1), i32(0), i32(ms), new byte[8], i32(0), i32(0), unity, i32(w << 16), i32(h << 16)), mdia);
    return box("moov", box("mvhd", i32(0), i32(made), i32(made), i32(1000), i32(ms), i32(0x10000), i16(0x100), new byte[10], unity, new byte[24], i32(2)), trak);
  }
  private byte[] avcC() {
    byte[] s = sets[1], p = sets[2]; int k = s[1] & 255; byte[] high = k == 100 || k == 110 || k == 122 ? new byte[] { (byte) 0xFD, (byte) 0xF8, (byte) 0xF8, 0 } : new byte[0];
    return box("avcC", new byte[] { 1, s[1], s[2], s[3], (byte) 0xFF, (byte) 0xE1 }, i16(s.length), s, new byte[] { 1 }, i16(p.length), p, high);
  }
  private byte[] hvcC() {
    byte[] s = sets[1], r = new byte[13]; int z = 0, o = 0; // the profile is right after the first byte of the SPS
    for (int i = 2; i < s.length && o < 13; i++) { if (z >= 2 && s[i] == 3) { z = 0; continue; } z = s[i] == 0 ? z + 1 : 0; r[o++] = s[i]; }
    int layers = (r[0] >> 1 & 7) + 1, nested = r[0] & 1;
    byte[] all = cat(new byte[] { 1 }, Arrays.copyOfRange(r, 1, 13), new byte[] { (byte) 0xF0, 0, (byte) 0xFC, (byte) 0xFD, (byte) 0xF8, (byte) 0xF8, 0, 0, (byte) (layers << 3 | nested << 2 | 3), 3 });
    for (int i = 0; i < 3; i++) all = cat(all, new byte[] { (byte) (0x80 | 32 + i) }, i16(1), i16(sets[i].length), sets[i]);
    return box("hvcC", all);
  }
  private static byte[] i16(int v) { return new byte[] { (byte) (v >> 8), (byte) v }; }
  private static byte[] i32(int v) { return ByteBuffer.allocate(4).putInt(v).array(); }
  private static byte[] i64(long v) { return ByteBuffer.allocate(8).putLong(v).array(); }
  private static byte[] cat(byte[]... p) { int n = 0; for (byte[] b : p) n += b.length; ByteBuffer o = ByteBuffer.allocate(n); for (byte[] b : p) o.put(b); return o.array(); }
  private static byte[] box(String name, byte[]... p) { byte[] d = cat(p), t = new byte[4]; for (int i = 0; i < 4; i++) t[i] = (byte) name.charAt(i); return cat(i32(d.length + 8), t, d); }
  private void put(byte[] b) throws IOException { put(b, 0, b.length); }
  private void put(byte[] b, int o, int len) throws IOException {
    pos += len;
    while (len > 0) { if (fill == buf.length) flush(); int k = Math.min(len, buf.length - fill); System.arraycopy(b, o, buf, fill, k); fill += k; o += k; len -= k; }
  }
  private void flush() throws IOException { f.write(buf, 0, fill); fill = 0; }
}
