package io.github.jadrankounetic.kucniekran;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import java.util.ArrayList;

/** Listens all the time with the tablet's speech service (Croatian) and hands on what it heard; the page looks for "Jarvis" and acts.
 *  Main thread only. The sound goes to the speech service of the tablet (Google) while this is on. */
final class Voice implements RecognitionListener {
  interface Out { void heard(ArrayList<String> said); void stopped(String why); }
  private final Activity a; private final Out out; private final Handler ui = new Handler(); private final Intent ask;
  private SpeechRecognizer sr; private boolean on = false, busy = false; private int failed = 0;

  Voice(Activity a, Out out) {
    this.a = a; this.out = out;
    ask = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
    ask.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
    ask.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hr-HR"); ask.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "hr-HR");
    ask.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5); ask.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, a.getPackageName());
  }
  boolean on() { return on; }
  /** False: the tablet has no speech service. */
  boolean start() {
    if (!SpeechRecognizer.isRecognitionAvailable(a)) return false;
    on = true; failed = 0; ui.removeCallbacks(again); ui.post(again); return true;
  }
  void stop() { on = false; busy = false; ui.removeCallbacks(again); drop(); }
  private void drop() { if (sr != null) { try { sr.cancel(); sr.destroy(); } catch (RuntimeException e) { /* already gone */ } sr = null; } }
  private final Runnable again = new Runnable() { @Override public void run() {
    if (!on || busy) return;
    try {
      if (sr == null) { sr = SpeechRecognizer.createSpeechRecognizer(a); sr.setRecognitionListener(Voice.this); }
      busy = true; sr.startListening(ask);
    } catch (RuntimeException e) { busy = false; drop(); later(5000); }
  } };
  private void later(long ms) { ui.removeCallbacks(again); if (on) ui.postDelayed(again, ms); }

  @Override public void onResults(Bundle b) {
    busy = false; failed = 0;
    ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
    if (on && l != null && !l.isEmpty()) out.heard(l);
    later(250);
  }
  @Override public void onError(int e) {
    busy = false;
    if (e == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) { stop(); out.stopped("Mikrofon nije dopušten."); return; }
    if (e == 12 || e == 13) { stop(); out.stopped("Hrvatski jezik za prepoznavanje govora nije dostupan na tabletu."); return; } // language not supported / not available
    if (e == SpeechRecognizer.ERROR_NO_MATCH || e == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) { later(250); return; } // silence: the usual case
    if (e == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || e == SpeechRecognizer.ERROR_CLIENT) drop();
    if (++failed == 20) { stop(); out.stopped("Prepoznavanje govora ne radi. Provjeri internet i aplikaciju Google na tabletu."); return; }
    later(Math.min(30000, 1000L * failed));
  }
  @Override public void onReadyForSpeech(Bundle b) { }
  @Override public void onBeginningOfSpeech() { }
  @Override public void onRmsChanged(float v) { }
  @Override public void onBufferReceived(byte[] b) { }
  @Override public void onEndOfSpeech() { }
  @Override public void onPartialResults(Bundle b) { }
  @Override public void onEvent(int t, Bundle b) { }
}
