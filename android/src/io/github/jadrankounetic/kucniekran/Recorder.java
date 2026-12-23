package io.github.jadrankounetic.kucniekran;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Records the camera: all the time in a circle (the oldest goes first) and on request (stays until it is deleted).
 *  Own thread, so that a slow memory never stops the live picture. No Android classes. */
class Recorder extends Thread {
  static final long GB = 1L << 30, RESERVE = GB * 3 / 2, LONGEST = 60 * 60000L; static final int STEP = 5 * 60000;
  static final class Clip { File file; long start; int secs; long size; }
  private static final class Pic { byte[] d; long us, at; boolean key; }
  private static final class Format { boolean h265; int w, h; }
  private static final Object GAP = new Object(), POKE = new Object(), END = new Object();
  private static final Pattern NAME = Pattern.compile("(\\d+)_(\\d+)\\.mp4");

  final File ring, kept; // two folders
  private final ArrayBlockingQueue<Object> q = new ArrayBlockingQueue<Object>(500); private boolean skip = false;
  private volatile boolean loop = false, want = false, cut = false; private volatile long limit = 10 * GB, since = 0; private volatile String problem = "";
  private Format format; private byte[][] sets; private final List<Pic> gop = new ArrayList<Pic>(); private long gopSize = 0, lastSize = 0; private volatile long retry = 0;
  private Out circle, own;

  Recorder(File dir) { super("snimanje"); ring = new File(dir, "krug"); kept = new File(dir, "sacuvano"); ring.mkdirs(); kept.mkdirs(); }
  long now() { return System.currentTimeMillis(); }
  long free() { return ring.getUsableSpace(); }

  // ---- from the screen ----
  void set(boolean loop, long limit) { this.loop = loop; this.limit = limit; problem = ""; retry = 0; q.offer(POKE); }
  void own(boolean on) { if (on) { problem = ""; retry = 0; } want = on; q.offer(POKE); }
  boolean wanted() { return want; }
  /** When the recording on request began; 0: it does not run. */
  long since() { return since; }
  String problem() { return problem; }
  /** Finishes the piece that is being written, so that it can be watched. */
  void cut() { cut = true; q.offer(POKE); }
  static List<Clip> list(File dir) { // the oldest first
    List<Clip> o = new ArrayList<Clip>(); File[] all = dir.listFiles();
    if (all != null) for (File f : all) { Matcher m = NAME.matcher(f.getName()); if (m.matches()) { Clip c = new Clip(); c.file = f; c.start = Long.parseLong(m.group(1)); c.secs = Integer.parseInt(m.group(2)); c.size = f.length(); o.add(c); } }
    Collections.sort(o, new Comparator<Clip>() { @Override public int compare(Clip a, Clip b) { return Long.compare(a.start, b.start); } });
    return o;
  }
  boolean keep(Clip c) { return c.file.renameTo(new File(kept, c.file.getName())); }
  void end() { want = false; loop = false; while (isAlive() && !q.offer(END)) Thread.yield(); try { join(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }

  // ---- from the camera ----
  void start(String mime, int w, int h) { Format f = new Format(); f.h265 = mime.endsWith("hevc"); f.w = w; f.h = h; gap(); skip = !q.offer(f); lost = skip ? f : null; }
  private Format lost;
  void gap() { q.offer(GAP); }
  void picture(byte[] d, long us, boolean key) {
    if (skip) { if (!key || q.remainingCapacity() < 50) return; q.offer(GAP); if (lost != null) { q.offer(lost); lost = null; } skip = false; } // it was too slow: again from a key picture
    Pic p = new Pic(); p.d = d; p.us = us; p.key = key; p.at = now(); if (!q.offer(p)) skip = true;
  }

  // ---- its own thread ----
  @Override public void run() {
    for (File d : new File[] { ring, kept }) { File[] all = d.listFiles(); if (all != null) for (File f : all) if (f.getName().endsWith(".tmp")) f.delete(); } // left when the power went out
    try {
      while (true) {
        Object o = q.take();
        if (o == END) break;
        if (o instanceof Format) { stopAll(); format = (Format) o; }
        else if (o == GAP) stopAll();
        else if (o == POKE) { trim(); step(null); }
        else picture((Pic) o);
      }
    } catch (InterruptedException e) { /* the end */ }
    stopAll();
  }
  private void stopAll() { circle = close(circle); own = close(own); since = 0; gop.clear(); gopSize = 0; sets = null; }
  private void picture(Pic p) {
    if (format == null) return;
    if (p.key) {
      byte[][] s = Mp4.sets(p.d, format.h265); if (s == null) return;
      if (sets != null && !Arrays.deepEquals(s, sets)) stopAll();
      sets = s; gop.clear(); gopSize = 0;
      if (circle != null && p.at / STEP != circle.start / STEP) circle = close(circle);
    } else if (gop.isEmpty()) return;
    gop.add(p); gopSize += p.d.length; if (gopSize > 32 << 20) { stopAll(); return; } // no key picture for very long
    step(p);
  }
  /** The state that is wanted; a new file begins with the pictures from the last key picture on. */
  private void step(Pic p) {
    if (cut) { cut = false; if (circle != null && now() - circle.start > 5000) circle = close(circle); }
    if (!loop) circle = close(circle);
    if (own != null && (!want || now() - own.start > LONGEST)) { want = false; own = close(own); since = 0; }
    boolean hadC = circle != null, hadO = own != null;
    if (gop.isEmpty() || now() < retry) return;
    try {
      if (p != null && p.key && (hadC || hadO) && free() < RESERVE / 3) { circle = close(circle); own = close(own); since = 0; want = false; full(); return; }
      if (hadC && p != null) circle.mp4.add(p.d, p.us, p.key);
      if (hadO && p != null) own.mp4.add(p.d, p.us, p.key);
      if (loop && !hadC) { trim(); if (free() < RESERVE) full(); else circle = open(ring); }
      if (want && !hadO) { if (free() < RESERVE / 2) { full(); want = false; } else { own = open(kept); since = own.start; } }
    } catch (IOException e) { problem = "Snimanje nije uspjelo: " + e.getMessage(); retry = now() + 30000; circle = close(circle); own = close(own); since = 0; }
  }
  private void full() { problem = "Na tabletu nema dovoljno mjesta za snimanje."; retry = now() + 30000; }
  private static final class Out { Mp4 mp4; File tmp, dir; long start; }
  private Out open(File dir) throws IOException {
    Out o = new Out(); o.dir = dir; o.start = gop.get(0).at; o.tmp = new File(dir, o.start + ".tmp");
    if (dir == ring && !gop.isEmpty() && o.start / STEP != now() / STEP) o.start = now() / STEP * STEP; // began just before the full five minutes
    o.mp4 = new Mp4(o.tmp, format.h265, format.w, format.h, sets, gop.get(0).at);
    for (Pic p : gop) o.mp4.add(p.d, p.us, p.key);
    problem = ""; return o;
  }
  private Out close(Out o) {
    if (o == null) return null;
    boolean ok = true; try { o.mp4.close(); } catch (IOException e) { ok = false; problem = "Snimanje nije uspjelo: " + e.getMessage(); }
    long ms = o.mp4.ms(); if (o.dir == ring) lastSize = o.mp4.size();
    if (!ok || ms < 500 || !o.tmp.renameTo(new File(o.dir, o.start + "_" + Math.max(1, Math.round(ms / 1000f)) + ".mp4"))) o.tmp.delete();
    return null;
  }
  /** Deletes the oldest pieces of the circle until it fits, together with the next piece. */
  private void trim() {
    List<Clip> all = list(ring); long sum = circle != null ? circle.mp4.size() : lastSize; for (Clip c : all) sum += c.size;
    for (Clip c : all) { if (sum <= limit && (!loop || free() >= RESERVE)) break; if (c.file.delete()) sum -= c.size; }
  }
}
