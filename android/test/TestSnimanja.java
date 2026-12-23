package io.github.jadrankounetic.kucniekran;

import java.io.File;
import java.nio.file.Files;
import java.util.List;

/** Provjera snimanja bez Androida (pokreće je test.sh). S adresom kamere kao argumentom snima pravu sliku u zadanu mapu. */
public class TestSnimanja {
  static int bad = 0; static long clock = 1766505600000L, free = 50 * Recorder.GB; // 16:00:00
  static void pass(boolean ok, String what) { if (!ok) { bad++; System.out.println("FAIL — " + what); } else System.out.println("PASS — " + what); }
  static byte[] pic(boolean key, int n) { // SPS + PPS + a picture of n bytes
    byte[] s = { 0, 0, 0, 1, 0x67, 66, 0, 30, 1, 2, 0, 0, 0, 1, 0x68, 5, 6 }, d = new byte[(key ? s.length : 0) + 5 + n]; int o = 0;
    if (key) { System.arraycopy(s, 0, d, 0, s.length); o = s.length; }
    d[o + 3] = 1; d[o + 4] = (byte) (key ? 0x65 : 0x41); for (int i = o + 5; i < d.length; i++) d[i] = 7; return d;
  }
  static class R extends Recorder { R(File d) { super(d); } @Override long now() { return clock; } @Override long free() { return free; } }
  static long us = 0; static int k = 0;
  static void feed(Recorder r, int secs, int size) throws Exception { // 5 pictures a second, a key picture every two seconds
    for (int i = 0; i < secs * 5; i++) { r.picture(pic(k % 10 == 0, size), us, k % 10 == 0); k++; us += 200000; clock += 200; if (i % 20 == 0) Thread.sleep(3); }
    Thread.sleep(150);
  }
  static File dir() throws Exception { return Files.createTempDirectory("snimke").toFile(); }
  static long sum(List<Recorder.Clip> l) { long s = 0; for (Recorder.Clip c : l) s += c.size; return s; }

  public static void main(String[] a) throws Exception {
    if (a.length > 0) { live(a); return; }
    File d = dir(); new File(d, "krug").mkdirs(); new File(d, "krug/123.tmp").createNewFile();
    R r = new R(d); r.start(); r.set(true, 10 * Recorder.GB); r.start("video/avc", 640, 480);
    clock += 60000; feed(r, 700, 1000);
    List<Recorder.Clip> l = Recorder.list(r.ring);
    pass(l.size() == 2 && l.get(0).secs == 240 && l.get(1).secs == 300 && l.get(1).start % Recorder.STEP == 0, "Stalno snimanje: dijelovi po punih 5 minuta");
    pass(!new File(d, "krug/123.tmp").exists(), "Nedovršena datoteka od nestanka struje se makne");
    r.cut(); feed(r, 1, 1000); l = Recorder.list(r.ring);
    pass(l.size() == 3 && l.get(2).secs >= 158 && l.get(2).secs <= 164, "Otvaranje snimki: i zadnji dio se može odmah gledati (" + l.get(2).secs + " s)");
    feed(r, 1, 1000); pass(r.since() == 0 && Recorder.list(r.kept).isEmpty(), "Bez tipke Snimi nema posebnih snimki");
    r.own(true); feed(r, 20, 1000); pass(r.since() > 0, "Snimi: snima"); r.own(false); Thread.sleep(150);
    l = Recorder.list(r.kept); pass(l.size() == 1 && l.get(0).secs >= 20 && l.get(0).secs <= 23 && r.since() == 0, "Snimi pa zaustavi: jedna snimka, bez gubitka početka (" + l.get(0).secs + " s)");
    feed(r, 1500, 1000); int before = Recorder.list(r.ring).size(); long big = sum(Recorder.list(r.ring)), lim = big / 2, first = Recorder.list(r.ring).get(before - 1).start;
    r.set(true, lim); Thread.sleep(200); l = Recorder.list(r.ring);
    pass(l.size() < before && l.size() > 0 && sum(l) <= lim && l.get(l.size() - 1).start == first, "Manji prostor: brišu se samo najstarije (" + before + " → " + l.size() + ")");
    boolean ok = true; for (int i = 0; i < 6; i++) { feed(r, 300, 1000); ok &= sum(Recorder.list(r.ring)) <= lim; } pass(ok, "Snimanje u krug nikad ne prijeđe zadani prostor");
    pass(Recorder.list(r.kept).size() == 1, "Posebna snimka se ne briše sama");
    Recorder.Clip c = Recorder.list(r.ring).get(0); pass(r.keep(c) && Recorder.list(r.kept).size() == 2, "Sačuvaj: dio iz kruga se više ne briše");
    r.set(false, lim); Thread.sleep(150); int n = Recorder.list(r.ring).size(); feed(r, 400, 1000); pass(Recorder.list(r.ring).size() == n, "Isključeno stalno snimanje: ništa novo, staro ostaje");
    r.own(true); feed(r, 10, 1000); r.gap(); r.start("video/avc", 640, 480); k = 0; us = 0; feed(r, 10, 1000); r.own(false); Thread.sleep(150);
    pass(Recorder.list(r.kept).size() == 4, "Prekid veze: snimka se nastavi u novoj datoteci");
    r.own(true); feed(r, 3700, 100); pass(!r.wanted() && r.since() == 0, "Zaboravljeno snimanje stane nakon sat vremena");
    free = Recorder.GB; r.set(true, lim); feed(r, 4, 1000); pass(!r.problem().isEmpty(), "Pun tablet: javi da nema mjesta");
    free = Recorder.GB / 3; r.own(true); feed(r, 40, 1000); pass(!r.wanted() && !r.problem().isEmpty(), "Pun tablet: Snimi ne puni zadnji prostor");
    r.end(); pass(!r.isAlive(), "Kraj");
    if (bad > 0) System.exit(1);
  }
  static void live(String[] a) throws Exception { // address user password folder seconds
    final Recorder r = new Recorder(new File(a[3])); r.start(); r.set(true, 10 * Recorder.GB); final Rtsp s = new Rtsp(a[0], a[1], a[2]);
    final int secs = Integer.parseInt(a[4]);
    new Thread() { @Override public void run() { try { sleep(secs * 400L); r.own(true); sleep(secs * 400L); r.own(false); sleep(secs * 200L); } catch (InterruptedException e) { } s.close(); } }.start();
    s.run(new Rtsp.Sink() { @Override public void start(String m, int w, int h) { r.start(m, w, h); } @Override public void picture(byte[] d, int n, long t, boolean k) { r.picture(d, t, k); } });
    r.end();
  }
}
