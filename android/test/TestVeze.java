package io.github.jadrankounetic.kucniekran;

import java.io.*;
import java.net.*;
import java.util.*;

/** A false camera that loses bytes and mixes its answers into the pictures: the connection must stay. */
public class TestVeze {
  static final int N = 400; static int bad = 0;
  static byte[] packet(int i, int type, int size) { // one whole H.264 picture (or parameter set) in one RTP packet
    byte[] b = new byte[4 + 12 + size]; int len = 12 + size; b[0] = '$'; b[2] = (byte) (len >> 8); b[3] = (byte) len;
    b[4] = (byte) 0x80; b[5] = (byte) (128 | 96); b[6] = (byte) (i >> 8); b[7] = (byte) i; int ts = (i + 1) * 6000; for (int k = 0; k < 4; k++) b[8 + k] = (byte) (ts >> (24 - 8 * k));
    new Random(i).nextBytes(size > 1 ? b : new byte[0]); // noise, with false '$' and 'R' in it
    b[0] = '$'; b[1] = 0; b[2] = (byte) (len >> 8); b[3] = (byte) len; b[4] = (byte) 0x80; b[5] = (byte) (128 | 96); b[6] = (byte) (i >> 8); b[7] = (byte) i; for (int k = 0; k < 4; k++) b[8 + k] = (byte) (ts >> (24 - 8 * k));
    b[16] = (byte) type; return b;
  }
  static void run(String name, final int kind, int least, int exact) throws Exception {
    final ServerSocket ss = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
    Thread t = new Thread() { @Override public void run() { try (Socket s = ss.accept()) {
      BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), "UTF-8")); OutputStream o = new BufferedOutputStream(s.getOutputStream(), 1 << 16); String l, m = "", q = "1";
      while ((l = r.readLine()) != null) {
        if (m.isEmpty()) m = l.split(" ")[0]; if (l.startsWith("CSeq:")) q = l.substring(5).trim(); if (!l.isEmpty()) continue;
        String h = "RTSP/1.0 200 OK\r\nCSeq: " + q + "\r\n", body = "";
        if (m.equals("DESCRIBE")) body = "v=0\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 H264/90000\r\na=fmtp:96 sprop-parameter-sets=Z0IAH5WoFAFuQA==,aM48gA==\r\na=control:track1\r\n";
        if (m.equals("SETUP")) h += "Session: 7;timeout=60\r\nTransport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n";
        o.write((h + (body.isEmpty() ? "" : "Content-Length: " + body.length() + "\r\n") + "\r\n" + body).getBytes("UTF-8")); o.flush();
        if (m.equals("PLAY")) break; m = "";
      }
      byte[] answer = "RTSP/1.0 200 OK\r\nCSeq: 9\r\nSession: 7\r\n\r\n".getBytes("UTF-8");
      for (int i = 0; i < N; i++) {
        byte[] p = packet(i, i % 20 == 0 ? 0x65 : 0x41, 1200); boolean hit = i % 10 == 5;
        if (hit && kind == 1) o.write(p, 0, 700); // the end is lost
        else if (hit && kind == 2) { o.write(p, 0, 300); o.write(p, 900, p.length - 900); } // the middle is lost
        else if (hit && kind == 3) { o.write(p, 0, 500); o.write(answer); o.write(p, 500, p.length - 500); } // an answer in the middle
        else if (hit && kind == 4) { o.write("RTSP/1.0 2".getBytes()); o.write(p); } // a torn answer
        else { o.write(p); if (hit) o.write(answer); }
      }
      o.flush();
    } catch (IOException e) { /* the client left */ } } };
    t.start(); final int[] n = { 0, 0 }; String end = "";
    try { new Rtsp("rtsp://127.0.0.1:" + ss.getLocalPort() + "/x", "", "").run(new Rtsp.Sink() {
      @Override public void start(String m, int w, int h) { }
      @Override public void picture(byte[] d, int size, long us, boolean key) { n[0]++; int i = (int) Math.round(us * 9 / 100 / 6000.0); byte[] p = packet(i, key ? 0x65 : 0x41, 1200); if (size >= 1200 && Arrays.equals(Arrays.copyOfRange(d, size - 1200, size), Arrays.copyOfRange(p, 16, p.length))) n[1]++; }
    }); } catch (Exception e) { end = "" + e.getMessage(); }
    t.join(); ss.close(); boolean ok = end.equals("kamera je prekinula vezu") && n[1] >= least && (exact == 0 || n[1] == exact); if (!ok) bad++;
    System.out.println((ok ? "✓ " : "✗ ") + name + ": ispravnih slika " + n[1] + "/" + N + ", kraj: " + end);
  }
  public static void main(String[] a) throws Exception {
    run("ispravna veza", 0, N, N); run("izgubljen kraj paketa", 1, N * 3 / 4, 0); run("izgubljena sredina paketa", 2, N * 3 / 4, 0); run("odgovor usred paketa", 3, N, N); run("prekinut odgovor", 4, N * 3 / 4, 0);
    if (bad > 0) System.exit(1);
  }
}
