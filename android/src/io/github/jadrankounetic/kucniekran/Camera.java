package io.github.jadrankounetic.kucniekran;

import android.content.SharedPreferences;
import android.media.MediaCodec;
import android.media.MediaFormat;
import android.view.Surface;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

/** Finds the camera's video, keeps the connection alive and draws the pictures on the surface. */
final class Camera extends Thread implements Rtsp.Sink {
  interface Ui { void status(String text); void size(int w, int h); }
  private static final String[] PATHS = { "/0/av0", "/onvif1", "/live/ch00_0", "/live/ch0", "/11", "/stream1", "/live/mpeg4", "/av_stream/ch0", "/" };
  private final SharedPreferences prefs; private final Surface surface; private final Ui ui; private final Recorder rec;
  private volatile boolean stop = false; private volatile Rtsp rtsp;
  private MediaCodec codec; private boolean shown; private int misses = 0; private String now = ""; private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();

  Camera(SharedPreferences prefs, Surface surface, Ui ui, Recorder rec) { super("kamera"); this.rec = rec; this.prefs = prefs; this.surface = surface; this.ui = ui; }
  void end() { // waits until the surface is no longer used
    stop = true; Rtsp r = rtsp; if (r != null) r.close(); interrupt();
    try { join(3000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
  }
  @Override public void run() {
    String host = prefs.getString("host", ""), user = prefs.getString("user", ""), pass = prefs.getString("pass", ""), own = prefs.getString("url", "");
    if (host.isEmpty() && own.isEmpty()) { ui.status("Kamera još nije podešena.\nDodirni ovdje i upiši lozinku kamere."); return; }
    int pause = 2;
    while (!stop) {
      String err = null, good = prefs.getString("found", "");
      List<String> urls = new ArrayList<String>();
      if (!own.isEmpty()) urls.add(own);
      else if (!good.isEmpty()) urls.add(good);
      else {
        ui.status("Tražim sliku kamere…");
        urls.addAll(new Onvif(host, user, pass).find());
        for (String p : PATHS) if (!urls.contains("rtsp://" + host + ":554" + p)) urls.add("rtsp://" + host + ":554" + p);
      }
      for (String u : urls) {
        if (stop) return;
        shown = false; now = own.isEmpty() ? u : ""; if (!good.isEmpty() || !own.isEmpty()) ui.status("Spajam kameru…");
        try { rtsp = new Rtsp(u, user, pass); if (stop) return; rtsp.run(this); }
        catch (Throwable e) { String m = e.getMessage(); if (err == null || !(e instanceof Rtsp.Status) || ((Rtsp.Status) e).code == 401) err = m == null ? e.getClass().getSimpleName() : m; if (e instanceof Rtsp.Status && ((Rtsp.Status) e).code == 401 && !stop) { drop(); break; } }
        drop();
        if (shown) { pause = 2; break; }
      }
      if (stop) return;
      if (own.isEmpty() && !good.isEmpty() && !shown && ++misses >= 5) { prefs.edit().remove("found").apply(); misses = 0; } // the address may have changed: look for it again
      if (shown) misses = 0;
      ui.status("Kamera nije dostupna" + (err == null ? "." : ": " + err + ".") + "\nPokušavam ponovno…");
      try { Thread.sleep(pause * 1000L); } catch (InterruptedException e) { /* stop is checked above */ }
      pause = Math.min(30, pause * 2);
    }
  }
  private void drop() { rec.gap(); if (codec != null) { try { codec.stop(); } catch (RuntimeException e) { /* it had failed */ } try { codec.release(); } catch (RuntimeException e) { /* same */ } codec = null; } }

  @Override public void start(String mime, int w, int h) throws Exception {
    drop();
    MediaFormat f = MediaFormat.createVideoFormat(mime, w, h);
    f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 2 * 1024 * 1024);
    ui.size(w, h); rec.start(mime, w, h);
    codec = MediaCodec.createDecoderByType(mime); codec.configure(f, surface, null, 0); codec.start();
  }
  @Override public void picture(byte[] data, int size, long timeUs, boolean key) throws Exception {
    rec.picture(data, timeUs, key); // (each picture has its own array)
    long until = System.nanoTime() + 2000000000L; int i;
    while ((i = codec.dequeueInputBuffer(10000)) < 0) { draw(); if (stop) return; if (System.nanoTime() > until) throw new IllegalStateException("dekoder je zastao"); }
    ByteBuffer b = codec.getInputBuffer(i); b.clear();
    if (size > b.capacity()) { codec.queueInputBuffer(i, 0, 0, timeUs, 0); return; }
    b.put(data, 0, size); codec.queueInputBuffer(i, 0, size, timeUs, 0);
    draw();
  }
  private void draw() { // every finished picture goes to the screen at once: it is live
    int i;
    while ((i = codec.dequeueOutputBuffer(info, 0)) != MediaCodec.INFO_TRY_AGAIN_LATER) {
      if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
        MediaFormat f = codec.getOutputFormat(); int w = f.getInteger(MediaFormat.KEY_WIDTH), h = f.getInteger(MediaFormat.KEY_HEIGHT);
        if (f.containsKey("crop-right") && f.containsKey("crop-left")) w = f.getInteger("crop-right") - f.getInteger("crop-left") + 1;
        if (f.containsKey("crop-bottom") && f.containsKey("crop-top")) h = f.getInteger("crop-bottom") - f.getInteger("crop-top") + 1;
        ui.size(w, h);
      } else if (i >= 0) { codec.releaseOutputBuffer(i, true); if (!shown) { shown = true; if (!now.isEmpty()) prefs.edit().putString("found", now).apply(); ui.status(""); } }
    }
  }
}
