package io.github.jadrankounetic.kucniekran;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** A small RTSP client: H.264 or H.265 video over one TCP connection. No Android classes. */
final class Rtsp {
  interface Sink {
    /** Before the first picture; the size is read from the video itself. */
    void start(String mime, int width, int height) throws Exception;
    /** One whole picture with start codes; the first one is always a key picture with its parameter sets. */
    void picture(byte[] data, int size, long timeUs, boolean key) throws Exception;
  }
  static final class Status extends IOException { final int code; Status(int code, String m) { super(m); this.code = code; } }

  private static final byte[] SC = { 0, 0, 0, 1 };
  private final String url, user, pass, host; private final int port;
  private Socket sock; private InputStream in; private OutputStream out;
  private int cseq = 0; private String session = null, realm = null, nonce = null, opaque = null, qop = null; private boolean digest = false, basic = false;
  private volatile boolean closed = false;

  private boolean h265; private int payload = 96;
  private final byte[][] sets = new byte[3][]; // H.264: -, SPS, PPS; H.265: VPS, SPS, PPS
  private final ByteArrayOutputStream au = new ByteArrayOutputStream(256 * 1024), frag = new ByteArrayOutputStream(256 * 1024);
  private boolean auKey = false, started = false; private long auTs = -1, lastTs = -1, wraps = 0, firstTs = -1;

  Rtsp(String url, String user, String pass) {
    URI u = URI.create(url);
    host = u.getHost(); port = u.getPort() > 0 ? u.getPort() : 554;
    if (host == null) throw new IllegalArgumentException("neispravna adresa kamere");
    String path = (u.getRawPath() == null ? "" : u.getRawPath()) + (u.getRawQuery() == null ? "" : "?" + u.getRawQuery());
    this.url = "rtsp://" + host + ":" + port + path; this.user = user == null ? "" : user; this.pass = pass == null ? "" : pass;
  }
  void close() { closed = true; try { if (sock != null) sock.close(); } catch (IOException e) { /* already closed */ } }

  /** Connects and delivers pictures until the connection ends (always with an exception) or close() is called. */
  void run(Sink sink) throws Exception {
    try {
      sock = new Socket(); if (closed) return;
      sock.connect(new InetSocketAddress(host, port), 5000); sock.setSoTimeout(12000); sock.setTcpNoDelay(true);
      in = new BufferedInputStream(sock.getInputStream(), 64 * 1024); out = sock.getOutputStream();
      Reply r = ask("OPTIONS", url, null);
      boolean getParam = r.head("public").contains("GET_PARAMETER");
      r = ask("DESCRIBE", url, "Accept: application/sdp\r\n");
      String base = r.head("content-base"); if (base.isEmpty()) base = r.head("content-location"); if (!base.startsWith("rtsp://")) base = url;
      String[] track = sdp(r.body); // { control of the video, control of the whole session }
      r = ask("SETUP", join(base, track[0]), "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n");
      session = r.head("session"); int alive = 60;
      Matcher m = Pattern.compile("timeout=(\\d+)").matcher(session); if (m.find()) alive = Integer.parseInt(m.group(1));
      session = session.split(";")[0].trim();
      m = Pattern.compile("interleaved=(\\d+)").matcher(r.head("transport")); if (m.find()) channel = Integer.parseInt(m.group(1));
      String all = track[1].isEmpty() || track[1].equals("*") ? base : join(base, track[1]);
      ask("PLAY", all, "Range: npt=0.000-\r\n");
      long due = System.nanoTime(), every = Math.max(5, Math.min(25, alive / 2)) * 1000000000L; due += every;
      while (!closed) {
        if (next() == null && packet > 0) rtp(buf, packet, sink); // else: the answer to a keep-alive
        if (System.nanoTime() > due) { due += every; send(getParam ? "GET_PARAMETER" : "OPTIONS", all, null); }
      }
    } catch (Exception e) { if (!closed) throw e; }
    finally { close(); }
  }

  // ---- RTSP ----
  private static final class Reply {
    int code; final Map<String, String> heads = new HashMap<String, String>(); String body = "";
    String head(String k) { String v = heads.get(k); return v == null ? "" : v; }
  }
  private static String join(String base, String control) {
    if (control.startsWith("rtsp://")) return control;
    if (control.isEmpty() || control.equals("*")) return base;
    return base + (base.endsWith("/") || control.startsWith("?") ? "" : "/") + (control.startsWith("/") ? control.substring(1) : control);
  }
  private void send(String method, String uri, String extra) throws Exception {
    StringBuilder s = new StringBuilder(method + " " + uri + " RTSP/1.0\r\nCSeq: " + (++cseq) + "\r\nUser-Agent: KucniEkran\r\n");
    if (session != null) s.append("Session: ").append(session).append("\r\n");
    if (digest) {
      String a = md5(user + ":" + realm + ":" + pass), b = md5(method + ":" + uri), q = "";
      String resp;
      if (qop != null) { String cn = md5("" + System.nanoTime()).substring(0, 16); resp = md5(a + ":" + nonce + ":00000001:" + cn + ":auth:" + b); q = ", qop=auth, nc=00000001, cnonce=\"" + cn + "\""; }
      else resp = md5(a + ":" + nonce + ":" + b);
      s.append("Authorization: Digest username=\"" + user + "\", realm=\"" + realm + "\", nonce=\"" + nonce + "\", uri=\"" + uri + "\", response=\"" + resp + "\"" + q + (opaque != null ? ", opaque=\"" + opaque + "\"" : "") + "\r\n");
    } else if (basic) s.append("Authorization: Basic ").append(B64.enc((user + ":" + pass).getBytes("UTF-8"))).append("\r\n");
    if (extra != null) s.append(extra);
    out.write(s.append("\r\n").toString().getBytes("UTF-8")); out.flush();
  }
  private Reply ask(String method, String uri, String extra) throws Exception {
    for (int i = 0; ; i++) {
      send(method, uri, extra);
      Reply r; while ((r = next()) == null) { /* pictures that came before the answer */ }
      if (r.code == 401 && i < 2) { // the second time only when the camera sent a new nonce
        String w = r.head("www-authenticate"), old = nonce;
        realm = part(w, "realm"); nonce = part(w, "nonce"); opaque = part(w, "opaque"); String q = part(w, "qop"); qop = q != null && q.contains("auth") ? "auth" : null;
        digest = nonce != null; basic = !digest;
        if (i == 0 || (digest && !nonce.equals(old) && w.toLowerCase(Locale.ROOT).contains("stale=true"))) continue;
      }
      if (r.code == 401 || r.code == 403) throw new Status(401, "kamera ne prihvaća korisničko ime ili lozinku");
      if (r.code == 461) throw new Status(461, "kamera ne podržava prijenos preko TCP-a");
      if (r.code != 200) throw new Status(r.code, "kamera je odgovorila " + r.code);
      return r;
    }
  }
  // Cheap cameras lose a part of a packet when the Wi-Fi is slow, or put an answer in the middle of one. Then the next packet is looked for; the connection stays.
  private static final int LOST = 4 << 20; private static final byte[] ANSWER = { 'R', 'T', 'S', 'P', '/', '1', '.' };
  private final byte[] buf = new byte[65536 + 4]; private int channel = 0, packet = 0; private long skipped = 0;
  /** The next answer, or null when a packet came: its length is in "packet" (0: not a picture). */
  private Reply next() throws IOException {
    while (true) {
      int c = one(); in.mark(16);
      if (c == '$') {
        int ch = one(), len = one() << 8 | one();
        if ((ch == channel || ch == channel + 1) && len >= 8) {
          int a = one(), b = one();
          if ((a & 0xC0) == 0x80 && (ch != channel || (b & 127) == payload)) {
            buf[0] = (byte) a; buf[1] = (byte) b; full(buf, 2, len); unmix(len); skipped = 0; packet = ch == channel ? len : 0; return null;
          }
        }
      } else if (c == 'R') {
        int i = 1; while (i < ANSWER.length && one() == ANSWER[i]) i++;
        if (i == ANSWER.length) { in.reset(); try { Reply r = reply(c); skipped = 0; return r; } catch (Broken e) { in.mark(16); } }
      }
      in.reset(); if (++skipped > LOST) throw new Broken();
    }
  }
  /** Takes an answer out of the middle of a packet and reads the rest of the packet. */
  private void unmix(int len) throws IOException {
    for (int i = 2; i + ANSWER.length <= len; i++) {
      int k = 0; while (k < ANSWER.length && buf[i + k] == ANSWER[k]) k++;
      if (k < ANSWER.length) continue;
      int e = i; while (e + 4 <= len && !(buf[e] == 13 && buf[e + 1] == 10 && buf[e + 2] == 13 && buf[e + 3] == 10)) e++;
      if (e + 4 > len) return; // not whole: the next packet is looked for
      e += 4; System.arraycopy(buf, e, buf, i, len - e); full(buf, len - (e - i), len); return;
    }
  }
  private static final class Broken extends IOException { Broken() { super("neispravan odgovor kamere"); } }
  private Reply reply(int first) throws IOException {
    Reply r = new Reply(); String l = (char) first + line();
    Matcher m = Pattern.compile("^RTSP/\\d\\.\\d\\s+(\\d{3})(?: [ -~]*)?$").matcher(l); if (!m.find()) throw new Broken();
    r.code = Integer.parseInt(m.group(1));
    while (!(l = line()).isEmpty()) {
      for (int j = 0; j < l.length(); j++) if (l.charAt(j) < 9) throw new Broken(); // a picture, not a header
      int i = l.indexOf(':'); if (i <= 0) continue;
      String k = l.substring(0, i).trim().toLowerCase(Locale.ROOT), v = l.substring(i + 1).trim(), old = r.heads.get(k);
      if (old == null || (k.equals("www-authenticate") && v.toLowerCase(Locale.ROOT).startsWith("digest"))) r.heads.put(k, v); // Digest is preferred to Basic
    }
    int n = 0; try { n = Integer.parseInt(r.head("content-length")); } catch (NumberFormatException e) { /* no body */ }
    if (n > 0 && n < 1 << 20) { byte[] b = new byte[n]; full(b, 0, n); r.body = new String(b, "UTF-8"); }
    return r;
  }
  private String line() throws IOException {
    StringBuilder s = new StringBuilder(); int c;
    while ((c = in.read()) != '\n') { if (c < 0) throw new EOFException("kamera je prekinula vezu"); if (c != '\r') s.append((char) c); if (s.length() > 8192) throw new Broken(); }
    return s.toString();
  }
  private int one() throws IOException { int c = in.read(); if (c < 0) throw new EOFException("kamera je prekinula vezu"); return c; }
  private void full(byte[] b, int o, int n) throws IOException { while (o < n) { int k = in.read(b, o, n - o); if (k < 0) throw new EOFException("kamera je prekinula vezu"); o += k; } }
  private static String part(String h, String k) { Matcher m = Pattern.compile("(?i)\\b" + k + "=(?:\"([^\"]*)\"|([^,\\s]+))").matcher(h); return m.find() ? (m.group(1) != null ? m.group(1) : m.group(2)) : null; }
  static String md5(String s) throws Exception { StringBuilder o = new StringBuilder(); for (byte b : MessageDigest.getInstance("MD5").digest(s.getBytes("UTF-8"))) o.append(String.format("%02x", b & 255)); return o.toString(); }

  private String[] sdp(String s) throws IOException {
    String all = "", video = null; boolean head = true, inVideo = false, known = false;
    for (String l : s.split("\r?\n")) {
      if (l.startsWith("m=")) {
        head = false; inVideo = video == null && l.startsWith("m=video");
        if (inVideo) { video = ""; String[] p = l.trim().split("\\s+"); try { payload = Integer.parseInt(p[3]); } catch (RuntimeException e) { /* 96 */ } }
      } else if (l.startsWith("a=control:")) { String c = l.substring(10).trim(); if (head) all = c; else if (inVideo) video = c; }
      else if (inVideo && l.startsWith("a=rtpmap:")) { String c = l.toUpperCase(Locale.ROOT); if (c.contains("H265") || c.contains("HEVC")) { h265 = true; known = true; } else if (c.contains("H264")) known = true; }
      else if (inVideo && l.startsWith("a=fmtp:")) {
        Matcher m = Pattern.compile("sprop-parameter-sets=([^;\\s]+)").matcher(l); if (m.find()) for (String x : m.group(1).split(",")) keepSet(B64.dec(x));
        m = Pattern.compile("sprop-(?:vps|sps|pps)=([^;\\s]+)").matcher(l); while (m.find()) keepSet265(B64.dec(m.group(1)));
      }
    }
    if (video == null) throw new IOException("kamera ne šalje sliku");
    if (!known) throw new IOException("oblik slike s kamere nije podržan (treba H.264 ili H.265)");
    return new String[] { video, all };
  }

  // ---- RTP → pictures ----
  private boolean keepSet(byte[] n) { // H.264 SPS/PPS; true: it was a parameter set
    if (n.length < 2) return false; int t = n[0] & 31; if (t != 7 && t != 8) return false; sets[t - 6] = n; return true;
  }
  private boolean keepSet265(byte[] n) { if (n.length < 3) return false; int t = n[0] >> 1 & 63; if (t < 32 || t > 34) return false; sets[t - 32] = n; return true; }

  private void rtp(byte[] b, int len, Sink sink) throws Exception {
    if (len < 12 || (b[0] & 0xC0) != 0x80 || (b[1] & 127) != payload) return;
    boolean last = (b[1] & 128) != 0; int o = 12 + 4 * (b[0] & 15);
    if ((b[0] & 16) != 0) { if (o + 4 > len) return; o += 4 + 4 * ((b[o + 2] & 255) << 8 | b[o + 3] & 255); }
    if ((b[0] & 32) != 0) len -= b[len - 1] & 255;
    if (o >= len) return;
    long ts = (b[4] & 255L) << 24 | (b[5] & 255L) << 16 | (b[6] & 255L) << 8 | b[7] & 255L;
    if (ts != auTs) { flush(sink); auTs = ts; }
    if (h265) h265(b, o, len); else h264(b, o, len);
    if (last) flush(sink);
  }
  private void h264(byte[] b, int o, int end) {
    int t = b[o] & 31;
    if (t >= 1 && t <= 23) nal(b, o, end - o);
    else if (t == 24) { o++; while (o + 2 < end) { int n = (b[o] & 255) << 8 | b[o + 1] & 255; o += 2; if (n == 0 || o + n > end) return; nal(b, o, n); o += n; } }
    else if (t == 28 && o + 2 < end) {
      int f = b[o + 1];
      if ((f & 128) != 0) { frag.reset(); frag.write(b[o] & 0xE0 | f & 31); } else if (frag.size() == 0) return; // the beginning was missed
      frag.write(b, o + 2, end - o - 2);
      if ((f & 64) != 0) { byte[] n = frag.toByteArray(); frag.reset(); nal(n, 0, n.length); }
    }
  }
  private void h265(byte[] b, int o, int end) {
    int t = b[o] >> 1 & 63;
    if (t < 48) nal(b, o, end - o);
    else if (t == 48) { o += 2; while (o + 2 < end) { int n = (b[o] & 255) << 8 | b[o + 1] & 255; o += 2; if (n == 0 || o + n > end) return; nal(b, o, n); o += n; } }
    else if (t == 49 && o + 3 < end) {
      int f = b[o + 2];
      if ((f & 128) != 0) { frag.reset(); frag.write(b[o] & 0x81 | (f & 63) << 1); frag.write(b[o + 1]); } else if (frag.size() == 0) return;
      frag.write(b, o + 3, end - o - 3);
      if ((f & 64) != 0) { byte[] n = frag.toByteArray(); frag.reset(); nal(n, 0, n.length); }
    }
  }
  private void nal(byte[] b, int o, int n) {
    int t = h265 ? b[o] >> 1 & 63 : b[o] & 31;
    if (h265 ? t >= 32 && t <= 34 : t == 7 || t == 8) { byte[] c = new byte[n]; System.arraycopy(b, o, c, 0, n); if (h265) keepSet265(c); else keepSet(c); return; } // put in front of each key picture
    if (h265 ? t >= 35 : t == 6 || t == 9 || t > 5) return; // SEI, delimiters …
    if (h265 ? t >= 16 && t <= 21 : t == 5) auKey = true;
    au.write(SC, 0, 4); au.write(b, o, n);
  }
  // the size of the picture from the SPS
  private byte[] bits; private int pos;
  private int u(int n) { int v = 0; while (n-- > 0) { v = v << 1 | (pos >> 3 < bits.length ? bits[pos >> 3] >> (7 - (pos & 7)) & 1 : 0); pos++; } return v; }
  private int ue() { int z = 0; while (u(1) == 0 && z < 31) z++; return (1 << z) - 1 + u(z); }
  private int se() { int k = ue(); return (k & 1) != 0 ? (k + 1) / 2 : -(k / 2); }
  private int[] size() {
    int w = 0, h = 0;
    try {
      ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] n = sets[1]; int z = 0;
      for (int i = h265 ? 2 : 1; i < n.length; i++) { if (z >= 2 && n[i] == 3) { z = 0; continue; } z = n[i] == 0 ? z + 1 : 0; o.write(n[i]); }
      bits = o.toByteArray(); pos = 0;
      if (h265) {
        u(4); int layers = u(3); u(1); pos += 96; boolean[] a = new boolean[8], b = new boolean[8];
        for (int i = 0; i < layers; i++) { a[i] = u(1) == 1; b[i] = u(1) == 1; } if (layers > 0) for (int i = layers; i < 8; i++) u(2);
        for (int i = 0; i < layers; i++) { if (a[i]) pos += 88; if (b[i]) pos += 8; }
        ue(); int c = ue(); if (c == 3) u(1); w = ue(); h = ue();
        if (u(1) == 1) { int x = c == 1 || c == 2 ? 2 : 1, y = c == 1 ? 2 : 1; w -= x * (ue() + ue()); h -= y * (ue() + ue()); }
      } else {
        int p = u(8); u(16); ue(); int c = 1;
        if (p == 100 || p == 110 || p == 122 || p == 244 || p == 44 || p == 83 || p == 86 || p == 118 || p == 128) {
          c = ue(); if (c == 3) u(1); ue(); ue(); u(1);
          if (u(1) == 1) for (int i = 0; i < (c == 3 ? 12 : 8); i++) if (u(1) == 1) { int last = 8, next = 8; for (int j = 0; j < (i < 6 ? 16 : 64); j++) { if (next != 0) next = (last + se() + 256) & 255; last = next == 0 ? last : next; } }
        }
        ue(); int t = ue(); if (t == 0) ue(); else if (t == 1) { u(1); se(); se(); int k = ue(); while (k-- > 0) se(); }
        ue(); u(1); w = (ue() + 1) * 16; h = (ue() + 1) * 16; int f = u(1); h *= 2 - f; if (f == 0) u(1); u(1);
        if (u(1) == 1) { int x = c == 1 || c == 2 ? 2 : 1, y = (c == 1 ? 2 : 1) * (2 - f); w -= x * (ue() + ue()); h -= y * (ue() + ue()); }
      }
    } catch (RuntimeException e) { w = 0; }
    return w >= 64 && h >= 64 && w <= 8192 && h <= 8192 ? new int[] { w, h } : new int[] { 1920, 1080 };
  }
  private void flush(Sink sink) throws Exception {
    if (au.size() == 0) return;
    boolean key = auKey; byte[] pic = au.toByteArray(); au.reset(); auKey = false;
    if (lastTs >= 0 && auTs < lastTs - (1L << 31)) wraps += 1L << 32;
    lastTs = auTs; if (firstTs < 0) firstTs = auTs + wraps;
    if (!started) { if (!key || sets[1] == null || sets[2] == null || (h265 && sets[0] == null)) return; int[] d = size(); started = true; sink.start(h265 ? "video/hevc" : "video/avc", d[0], d[1]); }
    if (key) {
      ByteArrayOutputStream k = new ByteArrayOutputStream(pic.length + 256);
      for (byte[] s : sets) if (s != null) { k.write(SC, 0, 4); k.write(s, 0, s.length); }
      k.write(pic, 0, pic.length); pic = k.toByteArray();
    }
    sink.picture(pic, pic.length, Math.max(0, (auTs + wraps - firstTs) * 100 / 9), key);
  }
}
