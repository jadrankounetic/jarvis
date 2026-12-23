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

/** Records the camera: all the time in a circle or only while something moves (the oldest goes first), and on request (stays until it is deleted).
 *  Own thread, so that a slow memory never stops the live picture. No Android classes. */
class Recorder extends Thread {
  static final long GB = 1L << 30, RESERVE = GB * 3 / 2, LONGEST = 60 * 60000L, PRE = 10000, HOLD = 20000, PIECE = 10 * 60000L; static final int STEP = 5 * 60000;
  static final int OFF = 0, ALWAYS = 1, MOTION = 2;
  static final class Clip { File file; long start; int secs; long size; }
  private static final class Pic { byte[] d; long us, at; boolean key; }
  private static final class Format { boolean h265; int w, h; }
  private static final Object GAP = new Object(), POKE = new Object(), END = new Object();
  private static final Pattern NAME = Pattern.compile("(\\d+)_(\\d+)\\.mp4");

  final File ring, move, kept; // three folders: all the time, on motion, kept
  private final ArrayBlockingQueue<Object> q = new ArrayBlockingQueue<Object>(500); private boolean skip = false;
  private volatile int mode = OFF; private volatile boolean want = false, cut = false, movingNow = false; private volatile long limit = 10 * GB, since = 0, retry = 0, moveUntil = 0; private volatile String problem = "";
  private Format format; private byte[][] sets; private final List<Pic> past = new ArrayList<Pic>(); private long pastSize = 0, lastSize = 0; private int lastKey = 0; // the pictures of the last 10 seconds, from a key picture on
  private Out circle, own, moving; private boolean movedOn = false;

  Recorder(File dir) { super("snimanje"); ring = new File(dir, "krug"); move = new File(dir, "pokret"); kept = new File(dir, "sacuvano"); ring.mkdirs(); move.mkdirs(); kept.mkdirs(); }
  long now() { return System.currentTimeMillis(); }
  long free() { return ring.getUsableSpace(); }

  // ---- from the screen ----
  void set(int mode, long limit) { this.mode = mode; this.limit = limit; problem = ""; retry = 0; q.offer(POKE); }
  void own(boolean on) { if (on) { problem = ""; retry = 0; } want = on; q.offer(POKE); }
  boolean wanted() { return want; }
  /** When the recording on request began; 0: it does not run. */
  long since() { return since; }
  /** Something moves in front of the camera: record from 10 seconds ago until 20 seconds after the last call. */
  void motion() { moveUntil = now() + HOLD; }
  boolean moving() { return movingNow; }
  String problem() { return problem; }
  /** Finishes the piece that is being written, so that it can be watched. */
  void cut() { cut = true; q.offer(POKE); }
  static List<Clip> list(File... dirs) { // the oldest first
    List<Clip> o = new ArrayList<Clip>();
    for (File dir : dirs) { File[] all = dir.listFiles(); if (all != null) for (File f : all) { Matcher m = NAME.matcher(f.getName()); if (m.matches()) { Clip c = new Clip(); c.file = f; c.start = Long.parseLong(m.group(1)); c.secs = Integer.parseInt(m.group(2)); c.size = f.length(); o.add(c); } } }
    Collections.sort(o, new Comparator<Clip>() { @Override public int compare(Clip a, Clip b) { return Long.compare(a.start, b.start); } });
    return o;
  }
  boolean keep(Clip c) { return c.file.renameTo(new File(kept, c.file.getName())); }
  void end() { want = false; mode = OFF; while (isAlive() && !q.offer(END)) Thread.yield(); try { join(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }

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
    for (File d : new File[] { ring, move, kept }) { File[] all = d.listFiles(); if (all != null) for (File f : all) if (f.getName().endsWith(".tmp")) f.delete(); } // left when the power went out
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
  private void closeAll() { circle = close(circle); own = close(own); moving = close(moving); since = 0; movingNow = false; }
  private void stopAll() { closeAll(); movedOn = false; past.clear(); pastSize = 0; lastKey = 0; sets = null; }
  private void picture(Pic p) {
    if (format == null) return;
    if (p.key) {
      byte[][] s = Mp4.sets(p.d, format.h265); if (s == null) return;
      if (sets != null && !Arrays.deepEquals(s, sets)) stopAll();
      sets = s;
      int from = 0; for (int i = 0; i < past.size(); i++) if (past.get(i).key && past.get(i).at <= p.at - PRE) from = i; // keep from the last key picture that is 10 seconds old
      for (int i = 0; i < from; i++) pastSize -= past.get(i).d.length;
      past.subList(0, from).clear(); lastKey = past.size();
      if (circle != null && p.at / STEP != circle.start / STEP) circle = close(circle);
      if (moving != null && p.at - moving.start > PIECE) moving = close(moving);
    } else if (past.isEmpty()) return;
    past.add(p); pastSize += p.d.length; if (pastSize > 96 << 20) { stopAll(); return; } // no key picture for very long
    step(p);
  }
  /** The state that is wanted; a new file begins with a key picture: the last one, or for a movement the one 10 seconds ago. */
  private void step(Pic p) {
    long t = p != null ? p.at : now();
    if (cut) { cut = false; if (circle != null && t - circle.start > 5000) circle = close(circle); }
    if (mode != ALWAYS) circle = close(circle);
    if (own != null && (!want || t - own.start > LONGEST)) { want = false; own = close(own); since = 0; }
    boolean wantM = mode == MOTION && t < moveUntil;
    if (!wantM) { moving = close(moving); movedOn = false; }
    movingNow = moving != null;
    boolean hadC = circle != null, hadO = own != null, hadM = moving != null;
    if (past.isEmpty() || now() < retry) return;
    try {
      if (p != null && p.key && (hadC || hadO || hadM) && free() < RESERVE / 3) { closeAll(); want = false; full(); return; }
      if (hadC && p != null) circle.mp4.add(p.d, p.us, p.key);
      if (hadO && p != null) own.mp4.add(p.d, p.us, p.key);
      if (hadM && p != null) moving.mp4.add(p.d, p.us, p.key);
      if (mode == ALWAYS && !hadC) { trim(); if (free() < RESERVE) full(); else circle = open(ring, lastKey); }
      if (wantM && !hadM) { trim(); if (free() < RESERVE) full(); else { moving = open(move, movedOn ? lastKey : 0); movedOn = true; movingNow = true; } }
      if (want && !hadO) { if (free() < RESERVE / 2) { full(); want = false; } else { own = open(kept, lastKey); since = own.start; } }
    } catch (IOException e) { problem = "Snimanje nije uspjelo: " + e.getMessage(); retry = now() + 30000; closeAll(); }
  }
  private void full() { problem = "Na tabletu nema dovoljno mjesta za snimanje."; retry = now() + 30000; }
  private static final class Out { Mp4 mp4; File tmp, dir; long start; }
  private Out open(File dir, int from) throws IOException {
    Out o = new Out(); o.dir = dir; Pic first = past.get(from); o.start = first.at; o.tmp = new File(dir, o.start + ".tmp");
    if (dir == ring && o.start / STEP != now() / STEP) o.start = now() / STEP * STEP; // began just before the full five minutes
    o.mp4 = new Mp4(o.tmp, format.h265, format.w, format.h, sets, first.at);
    for (int i = from; i < past.size(); i++) { Pic p = past.get(i); o.mp4.add(p.d, p.us, p.key); }
    problem = ""; return o;
  }
  private Out close(Out o) {
    if (o == null) return null;
    boolean ok = true; try { o.mp4.close(); } catch (IOException e) { ok = false; problem = "Snimanje nije uspjelo: " + e.getMessage(); }
    long ms = o.mp4.ms(); if (o.dir != kept) lastSize = o.mp4.size();
    if (!ok || ms < 500 || !o.tmp.renameTo(new File(o.dir, o.start + "_" + Math.max(1, Math.round(ms / 1000f)) + ".mp4"))) o.tmp.delete();
    return null;
  }
  /** Deletes the oldest pieces (all the time and on motion together) until they fit, together with the next piece. */
  private void trim() {
    List<Clip> all = list(ring, move); long sum = circle == null && moving == null ? lastSize : (circle != null ? circle.mp4.size() : 0) + (moving != null ? moving.mp4.size() : 0); for (Clip c : all) sum += c.size;
    for (Clip c : all) { if (sum <= limit && (mode == OFF || free() >= RESERVE)) break; if (c.file.delete()) sum -= c.size; }
  }
}
